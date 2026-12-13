import { expect, test } from '@playwright/test';
import { APP_ORIGIN } from '../support/app';
import { CONTA, resetarMock } from '../support/mock';

test.beforeEach(async () => {
  await resetarMock();
});

const entrar = (page: import('@playwright/test').Page) => page.getByRole('button', { name: 'Entrar', exact: true });

test('campos vazios: avisa em português e não envia nada ao servidor', async ({ page }) => {
  const envios: string[] = [];
  page.on('request', (r) => r.url().includes('/api/sessao/entrar') && envios.push(r.url()));
  await page.goto('/entrar/01');
  await entrar(page).click();
  await expect(page.getByText('Informe o usuário')).toBeVisible();
  await expect(page.getByText('Informe a senha')).toBeVisible();
  expect(envios).toHaveLength(0);
});

test('senha errada: mensagem clara, campo de senha limpo e nenhum segredo guardado no navegador', async ({ page }) => {
  const senhaErrada = 'senha-errada-so-para-teste';
  await page.goto('/entrar/01');
  await page.getByLabel('Usuário').fill(CONTA.username);
  await page.getByLabel('Senha', { exact: true }).fill(senhaErrada);
  await entrar(page).click();

  await expect(page.getByText('Usuário ou senha não conferem')).toBeVisible();
  await expect(page.getByText(/Confira o usuário e a senha/)).toBeVisible();
  await expect(page.getByLabel('Senha', { exact: true })).toHaveValue('');
  await expect(page).toHaveURL(/\/entrar\/01$/);

  const guardado = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, sessao: { ...sessionStorage }, cookie: document.cookie }));
  expect(guardado).not.toContain(senhaErrada);
  expect(page.url()).not.toContain(senhaErrada);
});

test('RCC fora do ar: explica que nada foi alterado e mostra a resposta oficial', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Prefeitura Fora do Ar/ }).first().click();
  await page.getByLabel('Usuário').fill(CONTA.username);
  await page.getByLabel('Senha', { exact: true }).fill(CONTA.password);
  await entrar(page).click();

  await expect(page.getByText('O RCC não está respondendo')).toBeVisible();
  await expect(page.getByText(/Nada foi alterado/)).toBeVisible();
  await expect(page.getByText(/código 99/)).toBeVisible();
  await expect(page).toHaveURL(/\/entrar\/97$/);
});

test('login certo: cookie de sessão inacessível ao JavaScript e senha em lugar nenhum além do envio do formulário', async ({ page, context }) => {
  const respostas: string[] = [];
  const pedidos: Array<{ url: string; corpo: string | null; metodo: string }> = [];
  page.on('request', (r) => pedidos.push({ url: r.url(), corpo: r.postData(), metodo: r.method() }));
  page.on('response', async (r) => {
    try {
      const tipo = r.headers()['content-type'] ?? '';
      if (tipo.includes('json') || tipo.includes('html')) respostas.push(await r.text());
    } catch {
      /* resposta de redirecionamento ou já descartada */
    }
  });

  await page.goto('/entrar/01');
  await page.getByLabel('Usuário').fill(CONTA.username);
  await page.getByLabel('Senha', { exact: true }).fill(CONTA.password);
  await entrar(page).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Painel' })).toBeVisible();
  await page.goto('/ctrs');
  await expect(page.getByRole('heading', { level: 1, name: 'CTRs' })).toBeVisible();

  // cookie: httpOnly e SameSite=Strict
  const sid = (await context.cookies()).find((c) => c.name.endsWith('sitrac.sid'));
  expect(sid, 'cookie de sessão').toBeTruthy();
  expect(sid).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/' });
  expect(await page.evaluate(() => document.cookie)).not.toContain('sitrac.sid');

  // a senha só viaja no corpo do POST do login; nunca em endereço, resposta, armazenamento local ou outro pedido
  const comSenha = pedidos.filter((p) => (p.corpo ?? '').includes(CONTA.password) || p.url.includes(CONTA.password));
  expect(comSenha.map((p) => `${p.metodo} ${new URL(p.url).pathname}`)).toEqual(['POST /api/sessao/entrar']);
  expect(respostas.filter((corpo) => corpo.includes(CONTA.password))).toHaveLength(0);
  const guardado = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, sessao: { ...sessionStorage } }));
  expect(guardado).not.toContain(CONTA.password);
  expect(guardado).not.toContain(CONTA.username);
});

test('várias tentativas erradas pausam o acesso e a tela explica o que fazer', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'o limite é por endereço e conta; basta provar uma vez por execução');
  // usuário que só este teste usa, para não travar as outras contas da execução
  const intruso = 'usuario-do-teste-de-bloqueio';
  await page.goto('/entrar/01');
  for (let tentativa = 1; tentativa <= 6; tentativa++) {
    await page.getByLabel('Usuário').fill(intruso);
    await page.getByLabel('Senha', { exact: true }).fill(`errada-${tentativa}`);
    await entrar(page).click();
    await expect(page.getByRole('alert').first()).toBeVisible();
  }
  await expect(page.getByText('Muitas tentativas de entrada')).toBeVisible();
  await expect(page.getByText(/Espere \d+ minuto/)).toBeVisible();

  // e a conta correta, de outro usuário, continua entrando normalmente
  const ok = await page.request.post('/api/sessao/entrar', {
    data: { cityCode: CONTA.cityCode, username: CONTA.username, password: CONTA.password },
    headers: { origin: APP_ORIGIN },
  });
  expect(ok.ok()).toBeTruthy();
});
