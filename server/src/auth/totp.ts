/**
 * Segundo fator do painel de administração: código de 6 dígitos de app autenticador (TOTP, RFC 6238: HMAC-SHA1, 30 s).
 * Sem dependências: só `node:crypto`. O segredo fica em base32 (o formato que Google Authenticator, Authy, 1Password etc. aceitam).
 */
import { createHmac, randomBytes } from 'node:crypto';

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const PASSO_S = 30;
const DIGITOS = 6;

export function gerarSegredoTotp(): string {
  return base32(randomBytes(20));
}

export function formatoDeSegredoValido(segredo: string): boolean {
  return /^[A-Z2-7]{16,64}$/.test(segredo);
}

function base32(bytes: Buffer): string {
  let bits = 0;
  let valor = 0;
  let saida = '';
  for (const b of bytes) {
    valor = (valor << 8) | b;
    bits += 8;
    while (bits >= 5) {
      saida += ALFABETO[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) saida += ALFABETO[(valor << (5 - bits)) & 31];
  return saida;
}

function desbase32(texto: string): Buffer {
  let bits = 0;
  let valor = 0;
  const bytes: number[] = [];
  for (const c of texto) {
    const i = ALFABETO.indexOf(c);
    if (i < 0) continue;
    valor = (valor << 5) | i;
    bits += 5;
    if (bits >= 8) {
      bytes.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** Código do passo `contador` (tempo em segundos / 30). */
export function codigoDoPasso(segredo: string, contador: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(contador));
  const h = createHmac('sha1', desbase32(segredo)).update(msg).digest();
  const o = h[h.length - 1]! & 15;
  const n = ((h[o]! & 0x7f) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!;
  return String(n % 10 ** DIGITOS).padStart(DIGITOS, '0');
}

/**
 * Confere o código aceitando o passo anterior e o seguinte (relógios um pouco fora de hora).
 * Devolve o passo que bateu (para impedir reuso do mesmo código) ou `undefined`.
 */
export function conferirTotp(segredo: string, codigo: string, agoraMs: number): number | undefined {
  const limpo = codigo.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(limpo)) return undefined;
  const atual = Math.floor(agoraMs / 1000 / PASSO_S);
  let achado: number | undefined;
  // percorre os três passos sempre, sem parar no primeiro acerto
  for (const passo of [atual - 1, atual, atual + 1]) {
    if (iguais(codigoDoPasso(segredo, passo), limpo)) achado = passo;
  }
  return achado;
}

function iguais(a: string, b: string): boolean {
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export function uriOtpauth(usuario: string, segredo: string, emissor = 'SITRAC'): string {
  return `otpauth://totp/${encodeURIComponent(emissor)}:${encodeURIComponent(usuario)}?secret=${segredo}&issuer=${encodeURIComponent(emissor)}&algorithm=SHA1&digits=${DIGITOS}&period=${PASSO_S}`;
}
