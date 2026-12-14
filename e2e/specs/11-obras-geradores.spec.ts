import { expect, test, type Page } from '@playwright/test';
import { entrarPelaApi } from '../support/app';
import { resetarMock } from '../support/mock';

const PNG_VAZIO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

test.beforeEach(async ({ page }) => {
  await resetarMock();
  await entrarPelaApi(page);
  // Nenhum teste pede imagens de mapa ao OpenStreetMap de verdade.
  await page.route('https://tile.openstreetmap.org/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG_VAZIO }));
});

async function abrirPrimeiro(page: Page, tipo: 'Obras' | 'Geradores') {
  await page.goto('/painel');
  await page.getByRole('link', { name: tipo === 'Obras' ? 'Ver obras' : 'Ver geradores' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Obras e geradores' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Total geral' })).toBeVisible();
  const primeiro = page.locator('a.card-row').first();
  await expect(primeiro).toBeVisible();
  return primeiro;
}

test('o painel leva às obras e aos geradores, com o total geral e todas as situações', async ({ page }) => {
  await abrirPrimeiro(page, 'Obras');
  const geral = page.getByRole('region', { name: 'Total geral' });
  await expect(geral.getByText('Total de CTRs')).toBeVisible();
  for (const nome of ['Pendente de envio', 'Em obra', 'Em trânsito']) await expect(geral.getByText(nome, { exact: true })).toBeVisible();
  // As abas trocam entre obras e geradores, e a aba atual fica marcada.
  await page.getByRole('link', { name: 'Geradores', exact: true }).click();
  await expect(page).toHaveURL(/\/locais\/geradores$/);
  await expect(page.getByRole('link', { name: 'Geradores', exact: true })).toHaveAttribute('aria-current', 'page');
});

test('a obra abre com os dados, o mapa, os totais por situação e as CTRs', async ({ page }) => {
  const primeiro = await abrirPrimeiro(page, 'Obras');
  await primeiro.click();
  await expect(page).toHaveURL(/\/locais\/obras\/o[0-9a-f]+$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Totais de CTRs' })).toBeVisible();
  await expect(page.getByText('Total de CTRs')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Mapa com a localização da obra' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Geradores desta obra' })).toBeVisible();
  // A CTR da lista leva à tela da CTR.
  await page.getByRole('region', { name: 'CTRs' }).locator('a.card-row').first().click();
  await expect(page).toHaveURL(/\/ctrs\/[^/]+$/);
});

test('do gerador se chega às obras dele e volta', async ({ page }) => {
  const primeiro = await abrirPrimeiro(page, 'Geradores');
  await primeiro.click();
  await expect(page).toHaveURL(/\/locais\/geradores\/[a-z0-9-]+$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Obras deste gerador' })).toBeVisible();
  await page.getByRole('region', { name: 'Obras deste gerador' }).locator('a.card-row').first().click();
  await expect(page).toHaveURL(/\/locais\/obras\/o[0-9a-f]+$/);
  await page.getByRole('link', { name: /Voltar para obras/ }).click();
  await expect(page).toHaveURL(/\/locais\/obras$/);
});

test('a busca filtra a lista, e um endereço inexistente mostra o aviso', async ({ page }) => {
  await abrirPrimeiro(page, 'Obras');
  await page.getByLabel('Buscar').fill('zzzzzz');
  await expect(page.getByText(/Nenhum resultado para/)).toBeVisible();
  await page.getByLabel('Buscar').fill('');
  await expect(page.locator('a.card-row').first()).toBeVisible();
});

test('obra que não existe mostra o aviso, sem quebrar a tela', async ({ page }) => {
  await page.goto('/locais/obras/oinexistente');
  await expect(page.getByText('Obra não encontrada')).toBeVisible();
  await page.goto('/locais/clientes');
  await expect(page).toHaveURL(/\/locais\/obras$/);
});
