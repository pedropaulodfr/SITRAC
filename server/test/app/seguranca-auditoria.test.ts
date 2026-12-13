/**
 * Ataques de auditoria contra a API (sem rede: RCC simulado em memória). Cada teste tenta VIOLAR uma proteção;
 * passar significa que a violação não funcionou. Complementa api.test.ts (que cobre o caminho feliz e o CSRF).
 */
import type { CtrListaResposta, OperacaoResposta } from '@shared/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { CONTA_A, CONTA_B, makeHarness, ORIGIN, type Harness } from '../helpers/app-harness';

let h: Harness;
afterEach(async () => {
  await h?.close();
});

const json = <T>(res: { json(): unknown }): T => res.json() as T;
const VAZAMENTO = /node_modules|\.tsx?:\d+|\bat \w+.*\(|FST_ERR|Error:|stack|C:\\|\/home\/|\/usr\/|<soap|<resultado|password|senha[=:]/i;

describe('identidade e permissões vêm só da sessão (item 3.4)', () => {
  it('campos de identidade/privilégio na URL e no corpo são ignorados: o transportador continua sendo o da sessão', async () => {
    h = await makeHarness();
    const a = await h.login(CONTA_A);
    const normal = json<CtrListaResposta>(await a.get('/api/ctrs?porPagina=100'));
    const forjado = json<CtrListaResposta>(
      await a.get('/api/ctrs?porPagina=100&cityCode=02&username=outra-empresa&tenant=outra-empresa&isAdmin=true&role=admin&usuarioId=1'),
    );
    expect(forjado.total).toBe(normal.total);
    expect(forjado.itens.every((i) => i.numero.startsWith('TS-'))).toBe(true);

    const sessao = json<Record<string, unknown>>(await a.get('/api/sessao'));
    expect(Object.keys(sessao).join(',')).not.toMatch(/role|admin|password|senha/i);
  });

  it('login com campos extras de privilégio não cria privilégio nenhum', async () => {
    h = await makeHarness();
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/sessao/entrar',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      payload: JSON.stringify({ ...CONTA_A, isAdmin: true, role: 'admin', tenant: 'outra-empresa' }),
    });
    expect([200, 400, 422]).toContain(res.statusCode);
    if (res.statusCode === 200) expect(JSON.stringify(res.json())).not.toMatch(/admin/i);
  });

  it('prototype pollution no corpo não derruba nem contamina o servidor', async () => {
    h = await makeHarness();
    const a = await h.login(CONTA_A);
    const res = await a.post('/api/ctrs/enviar-cacamba', JSON.parse('{"__proto__":{"isAdmin":true},"constructor":{"prototype":{"role":"admin"}},"numeroCtr":"TS-00000001"}'));
    expect(res.statusCode).toBeLessThan(500);
    expect(({} as Record<string, unknown>).isAdmin).toBeUndefined();
    expect((await a.get('/api/sessao')).statusCode).toBe(200);
  });
});

describe('isolamento entre transportadores em operações (item 3.5)', () => {
  it('B não consegue enviar, retirar nem consultar a CTR de A, e a CTR de A não muda', async () => {
    h = await makeHarness();
    const a = await h.login(CONTA_A);
    const b = await h.login(CONTA_B);
    const pendente = json<CtrListaResposta>(await a.get('/api/ctrs?situacao=00')).itens[0]!;

    const envio = await b.post('/api/ctrs/enviar-cacamba', { numeroCtr: pendente.numero, dataEnvio: '01/12/2026', placa: 'ABC1D23', identificacaoCacamba: '777' });
    expect(json<OperacaoResposta>(envio).ok).not.toBe(true);
    expect((await b.get(`/api/ctrs/${pendente.numero}`)).statusCode).toBe(404);

    const depois = json<{ ctr: { statusRcc: string; placa: string | null } }>(await a.get(`/api/ctrs/${pendente.numero}`));
    expect(depois.ctr.statusRcc).toBe(pendente.statusRcc);
    expect(depois.ctr.placa).toBe(pendente.placa);
  });

  it('a mesma Idempotency-Key usada por dois transportadores não devolve o resultado do outro', async () => {
    h = await makeHarness();
    const a = await h.login(CONTA_A);
    const b = await h.login(CONTA_B);
    const chave = 'chave-compartilhada-0001';
    const ra = await a.post('/api/ctrs', emissao(), { key: chave });
    const rb = await b.post('/api/ctrs', emissao(), { key: chave });
    expect(ra.statusCode).toBe(200);
    expect(rb.headers['idempotent-replay']).toBeUndefined();
    expect(json<OperacaoResposta>(rb).numeroCtr).not.toBe(json<OperacaoResposta>(ra).numeroCtr);
    expect(json<OperacaoResposta>(rb).numeroCtr).toMatch(/^OT-/);
  });

  it('o cookie de A com o token CSRF de B não escreve nada', async () => {
    h = await makeHarness();
    const a = await h.login(CONTA_A);
    const b = await h.login(CONTA_B);
    const res = await a.post('/api/ctrs', emissao(), { csrf: b.csrf });
    expect(res.statusCode).toBe(403);
  });
});

