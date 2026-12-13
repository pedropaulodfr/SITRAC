import { expect, test } from '@playwright/test';
import { entrarPelaApi } from '../support/app';
import { resetarMock } from '../support/mock';

test.beforeEach(async () => {
  await resetarMock();
});

test('o modo claro é o padrão, o botão troca para o escuro e a escolha fica salva', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' }); // o sistema escuro NÃO muda o padrão
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-tema', 'claro');
  await page.getByRole('button', { name: 'Mudar para o modo escuro' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-tema', 'escuro');

  await entrarPelaApi(page);
  await page.goto('/emitir/convencional');
  await expect(page.locator('html')).toHaveAttribute('data-tema', 'escuro'); // valeu depois de recarregar
  const fundo = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(fundo).not.toBe('rgb(241, 246, 245)');
  await expect(page.getByRole('heading', { level: 1, name: 'Emitir CTR convencional' })).toBeVisible();
  await page.getByLabel('CPF ou CNPJ').focus();
  await page.getByRole('button', { name: 'Conferir os dados' }).click();
  if (process.env['SHOT']) await page.screenshot({ path: `${process.env['SHOT']}/escuro-emitir.png`, fullPage: false });

  await page.getByRole('button', { name: 'Mudar para o modo claro' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-tema', 'claro');
});
