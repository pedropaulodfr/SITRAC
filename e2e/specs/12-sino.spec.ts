import { expect, test, type Page } from '@playwright/test';
import { entrarPelaApi } from '../support/app';
import { CONTA, moverCtrNoMock, resetarMock } from '../support/mock';

/** Uma CTR "em trânsito" (02) que o destino vai baixar. */
async function umaEmTransito(page: Page): Promise<string> {
  const r = await page.request.get('/api/ctrs?situacao=02&porPagina=5');
  const corpo = (await r.json()) as { itens: Array<{ numero: string }> };
  return corpo.itens[0]!.numero;
}

/** O servidor guarda as listas por 30 s; este pedido "fresh" renova o que ele guardou, como se o tempo tivesse passado. */
const renovarListas = (page: Page) => page.request.get('/api/notificacoes/baixas?fresh=1');

async function esperarUmMinuto(page: Page) {
  await page.clock.fastForward(61_000);
}

test.beforeEach(async ({ page }) => {
  await resetarMock();
  await page.clock.install();
  await entrarPelaApi(page);
});

test('o sino começa vazio, avisa quando o destino baixa uma CTR e leva até ela', async ({ page }) => {
  const numero = await umaEmTransito(page);
  await page.goto('/painel');
  const sino = page.getByRole('button', { name: /^Notificações/ });
  await expect(sino).toHaveAccessibleName('Notificações: nenhuma nova');

  await moverCtrNoMock(CONTA, numero, '03');
  await renovarListas(page);
  await esperarUmMinuto(page);

  await expect(sino).toHaveAccessibleName('Notificações: 1 nova');
  await expect(page).toHaveTitle(/^\(1\) /);

  await sino.click();
  const painel = page.getByRole('region', { name: 'Notificações de CTRs baixadas' });
  await expect(painel.getByText(numero)).toBeVisible();

  // O navegador lembra só impressões embaralhadas: o número da CTR nunca é gravado.
  const guardado = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(guardado).not.toContain(numero);
  expect(guardado).not.toMatch(/TS-\d{4}/i);

  await painel.getByRole('link', { name: new RegExp(numero) }).click();
  await expect(page).toHaveURL(new RegExp(`/ctrs/${numero}$`));
  await expect(page.getByRole('button', { name: /^Notificações/ })).toHaveAccessibleName('Notificações: nenhuma nova');

  // Recarregar não traz o aviso de volta.
  await page.reload();
  await expect(page.getByRole('button', { name: /^Notificações/ })).toHaveAccessibleName('Notificações: nenhuma nova');
  await expect(page).toHaveTitle(/^(?!\()/);
});

test('divergência e recusa pedem atenção; marcar todas como vistas zera o sino', async ({ page }) => {
  const r = await page.request.get('/api/ctrs?situacao=02&porPagina=5');
  const numeros = ((await r.json()) as { itens: Array<{ numero: string }> }).itens.map((i) => i.numero);
  expect(numeros.length).toBeGreaterThanOrEqual(2);

  await page.goto('/painel');
  const sino = page.getByRole('button', { name: /^Notificações/ });
  await expect(sino).toHaveAccessibleName('Notificações: nenhuma nova');

  await moverCtrNoMock(CONTA, numeros[0]!, '04');
  await moverCtrNoMock(CONTA, numeros[1]!, '06');
  await renovarListas(page);
  await esperarUmMinuto(page);
  await expect(sino).toHaveAccessibleName('Notificações: 2 novas');

  await sino.click();
  const painel = page.getByRole('region', { name: 'Notificações de CTRs baixadas' });
  await expect(painel.getByText(/Pede atenção: baixada com divergência/)).toBeVisible();
  await expect(painel.getByText(/Pede atenção: recusada/)).toBeVisible();

  await painel.getByRole('button', { name: 'Marcar todas como vistas' }).click();
  await expect(sino).toHaveAccessibleName('Notificações: nenhuma nova');
  await expect(painel.getByText(/Nenhuma CTR nova baixada/)).toBeVisible();

  // Esc fecha o painel e devolve o foco ao sino.
  await page.keyboard.press('Escape');
  await expect(painel).toBeHidden();
  await expect(sino).toBeFocused();
});

test('o sino balança quando chega aviso, e não balança para quem pediu menos movimento', async ({ page }) => {
  const numero = await umaEmTransito(page);
  await page.goto('/painel');
  const sino = page.getByRole('button', { name: /^Notificações/ });
  await expect(sino).toHaveAccessibleName('Notificações: nenhuma nova');
  await moverCtrNoMock(CONTA, numero, '03');
  await renovarListas(page);
  await esperarUmMinuto(page);
  await expect(sino).toHaveAccessibleName('Notificações: 1 nova');
  await expect(sino.locator('.sino__icone')).toHaveCSS('animation-name', 'sino-balanco');
});

test('com movimento reduzido o sino não balança', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const numero = await umaEmTransito(page);
  await page.goto('/painel');
  const sino = page.getByRole('button', { name: /^Notificações/ });
  await expect(sino).toHaveAccessibleName('Notificações: nenhuma nova');
  await moverCtrNoMock(CONTA, numero, '03');
  await renovarListas(page);
  await esperarUmMinuto(page);
  await expect(sino).toHaveAccessibleName('Notificações: 1 nova');
  await expect(sino.locator('.sino__icone')).toHaveCSS('animation-name', 'none');
});
