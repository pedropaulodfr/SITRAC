import type { MapaResposta } from '@shared/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { CONTA_B, makeHarness, type Harness } from '../helpers/app-harness';

function geoContador() {
  const estado = { pedidos: 0, vazio: false };
  const fetchImpl = (async () => {
    estado.pedidos += 1;
    const corpo = estado.vazio ? [] : [{ lat: '-22.9068', lon: '-43.1729' }];
    return new Response(JSON.stringify(corpo), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { estado, fetchImpl };
}

describe('/api/mapa', () => {
  let h: Harness | undefined;
  afterEach(async () => {
    await h?.close();
    h = undefined;
  });

  async function ate(s: Awaited<ReturnType<Harness['login']>>, url: string): Promise<MapaResposta> {
    for (let i = 0; i < 200; i++) {
      const r = (await s.get(url)).json() as MapaResposta;
      if (r.pendentes === 0) return r;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('o mapa nunca terminou de localizar');
  }

  it('exige sessão e valida a situação', async () => {
    h = await makeHarness();
    expect((await h.app.inject({ method: 'GET', url: '/api/mapa' })).statusCode).toBe(401);
    const s = await h.login();
    expect((await s.get('/api/mapa?situacao=99')).statusCode).toBe(422);
  });

  it('localiza as obras em segundo plano, uma vez cada, e a segunda visita não vai ao serviço de mapas', async () => {
    const geo = geoContador();
    h = await makeHarness({}, undefined, { geoFetch: geo.fetchImpl, geoIntervaloMs: 0 });
    const s = await h.login();

    const primeira = (await s.get('/api/mapa?situacao=todas')).json() as MapaResposta;
    // Na primeira pergunta nada está pronto ainda: a rota não espera o serviço de mapas.
    expect(primeira.pendentes).toBeGreaterThan(0);
    expect(primeira.totalObras).toBeGreaterThan(0);

    const pronta = await ate(s, '/api/mapa?situacao=todas');
    expect(pronta.pontos).toHaveLength(pronta.totalObras);
    expect(pronta.semLocal).toEqual([]);
    expect(pronta.pontos[0]).toMatchObject({ lat: -22.9068, lon: -43.1729, precisao: 'endereco' });
    const depoisDaPrimeira = geo.estado.pedidos;
    // Um pedido por endereço novo; o CEP completo faz o primeiro passo bastar.
    expect(depoisDaPrimeira).toBeLessThanOrEqual(pronta.totalObras);

    const segunda = (await s.get('/api/mapa?situacao=todas')).json() as MapaResposta;
    expect(segunda.pendentes).toBe(0);
    expect(geo.estado.pedidos).toBe(depoisDaPrimeira);
  });

  it('filtra por situação e a soma dos pontos bate com as CTRs daquela situação', async () => {
    const geo = geoContador();
    h = await makeHarness({}, undefined, { geoFetch: geo.fetchImpl, geoIntervaloMs: 0 });
    const s = await h.login();
    const lista = (await s.get('/api/ctrs?situacao=01&porPagina=100')).json() as { total: number };
    const mapa = await ate(s, '/api/mapa?situacao=01');
    expect(mapa.situacao).toBe('01');
    expect(mapa.pontos.reduce((soma, p) => soma + p.total, 0)).toBe(lista.total);
    expect(mapa.pontos.every((p) => p.porSituacao['01'] === p.total)).toBe(true);
  });

  it('endereço que o mapa não acha vai para "sem local" e não é perguntado de novo', async () => {
    const geo = geoContador();
    geo.estado.vazio = true;
    h = await makeHarness({}, undefined, { geoFetch: geo.fetchImpl, geoIntervaloMs: 0 });
    const s = await h.login();
    const mapa = await ate(s, '/api/mapa?situacao=01');
    expect(mapa.pontos).toEqual([]);
    expect(mapa.semLocal.length).toBe(mapa.totalObras);
    const pedidos = geo.estado.pedidos;
    await s.get('/api/mapa?situacao=01');
    expect(geo.estado.pedidos).toBe(pedidos);
  });

  it('uma empresa nunca vê os pontos de outra', async () => {
    const geo = geoContador();
    h = await makeHarness({}, undefined, { geoFetch: geo.fetchImpl, geoIntervaloMs: 0 });
    const a = await ate(await h.login(), '/api/mapa?situacao=todas');
    const b = await ate(await h.login(CONTA_B), '/api/mapa?situacao=todas');
    expect(b.totalObras).toBeLessThan(a.totalObras);
    expect(b.pontos.length).toBe(b.totalObras);
  });
});
