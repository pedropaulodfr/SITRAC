import { expect, test } from '@playwright/test';
import { cartaoDaSituacao } from '../support/app';
import { contagemNoMock, CONTA, resetarMock } from '../support/mock';

/**
 * Jornada principal, do jeito que uma pessoa faz: escolhe a prefeitura, entra, olha o painel, abre uma CTR,
 * emite uma CTR nova, envia a caçamba e retira. Tudo contra o RCC SIMULADO.
 * A tela só pode mostrar o que o RCC respondeu: os números do painel são comparados com o que o próprio simulado guarda.
 */
test.beforeEach(async () => {
  await resetarMock();
});

test('da escolha da prefeitura à retirada da caçamba', async ({ page }) => {
  // ---- 1. prefeitura (a lista vem do RCC; não existe lista fixa no código)
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Escolha a sua prefeitura' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Prefeitura Exemplo do Sul/ })).toBeVisible();
  await page.getByLabel('Procurar prefeitura').fill('modelo');
  await expect(page.getByRole('link', { name: /Prefeitura Exemplo do Sul/ })).toHaveCount(0);
  await page.getByRole('link', { name: /Prefeitura Modelo/ }).first().click();

  // ---- 2. login com o usuário e a senha do RCC
  await expect(page.getByRole('heading', { level: 1, name: 'Entrar no SITRAC' })).toBeVisible();
  await page.getByLabel('Usuário').fill(CONTA.username);
  await page.getByLabel('Senha', { exact: true }).fill(CONTA.password);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();

  // ---- 3. painel: cada número é o que o RCC tem agora
  await expect(page.getByRole('heading', { level: 1, name: 'Painel' })).toBeVisible();
  for (const [codigo, nome] of [
    ['00', 'Pendente de envio'],
    ['01', 'Em obra'],
    ['02', 'Em trânsito'],
    ['03', 'Baixada sem divergência'],
    ['04', 'Baixada com divergência'],
    ['06', 'Recusada'],
  ] as const) {
    const n = await contagemNoMock(CONTA, codigo);
    await expect(cartaoDaSituacao(page, nome, n)).toBeVisible();
  }
  await expect(page.getByText(/Consultado no RCC às/)).toBeVisible();

  // ---- 4. lista de CTRs da situação "Em obra"
  const emObra = await contagemNoMock(CONTA, '01');
  await cartaoDaSituacao(page, 'Em obra', emObra).click();
  await expect(page.getByRole('heading', { level: 1, name: 'CTRs' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Em obra' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('main a[href^="/ctrs/TS-"]:visible')).toHaveCount(emObra);

  // ---- 5. busca por número e detalhe (com a ficha de impressão)
  await page.getByLabel('Buscar').fill('TS-00001004');
  await page.locator('main a[href="/ctrs/TS-00001004"]:visible').first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'CTR TS-00001004' })).toBeVisible();
  const ficha = page.getByRole('link', { name: /Abrir a ficha da CTR/ });
  await expect(ficha).toHaveAttribute('href', /\/ficha\?id=/);
  await expect(ficha).toHaveAttribute('target', '_blank');
  await expect(ficha).toHaveAttribute('rel', /noopener/);

  // ---- 6. emissão convencional: preencher, conferir, emitir
  const pendentesAntes = await contagemNoMock(CONTA, '00');
  await page.goto('/emitir/convencional');
  await page.getByLabel('Tipo de equipamento').selectOption({ label: 'Caçamba 5m' });
  await page.getByLabel('Tipo de resíduo').selectOption({ index: 1 });
  await page.getByLabel('Volume').fill('4');
  await page.getByLabel('CPF ou CNPJ').fill('529.982.247-25');
  await page.getByLabel(/Nome ou razão social/).first().fill('Gerador de Teste Ltda');
  const gerador = page.locator('fieldset', { hasText: 'Gerador do resíduo' });
  await gerador.getByLabel('CEP').fill('01001-000');
  await gerador.getByLabel('Rua').fill('Rua de Teste');
  await gerador.getByLabel('Número', { exact: true }).fill('100');
  await gerador.getByLabel('Bairro').fill('Centro');
  await gerador.getByLabel('Cidade').fill('Cidade Modelo');
  await page.getByLabel('A obra fica no mesmo endereço do gerador').check();
  await page.getByRole('button', { name: 'Conferir os dados' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Confira antes de enviar' })).toBeVisible();
  await expect(page.getByText('Caçamba 5m')).toBeVisible();
  await expect(page.getByText('529.982.247-25')).toBeVisible();
  await page.getByRole('button', { name: 'Emitir a CTR no RCC' }).click();

  // O resultado só aparece depois que a resposta oficial foi lida: mostra o código e o texto do RCC e a conferência.
  await expect(page.getByRole('heading', { level: 1, name: 'CTR emitida' })).toBeVisible();
  await expect(page.getByText(/Resposta oficial do RCC: código 00/)).toBeVisible();
  const numeroNovo = (await page.locator('.result .ctr-number').first().textContent())?.trim() ?? '';
  expect(numeroNovo).toMatch(/^TS-\d{8}$/);
  await expect(page.getByText(/Conferido no RCC/)).toBeVisible();
  expect(await contagemNoMock(CONTA, '00')).toBe(pendentesAntes + 1);

  // ---- 7. enviar a caçamba dessa CTR (o número já vem preenchido)
  await page.getByRole('link', { name: 'Enviar a caçamba' }).click();
  await expect(page.getByLabel('Número da CTR')).toHaveValue(numeroNovo);
  await page.getByLabel('Placa do veículo').fill('abc1d23');
  await page.getByLabel('Número da caçamba').fill('123');
  await page.getByRole('button', { name: 'Conferir os dados' }).click();
  await page.getByRole('button', { name: 'Enviar ao RCC' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Caçamba enviada' })).toBeVisible();
  await expect(page.getByText(/Resposta oficial do RCC: código 00/)).toBeVisible();
  await expect(page.getByText(/Situação da CTR no RCC agora: Em obra/i)).toBeVisible();
  expect(await contagemNoMock(CONTA, '00')).toBe(pendentesAntes);
  expect(await contagemNoMock(CONTA, '01')).toBe(emObra + 1);

  // ---- 8. retirar a caçamba: o destino final se escolhe numa lista com busca, e a retirada pede confirmação explícita
  await page.getByRole('link', { name: 'Ver a CTR' }).click();
  await expect(page.getByRole('heading', { level: 1, name: `CTR ${numeroNovo}` })).toBeVisible();
  await page.getByRole('link', { name: 'Retirar a caçamba da obra' }).click();
  await expect(page.getByLabel('Número da CTR')).toHaveValue(numeroNovo);
  await page.getByLabel('Placa do veículo').fill('ABC-1D23');
  await page.getByLabel('Destino final do resíduo').fill('00');
  await page.getByRole('option').first().click();
  await page.getByRole('button', { name: 'Conferir os dados' }).click();
  const retirar = page.getByRole('button', { name: 'Retirar a caçamba no RCC' });
  await expect(retirar).toBeDisabled(); // sem a confirmação, o botão não envia nada
  await page.getByLabel('Conferi os dados e quero retirar esta caçamba').check();
  await retirar.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Retirada registrada' })).toBeVisible();
  await expect(page.getByText(/Resposta oficial do RCC: código 00/)).toBeVisible();
  expect(await contagemNoMock(CONTA, '01')).toBe(emObra);
  expect(await contagemNoMock(CONTA, '02')).toBeGreaterThan(0);

  // ---- 9. o painel reflete as mudanças na hora (cache invalidado depois da escrita)
  await page.goto('/painel');
  await expect(cartaoDaSituacao(page, 'Em obra', emObra)).toBeVisible();
});
