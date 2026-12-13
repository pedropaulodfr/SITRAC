/**
 * Validadores e normalizadores puros, usados pelo servidor (fonte da verdade) e pelo navegador
 * (feedback imediato). Nada aqui depende de DOM ou de Node.
 *
 * Regra: validar só o que é formato. Regras de negócio (CTR existe? placa aceita? CEP da cidade?)
 * pertencem ao RCC; o SITRAC mostra a resposta oficial.
 */

export const onlyDigits = (value: string): string => value.replace(/\D+/g, '');

const onlyAlnumUpper = (value: string): string => value.toUpperCase().replace(/[^0-9A-Z]/g, '');

/** Remove caracteres de controle que o XML 1.0 não aceita e normaliza espaços. */
export function cleanText(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim();
}

/* ------------------------------------------------------------------ CPF / CNPJ */

export function isValidCpf(raw: string): boolean {
  const d = onlyDigits(raw);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const digit = (len: number): number => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return digit(9) === Number(d[9]) && digit(10) === Number(d[10]);
}

/**
 * CNPJ numérico e CNPJ alfanumérico (padrão da Receita Federal a partir de julho/2026):
 * 12 caracteres [0-9A-Z] + 2 dígitos verificadores; valor do caractere = código ASCII − 48.
 */
export function isValidCnpj(raw: string): boolean {
  const v = onlyAlnumUpper(raw);
  if (!/^[0-9A-Z]{12}\d{2}$/.test(v) || /^(.)\1{13}$/.test(v)) return false;
  const charValue = (ch: string | undefined): number => (ch ? ch.charCodeAt(0) - 48 : 0);
  const digit = (len: 12 | 13): number => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < len; i++) sum += charValue(v[i]) * (weights[i] ?? 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return digit(12) === Number(v[12]) && digit(13) === Number(v[13]);
}

export const isValidCpfOrCnpj = (raw: string): boolean => isValidCpf(raw) || isValidCnpj(raw);

/**
 * Forma enviada ao RCC: só dígitos (CPF e CNPJ numérico) ou só letras/dígitos (CNPJ alfanumérico).
 * Observado nos dados reais (2026-12-12): todo CPF/CNPJ guardado no RCC tem só dígitos (11 ou 14).
 */
export function documentForRcc(raw: string): string {
  const digits = onlyDigits(raw);
  return digits.length === 11 ? digits : onlyAlnumUpper(raw);
}

export function formatDocument(raw: string): string {
  const v = onlyAlnumUpper(raw);
  if (v.length <= 11 && /^\d+$/.test(v)) {
    return v.replace(/^(\d{3})(\d{0,3})(\d{0,3})(\d{0,2}).*/, (_m, a: string, b: string, c: string, d: string) =>
      [a, b && `.${b}`, c && `.${c}`, d && `-${d}`].filter(Boolean).join(''),
    );
  }
  return v
    .slice(0, 14)
    .replace(/^([0-9A-Z]{2})([0-9A-Z]{0,3})([0-9A-Z]{0,3})([0-9A-Z]{0,4})(\d{0,2}).*/, (_m, a: string, b: string, c: string, d: string, e: string) =>
      [a, b && `.${b}`, c && `.${c}`, d && `/${d}`, e && `-${e}`].filter(Boolean).join(''),
    );
}

/* ------------------------------------------------------------------------ CEP */

export const isValidCep = (raw: string): boolean => /^\d{8}$/.test(onlyDigits(raw));

export function formatCep(raw: string): string {
  const d = onlyDigits(raw).slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

/**
 * Forma enviada ao RCC: `99999-999`. Os dados reais do RCC guardam as duas formas (50 de 58 CTRs em obra com
 * hífen, 8 sem), então ambas são aceitas na leitura; na escrita usamos a forma majoritária. PRESUMIDO para
 * escrita até haver uma emissão de teste autorizada (docs/rcc/integracao.md, seção 9).
 */
export const cepForRcc = (raw: string): string => formatCep(raw);

/* ---------------------------------------------------------------------- Placa */

/** Padrão antigo (`ABC-1234`) ou Mercosul (`ABC-1D23`), sempre com hífen depois das 3 letras. */
const PLATE = /^[A-Z]{3}-\d[A-Z0-9]\d{2}$/;

/**
 * `abc1234` → `ABC-1234` e `abc1d23` → `ABC-1D23`. O formato documentado é `AAA-9999`; os dados reais do
 * RCC (consultados em 2026-12-12) também guardam placas Mercosul COM hífen (`AAA-9A99`), então é essa a forma enviada.
 */
export function normalizePlate(raw: string): string {
  const v = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(v) ? `${v.slice(0, 3)}-${v.slice(3)}` : v;
}

export const isValidPlate = (raw: string): boolean => PLATE.test(normalizePlate(raw));

/* ---------------------------------------------------------------------- Datas */

/** Data de calendário válida no formato `dd/mm/aaaa` (o formato exigido pelo RCC). */
export function isValidBrDate(value: string): boolean {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!m) return false;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 2000 || y > 2100) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** Data de hoje em `dd/mm/aaaa` no fuso de Brasília (o servidor pode rodar em UTC). */
export function todayBr(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(now);
  const pick = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${pick('day')}/${pick('month')}/${pick('year')}`;
}

/** `2026-12-25` (campo `<input type="date">`) → `25/12/2026`. */
export function isoDateToBr(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/** `25/12/2026` → `2026-12-25`. */
export function brDateToIso(br: string): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(br);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

/* ------------------------------------------------------------- Outros formatos */

/** Número de CTR: letras, números e `. / -`. O formato real é definido pelo RCC. */
export const isValidCtrNumber = (value: string): boolean => /^[A-Za-z0-9./-]{1,30}$/.test(value.trim());

/** Código de prefeitura (`id` de ListaPrefeituras): até 4 dígitos, pode ter zero à esquerda. */
export const isValidCityCode = (value: string): boolean => /^\d{1,4}$/.test(value);

/**
 * E-mail "razoável": sem espaços, um único `@`, algo antes dele, e um domínio cujo ÚLTIMO ponto tem algo antes e depois.
 * Substitui `^[^\s@]+@[^\s@]+\.[^\s@]+$`, que levava tempo QUADRÁTICO em texto hostil (`a@` + 40 mil pontos + `@` travava o
 * servidor por ~2 s) e rodava mesmo depois de o limite de tamanho já ter falhado. Aqui o tamanho é conferido primeiro e o
 * resto é linear. Diferença de comportamento: um domínio terminado em ponto (`a@b.c.`) passava antes e agora é recusado.
 */
export function isValidEmail(value: string, maxLength = 120): boolean {
  if (value.length > maxLength || /\s/.test(value)) return false;
  const at = value.indexOf('@');
  if (at < 1 || at !== value.lastIndexOf('@')) return false;
  const domain = value.slice(at + 1);
  const dot = domain.lastIndexOf('.');
  return dot > 0 && dot < domain.length - 1;
}

/** Volume em m³ com até 3 casas, aceitando vírgula. Retorna `null` se inválido. */
export function parseVolume(value: string | number): number | null {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
  const n = Number(value.replace(/\s+/g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : null;
}
