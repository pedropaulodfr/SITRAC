/**
 * Conversão do XML do RCC (já lido por soap/parse.ts) para os DTOs do SITRAC.
 *
 * Estruturas confirmadas no serviço real em 2026-12-12 (docs/rcc/integracao.md, seção 3):
 * - listas de referência: `<Item><id/><desc/>[<unidade/>]</Item>`
 * - `ConsultaCTRs`: um `<Item>` por CTR, com `<Residuo><Id/><Qtde/></Residuo>`
 * - `ListaMTRs`: um `<Item>` por CTR em obra ou por fiscalização clandestina
 *
 * O mapeamento é tolerante a maiúsculas e separadores (`Numero_CTR` = `NumeroCTR`) e nada que o RCC
 * devolve e o SITRAC desconhece é perdido: vai para `extras`.
 */
import type { CtrDTO, EnderecoDTO, MtrDTO, MtrTipo, OpcaoDTO, PrefeituraDTO, ResiduoDTO } from '@shared/contracts';
import { statusFromDescription, type CtrStatusCode } from '@shared/status';
import { isNode, itensDo, scalar, type XmlNode } from './soap/parse';

const normKey = (key: string): string => key.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Linha (`<Item>`) com acesso tolerante aos campos e controle do que foi usado. */
class Row {
  private readonly entries = new Map<string, { key: string; value: unknown }>();
  private readonly used = new Set<string>();

  constructor(node: XmlNode) {
    for (const [key, value] of Object.entries(node)) this.entries.set(normKey(key), { key, value });
  }

  raw(...names: string[]): unknown {
    for (const name of names) {
      const k = normKey(name);
      const entry = this.entries.get(k);
      if (entry) {
        this.used.add(k);
        return entry.value;
      }
    }
    return undefined;
  }

  text(...names: string[]): string | null {
    return scalar(this.raw(...names));
  }

  /** Marca campos como conhecidos-e-descartados, para não irem para `extras`. */
  discard(...names: string[]): void {
    for (const name of names) this.raw(name);
  }

  nodes(name: string): XmlNode[] {
    const raw = this.raw(name);
    const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
    return list.filter(isNode);
  }

  /** Campos escalares que ninguém pediu (e que não estão na lista de ignorados). */
  extras(ignore: readonly string[] = []): Record<string, string> {
    const skip = new Set(ignore.map(normKey));
    const out: Record<string, string> = {};
    for (const [k, { key, value }] of this.entries) {
      if (this.used.has(k) || skip.has(k)) continue;
      const text = scalar(value);
      if (text !== null) out[key] = text;
    }
    return out;
  }
}

/** "4", "2,5" ou "2.5" → número. `null` se não for número finito. */
export function toNumber(value: string | null): number | null {
  if (value === null) return null;
  const compact = value.replace(/\s+/g, '').replace(',', '.');
  if (compact === '') return null;
  const n = Number(compact);
  return Number.isFinite(n) ? n : null;
}

/** "M3" → "m³"; qualquer outra unidade segue como veio. */
export function formatUnit(unit: string | null): string | null {
  if (!unit) return null;
  return /^m3$/i.test(unit) ? 'm³' : unit;
}

/**
 * "12/12/2026 14:30:05" (ou só a data) → "2026-12-12T14:30:05", horário de Brasília, sem fuso.
 * `null` para texto fora do padrão ou data de calendário inexistente.
 */
export function parseRccDateTime(value: string | null): string | null {
  if (!value) return null;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(value.trim());
  if (!m) return null;
  const [d, mo, y, h = '00', mi = '00', s = '00'] = m.slice(1).map((p, i) => (p === undefined && i >= 3 ? '00' : (p as string)));
  const dt = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s)));
  const valid =
    dt.getUTCFullYear() === Number(y) &&
    dt.getUTCMonth() === Number(mo) - 1 &&
    dt.getUTCDate() === Number(d) &&
    Number(h) < 24 &&
    Number(mi) < 60 &&
    Number(s) < 60;
  return valid ? `${y}-${mo}-${d}T${h}:${mi}:${s}` : null;
}

/* ------------------------------------------------------------------ Prefeituras e listas */

export function mapPrefeituras(corpo: XmlNode): PrefeituraDTO[] {
  return itensDo(corpo).flatMap((item) => {
    const row = new Row(item);
    const codigo = row.text('id');
    if (!codigo) return [];
    return [{ codigo, nome: row.text('desc', 'descricao') ?? `Prefeitura ${codigo}` }];
  });
}

export function mapOpcoes(corpo: XmlNode): OpcaoDTO[] {
  return itensDo(corpo).flatMap((item) => {
    const row = new Row(item);
    const codigo = row.text('id');
    if (!codigo) return [];
    const opcao: OpcaoDTO = { codigo, descricao: row.text('desc', 'descricao') ?? `Opção ${codigo}` };
    const unidade = formatUnit(row.text('unidade'));
    if (unidade) opcao.unidade = unidade;
    return [opcao];
  });
}

/* ------------------------------------------------------------------------------- CTRs */

const endereco = (row: Row, prefix: 'GG_Endereco_' | 'CTR_'): EnderecoDTO => ({
  cep: row.text(`${prefix}CEP`) ?? '',
  rua: row.text(`${prefix}Rua`) ?? '',
  numero: row.text(`${prefix}Num`) ?? '',
  complemento: row.text(`${prefix}Compl`) ?? '',
  bairro: row.text(`${prefix}Bairro`) ?? '',
  cidade: row.text(`${prefix}Cidade`) ?? '',
});

