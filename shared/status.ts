/**
 * Situações oficiais de uma CTR (parâmetro `stStatus` de ConsultaCTRs).
 * ATENÇÃO: não confundir com os códigos de retorno das operações SOAP (ver server/src/rcc/codes.ts).
 */
export const CTR_STATUS_CODES = ['00', '01', '02', '03', '04', '05', '06'] as const;
export type CtrStatusCode = (typeof CTR_STATUS_CODES)[number];

/**
 * Situações que tocam o sino: as três baixas no destino e a recusa.
 * Fica aqui (e não em contracts.ts) de propósito: o navegador importa este arquivo como valor, e contracts.ts traz o zod,
 * que testa `new Function` ao carregar e dispara uma violação da CSP (que proíbe eval).
 */
export const SITUACOES_DO_SINO = ['03', '04', '05', '06'] as const;
export type SituacaoDoSino = (typeof SITUACOES_DO_SINO)[number];

/** Família visual do status. A interface liga cada tom a um ícone e a uma cor; nunca só à cor. */
export type CtrStatusTone = 'pending' | 'site' | 'transit' | 'done' | 'warn' | 'unfit' | 'refused';

export interface CtrStatusInfo {
  code: CtrStatusCode;
  /** Nome oficial completo, como no RCC. */
  label: string;
  /** Nome curto para espaços apertados (chips, trilha). */
  short: string;
  /** Uma frase em linguagem simples. Só afirma o que a documentação do RCC sustenta. */
  hint: string;
  tone: CtrStatusTone;
}

export const CTR_STATUS: Readonly<Record<CtrStatusCode, CtrStatusInfo>> = {
  '00': {
    code: '00',
    label: 'Pendente de envio',
    short: 'Pendente',
    hint: 'CTR emitida, ainda não enviada à obra.',
    tone: 'pending',
  },
  '01': {
    code: '01',
    label: 'Em obra',
    short: 'Em obra',
    hint: 'A caçamba foi enviada e está na obra.',
    tone: 'site',
  },
  '02': {
    code: '02',
    label: 'Em trânsito',
    short: 'Em trânsito',
    hint: 'A caminho do destino final.',
    tone: 'transit',
  },
  '03': {
    code: '03',
    label: 'Baixada sem divergência',
    short: 'Baixada',
    hint: 'Recebida no destino sem divergência.',
    tone: 'done',
  },
  '04': {
    code: '04',
    label: 'Baixada com divergência',
    short: 'Com divergência',
    hint: 'Recebida no destino com divergência registrada.',
    tone: 'warn',
  },
  '05': {
    code: '05',
    label: 'Baixada com inservível',
    short: 'Com inservível',
    hint: 'Recebida no destino com material inservível.',
    tone: 'unfit',
  },
  '06': {
    code: '06',
    label: 'Recusada',
    short: 'Recusada',
    hint: 'O recebimento foi recusado.',
    tone: 'refused',
  },
} as const;

export const isCtrStatusCode = (value: unknown): value is CtrStatusCode =>
  typeof value === 'string' && (CTR_STATUS_CODES as readonly string[]).includes(value);

const normalize = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Textos de situação que `ConsultaCTRs` devolve em cada item (campo `Status`) e o grupo 00–06 em que
 * aparecem. OBSERVADOS na prefeitura de teste em 2026-12-12: o texto é mais detalhado que os 7 grupos
 * e pode haver outros em outras prefeituras. Desconhecido ⇒ `null` (a tela mostra só o texto do RCC).
 *
 * "Apreendida" aparece nos grupos 01 e 02 e por isso NÃO consta aqui: sozinho o texto não diz o grupo.
 */
const GROUP_BY_RCC_TEXT: ReadonlyMap<string, CtrStatusCode> = new Map<string, CtrStatusCode>([
  ['pendente', '00'],
  ['pendente de envio', '00'],
  ['pendente de retirada da obra', '01'],
  ['em obra', '01'],
  ['em transito ao destino final', '02'],
  ['em transito', '02'],
  ['nao entregue ao destino final', '02'],
  ['recebida sem divergencia', '03'],
  ['baixada sem divergencia', '03'],
  ['recebida com divergencia', '04'],
  ['baixada com divergencia', '04'],
  ['recebida com inservivel', '05'],
  ['baixada com inservivel', '05'],
  ['recusada no destino final', '06'],
  ['recusada', '06'],
]);

/**
 * Grupo (00–06) de um texto de situação do RCC, quando o texto o identifica sem ambiguidade.
 * Usado só em consulta por número, onde a CTR não vem de um filtro por situação.
 */
export function statusFromDescription(description: string | null | undefined): CtrStatusCode | null {
  if (!description) return null;
  const norm = normalize(description);
  if (/^\d{1,2}$/.test(norm)) {
    const padded = norm.padStart(2, '0');
    return isCtrStatusCode(padded) ? padded : null;
  }
  return GROUP_BY_RCC_TEXT.get(norm) ?? null;
}
