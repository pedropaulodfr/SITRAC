import { afterEach, describe, expect, it } from 'vitest';
import type { CepStore, EnderecoCep } from '../../src/cep/cep';
import { makeHarness, type Harness } from '../helpers/app-harness';

const SP: EnderecoCep = { cep: '01001000', logradouro: 'Praça da Sé', bairro: 'Sé', localidade: 'São Paulo', uf: 'SP' };

class StoreFalso implements CepStore {
  linhas = new Map<string, EnderecoCep>();
  quebrado = false;
  async get(cep: string) {
    if (this.quebrado) throw new Error('banco fora');
    return this.linhas.get(cep) ?? null;
  }
  async save(e: EnderecoCep) {
    if (this.quebrado) throw new Error('banco fora');
    this.linhas.set(e.cep, e);
  }
  async close() {}
}

const viaCep = (respostas: Record<string, unknown>, chamadas: string[] = []): typeof fetch =>
  (async (url: string) => {
    chamadas.push(String(url));
    const cep = String(url).match(/\/(\d{8})\/json/)?.[1] ?? '';
    const corpo = respostas[cep] ?? { erro: true };
    return new Response(JSON.stringify(corpo), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;

const viacepJson = { cep: '01001-000', logradouro: 'Praça da Sé', complemento: 'lado ímpar', bairro: 'Sé', localidade: 'São Paulo', uf: 'SP', ibge: '3550308' };

describe('GET /api/cep/:cep', () => {
  let h: Harness | undefined;
  afterEach(async () => {
    await h?.close();
    h = undefined;
  });

  it('exige sessão', async () => {
    h = await makeHarness();
    const res = await h.app.inject({ method: 'GET', url: '/api/cep/01001000' });
    expect(res.statusCode).toBe(401);
  });

  it('consulta o ViaCEP, devolve o endereço e guarda no banco próprio', async () => {
    const store = new StoreFalso();
    const chamadas: string[] = [];
    h = await makeHarness({}, undefined, { cepStore: store, cepFetch: viaCep({ '01001000': viacepJson }, chamadas) });
    const s = await h.login();
    const res = await s.get('/api/cep/01001-000');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(SP);
    expect(chamadas).toHaveLength(1);
    expect(store.linhas.get('01001000')).toEqual(SP);
  });

  it('procura primeiro no banco próprio: CEP já guardado não vai ao ViaCEP', async () => {
    const store = new StoreFalso();
    store.linhas.set(SP.cep, SP);
    const chamadas: string[] = [];
    h = await makeHarness({}, undefined, { cepStore: store, cepFetch: viaCep({}, chamadas) });
    const s = await h.login();
    expect((await s.get('/api/cep/01001000')).json()).toEqual(SP);
    expect(chamadas).toHaveLength(0);
  });

  it('o mesmo CEP duas vezes só vai ao ViaCEP uma vez (mesmo sem banco)', async () => {
    const chamadas: string[] = [];
    h = await makeHarness({}, undefined, { cepFetch: viaCep({ '01001000': viacepJson }, chamadas) });
    const s = await h.login();
    await s.get('/api/cep/01001000');
    await s.get('/api/cep/01001000');
    expect(chamadas).toHaveLength(1);
  });

  it('CEP que não existe: 404, sem guardar nada', async () => {
    const store = new StoreFalso();
    h = await makeHarness({}, undefined, { cepStore: store, cepFetch: viaCep({}) });
    const s = await h.login();
    const res = await s.get('/api/cep/99999999');
    expect(res.statusCode).toBe(404);
    expect(store.linhas.size).toBe(0);
  });

  it('CEP malformado: 422', async () => {
    h = await makeHarness();
    const s = await h.login();
    expect((await s.get('/api/cep/123')).statusCode).toBe(422);
    expect((await s.get('/api/cep/abcdefgh')).statusCode).toBe(422);
  });

  it('banco fora do ar: segue para o ViaCEP e a consulta funciona', async () => {
    const store = new StoreFalso();
    store.quebrado = true;
    h = await makeHarness({}, undefined, { cepStore: store, cepFetch: viaCep({ '01001000': viacepJson }) });
    const s = await h.login();
    const res = await s.get('/api/cep/01001000');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(SP);
  });

  it('ViaCEP fora do ar (ou bloqueando): 503 com orientação para escrever à mão', async () => {
    h = await makeHarness({}, undefined, { cepFetch: (async () => new Response('{}', { status: 429 })) as unknown as typeof fetch });
    const s = await h.login();
    const res = await s.get('/api/cep/01001000');
    expect(res.statusCode).toBe(503);
  });

  it('resposta do ViaCEP com outro CEP não é aceita nem guardada', async () => {
    const store = new StoreFalso();
    h = await makeHarness({}, undefined, { cepStore: store, cepFetch: viaCep({ '01001000': { ...viacepJson, cep: '99999-999' } }) });
    const s = await h.login();
    expect((await s.get('/api/cep/01001000')).statusCode).toBe(503);
    expect(store.linhas.size).toBe(0);
  });
});
