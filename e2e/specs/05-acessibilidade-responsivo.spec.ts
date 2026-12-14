import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { entrarPelaApi } from '../support/app';
import { resetarMock } from '../support/mock';

/**
 * Cada tela, em desktop, tablet e celular: sem rolagem lateral, um único h1, títulos em ordem, controles com nome,
 * regras de acessibilidade do axe (WCAG 2.1 A/AA), nenhuma violação da política de segurança de conteúdo (CSP)
 * e, no celular, alvos de toque de pelo menos 44px.
 */
const PUBLICAS = ['/', '/entrar/01', '/rota-que-nao-existe'];
const INTERNAS = [
  '/painel',
  '/ctrs',
  '/ctrs?situacao=01',
  '/obras',
  '/locais/obras',
  '/locais/geradores',
  '/emitir',
  '/emitir/convencional',
  '/emitir/multiplos',
  '/emitir/pgrcc',
  '/emitir/por-local',
  '/cacambas',
  '/cacambas/enviar',
  '/cacambas/enviar-com-local',
  '/cacambas/retirar',
  '/cacambas/basculante',
  '/conta',
  '/ctrs/TS-00001004',
  '/ctrs/ZZ-00000000',
];

test.beforeEach(async () => {
  await resetarMock();
});

async function vigiarCsp(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
}

async function esperarAssentar(page: Page) {
  await page.waitForLoadState('networkidle');
  // sem esqueletos de carregamento na tela
  await expect(page.locator('.skeleton')).toHaveCount(0, { timeout: 15_000 });
}

async function conferir(page: Page, rota: string, celular: boolean) {
  await page.goto(rota);
  await esperarAssentar(page);

  // 1) sem rolagem lateral
  const largura = await page.evaluate(() => ({ rolagem: document.documentElement.scrollWidth, janela: document.documentElement.clientWidth }));
  expect(largura.rolagem, `rolagem lateral em ${rota}`).toBeLessThanOrEqual(largura.janela);

  // 2) um h1 e títulos sem saltos
  const niveis = await page.evaluate(() => [...document.querySelectorAll('h1,h2,h3,h4')].map((h) => Number(h.tagName[1])));
  expect(niveis.filter((n) => n === 1), `h1 em ${rota}`).toHaveLength(1);
  expect(niveis[0]).toBe(1);
  niveis.forEach((n, i) => i > 0 && expect(n - (niveis[i - 1] as number), `salto de título em ${rota}: ${niveis.join(',')}`).toBeLessThanOrEqual(1));

  // 3) axe (WCAG 2.1 A e AA)
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(
    axe.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length}) ${v.nodes[0]?.target.join(' ')}`),
    `violações de acessibilidade em ${rota}`,
  ).toEqual([]);

  // 4) nenhuma violação da CSP
  expect(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp), `violações de CSP em ${rota}`).toEqual([]);

  // 5) alvos de toque no celular
  if (celular) {
    const pequenos = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('button, a[href], select, summary, input:not([type=hidden]):not([type=radio]):not([type=checkbox])')]
        .filter((el) => !el.classList.contains('skip-link'))
        .map((el) => ({ nome: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30), caixa: el.getBoundingClientRect() }))
        .filter((x) => x.caixa.width > 0 && x.caixa.height > 0 && (x.caixa.height < 43.5 || x.caixa.width < 43.5))
        .map((x) => `${x.nome} ${Math.round(x.caixa.width)}x${Math.round(x.caixa.height)}`),
    );
    expect(pequenos, `alvos de toque pequenos em ${rota}`).toEqual([]);
  }
}

test.describe('telas públicas', () => {
  for (const rota of PUBLICAS) {
    test(`${rota}`, async ({ page }, testInfo) => {
      await vigiarCsp(page);
      await conferir(page, rota, testInfo.project.name === 'celular');
    });
  }
});

test.describe('telas internas (com sessão)', () => {
  for (const rota of INTERNAS) {
    test(`${rota}`, async ({ page }, testInfo) => {
      await vigiarCsp(page);
      await entrarPelaApi(page);
      await conferir(page, rota, testInfo.project.name === 'celular');
    });
  }
});

test('teclado: o primeiro Tab leva ao "pular para o conteúdo" e o foco chega ao conteúdo', async ({ page }) => {
  await entrarPelaApi(page);
  await page.goto('/painel');
  await expect(page.getByRole('heading', { level: 1, name: 'Painel' })).toBeVisible();
  await page.keyboard.press('Tab');
  const pular = page.getByRole('link', { name: /Ir para o conteúdo/i });
  await expect(pular).toBeFocused();
  await expect(pular).toBeInViewport();
  await page.keyboard.press('Enter');
  const dentroDoConteudo = await page.evaluate(() => Boolean(document.activeElement?.closest('main') ?? document.activeElement?.id === 'conteudo'));
  expect(dentroDoConteudo).toBe(true);
});

test('o foco visível aparece ao navegar pelo teclado', async ({ page }) => {
  await page.goto('/entrar/01');
  await page.getByLabel('Usuário').focus();
  await page.keyboard.press('Tab');
  const contorno = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const estilo = getComputedStyle(el);
    return { largura: parseFloat(estilo.outlineWidth), estilo: estilo.outlineStyle, sombra: estilo.boxShadow };
  });
  expect(contorno.estilo !== 'none' && contorno.largura >= 2 || contorno.sombra !== 'none').toBe(true);
});
