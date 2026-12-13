/** Formatação de datas, volumes e textos para a tela. Todas as datas do RCC são horário de Brasília. */

const TZ = 'America/Sao_Paulo';

/** Instante (ISO com fuso) → "12/12/2026 14:32". */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: TZ }).format(d);
}

/** Instante (ISO com fuso) → "14:32". */
export function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(d);
}

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/;

/** "2026-12-01T11:00:00" (horário de Brasília, sem fuso) → "01/12/2026 11:00". */
export function formatLocal(local: string | null): string {
  const m = local ? LOCAL.exec(local) : null;
  if (!m) return '—';
  const [, y, mo, d, h, mi] = m;
  return h ? `${d}/${mo}/${y} ${h}:${mi}` : `${d}/${mo}/${y}`;
}

/** Quantos dias inteiros se passaram desde uma data de Brasília ("AAAA-MM-DDTHH:mm:ss") até agora. */
export function daysSince(local: string | null, now: Date = new Date()): number | null {
  const m = local ? LOCAL.exec(local) : null;
  if (!m) return null;
  const start = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(now); // AAAA-MM-DD
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number];
  const diff = Math.round((Date.UTC(ty, tm - 1, td) - start) / 86_400_000);
  return diff < 0 ? 0 : diff;
}

export function describeDays(days: number | null): string {
  if (days === null) return 'sem data';
  if (days === 0) return 'hoje';
  return days === 1 ? '1 dia' : `${days} dias`;
}

/** O RCC escreve "M3"; na tela, "m³". */
export const prettyUnit = (unit: string | null | undefined): string => (unit && /^m[3³]$/i.test(unit.trim()) ? 'm³' : (unit ?? '').trim());

export function formatVolume(value: number | null, unit: string | null): string {
  if (value === null) return '—';
  const n = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(value);
  const u = prettyUnit(unit);
  return u ? `${n} ${u}` : n;
}

export const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

/** "AB-12345678" fica como veio; texto vazio vira travessão. */
export const orDash = (value: string | null | undefined): string => (value && value.trim() ? value : '—');

/** Endereço em uma linha, sem pedaços vazios. */
export function oneLineAddress(a: { rua: string; numero: string; complemento: string; bairro: string; cidade: string; cep: string }): string {
  const rua = [a.rua, a.numero].filter((p) => p && p.trim()).join(', ');
  const resto = [a.complemento, a.bairro, a.cidade].filter((p) => p && p.trim()).join(' · ');
  return [rua, resto, a.cep].filter(Boolean).join(' — ') || '—';
}

/** Placa enquanto a pessoa digita: `abc1d2` → `ABC-1D2`. Aceita o padrão antigo e o Mercosul. */
export function formatPlateInput(raw: string): string {
  const v = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7);
  return v.length > 3 ? `${v.slice(0, 3)}-${v.slice(3)}` : v;
}

/** Número de CTR enquanto a pessoa digita: maiúsculas, sem espaços nem símbolos que o RCC não usa. */
export const formatCtrInput = (raw: string): string => raw.toUpperCase().replace(/[^A-Z0-9./-]/g, '').slice(0, 30);

/**
 * "Recebida Com Divergência" → "Recebida com divergência". O RCC escreve algumas situações em Title Case;
 * na tela fica frase normal. Siglas (CTR, PGRCC) são mantidas.
 */
export function sentenceCase(text: string): string {
  const words = text.trim().split(/\s+/);
  const out = words.map((w) => (w.length > 1 && w === w.toUpperCase() && /[A-ZÀ-Ý]/.test(w) ? w : w.toLowerCase()));
  const joined = out.join(' ');
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}