describe('entradas maliciosas (itens 3.10, 3.11 e 3.13)', () => {
  const ataques = ["' OR 1=1 --", '1; DROP TABLE ctr;--', '<script>alert(1)</script>', '"><img src=x onerror=alert(1)>', '../../etc/passwd', '%00', '${7*7}', '</Numero><Admin>1</Admin>', '\u0000\u0007'];

  it.each(ataques)('busca e número com %j: sem erro 500, sem vazar detalhes, resposta sempre JSON com nosniff', async (ataque) => {
    h = await makeHarness();
    const a = await h.login(CONTA_A);
    for (const url of [`/api/ctrs?busca=${encodeURIComponent(ataque)}`, `/api/ctrs/${encodeURIComponent(ataque)}`, `/api/ctrs?situacao=${encodeURIComponent(ataque)}`]) {
      const res = await a.get(url);
      expect(res.statusCode, url).toBeLessThan(500);
      expect(String(res.headers['content-type'])).toContain('application/json');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.body).not.toMatch(VAZAMENTO);
    }
    expect(h.mock.calls.every((c) => !/DROP TABLE|<Admin>/.test(JSON.stringify(c)))).toBe(true);
  });

  it('metacaracteres de XML nos campos do pedido são escapados: não dá para injetar elementos no SOAP enviado ao RCC', async () => {
    const enviados: string[] = [];
    h = await makeHarness({}, (base) => (async (input, init) => {
      if (typeof init?.body === 'string') enviados.push(init.body);
      return base(input, init);
    }) as typeof fetch);
    const a = await h.login(CONTA_A);
    const pedido = emissao();
    pedido.gerador.nome = 'Fulano </GG_Nome><Admin>true</Admin> & Cia';
    await a.post('/api/ctrs', pedido);
    const soap = enviados.filter((x) => x.includes('SolicitaCTR')).join('\n');
    expect(soap).toContain('Fulano');
    expect(soap).not.toContain('<Admin>');
    expect(soap).toContain('&lt;');
  });

  it('corpo acima do limite: 413; estrutura absurda (milhares de itens, campos a mais, tipos errados): 4xx sem tocar no RCC', async () => {
    h = await makeHarness();
    const a = await h.login(CONTA_A);
    const chamadasAntes = h.mock.calls.length;
    expect((await a.post('/api/ctrs', { lixo: 'x'.repeat(200 * 1024) })).statusCode).toBe(413);

    const muitos = emissao() as unknown as { residuos: unknown[] };
    muitos.residuos = Array.from({ length: 5000 }, () => ({ classe: 1, volume: 1 }));
    expect(await a.post('/api/ctrs', muitos).then((r) => r.statusCode)).toBeGreaterThanOrEqual(400);
    expect((await a.post('/api/ctrs', { ...emissao(), tipoVeiculo: { $ne: null } })).statusCode).toBe(422);
    expect((await a.post('/api/ctrs', { ...emissao(), residuos: 'x' })).statusCode).toBe(422);
    expect((await a.post('/api/ctrs/enviar-cacamba', { numeroCtr: ['a'], dataEnvio: 1, placa: {}, identificacaoCacamba: null })).statusCode).toBe(422);
    expect(h.mock.calls.length).toBe(chamadasAntes);
  });
});

