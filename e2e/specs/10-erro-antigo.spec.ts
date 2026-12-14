import { expect, test, type Page } from '@playwright/test';
import { entrarPelaApi } from '../support/app';
import { resetarMock } from '../support/mock';

test.beforeEach(async ({ page }) => {
  await resetarMock();
  await entrarPelaApi(page);
  await page.goto('/emitir/convencional');
});

async function preencher(page: Page, volume: string) {
  await page.getByLabel('Tipo de equipamento').selectOption({ label: 'Caçamba 5m' });
  await page.getByLabel('Tipo de resíduo').selectOption({ index: 1 });
  await page.getByLabel('Volume').fill(volume);
  await page.getByLabel('CPF ou CNPJ').fill('529.982.247-25');
  const gerador = page.locator('fieldset', { hasText: 'Gerador do resíduo' });
  await gerador.getByLabel('CEP').fill('20040-020');
  await expect(gerador.getByLabel('Rua')).toHaveValue('Rua Modelo');
  await gerador.getByLabel('Número', { exact: true }).fill('100');
  await page.getByLabel('A obra fica no mesmo endereço do gerador').check();
}

test('depois de um erro do RCC, corrigir o volume faz o erro antigo sumir, no formulário e na conferência', async ({ page }) => {
  await preencher(page, '99');
  await page.getByRole('button', { name: 'Conferir os dados' }).click();
  await page.getByRole('button', { name: 'Emitir a CTR no RCC' }).click();

  // o RCC recusa: volta ao formulário com o aviso e o erro no campo
  const aviso = page.getByText('Volume maior que a caçamba');
  await expect(aviso).toBeVisible();
  await expect(page.getByText(/Diminua o volume/).first()).toBeVisible();

  // ao corrigir o volume, nada do erro antigo continua na tela
  await page.getByLabel('Volume').fill('1');
  await expect(aviso).toHaveCount(0);
  await expect(page.getByText(/Diminua o volume/)).toHaveCount(0);

  // e a conferência também vem limpa
  await page.getByRole('button', { name: 'Conferir os dados' }).click();
  await expect(page.getByRole('button', { name: 'Emitir a CTR no RCC' })).toBeVisible();
  await expect(page.getByText('Volume maior que a caçamba')).toHaveCount(0);

  // e com o volume certo a CTR sai
  await page.getByRole('button', { name: 'Emitir a CTR no RCC' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'CTR emitida' })).toBeVisible();
});

test('voltar da conferência depois do erro e avançar de novo não mostra o erro antigo', async ({ page }) => {
  await preencher(page, '99');
  await page.getByRole('button', { name: 'Conferir os dados' }).click();
  await page.getByRole('button', { name: 'Emitir a CTR no RCC' }).click();
  await expect(page.getByText('Volume maior que a caçamba')).toBeVisible();

  await page.getByLabel('Volume').fill('2');
  await page.getByRole('button', { name: 'Conferir os dados' }).click();
  await expect(page.getByText('Volume maior que a caçamba')).toHaveCount(0);
  await page.getByRole('button', { name: 'Voltar e corrigir' }).click();
  await expect(page.getByText('Volume maior que a caçamba')).toHaveCount(0);
});
