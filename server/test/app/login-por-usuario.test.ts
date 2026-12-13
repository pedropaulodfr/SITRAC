import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { SessaoDTO } from '@shared/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeHarness, ORIGIN, type Harness } from '../helpers/app-harness';

/** Login sem escolher prefeitura: com a lista de assinaturas ligada, cada login já está vinculado a uma prefeitura. */
let dir: string;
let arquivo: string;
let h: Harness | undefined;

const headers = { origin: ORIGIN, 'content-type': 'application/json' };
const entrar = (corpo: Record<string, string>) => h!.app.inject({ method: 'POST', url: '/api/sessao/entrar', headers, payload: JSON.stringify(corpo) });

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'sitrac-login-'));
  arquivo = path.join(dir, 'a.json');
  writeFileSync(
    arquivo,
    JSON.stringify({
      clientes: [
        { empresa: 'Empresa X', prefeitura: '01', usuarios: ['transportadora'], situacao: 'ativa' },
        { empresa: 'Empresa Y', prefeitura: '02', usuarios: ['outra-empresa'], situacao: 'ativa' },
        // o mesmo login (fictício) cadastrado em duas prefeituras
        { empresa: 'Grupo Z Norte', prefeitura: '01', usuarios: ['dupla'], situacao: 'ativa' },
        { empresa: 'Grupo Z Sul', prefeitura: '02', usuarios: ['dupla'], situacao: 'ativa' },
      ],
    }),
  );
});
afterEach(async () => {
  await h?.close();
  h = undefined;
  rmSync(dir, { recursive: true, force: true });
});

const subir = async (extra: Record<string, string> = {}) => {
  h = await makeHarness({ ASSINATURAS_ARQUIVO: arquivo, ...extra });
  // conta fictícia que existe nas duas prefeituras do mock, com a mesma senha
  const contas = (h.mock as unknown as { accounts: { cityCode: string; username: string; password: string; prefix: string }[] }).accounts;
  contas.push({ cityCode: '01', username: 'dupla', password: 'demo1234', prefix: 'D1' }, { cityCode: '02', username: 'dupla', password: 'demo1234', prefix: 'D2' });
  h.mock.reset();
  return h;
};

describe('login sem prefeitura (assinaturas ligadas)', () => {
  it('a saúde avisa que a prefeitura não precisa ser escolhida', async () => {
    await subir();
    const res = await h!.app.inject({ method: 'GET', url: '/api/saude' });
    expect((res.json() as { escolhePrefeitura: boolean }).escolhePrefeitura).toBe(false);
  });

  it('sem a lista de assinaturas a prefeitura continua sendo escolhida na tela', async () => {
    h = await makeHarness();
    const res = await h.app.inject({ method: 'GET', url: '/api/saude' });
    expect((res.json() as { escolhePrefeitura: boolean }).escolhePrefeitura).toBe(true);
    const sem = await entrar({ username: 'transportadora', password: 'demo1234' });
    expect(sem.statusCode).toBe(422);
  });

  it('um login numa só prefeitura entra direto e a sessão já sabe qual é', async () => {
    await subir();
    const res = await entrar({ username: 'transportadora', password: 'demo1234' });
    expect(res.statusCode).toBe(200);
    const sessao = res.json() as SessaoDTO;
    expect(sessao.autenticado).toBe(true);
    expect(sessao.prefeitura?.codigo).toBe('01');
    expect(res.cookies.length).toBe(1);
  });

  it('senha errada e usuário fora da lista recebem exatamente a mesma resposta', async () => {
    await subir();
    const errada = await entrar({ username: 'transportadora', password: 'errada-123' });
    const fora = await entrar({ username: 'ninguem-aqui', password: 'demo1234' });
    expect(errada.statusCode).toBe(401);
    expect(fora.statusCode).toBe(401);
    expect(fora.json()).toEqual(errada.json());
    expect(errada.cookies.length).toBe(0);
  });

  it('o mesmo login em duas prefeituras: nenhuma sessão ainda, a lista traz as prefeituras do login', async () => {
    await subir();
    const res = await entrar({ username: 'dupla', password: 'demo1234' });
    expect(res.statusCode).toBe(200);
    const corpo = res.json() as SessaoDTO;
    expect(corpo.autenticado).toBe(false);
    expect(corpo.escolherPrefeitura?.map((p) => p.codigo).sort()).toEqual(['01', '02']);
    expect(res.cookies.length).toBe(0);
    expect(corpo.csrfToken).toBeUndefined();
  });

  it('o login está em duas prefeituras mas o RCC só aceita a senha numa: a escolha aparece com as duas', async () => {
    await subir();
    const contas = (h!.mock as unknown as { accounts: { cityCode: string; username: string; password: string }[] }).accounts;
    const sul = contas.find((c) => c.cityCode === '02' && c.username === 'dupla');
    if (sul) sul.password = 'outra-senha-9';
    h!.mock.reset();
    const res = await entrar({ username: 'dupla', password: 'demo1234' });
    const corpo = res.json() as SessaoDTO;
    expect(corpo.autenticado).toBe(false);
    expect(corpo.escolherPrefeitura?.map((p) => p.codigo).sort()).toEqual(['01', '02']);
    expect(res.cookies.length).toBe(0);
    // escolhendo a prefeitura onde a senha não vale, o RCC recusa
    expect((await entrar({ cityCode: '02', username: 'dupla', password: 'demo1234' })).statusCode).toBe(401);
    expect((await entrar({ cityCode: '01', username: 'dupla', password: 'demo1234' })).statusCode).toBe(200);
  });

  it('com a prefeitura escolhida o login conclui', async () => {
    await subir();
    const res = await entrar({ cityCode: '02', username: 'dupla', password: 'demo1234' });
    expect(res.statusCode).toBe(200);
    const sessao = res.json() as SessaoDTO;
    expect(sessao.autenticado).toBe(true);
    expect(sessao.prefeitura?.codigo).toBe('02');
  });

  it('escolher uma prefeitura em que o login não existe continua recusado', async () => {
    await subir();
    const res = await entrar({ cityCode: '02', username: 'transportadora', password: 'demo1234' });
    expect(res.statusCode).toBe(401);
  });

  it('assinatura suspensa bloqueia mesmo sem escolher prefeitura', async () => {
    writeFileSync(arquivo, JSON.stringify({ clientes: [{ empresa: 'Empresa X', prefeitura: '01', usuarios: ['transportadora'], situacao: 'suspensa' }] }));
    await subir();
    const res = await entrar({ username: 'transportadora', password: 'demo1234' });
    expect(res.statusCode).toBe(403);
    expect(res.cookies.length).toBe(0);
  });

  it('várias tentativas erradas pausam o login (mesmo sem prefeitura)', async () => {
    await subir();
    let ultimo = 0;
    for (let i = 0; i < 12; i++) ultimo = (await entrar({ username: 'transportadora', password: `errada-${i}-xyz` })).statusCode;
    expect(ultimo).toBe(429);
  });
});