describe('erros sem detalhes internos (itens 3.8 e 3.9)', () => {
  it('JSON quebrado, tipo errado, rota inexistente e método não permitido: respostas genéricas, sem stack nem caminhos', async () => {
    h = await makeHarness();
    const a = await h.login(CONTA_A);
    const respostas = [
      await h.app.inject({ method: 'POST', url: '/api/sessao/entrar', headers: { origin: ORIGIN, 'content-type': 'application/json' }, payload: '{"cityCode":' }),
      await h.app.inject({ method: 'POST', url: '/api/sessao/entrar', headers: { origin: ORIGIN, 'content-type': 'application/xml' }, payload: '<a/>' }),
      await a.get('/api/nao-existe'),
      await h.app.inject({ method: 'DELETE', url: '/api/ctrs', cookies: {} }),
      await h.app.inject({ method: 'PUT', url: '/api/sessao' }),
      await h.app.inject({ method: 'GET', url: '/%' }),
      await h.app.inject({ method: 'GET', url: '/api/ctrs/%E0%A4%A' }),
    ];
    for (const r of respostas) {
      expect(r.statusCode).toBeGreaterThanOrEqual(400);
      expect(r.statusCode).toBeLessThan(500);
      expect(r.body).not.toMatch(VAZAMENTO);
    }
  });

  it('rotas de desenvolvimento, depuração, administração e arquivos de configuração não existem', async () => {
    h = await makeHarness();
    const a = await h.login(CONTA_A);
    for (const url of ['/api/debug', '/api/admin', '/admin', '/api/config', '/api/env', '/.env', '/.env.production', '/.git/config', '/metrics', '/documentation', '/api/docs', '/swagger', '/package.json', '/server/src/main.ts']) {
      const anon = await h.app.inject({ method: 'GET', url });
      const logado = await a.get(url);
      for (const r of [anon, logado]) {
        expect([401, 404], url).toContain(r.statusCode);
        expect(r.body).not.toMatch(/RCC_|SESSION_ENCRYPTION_KEY|"name":\s*"sitrac"/);
      }
    }
  });

  it('o RCC devolvendo XML com DOCTYPE/ENTITY (tentativa de XXE) é recusado, sem ler arquivo e sem expor o XML', async () => {
    const xxe =
      '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><ListaPrefeiturasResponse xmlns="http://tempuri.org/"><ListaPrefeiturasResult><resultado xmlns=""><codigo>00</codigo><Item><Nome>&xxe;</Nome></Item></resultado></ListaPrefeiturasResult></ListaPrefeiturasResponse></soap:Body></soap:Envelope>';
    h = await makeHarness({}, () => (async () => new Response(xxe, { status: 200, headers: { 'content-type': 'text/xml' } })) as typeof fetch);
    const res = await h.app.inject({ method: 'GET', url: '/api/prefeituras' });
    expect(res.statusCode).toBeGreaterThanOrEqual(500);
    expect(res.body).not.toMatch(/root:|passwd|ENTITY|DOCTYPE|<soap/i);
  });

  it('o RCC devolvendo uma resposta gigante é cortada pelo limite de tamanho, sem derrubar o servidor', async () => {
    const enorme = 'x'.repeat(30 * 1024 * 1024);
    h = await makeHarness({}, () => (async () => new Response(enorme, { status: 200, headers: { 'content-type': 'text/xml' } })) as typeof fetch);
    const res = await h.app.inject({ method: 'GET', url: '/api/prefeituras' });
    expect(res.statusCode).toBeGreaterThanOrEqual(500);
    expect(res.body.length).toBeLessThan(2000);
    expect((await h.app.inject({ method: 'GET', url: '/api/saude' })).statusCode).toBe(200);
  });
});

describe('CORS (item 3.16)', () => {
  it('origens de fora não recebem permissão cross-origin, nem no preflight nem nas respostas', async () => {
    h = await makeHarness();
    const a = await h.login(CONTA_A);
    for (const origem of ['https://site-malicioso.example', 'null', 'http://localhost:5173.evil.example']) {
      const pre = await h.app.inject({ method: 'OPTIONS', url: '/api/ctrs', headers: { origin: origem, 'access-control-request-method': 'POST', 'access-control-request-headers': 'x-csrf-token,content-type' } });
      expect(pre.headers['access-control-allow-origin'], origem).toBeUndefined();
      expect(pre.headers['access-control-allow-credentials']).toBeUndefined();
      const get = await h.app.inject({ method: 'GET', url: '/api/ctrs', cookies: { [h.context.config.cookieName]: a.cookie }, headers: { origin: origem } });
      expect(get.headers['access-control-allow-origin'], origem).toBeUndefined();
      expect(get.headers['access-control-allow-credentials']).toBeUndefined();
    }
  });
});

