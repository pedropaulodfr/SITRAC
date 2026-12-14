import { afterEach, describe, expect, it } from 'vitest';
import { chaveDoEndereco, GeoService, normalizar, numeroUtil, type GeoStore, type Localizacao } from '../../src/geo/geo';
import { makeHarness, type Harness } from '../helpers/app-harness';

class BancoFalso implements GeoStore {
  linhas = new Map<string, Localizacao>();
  quebrado = false;
  async get(chave: string) {
    if (this.quebrado) throw new Error('banco fora');
    return this.linhas.get(chave) ?? null;
  }
  async save(chave: string, local: Localizacao) {
    if (this.quebrado) throw new Error('banco fora');
    this.linhas.set(chave, local);
  }
  async close() {}
}

type Pedido = Record<string, string>;
/** Nominatim de mentira: `responder` decide o que cada pedido recebe (lista vazia = nada achado). */
const nominatim = (responder: (p: Pedido) => unknown[] | number, pedidos: Pedido[] = []): typeof fetch =>
  (async (url: URL | string) => {
    const u = new URL(String(url));
    const p = Object.fromEntries(u.searchParams.entries());
    pedidos.push(p);
    const r = responder(p);
    if (typeof r === 'number') return new Response('erro', { status: r });
    return new Response(JSON.stringify(r), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;

const ponto = { lat: '-22.9068', lon: '-43.1729' };
const ENDERECO = { rua: 'Rua Modelo', numero: '120', bairro: 'Centro', cidade: 'Rio de Janeiro', uf: 'RJ' };
const servico = (fetchImpl: typeof fetch, store: GeoStore | null = null) => new GeoService({ store, nominatimBase: 'https://nominatim.test', userAgent: 'SITRAC/teste', fetchImpl, intervaloMs: 0 });

describe('GeoService', () => {
  it('acha o número na rua e marca a localização como exata', async () => {
    const pedidos: Pedido[] = [];
    const r = await servico(nominatim(() => [ponto], pedidos)).localizar(ENDERECO);
    expect(r).toMatchObject({ tipo: 'ok', origem: 'nominatim', local: { precisao: 'endereco', lat: -22.9068, lon: -43.1729 } });
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0]).toMatchObject({ street: '120 Rua Modelo', city: 'Rio de Janeiro', state: 'RJ', country: 'Brazil', countrycodes: 'br', limit: '1' });
  });

  it('sem o número cai para a rua; sem a rua, para o bairro; sem o bairro, para a cidade', async () => {
    const pedidos: Pedido[] = [];
    const s = servico(nominatim((p) => (p['street'] || p['q'] ? [] : [ponto]), pedidos));
    const r = await s.localizar(ENDERECO);
    expect(r).toMatchObject({ tipo: 'ok', local: { precisao: 'cidade' } });
    expect(pedidos.map((p) => (p['street'] ? `rua:${p['street']}` : p['q'] ? 'bairro' : 'cidade'))).toEqual(['rua:120 Rua Modelo', 'rua:Rua Modelo', 'bairro', 'cidade']);
  });

  it('"S/N" não é número: a primeira tentativa já é a rua', async () => {
    const pedidos: Pedido[] = [];
    const r = await servico(nominatim(() => [ponto], pedidos)).localizar({ ...ENDERECO, numero: 'S/N' });
    expect(r).toMatchObject({ tipo: 'ok', local: { precisao: 'rua' } });
    expect(pedidos[0]?.['street']).toBe('Rua Modelo');
  });

  it('ponto fora do Brasil é descartado, como se não existisse', async () => {
    const r = await servico(nominatim(() => [{ lat: '48.85', lon: '2.35' }])).localizar(ENDERECO);
    expect(r).toEqual({ tipo: 'naoEncontrado' });
  });

  it('Nominatim fora do ar = indisponível (e não "não encontrado")', async () => {
    expect(await servico(nominatim(() => 503)).localizar(ENDERECO)).toEqual({ tipo: 'indisponivel' });
    expect(await servico((() => Promise.reject(new Error('sem rede'))) as unknown as typeof fetch).localizar(ENDERECO)).toEqual({ tipo: 'indisponivel' });
  });

  it('resposta fora do formato é tratada como indisponível', async () => {
    expect(await servico(nominatim(() => [{ lat: 1 }] as unknown[])).localizar(ENDERECO)).toEqual({ tipo: 'indisponivel' });
  });

  it('guarda no banco e, na vez seguinte, nem pergunta ao Nominatim', async () => {
    const banco = new BancoFalso();
    const pedidos: Pedido[] = [];
    const primeiro = await servico(nominatim(() => [ponto], pedidos), banco).localizar(ENDERECO);
    expect(primeiro).toMatchObject({ tipo: 'ok', origem: 'nominatim' });
    expect(banco.linhas.size).toBe(1);

    const outro = servico(nominatim(() => [], pedidos), banco); // serviço novo: memória vazia, só o banco lembra
    expect(await outro.localizar(ENDERECO)).toMatchObject({ tipo: 'ok', origem: 'banco', local: { precisao: 'endereco' } });
    expect(pedidos).toHaveLength(1);
  });

  it('o banco não guarda o texto do endereço, só a chave e o ponto', async () => {
    const banco = new BancoFalso();
    await servico(nominatim(() => [ponto]), banco).localizar(ENDERECO);
    const [chave, linha] = [...banco.linhas.entries()][0]!;
    expect(chave).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify([chave, linha]).toLowerCase()).not.toContain('modelo');
  });

  it('banco fora do ar não impede a consulta', async () => {
    const banco = new BancoFalso();
    banco.quebrado = true;
    expect(await servico(nominatim(() => [ponto]), banco).localizar(ENDERECO)).toMatchObject({ tipo: 'ok', origem: 'nominatim' });
  });

  it('dois pedidos iguais ao mesmo tempo viram uma ida só ao Nominatim', async () => {
    const pedidos: Pedido[] = [];
    const s = servico(nominatim(() => [ponto], pedidos));
    await Promise.all([s.localizar(ENDERECO), s.localizar(ENDERECO)]);
    expect(pedidos).toHaveLength(1);
  });

  it('respeita o intervalo entre pedidos ao Nominatim', async () => {
    const esperas: number[] = [];
    let agora = 1_000_000;
    const s = new GeoService({
      store: null,
      nominatimBase: 'https://nominatim.test',
      userAgent: 'SITRAC/teste',
      fetchImpl: nominatim(() => []),
      now: () => agora,
      intervaloMs: 1_100,
      esperar: async (ms) => {
        esperas.push(ms);
        agora += ms;
      },
    });
    await s.localizar(ENDERECO); // 4 tentativas, nenhuma acha nada
    expect(esperas).toHaveLength(3);
    expect(esperas.every((ms) => ms === 1_100)).toBe(true);
  });

  it('chave e número ignoram acento, caixa, pontuação e "S/N"', () => {
    expect(normalizar('  Av. São João,  nº 5 ')).toBe('av sao joao n 5');
    expect(chaveDoEndereco({ ...ENDERECO, rua: 'RUA  MODELO' })).toBe(chaveDoEndereco(ENDERECO));
    expect(chaveDoEndereco({ ...ENDERECO, numero: 'sn' })).toBe(chaveDoEndereco({ ...ENDERECO, numero: 'S/N' }));
    expect(numeroUtil('s/n')).toBe('');
    expect(numeroUtil('0')).toBe('');
    expect(numeroUtil('120-B')).toBe('120-B');
  });
});

