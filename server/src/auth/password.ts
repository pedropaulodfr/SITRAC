/**
 * Senhas do painel de administração: guardadas só como hash scrypt (nunca a senha), no formato
 * `scrypt$N$r$p$sal$hash` (sal e hash em base64url). Gerar com `npm run admin:senha`.
 */
import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

const N = 16_384;
const R = 8;
const P = 1;
const KEYLEN = 32;

const derivar = (senha: string, sal: Buffer, opts: ScryptOptions): Promise<Buffer> =>
  new Promise((resolve, reject) => scrypt(senha.normalize('NFKC'), sal, KEYLEN, opts, (e, key) => (e ? reject(e) : resolve(key))));

export async function hashSenha(senha: string): Promise<string> {
  const sal = randomBytes(16);
  const hash = await derivar(senha, sal, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${R}$${P}$${sal.toString('base64url')}$${hash.toString('base64url')}`;
}

export const formatoDeHashValido = (valor: string): boolean => /^scrypt\$\d+\$\d+\$\d+\$[\w-]+\$[\w-]+$/.test(valor);

/** Hash de uma senha impossível: usado para gastar o mesmo tempo quando o usuário não existe. */
export const HASH_FALSO = `scrypt$${N}$${R}$${P}$${'A'.repeat(22)}$${'A'.repeat(43)}`;

export async function conferirSenha(senha: string, guardado: string): Promise<boolean> {
  if (!formatoDeHashValido(guardado)) return false;
  const [, n, r, p, sal, hash] = guardado.split('$') as [string, string, string, string, string, string];
  const esperado = Buffer.from(hash, 'base64url');
  const calculado = await derivar(senha, Buffer.from(sal, 'base64url'), { N: Number(n), r: Number(r), p: Number(p), maxmem: 128 * 1024 * 1024 });
  return esperado.length === calculado.length && timingSafeEqual(esperado, calculado);
}
