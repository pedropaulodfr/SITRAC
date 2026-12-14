import { DEFAULT_ACCOUNTS, type InjectMode, type MockAccount } from '../../tools/mock-rcc/core';

/** O RCC simulado do E2E (ver playwright.config.ts). */
export const MOCK_URL = process.env['E2E_MOCK_URL'] ?? 'http://127.0.0.1:4110';

/** Contas FICTÍCIAS do simulado (só valem lá). A fonte é o próprio simulado, para não repetir valores em mais lugares. */
export const CONTA: MockAccount = DEFAULT_ACCOUNTS[0] as MockAccount;
export const OUTRA_CONTA: MockAccount = DEFAULT_ACCOUNTS[1] as MockAccount;

export async function resetarMock(): Promise<void> {
  const r = await fetch(`${MOCK_URL}/__mock/reset`, { method: 'POST' });
  if (!r.ok) throw new Error(`reset do simulado falhou: ${r.status}`);
}

export async function injetarFalha(spec: { method?: string; mode: InjectMode; times?: number; ms?: number }): Promise<void> {
  const r = await fetch(`${MOCK_URL}/__mock/inject`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(spec) });
  if (!r.ok) throw new Error(`injeção no simulado falhou: ${r.status}`);
}

export type EstadoMock = { contas: Record<string, Record<string, number>>; chamadas: number };
export async function estadoMock(): Promise<EstadoMock> {
  const r = await fetch(`${MOCK_URL}/__mock/estado`);
  return (await r.json()) as EstadoMock;
}

/** O destino "baixa" uma CTR no RCC simulado (muda a situação), como acontece no RCC real fora do SITRAC. */
export async function moverCtrNoMock(conta: MockAccount, numero: string, grupo: string): Promise<void> {
  const r = await fetch(`${MOCK_URL}/__mock/mover`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ conta: `${conta.cityCode}:${conta.username}`, numero, grupo }) });
  if (!r.ok) throw new Error(`mover CTR no simulado falhou: ${r.status}`);
}

/** Quantas CTRs a conta tem numa situação, segundo o próprio simulado (a "verdade" que a tela precisa refletir). */
export async function contagemNoMock(conta: MockAccount, situacao: string): Promise<number> {
  const estado = await estadoMock();
  return estado.contas[`${conta.cityCode}:${conta.username}`]?.[situacao] ?? 0;
}

/** Faz o Nominatim simulado responder "nada encontrado" (ou voltar ao normal). */
export async function geocodeSemResultado(vazio: boolean): Promise<void> {
  const r = await fetch(`${MOCK_URL}/__mock/geocode`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ vazio }) });
  if (!r.ok) throw new Error(`ajuste do mapa no simulado falhou: ${r.status}`);
}
