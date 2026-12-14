import type { GrupoDetalheResposta, GrupoListaResposta } from '@shared/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { CONTA_B, makeHarness, type Harness } from '../helpers/app-harness';

const ponto = [{ lat: '-22.9068', lon: '-43.1729' }];
const geoOk: typeof fetch = (async () => new Response(JSON.stringify(ponto), { status: 200, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;

describe('/api/agrupamentos', () => {
  let h: Harness | undefined;
  afterEach(async () => {
    await h?.close();
    h = undefined;
  });

  it('exige sessão', async () => {
    h = await makeHarness();
    expect((await h.app.inject({ method: 'GET', url: '/api/agrupamentos/obras' })).statusCode).toBe(401);
    expect((await h.app.inject({ method: 'GET', url: '/api/agrupamentos/geradores/dabc/localizacao' })).statusCode).toBe(401);
  });

  it('lista as obras e os geradores das CTRs do transportador, com a soma geral batendo', async () => {
    h = await makeHarness();
    const s = await h.login();
    const ctrs = (await s.get('/api/ctrs?porPagina=100')).json() as { total: number };
    for (const tipo of ['obras', 'geradores'] as const) {
      const res = await s.get(`/api/agrupamentos/${tipo}`);
      expect(res.statusCode).toBe(200);
      const lista = res.json() as GrupoListaResposta;
      expect(lista.tipo).toBe(tipo);
      expect(lista.totais.ctrs).toBe(ctrs.total);
      expect(lista.itens.reduce((soma, g) => soma + g.total, 0)).toBe(ctrs.total);
      expect(lista.itens.length).toBeGreaterThan(0);
    }
  });

  it('abre o detalhe de um grupo com as CTRs dele; a busca filtra a lista', async () => {
    h = await makeHarness();
    const s = await h.login();
    const lista = (await s.get('/api/agrupamentos/obras')).json() as GrupoListaResposta;
    const primeiro = lista.itens[0]!;
    const detalhe = (await s.get(`/api/agrupamentos/obras/${primeiro.chave}`)).json() as GrupoDetalheResposta;
    expect(detalhe.grupo.chave).toBe(primeiro.chave);
    expect(detalhe.ctrs).toHaveLength(primeiro.total);
    expect(detalhe.endereco.rua).toBeTruthy();

    const filtrada = (await s.get(`/api/agrupamentos/obras?busca=${encodeURIComponent(primeiro.titulo)}`)).json() as GrupoListaResposta;
    expect(filtrada.itens.some((g) => g.chave === primeiro.chave)).toBe(true);
    expect(filtrada.totais.grupos).toBe(lista.totais.grupos);
  });

  it('tipo ou chave inválidos e grupo inexistente dão 404, sem ir ao mapa', async () => {
    h = await makeHarness();
    const s = await h.login();
    expect((await s.get('/api/agrupamentos/clientes')).statusCode).toBe(404);
    expect((await s.get('/api/agrupamentos/obras/..%2Fetc')).statusCode).toBe(404);
    expect((await s.get('/api/agrupamentos/obras/oinexistente')).statusCode).toBe(404);
    expect((await s.get('/api/agrupamentos/obras/oinexistente/localizacao')).statusCode).toBe(404);
  });

  it('dá o ponto no mapa do endereço da obra e do gerador', async () => {
    h = await makeHarness({}, undefined, { geoFetch: geoOk });
    const s = await h.login();
    for (const tipo of ['obras', 'geradores'] as const) {
      const lista = (await s.get(`/api/agrupamentos/${tipo}`)).json() as GrupoListaResposta;
      const res = await s.get(`/api/agrupamentos/${tipo}/${lista.itens[0]!.chave}/localizacao`);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ lat: -22.9068, lon: -43.1729 });
    }
  });

  it('uma empresa nunca vê grupos de outra', async () => {
    h = await makeHarness();
    const a = await h.login();
    const b = await h.login(CONTA_B);
    const listaA = (await a.get('/api/agrupamentos/geradores')).json() as GrupoListaResposta;
    const listaB = (await b.get('/api/agrupamentos/geradores')).json() as GrupoListaResposta;
    expect(listaB.totais.ctrs).toBeLessThan(listaA.totais.ctrs);
    const soDaA = listaA.itens.find((g) => !listaB.itens.some((x) => x.chave === g.chave));
    if (soDaA) expect((await b.get(`/api/agrupamentos/geradores/${soDaA.chave}`)).statusCode).toBe(404);
  });
});
