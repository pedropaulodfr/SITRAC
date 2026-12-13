import { expect, test, type Page } from '@playwright/test';
import { entrarPelaApi } from '../support/app';
import { estadoMock, injetarFalha, resetarMock } from '../support/mock';

test.beforeEach(async ({ page }) => {
  await resetarMock();
  await entrarPelaApi(page);
});

async function preencherEnvio(page: Page, dados: { ctr: string; placa: string; cacamba: string }) {
  await page.goto('/cacambas/enviar');
  await page.getByLabel('Número da CTR').fill(dados.ctr);
  await page.getByLabel('Placa do veículo').fill(dados.placa);
  await page.getByLabel('Número da caçamba').fill(dados.cacamba);
}

test.describe('formulário de envio da caçamba', () => {
  test('erros de preenchimento aparecem em português, ao lado do campo, e nada é enviado', async ({ page }) => {
    const envios: string[] = [];
    page.on('request', (r) => r.method() === 'POST' && r.url().includes('/api/ctrs') && envios.push(r.url()));
    await page.goto('/cacambas/enviar');
    await page.getByLabel('Placa do veículo').fill('XX');
    await page.getByRole('button', { name: 'Conferir os dados' }).click();

    await expect(page.getByText('Informe o número da CTR')).toBeVisible();
    await expect(page.getByText('Use a placa no formato ABC-1234 ou ABC-1D23')).toBeVisible();
    await expect(page.getByText('Informe o número da caçamba')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Enviar caçamba para a obra' })).toBeVisible(); // continua no formulário
    await expect(page.getByLabel('Número da CTR')).toBeFocused(); // o foco vai para o primeiro campo com problema
    await expect(page.getByLabel('Número da CTR')).toHaveAttribute('aria-invalid', 'true');
    expect(envios).toHaveLength(0);
  });

  test('"Voltar e corrigir" mantém o que foi digitado', async ({ page }) => {
    await preencherEnvio(page, { ctr: 'TS-00001004', placa: 'abc-1d23', cacamba: '77' });
    await page.getByRole('button', { name: 'Conferir os dados' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Confira antes de enviar' })).toBeVisible();
    await expect(page.getByText('ABC-1D23')).toBeVisible(); // a placa aparece normalizada
    await page.getByRole('button', { name: 'Voltar e corrigir' }).click();
    await expect(page.getByLabel('Número da CTR')).toHaveValue('TS-00001004');
    await expect(page.getByLabel('Número da caçamba')).toHaveValue('77');
  });
});

test.describe('quando o RCC responde que não', () => {
  test('CTR que não existe: mostra o texto oficial do RCC e não declara nada como feito', async ({ page }) => {
    await preencherEnvio(page, { ctr: 'ZZ-00000000', placa: 'ABC-1D23', cacamba: '5' });
    await page.getByRole('button', { name: 'Conferir os dados' }).click();
    await page.getByRole('button', { name: 'Enviar ao RCC' }).click();

    // o texto oficial do RCC aparece junto da explicação, e o campo com problema fica marcado
    const aviso = page.getByRole('alert').first();
    await expect(aviso).toContainText('CTR não encontrada');
    await expect(aviso).toContainText(/Resposta oficial do RCC: código 02/);
    await expect(page.getByLabel('Número da CTR')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('heading', { level: 1, name: 'Caçamba enviada' })).toHaveCount(0);
    // volta para o formulário, com tudo preenchido, para corrigir
    await expect(page.getByRole('heading', { level: 1, name: 'Enviar caçamba para a obra' })).toBeVisible();
    await expect(page.getByLabel('Número da CTR')).toHaveValue('ZZ-00000000');
  });

  test('resposta que o SITRAC não consegue interpretar: vira "incerto", não repete sozinho e orienta a conferir', async ({ page }) => {
    await injetarFalha({ method: 'EnviaCacambaObra', mode: 'lixo', times: 1 });
    await preencherEnvio(page, { ctr: 'TS-00001004', placa: 'ABC-1D23', cacamba: '5' });
    await page.getByRole('button', { name: 'Conferir os dados' }).click();
    const antes = (await estadoMock()).chamadas;
    await page.getByRole('button', { name: 'Enviar ao RCC' }).click();

    await expect(page.getByText('Resposta inesperada do RCC')).toBeVisible();
    await expect(page.getByText(/Não envie de novo ainda/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Conferir na lista de CTRs' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Enviar de novo mesmo assim' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Enviar ao RCC', exact: true })).toHaveCount(0); // o botão normal some
    await expect(page.getByRole('heading', { level: 1, name: 'Caçamba enviada' })).toHaveCount(0);

    // nada foi reenviado sozinho: uma chamada de escrita e, no máximo, a verificação de leitura
    await page.waitForTimeout(1500);
    expect((await estadoMock()).chamadas - antes).toBeLessThanOrEqual(2);
  });
});

test.describe('quando o RCC não responde', () => {
  test('painel: cada número falha sozinho, diz que não carregou e volta ao tentar de novo', async ({ page }) => {
    await injetarFalha({ mode: 'indisponivel', times: 60 });
    await page.goto('/painel');
    const falhas = page.getByText('Não carregou');
    await expect(falhas).toHaveCount(7);
    await expect(page.getByRole('heading', { level: 1, name: 'Painel' })).toBeVisible(); // a tela não quebra

    await resetarMock(); // o RCC "voltou"
    await page.getByRole('button', { name: 'Tentar de novo' }).first().click();
    await expect(falhas).toHaveCount(6);
  });

  test('lista de CTRs: mensagem clara, nada de dado antigo apresentado como atual, e recupera ao tentar de novo', async ({ page }) => {
    await injetarFalha({ mode: 'indisponivel', times: 60 });
    await page.goto('/ctrs?situacao=01');
    await expect(page.getByText('O RCC não está respondendo')).toBeVisible();
    await expect(page.locator('main a[href^="/ctrs/TS-"]:visible')).toHaveCount(0);

    await resetarMock();
    await page.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(page.locator('main a[href^="/ctrs/TS-"]:visible').first()).toBeVisible();
    await expect(page.getByText('O RCC não está respondendo')).toHaveCount(0);
  });

  test('falha do servidor do RCC (erro 500 com detalhes técnicos): a tela nunca mostra o texto técnico', async ({ page }) => {
    await injetarFalha({ mode: 'fault', times: 60 });
    await page.goto('/ctrs?situacao=01');
    await expect(page.getByRole('alert').first()).toBeVisible();
    const tela = await page.locator('body').innerText();
    expect(tela).not.toMatch(/SqlException|SoapException|System\.Web|stack|at System/i);
  });
});
