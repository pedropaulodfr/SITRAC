import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conferirSenha, hashSenha } from '../../src/auth/password';
import { codigoDoPasso, conferirTotp, gerarSegredoTotp } from '../../src/auth/totp';
import { CONTA_A, CONTA_B, makeHarness, ORIGIN, type Harness } from '../helpers/app-harness';

const SENHA = 'uma-senha-bem-longa-123';
let hash = '';
beforeAll(async () => {
  hash = await hashSenha(SENHA);
});

let dir: string;
let arquivo: string;
let h: Harness | undefined;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'sitrac-adm-'));
  arquivo = path.join(dir, 'a.json');
  writeFileSync(
    arquivo,
    JSON.stringify({
      clientes: [
        { empresa: 'Empresa X', prefeitura: '01', usuarios: ['transportadora'], situacao: 'ativa' },
        { empresa: 'Empresa Y', prefeitura: '02', usuarios: ['outra-empresa'], situacao: 'ativa' },
      ],
    }),
  );
});
afterEach(async () => {
  await h?.close();
  h = undefined;
  rmSync(dir, { recursive: true, force: true });
});
afterAll(() => undefined);

const subir = async (extra: Record<string, string> = {}) => {
  h = await makeHarness({ ASSINATURAS_ARQUIVO: arquivo, ADMIN_ATIVO: 'true', ADMIN_CREDENCIAIS: `ana:${hash}`, ...extra });
  return h;
};
const headers = { origin: ORIGIN, 'content-type': 'application/json' };

async function entrarAdmin(app: Harness['app'], usuario = 'ana', senha = SENHA) {
  const res = await app.inject({ method: 'POST', url: '/admin/api/entrar', headers, payload: JSON.stringify({ usuario, senha }) });
  const cookie = res.cookies.find((c) => c.name === 'sitrac.adm')?.value;
  return { res, cookie, csrf: res.statusCode === 200 ? (res.json() as { csrfToken: string }).csrfToken : '' };
}
const post = (app: Harness['app'], cookie: string, csrf: string, url: string, body: unknown, comCsrf = true) =>
  app.inject({ method: 'POST', url, cookies: { 'sitrac.adm': cookie }, headers: { ...headers, ...(comCsrf ? { 'x-csrf-token': csrf } : {}) }, payload: JSON.stringify(body) });
const get = (app: Harness['app'], cookie: string, url: string) => app.inject({ method: 'GET', url, cookies: { 'sitrac.adm': cookie } });

describe('senha', () => {
  it('confere a senha certa e recusa a errada', async () => {
    expect(await conferirSenha(SENHA, hash)).toBe(true);
    expect(await conferirSenha('outra', hash)).toBe(false);
    expect(await conferirSenha(SENHA, 'lixo')).toBe(false);
    expect(hash).not.toContain(SENHA);
  });
});

describe('painel desligado', () => {
  it('sem ADMIN_ATIVO as rotas não existem', async () => {
    h = await makeHarness({ ASSINATURAS_ARQUIVO: arquivo });
    const r = await h.app.inject({ method: 'POST', url: '/admin/api/entrar', headers, payload: '{}' });
    expect(r.statusCode).toBe(404);
  });
  it('ADMIN_ATIVO sem credenciais ou sem arquivo impede o servidor de subir', async () => {
    await expect(makeHarness({ ADMIN_ATIVO: 'true', ASSINATURAS_ARQUIVO: arquivo })).rejects.toThrow(/ADMIN_CREDENCIAIS/);
    await expect(makeHarness({ ADMIN_ATIVO: 'true', ADMIN_CREDENCIAIS: `ana:${hash}` })).rejects.toThrow(/ASSINATURAS_ARQUIVO/);
    await expect(makeHarness({ ADMIN_ATIVO: 'true', ASSINATURAS_ARQUIVO: arquivo, ADMIN_CREDENCIAIS: 'ana:texto-puro' })).rejects.toThrow(/usuario:hash/);
  });
});

