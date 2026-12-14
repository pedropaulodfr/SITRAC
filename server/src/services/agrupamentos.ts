/**
 * Obras e geradores a partir das CTRs que o RCC devolveu.
 *
 * O RCC não tem cadastro de obras nem de geradores, então um grupo é só "as CTRs que têm o mesmo endereço de obra"
 * ou "as CTRs que têm o mesmo CPF/CNPJ de gerador". Nada aqui é inventado: toda conta sai dos campos da CTR.
 *
 * Como duas CTRs caem no mesmo grupo:
 *  - obra: mesma rua, número, bairro e cidade (sem acento, caixa ou pontuação). O complemento e o CEP não entram: "apto 2"
 *    e um CEP digitado com erro não devem separar a mesma obra. "Rua X, 10" e "R. X, 10" são grupos diferentes de propósito:
 *    juntar nomes parecidos seria adivinhar.
 *  - gerador: mesmo CPF/CNPJ. Sem documento, o nome; sem nome, um grupo "sem identificação".
 */
import { createHash } from 'node:crypto';
import type { CtrDTO, EnderecoDTO, GrupoDetalheResposta, GrupoListaResposta, GrupoRelacionadoDTO, GrupoResumoDTO, TipoAgrupamento, VolumeDTO } from '@shared/contracts';
import { CTR_STATUS_CODES, type CtrStatusCode } from '@shared/status';
import { formatDocument, onlyDigits } from '@shared/validators';
import { normalizar } from './ctr-query';

