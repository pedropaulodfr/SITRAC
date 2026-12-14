import { expect, test } from '@playwright/test';
import { entrarPelaApi } from '../support/app';
import { resetarMock } from '../support/mock';

const PNG_VAZIO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

test.beforeEach(async ({ page }) => {
  await resetarMock();
  await entrarPelaApi(page);
  await page.route('https://tile.openstreetmap.org/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG_VAZIO }));
});

test('o painel leva ao mapa, que abre nas caçambas em obra e vai enchendo de pontos', async ({ page }) => {
  await page.goto('/painel');
  await page.getByRole('link', { name: 'Ver caçambas no mapa' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Caçambas no mapa' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Em obra' })).toHaveAttribute('aria-pressed', 'true');

  // Os endereços são localizados devagar, em segundo plano: os pontos chegam aos poucos.
  const lista = page.getByRole('region', { name: /^Obras no mapa/ });
  await expect(lista).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('region', { name: 'Mapa com a localização das obras' }).locator('.mapa-ponto').first()).toBeVisible({ timeout: 30_000 });
  // Quando termina, o aviso de progresso some.
  await expect(page.getByText(/Localizando as obras no mapa/)).toBeHidden({ timeout: 40_000 });
  await expect(page.getByText(/Contorno tracejado/)).toBeVisible();
  await expect(page.getByRole('link', { name: /colaboradores do OpenStreetMap/ })).toHaveAttribute('href', /openstreetmap\.org\/copyright/);
});

test('escolher uma obra mostra os detalhes e leva à tela dela; o filtro troca a situação', async ({ page }) => {
  await page.goto('/mapa');
  const lista = page.getByRole('region', { name: /^Obras no mapa/ });
  await expect(lista).toBeVisible({ timeout: 30_000 });
  await lista.getByRole('button').first().click();
  const painel = page.getByRole('region', { name: /./, exact: false }).filter({ has: page.getByRole('link', { name: 'Ver a obra e as CTRs' }) });
  await expect(painel).toBeVisible();
  await painel.getByRole('button', { name: 'Fechar' }).click();
  await expect(painel).toBeHidden();

  await lista.getByRole('button').first().click();
  await page.getByRole('link', { name: 'Ver a obra e as CTRs' }).click();
  await expect(page).toHaveURL(/\/locais\/obras\/o[0-9a-f]+$/);

  await page.goBack();
  await page.getByRole('button', { name: 'Pendente de envio' }).click();
  await expect(page.getByRole('button', { name: 'Pendente de envio' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/situacao=00/);
  await expect(page.getByRole('region', { name: /^Obras no mapa/ })).toBeVisible({ timeout: 30_000 });
});

test('o mapa não pede imagens nem endereços além do necessário: segunda visita abre pronto', async ({ page }) => {
  await page.goto('/mapa');
  await expect(page.getByRole('region', { name: /^Obras no mapa/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Localizando as obras no mapa/)).toBeHidden({ timeout: 40_000 });
  await page.goto('/painel');
  await page.goto('/mapa');
  // O servidor já sabe onde cada obra fica: nenhuma espera de localização.
  await expect(page.getByRole('region', { name: /^Obras no mapa/ })).toBeVisible({ timeout: 5_000 });
  await expect(page.getByText(/Localizando as obras no mapa/)).toHaveCount(0);
});