describe('login do admin', () => {
  it('entra com a senha certa; recusa a errada com a mesma mensagem para usuário inexistente', async () => {
    const { app } = await subir();
    const ok = await entrarAdmin(app);
    expect(ok.res.statusCode).toBe(200);
    const errada = await entrarAdmin(app, 'ana', 'senha-errada-aaaa');
    const inexistente = await entrarAdmin(app, 'ninguem', 'senha-errada-aaaa');
    expect(errada.res.statusCode).toBe(401);
    expect(inexistente.res.json()).toEqual(errada.res.json());
  });

  it('bloqueia depois de várias falhas', async () => {
    const { app } = await subir();
    for (let i = 0; i < 5; i++) await entrarAdmin(app, 'ana', 'errada-errada-1');
    const r = await entrarAdmin(app, 'ana', SENHA);
    expect(r.res.statusCode).toBe(429);
  });

  it('rejeita origem de outro site e sem sessão não lista nada', async () => {
    const { app } = await subir();
    const fora = await app.inject({ method: 'POST', url: '/admin/api/entrar', headers: { ...headers, origin: 'http://evil.test' }, payload: JSON.stringify({ usuario: 'ana', senha: SENHA }) });
    expect(fora.statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/admin/api/clientes' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/admin/api/auditoria' })).statusCode).toBe(401);
  });

  it('o cookie do cliente comum não vale no painel', async () => {
    const harness = await subir();
    const cliente = await harness.login(CONTA_A);
    const r = await harness.app.inject({ method: 'GET', url: '/admin/api/clientes', cookies: { 'sitrac.adm': cliente.cookie } });
    expect(r.statusCode).toBe(401);
  });
});

describe('gestão de clientes', () => {
  it('lista, suspende e reativa; o cliente suspenso perde o acesso e o outro não', async () => {
    const harness = await subir();
    const { app } = harness;
    const { cookie, csrf } = await entrarAdmin(app);
    const lista = (await get(app, cookie!, '/admin/api/clientes')).json();
    expect(lista.itens.map((c: { empresa: string }) => c.empresa)).toEqual(['Empresa X', 'Empresa Y']);

    const sx = await harness.login(CONTA_A);
    expect((await sx.get('/api/ctrs')).statusCode).toBe(200);
    expect((await post(app, cookie!, csrf, '/admin/api/clientes/situacao', { empresa: 'empresa x', situacao: 'suspensa' })).statusCode).toBe(200);
    harness.clock.now += 6_000;
    expect((await sx.get('/api/ctrs')).statusCode).toBe(403);
    expect((await (await harness.login(CONTA_B)).get('/api/ctrs')).statusCode).toBe(200);

    expect((await post(app, cookie!, csrf, '/admin/api/clientes/situacao', { empresa: 'Empresa X', situacao: 'ativa' })).statusCode).toBe(200);
    harness.clock.now += 6_000;
    expect((await harness.login(CONTA_A).then((s) => s.get('/api/ctrs'))).statusCode).toBe(200);
  });

  it('lista as prefeituras do RCC para o cadastro escolher', async () => {
    const { app } = await subir();
    const { cookie } = await entrarAdmin(app);
    const r = await get(app, cookie!, '/admin/api/prefeituras');
    expect(r.statusCode).toBe(200);
    const codigos = (r.json() as { itens: { codigo: string }[] }).itens.map((p) => p.codigo);
    expect(codigos).toEqual(expect.arrayContaining(['01', '02']));
    expect((await app.inject({ method: 'GET', url: '/admin/api/prefeituras' })).statusCode).toBe(401);
  });

  it('recusa cadastrar um código que não está na lista do RCC', async () => {
    const { app } = await subir();
    const { cookie, csrf } = await entrarAdmin(app);
    const r = await post(app, cookie!, csrf, '/admin/api/clientes/adicionar', { empresa: 'Inventada', prefeitura: '88', usuarios: ['x1'] });
    expect(r.statusCode).toBe(422);
    expect(readFileSync(arquivo, 'utf8')).not.toContain('Inventada');
  });

  it('adiciona, muda vencimento, mexe em usuários e remove', async () => {
    const { app } = await subir();
    const { cookie, csrf } = await entrarAdmin(app);
    const p = (url: string, body: unknown) => post(app, cookie!, csrf, `/admin/api/clientes/${url}`, body);
    expect((await p('adicionar', { empresa: 'Nova', prefeitura: '97', usuarios: ['n1'], vencimento: '2027-01-31' })).statusCode).toBe(200);
    expect((await p('vencimento', { empresa: 'Nova', vencimento: null })).statusCode).toBe(200);
    expect((await p('usuarios', { empresa: 'Nova', adicionar: ['n2'], remover: ['n1'] })).statusCode).toBe(200);
    const nova = (await get(app, cookie!, '/admin/api/clientes')).json().itens.find((c: { empresa: string }) => c.empresa === 'Nova');
    expect(nova.usuarios).toEqual(['n2']);
    expect(nova.vencimento).toBeUndefined();
    expect((await p('remover', { empresa: 'Nova' })).statusCode).toBe(200);
    expect(readFileSync(arquivo, 'utf8')).not.toContain('Nova');
  });

  it('recusa o que deixaria a lista inválida e não grava nada', async () => {
    const { app } = await subir();
    const { cookie, csrf } = await entrarAdmin(app);
    const antes = readFileSync(arquivo, 'utf8');
    const p = (url: string, body: unknown) => post(app, cookie!, csrf, `/admin/api/clientes/${url}`, body);
    expect((await p('adicionar', { empresa: 'empresa x', prefeitura: '09', usuarios: ['z'] })).statusCode).toBe(422); // nome repetido
    expect((await p('adicionar', { empresa: 'Z', prefeitura: '01', usuarios: ['Transportadora'] })).statusCode).toBe(422); // usuário repetido
    expect((await p('usuarios', { empresa: 'Empresa X', remover: ['transportadora'] })).statusCode).toBe(422); // ficaria sem usuário
    expect((await p('situacao', { empresa: 'Inexistente', situacao: 'suspensa' })).statusCode).toBe(404);
    expect((await p('vencimento', { empresa: 'Empresa X', vencimento: '31/12/2026' })).statusCode).toBe(422);
    expect(readFileSync(arquivo, 'utf8')).toBe(antes);
  });

  it('exige o token CSRF nas alterações', async () => {
    const { app } = await subir();
    const { cookie, csrf } = await entrarAdmin(app);
    const r = await post(app, cookie!, csrf, '/admin/api/clientes/remover', { empresa: 'Empresa X' }, false);
    expect(r.statusCode).toBe(403);
    expect(readFileSync(arquivo, 'utf8')).toContain('Empresa X');
  });

  it('grava com permissão restrita e registra a auditoria sem senha', async () => {
    const { app } = await subir();
    const { cookie, csrf } = await entrarAdmin(app);
    await post(app, cookie!, csrf, '/admin/api/clientes/situacao', { empresa: 'Empresa Y', situacao: 'aviso' });
    if (process.platform !== 'win32') expect(statSync(arquivo).mode & 0o077).toBe(0);
    const itens = (await get(app, cookie!, '/admin/api/auditoria')).json().itens as { acao: string; admin: string; empresa?: string }[];
    expect(itens.some((i) => i.acao === 'situacao' && i.empresa === 'Empresa Y' && i.admin === 'ana')).toBe(true);
    expect(JSON.stringify(itens)).not.toContain(SENHA);
    const falho = await entrarAdmin(app, 'ana', 'errada-errada-1');
    expect(falho.res.statusCode).toBe(401);
    const log = (await get(app, cookie!, '/admin/api/auditoria')).json().itens as { acao: string }[];
    expect(log.some((i) => i.acao === 'login-falhou')).toBe(true);
  });

  it('sair encerra a sessão do admin', async () => {
    const { app } = await subir();
    const { cookie, csrf } = await entrarAdmin(app);
    expect((await post(app, cookie!, csrf, '/admin/api/sair', {})).statusCode).toBe(200);
    expect((await get(app, cookie!, '/admin/api/clientes')).statusCode).toBe(401);
  });
});

