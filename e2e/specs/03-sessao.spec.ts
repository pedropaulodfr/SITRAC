import { expect, test } from '@playwright/test';
import { APP_ORIGIN, cartaoDaSituacao, entrarPelaApi, entrarPelaTela, tokenCsrf } from '../support/app';
import { CONTA, contagemNoMock, OUTRA_CONTA, resetarMock } from '../support/mock';

test.beforeEach(async () => {
  await resetarMock();
});

test('link direto para uma tela interna sem sessão: pede a prefeitura (sem alarme) e depois do login volta para ela', async ({ page }) => {
  await page.goto('/ctrs?situacao=01');
  await expect(page.getByRole('heading', { level: 1, name: 'Escolha a sua prefeitura' })).toBeVisible();
  await expect(page.getByText('Sua sessão terminou')).toHaveCount(0);

  await page.getByRole('link', { name: /Prefeitura Modelo/ }).first().click();
  await page.getByLabel('Usuário').fill(CONTA.username);
  await page.getByLabel('Senha', { exact: true }).fill(CONTA.password);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page).toHaveURL(/\/ctrs\?situacao=01$/);
  await expect(page.getByRole('button', { name: 'Em obra' })).toHaveAttribute('aria-pressed', 'true');
});

test('sair: confirma que a senha foi apagada e as telas internas deixam de abrir', async ({ page }) => {
  await entrarPelaTela(page);
  await page.getByRole('button', { name: 'Sair do SITRAC' }).click();
  await expect(page.getByText('Você saiu do SITRAC')).toBeVisible();
  await expect(page.getByText('Sua senha foi apagada da sessão.')).toBeVisible();

  const sessao = await (await page.request.get('/api/sessao')).json();
  expect(sessao).toMatchObject({ autenticado: false });
  expect((await page.request.get('/api/ctrs')).status()).toBe(401);
  await page.goto('/painel');
  await expect(page.getByRole('heading', { level: 1, name: 'Escolha a sua prefeitura' })).toBeVisible();
});

test('sair sem conseguir avisar o servidor: não afirma que saiu, e a sessão do servidor de fato continua aberta', async ({ page }) => {
  await entrarPelaTela(page);
  // a conexão cai justamente na hora de sair: o pedido nunca chega ao servidor
  await page.route('**/api/sessao/sair', (route) => route.abort());
  await page.getByRole('button', { name: 'Sair do SITRAC' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Escolha a sua prefeitura' })).toBeVisible();
  await expect(page.getByText('Não deu para confirmar a saída')).toBeVisible();
  await expect(page.getByText(/minutos sem uso/)).toBeVisible();
  await expect(page.getByText('Você saiu do SITRAC')).toHaveCount(0);

  // o aviso é verdadeiro: o servidor ainda reconhece a sessão
  await page.unroute('**/api/sessao/sair');
  const sessao = await (await page.request.get('/api/sessao')).json();
  expect(sessao).toMatchObject({ autenticado: true });

  // limpeza: encerra de verdade, para não deixar sessão aberta no servidor de teste
  const token = sessao.csrfToken as string;
  const fim = await page.request.post('/api/sessao/sair', { data: {}, headers: { origin: APP_ORIGIN, 'x-csrf-token': token } });
  expect(fim.ok()).toBeTruthy();
});

test('a sessão termina no meio do uso: aviso claro e, ao entrar de novo, volta para a mesma tela', async ({ page }) => {
  await entrarPelaApi(page);
  await page.goto('/ctrs?situacao=01');
  await expect(page.getByRole('button', { name: 'Em obra' })).toHaveAttribute('aria-pressed', 'true');

  // o servidor encerra a sessão por fora (o mesmo que expirar)
  const token = await tokenCsrf(page);
  const sair = await page.request.post('/api/sessao/sair', { data: {}, headers: { origin: APP_ORIGIN, 'x-csrf-token': token } });
  expect(sair.ok()).toBeTruthy();

  await page.getByRole('button', { name: 'Atualizar agora' }).click();
  await expect(page.getByText('Sua sessão terminou')).toBeVisible();
  await page.getByRole('link', { name: /Prefeitura Modelo/ }).first().click();
  await page.getByLabel('Usuário').fill(CONTA.username);
  await page.getByLabel('Senha', { exact: true }).fill(CONTA.password);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page).toHaveURL(/\/ctrs\?situacao=01$/);
  await expect(page.getByRole('heading', { level: 1, name: 'CTRs' })).toBeVisible();
});

test('a sessão acaba em silêncio: ao voltar para a aba a tela sai de cena sozinha, sem precisar clicar em nada', async ({ page }) => {
  await entrarPelaApi(page);
  await page.goto('/ctrs?situacao=01');
  await expect(page.getByRole('button', { name: 'Em obra' })).toHaveAttribute('aria-pressed', 'true');

  // o servidor passa a não reconhecer a sessão (reinício, expiração): o navegador perde o cookie
  await page.context().clearCookies();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));

  await expect(page.getByText('Sua sessão terminou')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Em obra' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
});

test('isolamento: a conta de outra empresa não enxerga as CTRs da primeira', async ({ page }) => {
  await entrarPelaApi(page, OUTRA_CONTA);

  // pela API: a CTR da primeira empresa não existe para esta conta, e a lista só traz números do prefixo dela
  const alheia = await page.request.get('/api/ctrs/TS-00001004');
  expect(alheia.status()).toBe(404);
  const lista = await page.request.get('/api/ctrs?situacao=todas&porPagina=100');
  expect(lista.ok()).toBeTruthy();
  const texto = JSON.stringify(await lista.json());
  expect(texto).not.toMatch(/TS-\d{8}/);
  expect(texto).toMatch(/OT-\d{8}/);

  // pela tela: o painel mostra os números da própria conta
  await page.goto('/painel');
  const pendentes = await contagemNoMock(OUTRA_CONTA, '00');
  await expect(cartaoDaSituacao(page, 'Pendente de envio', pendentes)).toBeVisible();
  await expect(page.locator('.who__city')).toHaveText(/Exemplo do Sul/);
});
