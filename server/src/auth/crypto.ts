/**
 * Cifra da senha do RCC guardada na sessão, geração de tokens e comparações em tempo constante.
 *
 * A senha do RCC é necessária em CADA chamada SOAP (o RCC não tem token de sessão), então ela precisa ficar
 * guardada durante a sessão. Ela fica só na memória do servidor, cifrada com AES-256-GCM e ligada ao id da
 * sessão (AAD): copiar o texto cifrado para outra sessão não funciona. Nunca vai ao navegador, ao log ou ao disco.
 */
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

const VERSION = 'v1';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** Aceita 32 bytes em base64/base64url ou 64 caracteres hexadecimais, e recusa chave com cara de "fraca". */
export function parseKey(raw: string): Buffer {
  const text = raw.trim();
  let key: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(text)) {
    key = Buffer.from(text, 'hex');
  } else {
    key = Buffer.from(text, 'base64');
  }
  if (key.length !== KEY_BYTES) {
    throw new Error('a chave precisa ter exatamente 32 bytes (base64 ou 64 caracteres hexadecimais)');
  }
  // Chave de verdade (aleatória) tem dezenas de valores de byte diferentes. Zeros, repetições e frases curtas não.
  if (new Set(key).size < 12) {
    throw new Error('a chave é previsível demais (poucos valores diferentes). Gere uma aleatória: openssl rand -base64 32');
  }
  return key;
}

/**
 * Chaves separadas por finalidade, derivadas (HKDF-SHA256) da chave mestra: a cifra das senhas e o HMAC dos
 * identificadores nunca usam os mesmos bytes. Tudo vive só em memória, então trocar a derivação não deixa nada para migrar.
 */
export function deriveKey(master: Buffer, purpose: 'session-box' | 'hmac'): Buffer {
  return Buffer.from(hkdfSync('sha256', master, Buffer.alloc(0), `sitrac/${purpose}/v1`, KEY_BYTES));
}

export class SecretBox {
  private readonly key: Buffer;

  /** Recebe a chave MESTRA; a cifra usa uma subchave derivada dela. */
  constructor(master: Buffer) {
    if (master.length !== KEY_BYTES) throw new Error('chave inválida');
    this.key = deriveKey(master, 'session-box');
  }

  /** `aad` amarra o texto cifrado a um contexto (aqui, o id da sessão). */
  seal(plain: string, aad: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(aad, 'utf8'));
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [VERSION, iv.toString('base64url'), tag.toString('base64url'), data.toString('base64url')].join('.');
  }

  open(sealed: string, aad: string): string {
    const [version, iv, tag, data] = sealed.split('.');
    if (version !== VERSION || !iv || !tag || data === undefined) throw new Error('formato inválido');
    const ivBytes = Buffer.from(iv, 'base64url');
    const tagBytes = Buffer.from(tag, 'base64url');
    // Etiqueta curta enfraquece a autenticação do GCM: só aceita a de 16 bytes que nós mesmos geramos.
    if (ivBytes.length !== IV_BYTES || tagBytes.length !== TAG_BYTES) throw new Error('formato inválido');
    const decipher = createDecipheriv('aes-256-gcm', this.key, ivBytes, { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(tagBytes);
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  }
}

/** Token aleatório de 256 bits (id de sessão, token CSRF). */
export const newToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');

/** Comparação em tempo constante (não vaza, pelo tempo, quantos caracteres batem). */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) {
    timingSafeEqual(left, left); // gasta tempo parecido
    return false;
  }
  return timingSafeEqual(left, right);
}

/**
 * HMAC com uma chave do servidor (use `deriveKey(master, 'hmac')`). Usado para:
 * - `tenant`: identifica (prefeitura + usuário) sem guardar nem expor o usuário em chaves de cache e logs;
 * - chaves de limitação de tentativas.
 * Por ser HMAC (e não um hash simples), não dá para descobrir o usuário testando palpites offline.
 */
export function hmac(key: Buffer, ...parts: string[]): string {
  return createHmac('sha256', key).update(parts.join('\u0000')).digest('base64url');
}

/**
 * Identificador do transportador (prefeitura + usuário). NÃO ignora maiúsculas/minúsculas de propósito: não sabemos se o RCC
 * distingue "ACME" de "acme", e juntar duas contas diferentes no mesmo cache seria misturar dados de transportadores.
 * O custo de separar é pequeno (duas grafias da MESMA conta ganham dois caches). O limite de tentativas, ao contrário,
 * ignora maiúsculas (ver routes/sessao.ts), porque ali juntar só deixa o bloqueio mais difícil de contornar.
 */
export const tenantId = (key: Buffer, cityCode: string, username: string): string => hmac(key, 'tenant', cityCode, username.trim()).slice(0, 24);
