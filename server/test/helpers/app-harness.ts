import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { MockRcc } from '../../../tools/mock-rcc/core';
import { mockFetch } from '../../../tools/mock-rcc/fetch-adapter';
import { buildApp } from '../../src/app';
import { loadConfig } from '../../src/config/env';
import type { GeoStore } from '../../src/geo/geo';
import type { CepStore } from '../../src/cep/cep';
import type { AppContext } from '../../src/context';

export const ORIGIN = 'http://localhost:5173';

/** Contas FICTÍCIAS do mock (tools/mock-rcc). Nada a ver com credenciais reais. */
export const CONTA_A = { cityCode: '01', username: 'transportadora', password: 'demo1234' };
export const CONTA_B = { cityCode: '02', username: 'outra-empresa', password: 'demo1234' };

export interface Harness {
  app: FastifyInstance;
  context: AppContext;
  mock: MockRcc;
  logs: string[];
  /** Relógio controlável (ms). */
  clock: { now: number };
  login(conta?: typeof CONTA_A): Promise<Sessao>;
  close(): Promise<void>;
}

export interface Sessao {
  cookie: string;
  csrf: string;
  get(url: string): Promise<LightMyRequestResponse>;
  /** `key`: Idempotency-Key (padrão: uma nova a cada chamada, como o navegador faz); `null` = não enviar o cabeçalho. */
  post(url: string, body: unknown, extra?: { key?: string | null; csrf?: string | null }): Promise<LightMyRequestResponse>;
}

/** Embrulha o `fetch` do mock (ex.: para reescrever o texto de uma resposta, como um RCC que mudasse de redação). */
export type WrapFetch = (base: typeof fetch) => typeof fetch;

/** Os testes nunca chamam o ViaCEP de verdade nem um banco: sem estes dois, a consulta de CEP falha na hora. */
export interface CepExtras {
  cepStore?: CepStore | null;
  cepFetch?: typeof fetch;
  geoStore?: GeoStore | null;
  geoFetch?: typeof fetch;
  geoIntervaloMs?: number;
}
const SEM_REDE: typeof fetch = () => Promise.reject(new Error('sem rede nos testes'));

export async function makeHarness(env: Record<string, string> = {}, wrapFetch?: WrapFetch, cepExtras: CepExtras = {}): Promise<Harness> {
  const mock = new MockRcc();
  const logs: string[] = [];
  const clock = { now: Date.UTC(2026, 11, 12, 15, 0, 0) };
  const config = loadConfig({
    NODE_ENV: 'test',
    PUBLIC_ORIGIN: ORIGIN,
    RCC_ENDPOINT: 'http://mock.test/WSColetas.asmx',
    LOG_LEVEL: 'info',
    ...env,
  });
  const logStream = new Writable({
    write(chunk, _encoding, done) {
      logs.push(String(chunk));
      done();
    },
  });
  const { app, context } = await buildApp({ config, fetchImpl: wrapFetch ? wrapFetch(mockFetch(mock)) : mockFetch(mock), now: () => clock.now, logStream, cepStore: cepExtras.cepStore ?? null, cepFetch: cepExtras.cepFetch ?? SEM_REDE, geoStore: cepExtras.geoStore ?? null, geoFetch: cepExtras.geoFetch ?? SEM_REDE, ...(cepExtras.geoIntervaloMs !== undefined ? { geoIntervaloMs: cepExtras.geoIntervaloMs } : {}) });
  await app.ready();

  const sessao = (cookie: string, csrf: string): Sessao => ({
    cookie,
    csrf,
    get: (url) => app.inject({ method: 'GET', url, cookies: { [config.cookieName]: cookie } }),
    post: (url, body, extra = {}) =>
      app.inject({
        method: 'POST',
        url,
        cookies: { [config.cookieName]: cookie },
        headers: {
          origin: ORIGIN,
          'content-type': 'application/json',
          ...(extra.csrf === null ? {} : { 'x-csrf-token': extra.csrf ?? csrf }),
          ...(extra.key === null ? {} : { 'idempotency-key': extra.key ?? randomUUID() }),
        },
        payload: JSON.stringify(body),
      }),
  });

  return {
    app,
    context,
    mock,
    logs,
    clock,
    async login(conta = CONTA_A) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/sessao/entrar',
        headers: { origin: ORIGIN, 'content-type': 'application/json' },
        payload: JSON.stringify(conta),
      });
      if (res.statusCode !== 200) throw new Error(`login falhou: ${res.statusCode} ${res.body}`);
      const cookie = res.cookies.find((c) => c.name === config.cookieName)?.value;
      if (!cookie) throw new Error('sem cookie de sessão');
      return sessao(cookie, (res.json() as { csrfToken: string }).csrfToken);
    },
    close: () => app.close(),
  };
}
