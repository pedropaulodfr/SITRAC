import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ConfigError, isLoopbackHost, loadConfig, parseTrustProxy } from '../../src/config/env';

const chaveBoa = (): string => randomBytes(32).toString('base64');

/** Configuração mínima válida de produção (a chave é gerada na hora). */
const producao = (extra: Record<string, string> = {}): Record<string, string> => ({
  NODE_ENV: 'production',
  PUBLIC_ORIGIN: 'https://sitrac.example.com',
  SESSION_ENCRYPTION_KEY: chaveBoa(),
  ...extra,
});

/** Todos os problemas que o `loadConfig` listou (ou falha o teste se ele aceitou a configuração). */
function problemas(env: Record<string, string>): string {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return error.problemas.join('\n');
    throw error;
  }
  throw new Error('a configuração deveria ter sido recusada');
}

describe('parseTrustProxy', () => {
  it.each([undefined, '', '   ', '0', 'false', 'FALSE', 'no', 'não', 'off'])('"%s" = não há proxy', (texto) => {
    expect(parseTrustProxy(texto)).toEqual({ valor: false });
  });

  it('um número é a quantidade de proxies na frente do servidor (1 a 10)', () => {
    expect(parseTrustProxy('1')).toEqual({ valor: 1 });
    expect(parseTrustProxy(' 2 ')).toEqual({ valor: 2 });
    expect(parseTrustProxy('10')).toEqual({ valor: 10 });
    expect(parseTrustProxy('11')).toHaveProperty('erro');
    expect(parseTrustProxy('100')).toHaveProperty('erro');
  });

  it.each(['true', 'TRUE', 'sim', 'yes', 'on'])('"%s" é recusado: confiar em qualquer X-Forwarded-For anularia o limite de tentativas', (texto) => {
    const r = parseTrustProxy(texto);
    expect(r).toHaveProperty('erro');
    expect((r as { erro: string }).erro).toContain('X-Forwarded-For');
  });

  it('lista de endereços, faixas e atalhos, sem espaços sobrando', () => {
    expect(parseTrustProxy('10.0.0.0/8')).toEqual({ valor: ['10.0.0.0/8'] });
    expect(parseTrustProxy('loopback, 192.168.1.10 , fd00::/8')).toEqual({ valor: ['loopback', '192.168.1.10', 'fd00::/8'] });
    expect(parseTrustProxy('uniquelocal')).toEqual({ valor: ['uniquelocal'] });
  });

  it.each(['0.0.0.0/0', '::/0', '10.0.0.0/33', 'fd00::/129', '10.0.0.0/8/9', '10.0.0.0/abc', '999.1.1.1', 'banana', 'loopback,banana'])(
    '"%s" é recusado',
    (texto) => {
      expect(parseTrustProxy(texto)).toHaveProperty('erro');
    },
  );
});

describe('isLoopbackHost', () => {
  it('reconhece só a própria máquina', () => {
    for (const h of ['127.0.0.1', '127.0.0.5', 'localhost', 'LOCALHOST', '::1', '[::1]']) expect(isLoopbackHost(h)).toBe(true);
    for (const h of ['0.0.0.0', '::', '192.168.0.10', '10.0.0.1', 'sitrac.example.com', '127.0.0']) expect(isLoopbackHost(h)).toBe(false);
  });
});

