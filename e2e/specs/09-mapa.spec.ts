import { expect, test, type Page } from '@playwright/test';
import { entrarPelaApi } from '../support/app';
import { geocodeSemResultado, resetarMock } from '../support/mock';

/** PNG de 1x1 pixel: os testes nunca pedem imagens de mapa ao OpenStreetMap de verdade. */
const PNG_VAZIO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const CTR = 'TS-00001004';
/** O servidor guarda em memória o que já localizou, então o teste de "não achou" usa uma CTR com outro endereço (cada uma tem a sua "Rua Exemplo N"). */
const CTR_SEM_MAPA = 'TS-00001005';

async function bloquearImagensDoMapa(page: Page): Promise<string[]> {
  const pedidos: string[] = [];
  await page.route('https://tile.openstreetmap.org/**', async (route) => {
    pedidos.push(route.request().url());
    await route.fulfill({ status: 200, contentType: 'image/png', body: PNG_VAZIO });
  });
  return pedidos;
}

test.beforeEach(async ({ page }) => {
  await resetarMock();
  await entrarPelaApi(page);
});

test('a CTR mostra o mapa com o pino da obra e a atribuição ao OpenStreetMap', async ({ page }) => {
  const pedidos = await bloquearImagensDoMapa(page);
  const csp: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) csp.push(m.text());
  });

  await page.goto(`/ctrs/${CTR}`);
  const mapa = page.getByRole('region', { name: 'Mapa com a localização da obra' });
  await expect(mapa).toBeVisible();
  await expect(mapa.locator('.mapa__pino')).toBeVisible();
  await expect(mapa.getByText('© OpenStreetMap')).toBeVisible();
  await expect(page.getByRole('link', { name: /colaboradores do OpenStreetMap/ })).toHaveAttribute('href', /openstreetmap\.org\/copyright/);
  await expect(page.getByRole('link', { name: /Abrir o mapa em tela cheia/ })).toHaveAttribute('href', /openstreetmap\.org\/\?mlat=-22\.9068&mlon=-43\.1729/);
  await expect.poll(() => pedidos.length).toBeGreaterThan(0);
  expect(csp, 'a CSP bloqueou algo do mapa').toEqual([]);
});

test('endereço que o mapa não conhece avisa, e o resto da CTR continua na tela', async ({ page }) => {
  await geocodeSemResultado(true);
  await bloquearImagensDoMapa(page);
  await page.goto(`/ctrs/${CTR_SEM_MAPA}`);
  await expect(page.getByText('Endereço não encontrado no mapa')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Mapa com a localização da obra' })).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: `CTR ${CTR_SEM_MAPA}` })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Obra' })).toBeVisible();
});

test('no modo escuro o mapa continua legível (imagens escurecidas, pino intacto)', async ({ page }) => {
  await bloquearImagensDoMapa(page);
  await page.goto(`/ctrs/${CTR}`);
  await page.evaluate(() => document.documentElement.setAttribute('data-tema', 'escuro'));
  const painel = page.locator('.mapa .leaflet-tile-pane');
  await expect(painel).toHaveCSS('filter', /invert/);
  await expect(page.locator('.mapa .leaflet-marker-pane')).not.toHaveCSS('filter', /invert/);
});