const curto = (texto: string): string => createHash('sha256').update(texto).digest('hex').slice(0, 16);
const norm = (t: string | null | undefined): string => normalizar(t ?? '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

export function chaveObra(ctr: CtrDTO): string {
  const o = ctr.obra;
  return `o${curto([o.rua, o.numero, o.bairro, o.cidade].map(norm).join('|'))}`;
}

export function chaveGerador(ctr: CtrDTO): string {
  const doc = onlyDigits(ctr.gerador.documento ?? '');
  if (doc) return `d${doc}`;
  const nome = norm(ctr.gerador.nome);
  return nome ? `n${curto(nome)}` : 'sem-identificacao';
}

const chaveDe = (tipo: TipoAgrupamento, ctr: CtrDTO): string => (tipo === 'obras' ? chaveObra(ctr) : chaveGerador(ctr));

const vazio = (t: string | null | undefined): boolean => !t || !t.trim();

function tituloESubtitulo(tipo: TipoAgrupamento, ctr: CtrDTO): { titulo: string; subtitulo: string } {
  if (tipo === 'obras') {
    const o = ctr.obra;
    const rua = [o.rua, o.numero].filter((p) => !vazio(p)).join(', ');
    const local = [o.bairro, o.cidade].filter((p) => !vazio(p)).join(' · ');
    return { titulo: rua || 'Endereço não informado', subtitulo: local };
  }
  const doc = onlyDigits(ctr.gerador.documento ?? '');
  return { titulo: ctr.gerador.nome?.trim() || 'Gerador sem nome', subtitulo: doc ? formatDocument(doc) : 'Sem CPF ou CNPJ' };
}

function somarVolumes(ctrs: CtrDTO[]): VolumeDTO[] {
  const porUnidade = new Map<string, VolumeDTO>();
  for (const ctr of ctrs) {
    for (const r of ctr.residuos) {
      if (r.quantidade === null) continue;
      const chave = r.unidade ?? '';
      const atual = porUnidade.get(chave) ?? { unidade: r.unidade ?? null, quantidade: 0 };
      atual.quantidade += r.quantidade;
      porUnidade.set(chave, atual);
    }
  }
  return [...porUnidade.values()].map((v) => ({ ...v, quantidade: Math.round(v.quantidade * 1000) / 1000 }));
}

function contarSituacoes(ctrs: CtrDTO[]): Partial<Record<CtrStatusCode, number>> {
  const out: Partial<Record<CtrStatusCode, number>> = {};
  for (const ctr of ctrs) {
    if (ctr.status && (CTR_STATUS_CODES as readonly string[]).includes(ctr.status)) out[ctr.status] = (out[ctr.status] ?? 0) + 1;
  }
  return out;
}

/** CTR mais recente primeiro (a numeração do RCC é sequencial): é dela que vêm o nome e o endereço mostrados. */
const maisRecentePrimeiro = (a: CtrDTO, b: CtrDTO): number => b.numero.localeCompare(a.numero, 'pt-BR', { numeric: true });

function resumo(tipo: TipoAgrupamento, chave: string, ctrs: CtrDTO[]): GrupoResumoDTO {
  const ordenadas = [...ctrs].sort(maisRecentePrimeiro);
  const referencia = ordenadas.find((c) => (tipo === 'geradores' ? !vazio(c.gerador.nome) : !vazio(c.obra.rua))) ?? ordenadas[0]!;
  const { titulo, subtitulo } = tituloESubtitulo(tipo, referencia);
  return { chave, titulo, subtitulo, total: ctrs.length, porSituacao: contarSituacoes(ctrs), volumes: somarVolumes(ctrs) };
}

function agrupar(tipo: TipoAgrupamento, ctrs: CtrDTO[]): Map<string, CtrDTO[]> {
  const grupos = new Map<string, CtrDTO[]>();
  for (const ctr of ctrs) {
    const chave = chaveDe(tipo, ctr);
    const lista = grupos.get(chave);
    if (lista) lista.push(ctr);
    else grupos.set(chave, [ctr]);
  }
  return grupos;
}

/** Todas as palavras digitadas precisam aparecer no título, no subtítulo ou (gerador) no documento só com números. */
function combina(grupo: GrupoResumoDTO, busca: string | null): boolean {
  const termo = busca ? norm(busca) : '';
  if (!termo) return true;
  const texto = norm(`${grupo.titulo} ${grupo.subtitulo}`);
  const digitos = onlyDigits(grupo.subtitulo);
  return termo.split(' ').every((p) => texto.includes(p) || (/^\d{3,}$/.test(p) && digitos.includes(p)));
}

/** Cada obra (endereço) com o resumo de CTRs e o endereço de referência. Usado pelo mapa. */
export function obrasComEndereco(ctrs: CtrDTO[]): Array<{ grupo: GrupoResumoDTO; endereco: EnderecoDTO }> {
  return [...agrupar('obras', ctrs).entries()].map(([chave, lista]) => {
    const grupo = resumo('obras', chave, lista);
    const ordenadas = [...lista].sort(maisRecentePrimeiro);
    const referencia = ordenadas.find((c) => !vazio(c.obra.rua)) ?? ordenadas[0]!;
    return { grupo, endereco: referencia.obra };
  });
}

export function listarGrupos(tipo: TipoAgrupamento, ctrs: CtrDTO[], busca: string | null, obtidoEm: string): GrupoListaResposta {
  const todos = [...agrupar(tipo, ctrs).entries()].map(([chave, lista]) => resumo(tipo, chave, lista));
  // Mais CTRs primeiro; empate, por nome.
  todos.sort((a, b) => b.total - a.total || a.titulo.localeCompare(b.titulo, 'pt-BR'));
  return {
    tipo,
    itens: todos.filter((g) => combina(g, busca)),
    totais: { grupos: todos.length, ctrs: ctrs.length, porSituacao: contarSituacoes(ctrs), volumes: somarVolumes(ctrs) },
    obtidoEm,
  };
}

function relacionados(tipo: TipoAgrupamento, ctrs: CtrDTO[]): GrupoRelacionadoDTO[] {
  const outro: TipoAgrupamento = tipo === 'obras' ? 'geradores' : 'obras';
  return [...agrupar(outro, ctrs).entries()]
    .map(([chave, lista]) => {
      const r = resumo(outro, chave, lista);
      return { chave, titulo: r.titulo, subtitulo: r.subtitulo, total: lista.length };
    })
    .sort((a, b) => b.total - a.total || a.titulo.localeCompare(b.titulo, 'pt-BR'));
}

/** `null` = o grupo não existe (ou ficou sem CTRs desde a última vez que a lista foi aberta). */
export function detalharGrupo(tipo: TipoAgrupamento, chave: string, todas: CtrDTO[], obtidoEm: string): GrupoDetalheResposta | null {
  const ctrs = todas.filter((c) => chaveDe(tipo, c) === chave).sort(maisRecentePrimeiro);
  if (ctrs.length === 0) return null;
  const grupo = resumo(tipo, chave, ctrs);
  const referencia = ctrs.find((c) => (tipo === 'geradores' ? !vazio(c.gerador.endereco.rua) : !vazio(c.obra.rua))) ?? ctrs[0]!;

  const porClasse = new Map<string, { classe: string; classeDescricao: string | null; unidade: string | null; quantidade: number }>();
  const porEquipamento = new Map<string, number>();
  for (const ctr of ctrs) {
    for (const r of ctr.residuos) {
      if (r.quantidade === null) continue;
      const atual = porClasse.get(r.classe) ?? { classe: r.classe, classeDescricao: r.classeDescricao, unidade: r.unidade, quantidade: 0 };
      atual.quantidade = Math.round((atual.quantidade + r.quantidade) * 1000) / 1000;
      porClasse.set(r.classe, atual);
    }
    const eq = ctr.tipoVeiculo.descricao?.trim() || 'Não informado';
    porEquipamento.set(eq, (porEquipamento.get(eq) ?? 0) + 1);
  }

  const endereco: EnderecoDTO = tipo === 'obras' ? referencia.obra : referencia.gerador.endereco;
  const comDados = ctrs.find((c) => c.gerador.email) ?? referencia;
  return {
    tipo,
    grupo,
    endereco,
    gerador: tipo === 'geradores' ? { nome: referencia.gerador.nome, documento: referencia.gerador.documento, email: comDados.gerador.email } : null,
    residuos: [...porClasse.values()].sort((a, b) => b.quantidade - a.quantidade),
    equipamentos: [...porEquipamento.entries()].map(([descricao, total]) => ({ descricao, total })).sort((a, b) => b.total - a.total || a.descricao.localeCompare(b.descricao, 'pt-BR')),
    relacionados: relacionados(tipo, ctrs),
    ctrs,
    obtidoEm,
  };
}