describe('loadConfig: desenvolvimento e teste', () => {
  it('padrões seguros: escuta só na própria máquina, não confia em proxy, cookie sem __Host- (não há HTTPS)', () => {
    const c = loadConfig({ NODE_ENV: 'test' });
    expect(c).toMatchObject({ host: '127.0.0.1', trustProxy: false, cookieName: 'sitrac.sid', cookieSecure: false, isProduction: false });
    expect(c.sessionKeyEphemeral).toBe(true); // chave temporária só fora de produção
    expect(c.ambiente.tipo).toBe('oficial');
  });

  it('TRUST_PROXY: número vira quantidade de proxies; "true" é recusado com explicação', () => {
    expect(loadConfig({ NODE_ENV: 'test', TRUST_PROXY: '1' }).trustProxy).toBe(1);
    expect(loadConfig({ NODE_ENV: 'test', TRUST_PROXY: '10.0.0.0/8,loopback' }).trustProxy).toEqual(['10.0.0.0/8', 'loopback']);
    expect(problemas({ NODE_ENV: 'test', TRUST_PROXY: 'true' })).toContain('X-Forwarded-For');
  });

  it('HOST aberto para a rede fora de produção exige autorização explícita', () => {
    expect(problemas({ NODE_ENV: 'test', HOST: '0.0.0.0' })).toContain('ALLOW_NON_LOOPBACK_HOST');
    expect(loadConfig({ NODE_ENV: 'test', HOST: '0.0.0.0', ALLOW_NON_LOOPBACK_HOST: 'true' }).host).toBe('0.0.0.0');
    for (const host of ['127.0.0.1', '::1', 'localhost']) expect(loadConfig({ NODE_ENV: 'development', HOST: host }).host).toBe(host);
  });

  it('endereço do RCC sem TLS só vale para a própria máquina e nomes de teste, ou com a trava aberta de propósito', () => {
    expect(problemas({ NODE_ENV: 'test', RCC_ENDPOINT: 'http://rcc.exemplo.com.br/WSColetas.asmx' })).toContain('RCC_ENDPOINT');
    for (const url of ['http://localhost:4010/x', 'http://127.0.0.1:4010/x', 'http://[::1]:4010/x', 'http://mock.test/x', 'http://rcc.localhost/x', 'https://qualquer.example/x']) {
      expect(loadConfig({ NODE_ENV: 'test', RCC_ENDPOINT: url }).rcc.endpoint).toBe(url);
    }
    expect(loadConfig({ NODE_ENV: 'test', RCC_ENDPOINT: 'http://rcc.exemplo.com.br/x', RCC_ALLOW_INSECURE_ENDPOINT: 'true' }).rcc.endpoint).toBe('http://rcc.exemplo.com.br/x');
  });

  it('um RCC que não é o oficial deixa o ambiente marcado como simulado', () => {
    expect(loadConfig({ NODE_ENV: 'test', RCC_ENDPOINT: 'http://localhost:4010/x' }).ambiente.tipo).toBe('simulado');
  });
});

describe('loadConfig: origens', () => {
  it('ALLOWED_ORIGINS só aceita http(s): origem "opaca" (file:, data:) viraria "null" e passaria na checagem de Origin', () => {
    expect(problemas({ NODE_ENV: 'test', ALLOWED_ORIGINS: 'file:///x' })).toContain('ALLOWED_ORIGINS');
    expect(problemas({ NODE_ENV: 'test', ALLOWED_ORIGINS: 'data:text/html,x' })).toContain('ALLOWED_ORIGINS');
    expect(problemas({ NODE_ENV: 'test', ALLOWED_ORIGINS: 'null' })).toContain('ALLOWED_ORIGINS');
    expect(problemas({ NODE_ENV: 'test', ALLOWED_ORIGINS: 'isto não é uma URL' })).toContain('ALLOWED_ORIGINS');
  });

  it('guarda só a origem (sem caminho) e nunca "null"', () => {
    const c = loadConfig({ NODE_ENV: 'test', PUBLIC_ORIGIN: 'http://localhost:5173', ALLOWED_ORIGINS: 'https://app.example.com/caminho/qualquer, http://127.0.0.1:5173' });
    expect([...c.allowedOrigins].sort()).toEqual(['http://127.0.0.1:5173', 'http://localhost:5173', 'https://app.example.com']);
    expect(c.allowedOrigins.has('null')).toBe(false);
  });

  it('PUBLIC_ORIGIN também precisa ser http(s)', () => {
    expect(problemas({ NODE_ENV: 'test', PUBLIC_ORIGIN: 'file:///x' })).toContain('PUBLIC_ORIGIN');
  });
});

