import { createCipheriv, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { deriveKey, hmac, newToken, parseKey, safeEqual, SecretBox, tenantId } from '../../src/auth/crypto';

const mestra = randomBytes(32); // chave de teste, gerada na hora: nenhum segredo no repositório

describe('parseKey', () => {
  it('aceita 32 bytes em hexadecimal (64 caracteres) e em base64', () => {
    const bytes = randomBytes(32);
    expect(parseKey(bytes.toString('hex')).equals(bytes)).toBe(true);
    expect(parseKey(bytes.toString('base64')).equals(bytes)).toBe(true);
    expect(parseKey(`  ${bytes.toString('base64')}\n`).equals(bytes)).toBe(true);
  });

  it('recusa tamanho errado', () => {
    expect(() => parseKey(randomBytes(16).toString('base64'))).toThrow('32 bytes');
    expect(() => parseKey(randomBytes(33).toString('base64'))).toThrow('32 bytes');
    expect(() => parseKey('isto não é uma chave')).toThrow('32 bytes');
    expect(() => parseKey('')).toThrow('32 bytes');
  });

  it('recusa chave previsível: zeros, repetições e poucos valores diferentes', () => {
    expect(() => parseKey('00'.repeat(32))).toThrow('previsível');
    expect(() => parseKey('ab'.repeat(32))).toThrow('previsível');
    expect(() => parseKey(Buffer.alloc(32, 'a').toString('base64'))).toThrow('previsível');
    // 11 valores diferentes repetidos
    expect(() => parseKey(Buffer.from(Array.from({ length: 32 }, (_, i) => i % 11)).toString('base64'))).toThrow('previsível');
  });
});

describe('deriveKey', () => {
  it('é determinística, tem 32 bytes e cada finalidade recebe uma chave diferente da mestra', () => {
    const cifra = deriveKey(mestra, 'session-box');
    const mac = deriveKey(mestra, 'hmac');
    expect(cifra).toHaveLength(32);
    expect(deriveKey(mestra, 'session-box').equals(cifra)).toBe(true);
    expect(cifra.equals(mac)).toBe(false);
    expect(cifra.equals(mestra)).toBe(false);
    expect(mac.equals(mestra)).toBe(false);
    expect(deriveKey(randomBytes(32), 'hmac').equals(mac)).toBe(false);
  });
});

describe('SecretBox (AES-256-GCM)', () => {
  const aad = 'id-da-sessao';

  it('cifra e decifra, com acentos, e cada cifragem é diferente (IV aleatório)', () => {
    const box = new SecretBox(mestra);
    const a = box.seal('sénha-çom-áçentos', aad);
    const b = box.seal('sénha-çom-áçentos', aad);
    expect(a).not.toBe(b);
    expect(a).not.toContain('sénha');
    expect(box.open(a, aad)).toBe('sénha-çom-áçentos');
  });

  it('o contexto (AAD) amarra o texto cifrado: com outro id de sessão não abre', () => {
    const box = new SecretBox(mestra);
    expect(() => box.open(box.seal('segredo', aad), 'outra-sessao')).toThrow();
  });

  it('texto alterado, etiqueta alterada e outra chave não abrem', () => {
    const box = new SecretBox(mestra);
    const [versao, iv, tag, dados] = box.seal('segredo', aad).split('.') as [string, string, string, string];
    const troca = (texto: string): string => (texto.startsWith('A') ? `B${texto.slice(1)}` : `A${texto.slice(1)}`);
    expect(() => box.open([versao, iv, tag, troca(dados)].join('.'), aad)).toThrow();
    expect(() => box.open([versao, iv, troca(tag), dados].join('.'), aad)).toThrow();
    expect(() => new SecretBox(randomBytes(32)).open([versao, iv, tag, dados].join('.'), aad)).toThrow();
  });

  it('recusa etiqueta curta, IV de outro tamanho e versão desconhecida (nada de autenticação enfraquecida)', () => {
    const box = new SecretBox(mestra);
    const [versao, iv, tag, dados] = box.seal('segredo', aad).split('.') as [string, string, string, string];
    const tagCurta = Buffer.from(tag, 'base64url').subarray(0, 8).toString('base64url');
    expect(() => box.open([versao, iv, tagCurta, dados].join('.'), aad)).toThrow('formato inválido');
    expect(() => box.open([versao, Buffer.alloc(16).toString('base64url'), tag, dados].join('.'), aad)).toThrow('formato inválido');
    expect(() => box.open(['v0', iv, tag, dados].join('.'), aad)).toThrow('formato inválido');
    expect(() => box.open('lixo', aad)).toThrow('formato inválido');
  });

  it('usa uma subchave: um texto cifrado direto com a chave mestra não abre', () => {
    const iv = randomBytes(12);
    const cifra = createCipheriv('aes-256-gcm', mestra, iv, { authTagLength: 16 });
    cifra.setAAD(Buffer.from(aad));
    const dados = Buffer.concat([cifra.update('segredo', 'utf8'), cifra.final()]);
    const selado = ['v1', iv.toString('base64url'), cifra.getAuthTag().toString('base64url'), dados.toString('base64url')].join('.');
    expect(() => new SecretBox(mestra).open(selado, aad)).toThrow();
  });

  it('recusa chave de tamanho errado', () => {
    expect(() => new SecretBox(randomBytes(16))).toThrow('chave inválida');
  });
});

describe('hmac e tenantId', () => {
  const chave = deriveKey(mestra, 'hmac');

  it('hmac é determinístico, depende da chave e não confunde onde uma parte termina', () => {
    expect(hmac(chave, 'ip', '1.2.3.4')).toBe(hmac(chave, 'ip', '1.2.3.4'));
    expect(hmac(chave, 'ip', '1.2.3.4')).not.toBe(hmac(deriveKey(randomBytes(32), 'hmac'), 'ip', '1.2.3.4'));
    expect(hmac(chave, 'a', 'bc')).not.toBe(hmac(chave, 'ab', 'c'));
  });

  it('tenantId: 24 caracteres, sem o usuário dentro, separa prefeituras e respeita maiúsculas/minúsculas', () => {
    const id = tenantId(chave, '01', 'ACME-Transportes');
    expect(id).toHaveLength(24);
    expect(id.toLowerCase()).not.toContain('acme');
    expect(tenantId(chave, '01', 'ACME-Transportes')).toBe(id);
    expect(tenantId(chave, '01', '  ACME-Transportes  ')).toBe(id); // espaços nas pontas não contam
    expect(tenantId(chave, '02', 'ACME-Transportes')).not.toBe(id);
    // Não sabemos se o RCC distingue "ACME" de "acme": na dúvida são transportadores diferentes (nunca se mistura cache).
    expect(tenantId(chave, '01', 'acme-transportes')).not.toBe(id);
  });
});

describe('safeEqual e newToken', () => {
  it('compara texto igual, diferente e de tamanhos diferentes', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(safeEqual('', '')).toBe(true);
  });

  it('newToken tem 256 bits em base64url e nunca repete', () => {
    const a = newToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newToken()).not.toBe(a);
  });
});
