import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Assinaturas, lerArquivo, type Arquivo } from '../../src/assinaturas/assinaturas';
import { CONTA_A, CONTA_B, makeHarness, ORIGIN, type Harness } from '../helpers/app-harness';

const lista = (clientes: Arquivo['clientes']): string => JSON.stringify({ clientes });
const X = { empresa: 'Transportadora X', prefeitura: '01', usuarios: ['transportadora'], situacao: 'ativa' as const };
const Y = { empresa: 'Transportadora Y', prefeitura: '02', usuarios: ['outra-empresa'], situacao: 'ativa' as const };

let dir: string;
let arquivo: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'sitrac-ass-'));
  arquivo = path.join(dir, 'a.json');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('Assinaturas (regras)', () => {
  it('sem arquivo o controle fica desligado e todos entram', () => {
    expect(new Assinaturas({ carenciaDias: 5 }).consultar('01', 'qualquer')).toEqual({ liberado: true, situacao: 'desligado' });
  });

  it('empresa fora da lista é bloqueada; usuário ignora maiúsculas', () => {
    writeFileSync(arquivo, lista([X]));
    const a = new Assinaturas({ arquivo, carenciaDias: 5 });
    expect(a.consultar('01', ' Transportadora ').liberado).toBe(true);
    expect(a.consultar('01', 'outro')).toMatchObject({ liberado: false, situacao: 'sem-contrato' });
    expect(a.consultar('02', 'transportadora')).toMatchObject({ liberado: false });
  });

  it('suspensa bloqueia, aviso deixa entrar com mensagem', () => {
    writeFileSync(arquivo, lista([{ ...X, situacao: 'suspensa' }, { ...Y, situacao: 'aviso' }]));
    const a = new Assinaturas({ arquivo, carenciaDias: 5 });
    expect(a.consultar('01', 'transportadora')).toMatchObject({ liberado: false, situacao: 'suspensa' });
    expect(a.consultar('02', 'outra-empresa')).toMatchObject({ liberado: true, situacao: 'aviso' });
  });

  it('vencimento: vale até o fim do dia, avisa na carência e bloqueia depois', () => {
    writeFileSync(arquivo, lista([{ ...X, vencimento: '2026-12-10' }]));
    const dia = (d: number) => Date.UTC(2026, 11, d, 12);
    const em = (d: number) => new Assinaturas({ arquivo, carenciaDias: 5, now: () => dia(d) }).consultar('01', 'transportadora');
    expect(em(10)).toMatchObject({ liberado: true, situacao: 'ativa' });
    expect(em(11)).toMatchObject({ liberado: true, situacao: 'aviso' });
    expect(em(15)).toMatchObject({ liberado: true, situacao: 'aviso' });
    expect(em(16)).toMatchObject({ liberado: false, situacao: 'vencida' });
  });

  it('recarrega quando o arquivo muda e mantém a última lista boa se ele quebrar', () => {
    writeFileSync(arquivo, lista([X]));
    let agora = 1_000_000;
    const a = new Assinaturas({ arquivo, carenciaDias: 5, now: () => agora, recargaMs: 1 });
    expect(a.consultar('01', 'transportadora').liberado).toBe(true);
    agora += 10;
    writeFileSync(arquivo, lista([{ ...X, situacao: 'suspensa' }]));
    expect(a.consultar('01', 'transportadora').liberado).toBe(false);
    agora += 10;
    writeFileSync(arquivo, '{ quebrado');
    expect(a.consultar('01', 'transportadora').liberado).toBe(false); // continua a última válida
  });

  it('recusa arquivo ruim na partida e usuário repetido', () => {
    writeFileSync(arquivo, '{ quebrado');
    expect(() => new Assinaturas({ arquivo, carenciaDias: 5 })).toThrow(/JSON/);
    expect(() => lerArquivo(lista([X, { ...Y, prefeitura: '01', usuarios: ['TRANSPORTADORA'] }]))).toThrow(/mais de uma vez/);
    expect(() => new Assinaturas({ arquivo: path.join(dir, 'nao-existe.json'), carenciaDias: 5 })).toThrow(/não encontrado/);
  });
});

describe('Assinaturas (API)', () => {
  let h: Harness;
  afterEach(() => h?.close());

  const subir = async (clientes: Arquivo['clientes']) => {
    writeFileSync(arquivo, lista(clientes));
    h = await makeHarness({ ASSINATURAS_ARQUIVO: arquivo });
  };
  const entrar = (conta: typeof CONTA_A) =>
    h.app.inject({ method: 'POST', url: '/api/sessao/entrar', headers: { origin: ORIGIN, 'content-type': 'application/json' }, payload: JSON.stringify(conta) });

  it('suspender X não afeta Y', async () => {
    await subir([{ ...X, situacao: 'suspensa' }, Y]);
    const x = await entrar(CONTA_A);
    expect(x.statusCode).toBe(403);
    expect(x.json().erro.tipo).toBe('assinatura');
    expect(x.cookies).toHaveLength(0);
    expect((await entrar(CONTA_B)).statusCode).toBe(200);
  });

  it('senha errada continua dando erro de credencial, sem revelar quem é cliente', async () => {
    await subir([{ ...X, situacao: 'suspensa' }]);
    const r = await entrar({ ...CONTA_A, password: 'errada' });
    expect(r.statusCode).toBe(401);
  });

  it('suspensão no meio da sessão derruba o acesso no pedido seguinte', async () => {
    await subir([X, Y]);
    const s = await h.login(CONTA_A);
    expect((await s.get('/api/ctrs')).statusCode).toBe(200);
    writeFileSync(arquivo, lista([{ ...X, situacao: 'suspensa' }, Y]));
    h.clock.now += 6_000; // passa o intervalo de releitura
    const r = await s.get('/api/ctrs');
    expect(r.statusCode).toBe(403);
    expect(r.json().erro.tipo).toBe('assinatura');
    const sessao = await s.get('/api/sessao');
    expect(sessao.json().autenticado).toBe(false);
    const y = await h.login(CONTA_B);
    expect((await y.get('/api/ctrs')).statusCode).toBe(200);
  });

  it('aviso aparece em /api/sessao', async () => {
    await subir([{ ...X, situacao: 'aviso' }]);
    const s = await h.login(CONTA_A);
    const j = (await s.get('/api/sessao')).json();
    expect(j.autenticado).toBe(true);
    expect(j.assinatura.situacao).toBe('aviso');
  });
});
