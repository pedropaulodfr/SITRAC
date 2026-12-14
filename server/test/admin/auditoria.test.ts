import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Auditoria, ipAnonimo } from '../../src/admin/auditoria';

const DIA = 86_400_000;

describe('ipAnonimo', () => {
  it('IPv4 perde o último número', () => {
    expect(ipAnonimo('203.0.113.77')).toBe('203.0.113.0');
  });
  it('IPv4 dentro de IPv6 também', () => {
    expect(ipAnonimo('::ffff:203.0.113.77')).toBe('203.0.113.0');
  });
  it('IPv6 guarda só os 3 primeiros grupos', () => {
    expect(ipAnonimo('2001:db8:abcd:1234:5678:9abc:def0:1111')).toBe('2001:db8:abcd::');
  });
  it('texto que não é IP não é guardado', () => {
    expect(ipAnonimo('<script>')).toBe('desconhecido');
    expect(ipAnonimo('')).toBe('desconhecido');
  });
});

describe('retenção da auditoria', () => {
  let pasta: string;
  let arquivo: string;
  beforeEach(() => {
    pasta = mkdtempSync(path.join(tmpdir(), 'sitrac-aud-'));
    arquivo = path.join(pasta, 'auditoria.jsonl');
  });
  afterEach(() => rmSync(pasta, { recursive: true, force: true }));

  const linha = (em: number, acao: string) => JSON.stringify({ em: new Date(em).toISOString(), admin: 'ana', acao, ip: '203.0.113.0' });

  it('apaga na partida o que passou da retenção e mantém o resto', () => {
    const agora = Date.parse('2026-12-13T12:00:00Z');
    writeFileSync(arquivo, [linha(agora - 200 * DIA, 'velho'), linha(agora - 10 * DIA, 'novo'), 'lixo'].join('\n') + '\n');
    new Auditoria(arquivo, () => agora, 180);
    const texto = readFileSync(arquivo, 'utf8');
    expect(texto).toContain('novo');
    expect(texto).not.toContain('velho');
    expect(texto).not.toContain('lixo');
  });

  it('poda de novo depois de um dia, ao registrar', () => {
    let agora = Date.parse('2026-12-13T12:00:00Z');
    const a = new Auditoria(arquivo, () => agora, 30);
    a.registrar({ admin: 'ana', acao: 'primeiro', ip: '203.0.113.0' });
    agora += 31 * DIA;
    a.registrar({ admin: 'ana', acao: 'segundo', ip: '203.0.113.0' });
    const acoes = a.recentes().map((r) => r.acao);
    expect(acoes).toEqual(['segundo']);
  });

  it('sem retenção configurada, não apaga nada', () => {
    const agora = Date.parse('2026-12-13T12:00:00Z');
    writeFileSync(arquivo, `${linha(agora - 900 * DIA, 'antigo')}\n`);
    new Auditoria(arquivo, () => agora);
    expect(readFileSync(arquivo, 'utf8')).toContain('antigo');
  });
});