describe('loadConfig: produção', () => {
  it('uma configuração completa funciona: cookie __Host- com Secure, HTTPS em tudo', () => {
    const c = loadConfig(producao({ ALLOWED_ORIGINS: 'https://www.example.com', TRUST_PROXY: '1' }));
    expect(c).toMatchObject({ isProduction: true, cookieName: '__Host-sitrac.sid', cookieSecure: true, trustProxy: 1, sessionKeyEphemeral: false });
    expect(c.sessionKey).toHaveLength(32);
    expect(c.allowedOrigins.has('https://www.example.com')).toBe(true);
  });

  it('não sobe sem a chave de sessão nem sem a origem pública', () => {
    const { SESSION_ENCRYPTION_KEY: _chave, ...semChave } = producao();
    expect(problemas(semChave)).toContain('SESSION_ENCRYPTION_KEY');
    const { PUBLIC_ORIGIN: _origem, ...semOrigem } = producao();
    expect(problemas(semOrigem)).toContain('PUBLIC_ORIGIN');
  });

  it('recusa chave previsível, origem http, origem permitida em http e RCC sem TLS', () => {
    expect(problemas(producao({ SESSION_ENCRYPTION_KEY: '00'.repeat(32) }))).toContain('previsível');
    expect(problemas(producao({ PUBLIC_ORIGIN: 'http://sitrac.example.com' }))).toContain('https');
    expect(problemas(producao({ ALLOWED_ORIGINS: 'http://outro.example.com' }))).toContain('ALLOWED_ORIGINS');
    expect(problemas(producao({ RCC_ENDPOINT: 'http://ws.coletas.online/WSColetas.asmx' }))).toContain('https');
    expect(problemas(producao({ RCC_ALLOW_INSECURE_ENDPOINT: 'true', RCC_ENDPOINT: 'http://ws.coletas.online/x' }))).toContain('não é permitido em produção');
  });

  it('o HOST pode ser aberto para a rede (é o normal atrás de um proxy)', () => {
    expect(loadConfig(producao({ HOST: '0.0.0.0' })).host).toBe('0.0.0.0');
  });

  it('lista todos os problemas de uma vez, sem imprimir o valor da chave', () => {
    const chave = '00'.repeat(32);
    try {
      loadConfig({ NODE_ENV: 'production', SESSION_ENCRYPTION_KEY: chave, TRUST_PROXY: 'true' });
      throw new Error('deveria falhar');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      const e = error as ConfigError;
      expect(e.problemas.length).toBeGreaterThanOrEqual(3);
      expect(e.message).not.toContain(chave);
    }
  });
});

describe('ASSINATURAS_ARQUIVO', () => {
  const base = { NODE_ENV: 'test', PUBLIC_ORIGIN: 'http://localhost:3001' };
  it('recusa o arquivo dentro da pasta servida ao navegador', () => {
    expect(() => loadConfig({ ...base, ASSINATURAS_ARQUIVO: 'dist/web/assinaturas.json' })).toThrow(/entrega ao navegador/);
    expect(() => loadConfig({ ...base, ASSINATURAS_ARQUIVO: './web/public/a.json' })).toThrow(/entrega ao navegador/);
    expect(() => loadConfig({ ...base, WEB_DIST_DIR: 'publico', ASSINATURAS_ARQUIVO: 'publico/x/a.json' })).toThrow(/entrega ao navegador/);
  });
  it('aceita o arquivo fora dessas pastas', () => {
    expect(loadConfig({ ...base, ASSINATURAS_ARQUIVO: 'dados/assinaturas.json' }).assinaturas.arquivo).toBe('dados/assinaturas.json');
  });
});
