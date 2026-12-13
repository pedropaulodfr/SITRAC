import { expect, type Page } from '@playwright/test';
import { CONTA } from './mock';
import type { MockAccount } from '../../tools/mock-rcc/core';

export const APP_ORIGIN = process.env['E2E_BASE_URL'] ?? 'http://localhost:3100';

/** Entra pela API (rápido) e deixa o cookie de sessão no navegador do teste. Use quando o login não é o assunto do teste. */
export async function entrarPelaApi(page: Page, conta: MockAccount = CONTA): Promise<void> {
  const resposta = await page.request.post('/api/sessao/entrar', {
    data: { cityCode: conta.cityCode, username: conta.username, password: conta.password },
    headers: { origin: APP_ORIGIN },
  });
  expect(resposta.ok(), 'login pela API').toBeTruthy();
}

/** Entra pela tela, como a pessoa faria. */
export async function entrarPelaTela(page: Page, conta: MockAccount = CONTA, nomeDaPrefeitura: RegExp = /Prefeitura Modelo/): Promise<void> {
  await page.goto('/');
  await page.getByRole('link', { name: nomeDaPrefeitura }).first().click();
  await page.getByLabel('Usuário').fill(conta.username);
  await page.getByLabel('Senha', { exact: true }).fill(conta.password);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Painel' })).toBeVisible();
}

/** Token CSRF da sessão atual (para chamar a API "na mão" nos testes de segurança). */
export async function tokenCsrf(page: Page): Promise<string> {
  const r = await page.request.get('/api/sessao');
  const corpo = (await r.json()) as { csrfToken?: string };
  expect(corpo.csrfToken, 'csrfToken na sessão').toBeTruthy();
  return corpo.csrfToken as string;
}

/**
 * Cartão de uma situação no painel. O nome do link é o texto que está escrito nele: a situação, a explicação e o número
 * ("Em obra A caçamba foi enviada e está na obra. 5 CTRs"). Aqui conferimos o começo (a situação) e o fim (o número).
 */
export function cartaoDaSituacao(page: Page, situacao: string, quantidade: number) {
  const unidade = quantidade === 1 ? 'CTR' : 'CTRs';
  const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return page.getByRole('link', { name: new RegExp(`^${escapar(situacao)}\\b.*\\b${quantidade} ${unidade}$`) });
}