describe('segundo fator (TOTP)', () => {
  const passoAgora = () => Math.floor(Date.now() / 1000 / 30);
  const tentar = (app: Harness['app'], codigo?: string, senha = SENHA) =>
    app.inject({ method: 'POST', url: '/admin/api/entrar', headers, payload: JSON.stringify({ usuario: 'ana', senha, ...(codigo ? { codigo } : {}) }) });

  it('confere o código, aceita o passo vizinho e recusa o resto', () => {
    const seg = gerarSegredoTotp();
    const agora = Date.now();
    const bom = codigoDoPasso(seg, Math.floor(agora / 1000 / 30));
    expect(conferirTotp(seg, bom, agora)).toBe(Math.floor(agora / 1000 / 30));
    expect(conferirTotp(seg, codigoDoPasso(seg, Math.floor(agora / 1000 / 30) - 1), agora)).toBeDefined();
    expect(conferirTotp(seg, codigoDoPasso(seg, Math.floor(agora / 1000 / 30) - 5), agora)).toBeUndefined();
    expect(conferirTotp(seg, 'abcdef', agora)).toBeUndefined();
  });

  it('bate com o vetor de teste da RFC 6238 (segredo ASCII 12345678901234567890, T=59 s)', () => {
    // base32 de "12345678901234567890"
    expect(codigoDoPasso('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1)).toBe('287082');
  });

  it('com segredo, a senha certa sozinha não entra; com o código certo entra; o mesmo código não vale duas vezes', async () => {
    const seg = gerarSegredoTotp();
    const { app } = await subir({ ADMIN_TOTP: `ana:${seg}` });
    const bom = codigoDoPasso(seg, passoAgora());
    const semCodigo = await tentar(app);
    expect(semCodigo.statusCode).toBe(401);
    expect((await tentar(app, '000000')).statusCode).toBe(401);
    expect((await tentar(app, bom)).statusCode).toBe(200);
    expect((await tentar(app, bom)).statusCode).toBe(401);
  });

  it('código certo com senha errada não entra e a mensagem é a mesma', async () => {
    const seg = gerarSegredoTotp();
    const { app } = await subir({ ADMIN_TOTP: `ana:${seg}` });
    const r = await tentar(app, codigoDoPasso(seg, passoAgora()), 'senha-errada-123');
    expect(r.statusCode).toBe(401);
    expect(r.json()).toMatchObject({ erro: { titulo: 'Usuário, senha ou código não conferem' } });
  });

  it('ADMIN_TOTP inválido ou de usuário desconhecido impede o servidor de subir', async () => {
    await expect(makeHarness({ ASSINATURAS_ARQUIVO: arquivo, ADMIN_ATIVO: 'true', ADMIN_CREDENCIAIS: `ana:${hash}`, ADMIN_TOTP: 'ana:curto' })).rejects.toThrow(/ADMIN_TOTP/);
    await expect(makeHarness({ ASSINATURAS_ARQUIVO: arquivo, ADMIN_ATIVO: 'true', ADMIN_CREDENCIAIS: `ana:${hash}`, ADMIN_TOTP: `bia:${gerarSegredoTotp()}` })).rejects.toThrow(/ADMIN_TOTP/);
  });
});

describe('e-mail do cliente e histórico paginado', () => {
  it('o e-mail é opcional ao cadastrar, é validado e pode ser definido e removido depois', async () => {
    const { app } = await subir();
    const { cookie, csrf } = await entrarAdmin(app);
    const p = (url: string, body: unknown) => post(app, cookie!, csrf, `/admin/api/clientes/${url}`, body);
    const lista = async () => (await get(app, cookie!, '/admin/api/clientes')).json().itens as { empresa: string; email?: string }[];

    expect((await p('adicionar', { empresa: 'Sem Email', prefeitura: '97', usuarios: ['a1'], email: '' })).statusCode).toBe(200);
    expect((await lista()).find((c) => c.empresa === 'Sem Email')?.email).toBeUndefined();
    expect((await p('adicionar', { empresa: 'Com Email', prefeitura: '97', usuarios: ['a2'], email: 'contato@exemplo.com.br' })).statusCode).toBe(200);
    expect((await lista()).find((c) => c.empresa === 'Com Email')?.email).toBe('contato@exemplo.com.br');
    expect((await p('adicionar', { empresa: 'Ruim', prefeitura: '97', usuarios: ['a3'], email: 'isso-nao-e-email' })).statusCode).toBe(422);

    expect((await p('email', { empresa: 'Sem Email', email: 'novo@exemplo.com.br' })).statusCode).toBe(200);
    expect((await lista()).find((c) => c.empresa === 'Sem Email')?.email).toBe('novo@exemplo.com.br');
    expect((await p('email', { empresa: 'Sem Email', email: 'xx' })).statusCode).toBe(422);
    expect((await p('email', { empresa: 'Sem Email', email: '' })).statusCode).toBe(200);
    expect((await lista()).find((c) => c.empresa === 'Sem Email')?.email).toBeUndefined();
    expect((await p('email', { empresa: 'Inexistente', email: 'a@b.co' })).statusCode).toBe(404);

    // o e-mail em si não vai para o histórico
    const log = JSON.stringify((await get(app, cookie!, '/admin/api/auditoria?porPagina=50')).json().itens);
    expect(log).not.toContain('novo@exemplo.com.br');
    expect(log).toContain('"acao":"email"');
  });

  it('o histórico vem em páginas, do mais novo para o mais antigo', async () => {
    const { app } = await subir({ ASSINATURAS_AUDITORIA: path.join(dir, 'aud.jsonl') });
    const { cookie, csrf } = await entrarAdmin(app);
    for (let i = 0; i < 12; i++) await post(app, cookie!, csrf, '/admin/api/clientes/situacao', { empresa: 'Empresa Y', situacao: i % 2 ? 'ativa' : 'aviso' });
    const p1 = (await get(app, cookie!, '/admin/api/auditoria?pagina=1&porPagina=10')).json();
    const p2 = (await get(app, cookie!, '/admin/api/auditoria?pagina=2&porPagina=10')).json();
    expect(p1.total).toBe(13); // login + 12 alterações
    expect(p1.itens).toHaveLength(10);
    expect(p2.itens).toHaveLength(3);
    expect(p2.itens.at(-1).acao).toBe('login');
    expect((await get(app, cookie!, '/admin/api/auditoria?porPagina=500')).statusCode).toBe(422);
  });
});
