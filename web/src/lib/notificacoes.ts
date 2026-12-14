/**
 * Memória do sino de CTRs baixadas, guardada SÓ neste navegador (localStorage). Nada disso vai para o servidor.
 *
 * Para saber o que é novo, o navegador precisa lembrar quais CTRs já foram vistas. Ele NÃO guarda o número da CTR:
 * guarda uma impressão embaralhada (SHA-256 com um sal aleatório que só existe aqui, cortada em 10 caracteres).
 * O número que aparece no sino vem sempre da resposta do RCC no momento e nunca é gravado.
 *
 * Limite honesto: o número da CTR é sequencial, então quem tivesse acesso a este navegador e muito esforço poderia refazer
 * as impressões testando números. Por isso é "sem número legível", não "anônimo".
 *
 * Cuidados:
 * - vale para uma prefeitura e um usuário por vez (outra pessoa no mesmo computador começa do zero); o usuário também não
 *   fica legível: guarda-se só a impressão dele, que serve para conferir de quem é a memória;
 * - na primeira vez tudo o que já está baixado vira "visto": nada de enxurrada de avisos;
 * - impressões de CTRs que saíram da lista do RCC são descartadas, então o espaço usado não cresce sem fim;
 * - some sozinho depois de 90 dias sem uso.
 */
import { SITUACOES_DO_SINO, type SituacaoDoSino } from '@shared/status';

const CHAVE = 'sitrac.notificacoes.v1';
const VALIDADE_MS = 90 * 24 * 3_600_000;
const TAMANHO = 10;

export interface BaixaDaLista {
  numero: string;
  status: SituacaoDoSino;
}

export interface Memoria {
  /** Impressão de "prefeitura|usuário" (nunca o texto), só para saber de quem é esta memória. */
  escopoMarca: string;
  /** Sal aleatório deste navegador: impressões de um navegador não servem em outro. */
  sal: string;
  atualizadoEm: number;
  /** Quantas CTRs havia em cada situação na última lista completa (só números, nenhum número de CTR). */
  contagens: Record<SituacaoDoSino, number>;
  vistas: string[];
}

type Armazem = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export async function novaMemoria(escopo: string, agora = Date.now()): Promise<Memoria> {
  const sal = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { escopoMarca: await impressao(sal, 'escopo', escopo), sal, atualizadoEm: agora, contagens: { '03': 0, '04': 0, '05': 0, '06': 0 }, vistas: [] };
}

export async function impressao(sal: string, escopo: string, numero: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${sal}|${escopo}|${numero.trim().toLowerCase()}`);
  const resumo = await crypto.subtle.digest('SHA-256', bytes);
  return hex(new Uint8Array(resumo)).slice(0, TAMANHO);
}

const armazemPadrao = (): Armazem | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

export async function lerMemoria(escopo: string | null, agora = Date.now(), armazem: Armazem | null = armazemPadrao()): Promise<Memoria | null> {
  if (!escopo || !armazem) return null;
  try {
    const bruto = armazem.getItem(CHAVE);
    if (!bruto) return null;
    const m = JSON.parse(bruto) as Partial<Memoria>;
    if (typeof m.sal !== 'string' || typeof m.escopoMarca !== 'string' || typeof m.atualizadoEm !== 'number' || agora - m.atualizadoEm > VALIDADE_MS) return null;
    if (m.escopoMarca !== (await impressao(m.sal, 'escopo', escopo))) return null;
    if (!Array.isArray(m.vistas) || !m.vistas.every((v) => typeof v === 'string') || typeof m.contagens !== 'object' || m.contagens === null) return null;
    const contagens = { '03': 0, '04': 0, '05': 0, '06': 0 } as Record<SituacaoDoSino, number>;
    for (const s of SITUACOES_DO_SINO) {
      const n = (m.contagens as Record<string, unknown>)[s];
      contagens[s] = typeof n === 'number' && Number.isFinite(n) ? n : 0;
    }
    return { escopoMarca: m.escopoMarca, sal: m.sal, atualizadoEm: m.atualizadoEm, contagens, vistas: m.vistas };
  } catch {
    return null;
  }
}

export function gravarMemoria(m: Memoria, armazem: Armazem | null = armazemPadrao()): void {
  if (!armazem) return;
  try {
    armazem.setItem(CHAVE, JSON.stringify(m));
  } catch {
    /* armazenamento cheio ou bloqueado: o sino segue funcionando, só não lembra entre visitas */
  }
}

export function esquecerMemoria(armazem: Armazem | null = armazemPadrao()): void {
  try {
    armazem?.removeItem(CHAVE);
  } catch {
    /* ignora */
  }
}

/** A contagem de alguma situação mudou desde a última lista completa? Sem memória, sempre "sim". */
export function contagensMudaram(memoria: Memoria | null, atuais: Record<SituacaoDoSino, number>): boolean {
  if (!memoria) return true;
  return SITUACOES_DO_SINO.some((s) => memoria.contagens[s] !== atuais[s]);
}

export function contagensDaLista(itens: BaixaDaLista[]): Record<SituacaoDoSino, number> {
  const out = { '03': 0, '04': 0, '05': 0, '06': 0 } as Record<SituacaoDoSino, number>;
  for (const i of itens) out[i.status] += 1;
  return out;
}

/**
 * Compara a lista que o RCC devolveu agora com o que já foi visto.
 * Sem memória (primeira vez), tudo vira visto e não há avisos.
 */
export async function avaliar(memoria: Memoria | null, escopo: string, itens: BaixaDaLista[], agora = Date.now()): Promise<{ memoria: Memoria; novas: BaixaDaLista[] }> {
  const base = memoria ?? (await novaMemoria(escopo, agora));
  const marcas = await Promise.all(itens.map((i) => impressao(base.sal, base.escopoMarca, i.numero)));
  const atuais = new Set(marcas);
  const jaVistas = new Set(base.vistas);
  const novas: BaixaDaLista[] = [];
  const vistas: string[] = [];
  itens.forEach((item, i) => {
    const marca = marcas[i]!;
    if (!memoria || jaVistas.has(marca)) vistas.push(marca);
    else novas.push(item);
  });
  // Só ficam as impressões de CTRs que ainda estão na lista (as que saíram não precisam mais ser lembradas).
  const poda = [...new Set(vistas.filter((v) => atuais.has(v)))];
  return { memoria: { ...base, atualizadoEm: agora, contagens: contagensDaLista(itens), vistas: poda }, novas };
}

/** Marca como vistas as CTRs indicadas. Devolve a memória nova (a original não muda). */
export async function marcarComoVistas(memoria: Memoria, itens: BaixaDaLista[], agora = Date.now()): Promise<Memoria> {
  const marcas = await Promise.all(itens.map((i) => impressao(memoria.sal, memoria.escopoMarca, i.numero)));
  return { ...memoria, atualizadoEm: agora, vistas: [...new Set([...memoria.vistas, ...marcas])] };
}