describe('sessão e abuso (itens 3.7 e 3.14)', () => {
  it('cookie com valor adulterado, vazio, gigante ou de sessão encerrada não autentica', async () => {
    h = await makeHarness();
    const a = await h.login(CONTA_A);
    const nome = h.context.config.cookieName;
    for (const valor of [a.cookie.slice(0, -2) + 'xx', '', 'x'.repeat(5000), 'admin', '../../x']) {
      const res = await h.app.inject({ method: 'GET', url: '/api/ctrs', cookies: { [nome]: valor } });
      expect(res.statusCode, valor.slice(0, 20)).toBe(401);
    }
    await a.post('/api/sessao/sair', {});
    expect((await h.app.inject({ method: 'GET', url: '/api/ctrs', cookies: { [nome]: a.cookie } })).statusCode).toBe(401);
  });

  it('uma rajada de requisições a uma rota autenticada acaba em 429 (limite geral), sem derrubar o servidor', async () => {
    // NODE_ENV=test desliga o limite (allowList); aqui ele precisa estar ligado.
    h = await makeHarness({ NODE_ENV: 'development' });
    const a = await h.login(CONTA_A);
    const codigos = new Set<number>();
    for (let i = 0; i < 700; i++) codigos.add((await a.get('/api/sessao')).statusCode);
    expect(codigos.has(429)).toBe(true);
    expect((await h.app.inject({ method: 'GET', url: '/api/saude' })).statusCode).toBeLessThan(500);
  });
});

describe('configuração de produção (itens 3.8 e 3.16)', () => {
  const PROD = {
    NODE_ENV: 'production',
    PUBLIC_ORIGIN: 'https://sitrac.example.test',
    SESSION_ENCRYPTION_KEY: Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 37 + 11) % 251)).toString('base64'),
    RCC_ENDPOINT: 'https://mock.test/WSColetas.asmx',
    TRUST_PROXY: '1',
  };

  it('o cookie de sessão sai __Host-, Secure, HttpOnly, SameSite=Strict e sem Domain; HSTS ligado; só a origem pública entra', async () => {
    h = await makeHarness(PROD);
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/sessao/entrar',
      headers: { origin: 'https://sitrac.example.test', 'content-type': 'application/json' },
      payload: JSON.stringify(CONTA_A),
    });
    expect(res.statusCode).toBe(200);
    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toMatch(/^__Host-sitrac\.sid=/);
    for (const parte of ['Secure', 'HttpOnly', 'SameSite=Strict', 'Path=/']) expect(setCookie).toContain(parte);
    expect(setCookie).not.toMatch(/Domain=/i);
    expect(String(res.headers['strict-transport-security'])).toContain('max-age=');
    expect(res.body).not.toMatch(/demo1234|password|senha/i);

    const estranha = await h.app.inject({
      method: 'POST',
      url: '/api/sessao/entrar',
      headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' },
      payload: JSON.stringify(CONTA_A),
    });
    expect(estranha.statusCode).toBe(403);
  });

  it('um erro interno em produção devolve só uma referência: sem mensagem, stack nem caminho', async () => {
    h = await makeHarness(PROD, () => (async () => {
      throw new Error('ECONNREFUSED 10.1.2.3:5432 /srv/app/server/src/rcc/client.ts:99');
    }) as typeof fetch);
    const res = await h.app.inject({ method: 'GET', url: '/api/prefeituras' });
    expect(res.statusCode).toBeGreaterThanOrEqual(500);
    expect(res.body).not.toMatch(/10\.1\.2\.3|ECONNREFUSED|client\.ts|\/srv\//);
  });
});

function emissao() {
  return {
    modo: 'simples',
    tipoVeiculo: 66,
    classificacao: 1,
    residuos: [{ classe: 1, volume: 4 }],
    ggTipo: 1,
    gerador: {
      documento: '529.982.247-25',
      nome: 'Gerador de Teste',
      email: 'gerador@example.com',
      endereco: { cep: '01001-000', rua: 'Rua A', numero: '10', complemento: '', bairro: 'Centro', cidade: 'Cidade Modelo' },
    },
    obra: { cep: '01002-000', rua: 'Rua B', numero: '20', complemento: '', bairro: 'Centro', cidade: 'Cidade Modelo' },
  };
}
