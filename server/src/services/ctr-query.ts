/**
 * Funções puras sobre as listas que o RCC devolveu: busca de texto, ordem, página e resumo.
 *
 * O RCC não tem busca, ordem nem paginação (ConsultaCTRs só filtra por situação e por número).
 * Tudo isto é feito aqui, sobre a cópia recente (até ~30 s) da lista, e nunca inventa campo.
 */
import type { CtrDTO, OpcaoDTO, ResumoSituacaoResposta } from '@shared/contracts';
import type { CtrStatusCode } from '@shared/status';
import { onlyDigits } from '@shared/validators';

export const normalizar = (texto: string): string =>
  texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Texto pesquisável de uma CTR: número, placa, situação, gerador, documento e endereços. */
function palheiro(ctr: CtrDTO): string {
  return normalizar(
    [
      ctr.numero,
      ctr.statusRcc,
      ctr.placa,
      ctr.tipoVeiculo.descricao,
      ctr.gerador.nome,
      ctr.gerador.documento,
      ctr.obra.rua,
      ctr.obra.bairro,
      ctr.obra.cidade,
      ctr.obra.cep,
      ...ctr.residuos.map((r) => r.classeDescricao ?? `classe ${r.classe}`),
    ]
      .filter(Boolean)
      .join(' '),
  );
}

/** Todas as palavras digitadas precisam aparecer (em qualquer ordem). Números pegam CPF/CNPJ e CEP sem pontuação. */
export function filtrarCtrs(itens: CtrDTO[], busca: string | null): CtrDTO[] {
  const termo = busca ? normalizar(busca) : '';
  if (!termo) return itens;
  const palavras = termo.split(' ');
  return itens.filter((ctr) => {
    const texto = palheiro(ctr);
    const digitos = onlyDigits(texto);
    return palavras.every((p) => texto.includes(p) || (/^\d{3,}$/.test(p) && digitos.includes(p)));
  });
}

/** Número da CTR em ordem decrescente (a numeração do RCC é sequencial por prefeitura). */
export function ordenarCtrs(itens: CtrDTO[]): CtrDTO[] {
  return [...itens].sort((a, b) => b.numero.localeCompare(a.numero, 'pt-BR', { numeric: true }));
}

export function paginar<T>(itens: T[], pagina: number, porPagina: number): { itens: T[]; pagina: number; paginas: number; total: number } {
  const total = itens.length;
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  const atual = Math.min(Math.max(1, pagina), paginas);
  return { itens: itens.slice((atual - 1) * porPagina, atual * porPagina), pagina: atual, paginas, total };
}

/** Acrescenta nome e unidade da classe de resíduo (o RCC devolve só o id e a quantidade). */
export function enriquecerCtr(ctr: CtrDTO, classes: OpcaoDTO[] | undefined): CtrDTO {
  if (!classes || classes.length === 0) return ctr;
  const porId = new Map(classes.map((c) => [c.codigo, c]));
  return {
    ...ctr,
    residuos: ctr.residuos.map((r) => {
      const classe = porId.get(r.classe);
      return classe ? { ...r, classeDescricao: classe.descricao, unidade: r.unidade ?? classe.unidade ?? null } : r;
    }),
  };
}

export function resumir(situacao: CtrStatusCode, itens: CtrDTO[], classes: OpcaoDTO[] | undefined, obtidoEm: string): ResumoSituacaoResposta {
  const porTexto = new Map<string, number>();
  const porClasse = new Map<string, { descricao: string | null; unidade: string | null; quantidade: number }>();
  const nomes = new Map((classes ?? []).map((c) => [c.codigo, c]));

  for (const ctr of itens) {
    const texto = ctr.statusRcc ?? 'Sem texto de situação';
    porTexto.set(texto, (porTexto.get(texto) ?? 0) + 1);
    for (const r of ctr.residuos) {
      if (r.quantidade === null) continue;
      const classe = nomes.get(r.classe);
      const atual = porClasse.get(r.classe) ?? { descricao: classe?.descricao ?? null, unidade: r.unidade ?? classe?.unidade ?? null, quantidade: 0 };
      atual.quantidade += r.quantidade;
      porClasse.set(r.classe, atual);
    }
  }

  return {
    situacao,
    quantidade: itens.length,
    porTextoRcc: [...porTexto].map(([texto, quantidade]) => ({ texto, quantidade })).sort((a, b) => b.quantidade - a.quantidade),
    porClasse: [...porClasse]
      .map(([classe, v]) => ({ classe, descricao: v.descricao, unidade: v.unidade, quantidade: Math.round(v.quantidade * 100) / 100 }))
      .sort((a, b) => b.quantidade - a.quantidade),
    obtidoEm,
  };
}
