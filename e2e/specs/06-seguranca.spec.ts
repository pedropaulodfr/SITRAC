import { expect, test } from '@playwright/test';
import { APP_ORIGIN, entrarPelaApi, tokenCsrf } from '../support/app';
import { CONTA, contagemNoMock, estadoMock, injetarFalha, resetarMock } from '../support/mock';

test.beforeEach(async () => {
  await resetarMock();
});

const hoje = () => new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const envioValido = () => ({ numeroCtr: 'TS-00001004', placa: 'ABC-1D23', dataEnvio: hoje(), identificacaoCacamba: '42' });

test('cabeçalhos de segurança na página e na API', async ({ request }) => {
  const pagina = await request.get('/', { headers: { accept: 'text/html' } });
  const h = pagina.headers();
  expect(h['content-security-policy']).toMatch(/default-src 'self'/);
  expect(h['content-security-policy']).toMatch(/frame-ancestors 'none'/);
  expect(h['content-security-policy']).toMatch(/object-src 'none'/);
  expect(h['content-security-policy']).not.toMatch(/unsafe-eval/);
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['referrer-policy']).toBeTruthy();

  const api = await request.get('/api/saude');
  expect(api.headers()['cache-control']).toContain('no-store');
  expect(api.headers()['x-request-id']).toBeTruthy();
});

test('sem sessão a API recusa tudo que é dado da empresa', async ({ request }) => {
  for (const rota of ['/api/ctrs', '/api/ctrs/TS-00001004', '/api/obras', '/api/referencias', '/api/ctrs/resumo/01', '/api/agrupamentos/obras', '/api/agrupamentos/geradores', '/api/mapa']) {
    const r = await request.get(rota);
    expect(r.status(), rota).toBe(401);
    const corpo = await r.json();
    expect(corpo).toMatchObject({ ok: false });
  }
});

test.describe('proteção contra pedidos forjados (CSRF)', () => {
  test('escrita sem o token da sessão é recusada e nada chega ao RCC', async ({ page }) => {
    await entrarPelaApi(page);
    const antes = await estadoMock();
    const r = await page.request.post('/api/ctrs/enviar-cacamba', { data: envioValido(), headers: { origin: APP_ORIGIN } });
    expect(r.status()).toBe(403);
    expect(await estadoMock()).toEqual(antes); // nem uma chamada ao RCC, nem uma CTR mudou
  });

  test('escrita feita a partir de outra origem é recusada, mesmo com o token certo', async ({ page }) => {
    await entrarPelaApi(page);
    const token = await tokenCsrf(page);
    const r = await page.request.post('/api/ctrs/enviar-cacamba', {
      data: envioValido(),
      headers: { origin: 'https://site-malicioso.example', 'x-csrf-token': token },
    });
    expect(r.status()).toBe(403);
  });

  test('o login também recusa origem estranha', async ({ request }) => {
    const r = await request.post('/api/sessao/entrar', {
      data: { cityCode: CONTA.cityCode, username: CONTA.username, password: CONTA.password },
      headers: { origin: 'https://site-malicioso.example' },
    });
    expect(r.status()).toBe(403);
  });
});

test.describe('validação no servidor e repetição segura', () => {
  test('dados inválidos são barrados antes de chamar o RCC, com mensagem por campo', async ({ page }) => {
    await entrarPelaApi(page);
    const token = await tokenCsrf(page);
    const antes = (await estadoMock()).chamadas;
    const r = await page.request.post('/api/ctrs/enviar-cacamba', {
      data: { ...envioValido(), placa: 'não é placa' },
      headers: { origin: APP_ORIGIN, 'x-csrf-token': token, 'idempotency-key': crypto.randomUUID() },
    });
    expect(r.status()).toBe(422);
    const corpo = await r.json();
    expect(JSON.stringify(corpo)).toMatch(/placa/i);
    expect((await estadoMock()).chamadas).toBe(antes);
  });

  test('sem a chave de repetição a escrita é recusada (422) e nada chega ao RCC', async ({ page }) => {
    await entrarPelaApi(page);
    const token = await tokenCsrf(page);
    const antes = (await estadoMock()).chamadas;
    const r = await page.request.post('/api/ctrs/enviar-cacamba', { data: envioValido(), headers: { origin: APP_ORIGIN, 'x-csrf-token': token } });
    expect(r.status()).toBe(422);
    expect(JSON.stringify(await r.json())).toContain('Pedido incompleto');
    expect((await estadoMock()).chamadas).toBe(antes);
  });

  test('a mesma chave de repetição não envia duas vezes ao RCC', async ({ page }) => {
    await entrarPelaApi(page);
    const token = await tokenCsrf(page);
    const emObraAntes = await contagemNoMock(CONTA, '01');
    const headers = { origin: APP_ORIGIN, 'x-csrf-token': token, 'idempotency-key': crypto.randomUUID() };

    const primeira = await page.request.post('/api/ctrs/enviar-cacamba', { data: envioValido(), headers });
    expect(primeira.ok(), await primeira.text()).toBeTruthy();
    const segunda = await page.request.post('/api/ctrs/enviar-cacamba', { data: envioValido(), headers });
    expect(segunda.ok()).toBeTruthy();
    expect(segunda.headers()['idempotent-replay']).toBe('true');
    expect(await segunda.json()).toEqual(await primeira.json());
    expect(await contagemNoMock(CONTA, '01')).toBe(emObraAntes + 1);
  });
});

test('o que a pessoa digita nunca vira código na tela', async ({ page }) => {
  await entrarPelaApi(page);
  const alertas: string[] = [];
  page.on('dialog', async (d) => {
    alertas.push(d.message());
    await d.dismiss();
  });
  const sujeira = '"><img src=x onerror=alert(1)><script>alert(2)</script>';
  await page.goto(`/ctrs?busca=${encodeURIComponent(sujeira)}`);
  await page.getByLabel('Buscar').fill(sujeira);
  await page.waitForTimeout(800);
  expect(alertas).toEqual([]);
  await expect(page.locator('main img[src="x"]')).toHaveCount(0);
  await expect(page.locator('main script')).toHaveCount(0);
});

test('a exclusão de CTR não existe na interface e a rota do servidor está desligada', async ({ page }) => {
  await entrarPelaApi(page);
  const token = await tokenCsrf(page);
  const antes = await estadoMock();
  const r = await page.request.post('/api/ctrs/TS-00001004/excluir', { data: { confirmado: true }, headers: { origin: APP_ORIGIN, 'x-csrf-token': token } });
  expect(r.status()).toBe(403);
  expect(JSON.stringify(await r.json())).toMatch(/desativ/i);
  expect(await estadoMock()).toEqual(antes); // o RCC nem foi chamado

  for (const rota of ['/painel', '/ctrs', '/ctrs/TS-00001004', '/cacambas', '/conta']) {
    await page.goto(rota);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: /exclu|apagar|remover/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /exclu|apagar|remover/i })).toHaveCount(0);
  }
});

test('erro técnico do RCC não vaza para a resposta da API', async ({ page }) => {
  await entrarPelaApi(page);
  await injetarFalha({ mode: 'fault', times: 20 });
  const r = await page.request.get('/api/ctrs?situacao=01');
  expect(r.status()).toBeGreaterThanOrEqual(500);
  const texto = await r.text();
  expect(texto).not.toMatch(/SqlException|SoapException|System\.Web|Server was unable|at System|stack/i);
  expect(JSON.parse(texto)).toMatchObject({ ok: false });
});