function residuosDe(row: Row): ResiduoDTO[] {
  const fromNodes = row.nodes('Residuo').flatMap((node) => {
    const r = new Row(node);
    const classe = r.text('Id', 'Classe');
    return classe ? [{ classe, classeDescricao: null, quantidade: toNumber(r.text('Qtde', 'Volume')), unidade: null }] : [];
  });
  if (fromNodes.length > 0) return fromNodes;
  // Formato do .docx (Classe/Volume no próprio item), caso uma prefeitura devolva assim.
  const classe = row.text('Classe');
  return classe ? [{ classe, classeDescricao: null, quantidade: toNumber(row.text('Volume')), unidade: null }] : [];
}

/**
 * `grupo` é o filtro `stStatus` usado na consulta (00–06). Em consulta por número o filtro de situação é
 * ignorado pelo RCC (verificado), então o chamador passa `null` e o grupo sai do texto, se for inequívoco.
 *
 * Se o RCC devolver a mesma CTR em mais de um `<Item>` (um por resíduo), os resíduos são reunidos.
 * PRESUMIDO: com dados de teste só havia CTRs de um resíduo (docs/rcc/integracao.md, seção 9).
 */
export function mapCtrs(corpo: XmlNode, grupo: CtrStatusCode | null): CtrDTO[] {
  const byKey = new Map<string, CtrDTO>();
  for (const item of itensDo(corpo)) {
    const row = new Row(item);
    const numero = row.text('Numero_CTR', 'NumeroCTR');
    if (!numero) continue;
    const id = row.text('ID_CTR', 'IDCTR');
    const statusRcc = row.text('Status');
    row.discard('ID_Hash'); // identificador interno do RCC: não é exibido nem repassado

    const ctr: CtrDTO = {
      id,
      numero,
      status: grupo ?? statusFromDescription(statusRcc),
      statusRcc,
      tipoVeiculo: { codigo: row.text('TipoVeiculo'), descricao: row.text('TipoVeiculo_Descricao') },
      placa: row.text('PlacaVeiculo', 'Placa')?.toUpperCase() ?? null,
      classificacao: { codigo: row.text('Classificacao'), descricao: row.text('Classificacao_Descricao') },
      residuos: residuosDe(row),
      ggTipo: row.text('GGTipo'),
      gerador: {
        documento: row.text('GG_CPF'),
        nome: row.text('GG_Nome'),
        email: row.text('GG_Email'),
        endereco: endereco(row, 'GG_Endereco_'),
      },
      obra: endereco(row, 'CTR_'),
      extras: {},
    };
    ctr.extras = row.extras();

    const key = id ?? numero;
    const existing = byKey.get(key);
    if (existing) existing.residuos.push(...ctr.residuos);
    else byKey.set(key, ctr);
  }
  return [...byKey.values()];
}

/* ------------------------------------------------------------------------------- MTRs */

const mtrTipo = (processo: string | null): MtrTipo => {
  if (!processo) return 'outro';
  if (/^ctr$/i.test(processo)) return 'ctr';
  if (/clandestin|fiscaliza/i.test(processo)) return 'fiscalizacao';
  return 'outro';
};

const coordinate = (value: string | null, limit: number): number | null => {
  const n = toNumber(value);
  return n !== null && Math.abs(n) <= limit ? n : null;
};

export function mapMtrs(corpo: XmlNode): MtrDTO[] {
  return itensDo(corpo).flatMap((item) => {
    const row = new Row(item);
    const numero = row.text('NumeroMTR', 'Numero_MTR');
    if (!numero) return [];
    const processo = row.text('Processo');
    const mtr: MtrDTO = {
      tipo: mtrTipo(processo),
      processo,
      numero,
      registroEm: parseRccDateTime(row.text('Registro')),
      entregueEm: parseRccDateTime(row.text('DataEntrega')),
      identificacaoCacamba: row.text('IdentificacaoCacamba'),
      endereco: {
        rua: row.text('Endereco') ?? '',
        numero: row.text('Numero') ?? '',
        complemento: row.text('Complemento') ?? '',
        bairro: row.text('Bairro') ?? '',
        cidade: row.text('Cidade') ?? '',
        uf: row.text('UF'),
        cep: row.text('Cep') ?? '',
      },
      latitude: coordinate(row.text('Latitude'), 90),
      longitude: coordinate(row.text('Longitude'), 180),
      gerador: { documento: row.text('Gerador'), nome: row.text('NomeGerador') },
      classe: row.text('Classe'),
      quantidade: toNumber(row.text('Qtde')),
      extras: {},
    };
    // Transportador/NomeTransportador são sempre o próprio usuário; não exibimos nem repassamos.
    row.discard('Transportador', 'NomeTransportador', 'Licenca');
    mtr.extras = row.extras();
    return [mtr];
  });
}

/* ---------------------------------------------------------------------- Emissão (retorno) */

export function mapEmissao(corpo: XmlNode): { numeroCtr: string | null; idCtr: string | null } {
  const row = new Row(corpo);
  return {
    numeroCtr: row.text('numero_CTR', 'Numero_CTR', 'NumeroCTR'),
    idCtr: row.text('ID_CTR', 'IDCTR'),
  };
}
