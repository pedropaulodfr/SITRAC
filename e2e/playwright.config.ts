/**
 * Testes ponta a ponta do SITRAC (navegador de verdade).
 *
 * Eles rodam SEMPRE contra o RCC SIMULADO (tools/mock-rcc), nunca contra o serviço oficial:
 *   - o servidor do SITRAC sobe com RCC_ENDPOINT apontando para o simulado (variável explícita, que vale mais que o .env);
 *   - global-setup.ts recusa rodar se /api/saude não disser que o ambiente é "simulado".
 * O que é testado é o artefato de produção (npm run build + node dist/server/main.js), servindo a interface e a API
 * na mesma origem, com os mesmos cabeçalhos de segurança (CSP incluída) que valem no ar.
 */
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const root = fileURLToPath(new URL('..', import.meta.url));
const APP_PORT = 3100;
const MOCK_PORT = 4110;

export default defineConfig({
  testDir: './specs',
  outputDir: '../test-results',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // O RCC simulado é um só e guarda estado: os testes rodam um de cada vez e cada um parte de um estado conhecido.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 1 : 0,
  reporter: [['list'], ['html', { outputFolder: '../playwright-report', open: 'never' }]],
  globalSetup: './global-setup.ts',
  use: {
    baseURL: `http://localhost:${APP_PORT}`,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'tablet', use: { ...devices['Desktop Chrome'], viewport: { width: 768, height: 1024 }, hasTouch: true } },
    { name: 'celular', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    {
      command: 'npm run mock:rcc',
      cwd: root,
      env: { MOCK_RCC_PORT: String(MOCK_PORT) },
      url: `http://127.0.0.1:${MOCK_PORT}/__mock/estado`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: 'npm run build && npm start',
      cwd: root,
      env: {
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        PORT: String(APP_PORT),
        PUBLIC_ORIGIN: `http://localhost:${APP_PORT}`,
        RCC_ENDPOINT: `http://localhost:${MOCK_PORT}/WSColetas.asmx`,
        RCC_FICHA_ALLOWED_HOSTS: 'localhost',
        CEP_VIACEP_URL: `http://localhost:${MOCK_PORT}/ws`,
        GEOCODE_URL: `http://localhost:${MOCK_PORT}/nominatim`,
        // O servidor carrega o .env: sem isto os testes gravariam coordenadas de endereços fictícios no banco Neon de verdade.
        CEP_DATABASE_URL: '',
        SERVE_WEB: 'true',
        WEB_DIST_DIR: 'dist/web',
        LOG_LEVEL: 'warn',
      },
      url: `http://localhost:${APP_PORT}/api/saude`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