describe('GET /api/ctrs/:numero/localizacao', () => {
  let h: Harness | undefined;
  afterEach(async () => {
    await h?.close();
    h = undefined;
  });

  it('exige sessão', async () => {
    h = await makeHarness();
    expect((await h.app.inject({ method: 'GET', url: '/api/ctrs/TS-00001001/localizacao' })).statusCode).toBe(401);
  });

  it('devolve o ponto da obra da CTR', async () => {
    const pedidos: Pedido[] = [];
    h = await makeHarness({}, undefined, { geoFetch: nominatim(() => [ponto], pedidos) });
    const s = await h.login();
    const res = await s.get('/api/ctrs/TS-00001001/localizacao');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ lat: -22.9068, lon: -43.1729, precisao: expect.stringMatching(/^(endereco|rua|bairro|cidade)$/) });
    expect(pedidos.length).toBeGreaterThan(0);
  });

  it('o endereço vem da CTR no RCC: o navegador não consegue pedir outro', async () => {
    const pedidos: Pedido[] = [];
    h = await makeHarness({}, undefined, { geoFetch: nominatim(() => [ponto], pedidos) });
    const s = await h.login();
    await s.get('/api/ctrs/TS-00001001/localizacao?street=Rua%20Hacker&city=Paris');
    expect(JSON.stringify(pedidos)).not.toContain('Hacker');
  });

  it('número de CTR inválido = 422 e nenhuma ida ao Nominatim', async () => {
    const pedidos: Pedido[] = [];
    h = await makeHarness({}, undefined, { geoFetch: nominatim(() => [ponto], pedidos) });
    const s = await h.login();
    expect((await s.get('/api/ctrs/AB%20CD%3B/localizacao')).statusCode).toBe(422);
    expect(pedidos).toHaveLength(0);
  });

  it('endereço que o mapa não conhece = 404 com orientação', async () => {
    h = await makeHarness({}, undefined, { geoFetch: nominatim(() => []) });
    const s = await h.login();
    const res = await s.get('/api/ctrs/TS-00001001/localizacao');
    expect(res.statusCode).toBe(404);
    expect(res.json().erro.mensagem).toMatch(/mapa/i);
  });

  it('serviço de mapas fora do ar = 503, sem derrubar o resto', async () => {
    h = await makeHarness({}, undefined, { geoFetch: nominatim(() => 500) });
    const s = await h.login();
    expect((await s.get('/api/ctrs/TS-00001001/localizacao')).statusCode).toBe(503);
    expect((await s.get('/api/ctrs/TS-00001001')).statusCode).toBe(200);
  });
});

describe('segurança do mapa', () => {
  it('a CSP libera as imagens do OpenStreetMap e nenhuma outra origem externa', async () => {
    const h = await makeHarness();
    try {
      const res = await h.app.inject({ method: 'GET', url: '/api/saude' });
      const csp = String(res.headers['content-security-policy']);
      expect(csp).toContain("img-src 'self' data: https://tile.openstreetmap.org");
      expect(csp).toContain("connect-src 'self'");
      expect(csp).not.toMatch(/(script|style|connect)-src[^;]*https?:/);
    } finally {
      await h.close();
    }
  });
});
