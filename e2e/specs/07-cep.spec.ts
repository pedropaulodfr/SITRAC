import { expect, test } from '@playwright/test';
import { entrarPelaApi } from '../support/app';
import { resetarMock } from '../support/mock';

/** O CEP 20040-020 existe no "ViaCEP" do mock (tools/mock-rcc/main.ts); o 01001-000 não. */
test.beforeEach(async ({ page }) => {
  await resetarMock();
  await entrarPelaApi(page);
  await page.goto('/emitir/convencional');
});

test('digitar o CEP preenche rua, bairro e cidade do gerador e da obra, e tudo continua editável', async ({ page }) => {
  const gerador = page.locator('fieldset', { hasText: 'Gerador do resíduo' });
  await gerador.getByLabel('CEP').fill('20040-020');
  await expect(gerador.getByLabel('Rua')).toHaveValue('Rua Modelo');
  await expect(gerador.getByLabel('Bairro')).toHaveValue('Centro Modelo');
  await expect(gerador.getByLabel('Cidade')).toHaveValue('Cidade Modelo');

  // a pessoa corrige o que quiser, e isso não é desfeito
  await gerador.getByLabel('Rua').fill('Rua que eu prefiro');
  await expect(gerador.getByLabel('Rua')).toHaveValue('Rua que eu prefiro');

  const obra = page.locator('fieldset', { hasText: 'Obra' }).last();
  await obra.getByLabel('CEP').fill('20040-020');
  await expect(obra.getByLabel('Rua')).toHaveValue('Rua Modelo');
  await expect(obra.getByLabel('Cidade')).toHaveValue('Cidade Modelo');
});

test('CEP que não existe avisa e deixa escrever o endereço à mão', async ({ page }) => {
  const gerador = page.locator('fieldset', { hasText: 'Gerador do resíduo' });
  await gerador.getByLabel('CEP').fill('01001-000');
  await expect(gerador.getByText(/Não achamos esse CEP/)).toBeVisible();
  await gerador.getByLabel('Rua').fill('Rua de Teste');
  await expect(gerador.getByLabel('Rua')).toHaveValue('Rua de Teste');
});

test('o botão "último gerador" aparece depois de emitir uma CTR e preenche a seção do gerador', async ({ page }) => {
  await expect(page.getByRole('button', { name: /último gerador/ })).toHaveCount(0);

  await page.getByLabel('Tipo de equipamento').selectOption({ label: 'Caçamba 5m' });
  await page.getByLabel('Tipo de resíduo').selectOption({ index: 1 });
  await page.getByLabel('Volume').fill('4');
  await page.getByLabel('CPF ou CNPJ').fill('529.982.247-25');
  await page.getByLabel(/Nome ou razão social/).first().fill('Gerador de Teste Ltda');
  const gerador = page.locator('fieldset', { hasText: 'Gerador do resíduo' });
  await gerador.getByLabel('CEP').fill('20040-020');
  await expect(gerador.getByLabel('Rua')).toHaveValue('Rua Modelo');
  await gerador.getByLabel('Rua').fill('Rua Corrigida');
  await gerador.getByLabel('Número', { exact: true }).fill('100');
  await page.getByLabel('A obra fica no mesmo endereço do gerador').check();
  await page.getByRole('button', { name: 'Conferir os dados' }).click();
  await page.getByRole('button', { name: 'Emitir a CTR no RCC' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'CTR emitida' })).toBeVisible();

  await page.getByRole('button', { name: 'Emitir outra CTR' }).click();
  await expect(gerador.getByLabel('CPF ou CNPJ')).toHaveValue('');
  await page.getByRole('button', { name: 'Usar os dados do último gerador' }).click();
  await expect(gerador.getByLabel('CPF ou CNPJ')).toHaveValue('529.982.247-25');
  await expect(gerador.getByLabel(/Nome ou razão social/)).toHaveValue('Gerador de Teste Ltda');
  await expect(gerador.getByLabel('Rua')).toHaveValue('Rua Corrigida'); // o endereço salvo não é refeito pela busca do CEP
  await expect(gerador.getByLabel('Número', { exact: true })).toHaveValue('100');

  // ao sair, os dados do gerador não ficam no navegador
  await page.getByRole('button', { name: /Sair/ }).first().click();
  expect(await page.evaluate(() => window.localStorage.getItem('sitrac.ultimoGerador.v1'))).toBeNull();
});
