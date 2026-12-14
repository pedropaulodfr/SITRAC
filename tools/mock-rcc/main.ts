/**
 * Servidor HTTP do MOCK do RCC (NÃO é o serviço oficial). Uso: `npm run mock:rcc`.
 *
 *   POST /WSColetas.asmx      o endpoint SOAP simulado
 *   GET  /ficha?id=...        a "ficha de impressão" (página de mentira) apontada por ConsultarCTR
 *   POST /__mock/inject       {"method"?, "mode": "indisponivel"|"fault"|"lento"|"lixo", "times"?, "ms"?}
 *   POST /__mock/reset        volta os dados ao estado inicial
 *   POST /__mock/mover        {"conta":"01:usuario","numero","grupo"}  o destino baixa a CTR (só para teste)
 *   GET  /__mock/estado       quantas CTRs por situação, por conta
 *
 * Escuta só em 127.0.0.1. Contas de demonstração (fictícias; só valem aqui):
 *   prefeitura 01 · usuário "transportadora" · senha "demo1234"
 *   prefeitura 02 · usuário "outra-empresa"  · senha "demo1234"
 *   prefeitura 97 responde sempre "sistema indisponível" (código 99)
 */
import http from 'node:http';
import type { CtrStatusCode } from '../../shared/status';
import { MockRcc, type Injection } from './core';

const port = Number(process.env['MOCK_RCC_PORT'] ?? 4010);
const baseUrl = process.env['MOCK_RCC_BASE_URL'] ?? `http://localhost:${port}`;
const mock = new MockRcc({ baseUrl });

const MAX_BODY = 512 * 1024;
/** Para o teste do mapa: "nada encontrado" no Nominatim simulado (volta ao normal no reset). */
let geocodeVazio = false;

function readBody(request: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('corpo grande demais'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

const html = (title: string, body: string): string =>
  `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${title}</title><body style="font-family:system-ui;max-width:42rem;margin:3rem auto;padding:0 1rem"><p style="background:#fde68a;padding:.75rem;border-radius:.5rem"><strong>MOCK</strong> — esta página é uma simulação do RCC. Não é um documento oficial.</p>${body}</body></html>`;

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', baseUrl);
  response.setHeader('X-SITRAC-Mock', 'true');
  try {
    if (request.method === 'POST' && url.pathname === '/WSColetas.asmx') {
      const result = await mock.handle(request.headers['soapaction'] as string | undefined ?? null, await readBody(request));
      response.writeHead(result.status, { 'Content-Type': result.contentType });
      response.end(result.body);
      return;
    }
    if (request.method === 'GET' && url.pathname === '/ficha') {
      const id = url.searchParams.get('id') ?? '';
      const numero = Buffer.from(id, 'base64url').toString('utf8').replace(/^MOCK:/, '').replace(/[^A-Za-z0-9-]/g, '');
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(html('Ficha de impressão (MOCK)', `<h1>Ficha da CTR ${numero || '—'}</h1><p>Aqui apareceria a ficha de impressão oficial do RCC.</p>`));
      return;
    }
    // Faz as vezes do ViaCEP (CEP_VIACEP_URL=http://localhost:PORTA/ws): só o CEP 20040-020 existe; os demais respondem {erro:true}.
    const viacep = request.method === 'GET' ? /^\/ws\/(\d{8})\/json\/?$/.exec(url.pathname) : null;
    if (viacep) {
      const achou = viacep[1] === '20040020';
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(achou ? { cep: '20040-020', logradouro: 'Rua Modelo', bairro: 'Centro Modelo', localidade: 'Cidade Modelo', uf: 'RJ' } : { erro: 'true' }));
      return;
    }
    // Faz as vezes do Nominatim (GEOCODE_URL=http://localhost:PORTA/nominatim): sempre acha o mesmo ponto no Rio de Janeiro,
    // a não ser que o teste peça "nada encontrado" por /__mock/geocode.
    if (url.pathname === '/nominatim/search' && request.method === 'GET') {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(geocodeVazio ? [] : [{ lat: '-22.9068', lon: '-43.1729' }]));
      return;
    }
    if (url.pathname === '/__mock/geocode' && request.method === 'POST') {
      geocodeVazio = (JSON.parse(await readBody(request)) as { vazio?: boolean }).vazio === true;
      response.writeHead(204).end();
      return;
    }
    if (url.pathname === '/__mock/inject' && request.method === 'POST') {
      mock.inject(JSON.parse(await readBody(request)) as Injection);
      response.writeHead(204).end();
      return;
    }
    if (url.pathname === '/__mock/reset' && request.method === 'POST') {
      mock.reset();
      geocodeVazio = false;
      response.writeHead(204).end();
      return;
    }
    if (url.pathname === '/__mock/mover' && request.method === 'POST') {
      const { conta, numero, grupo } = JSON.parse(await readBody(request)) as { conta: string; numero: string; grupo: CtrStatusCode };
      response.writeHead(mock.moverCtr(conta, numero, grupo) ? 204 : 404).end();
      return;
    }
    if (url.pathname === '/__mock/estado' && request.method === 'GET') {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ contas: mock.snapshot(), chamadas: mock.calls.length }));
      return;
    }
    response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Não encontrado');
  } catch (error) {
    response.writeHead(400, { 'Content-Type': 'text/plain' }).end(error instanceof Error ? error.message : 'erro');
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`\n  MOCK DO RCC — NÃO É O SERVIÇO OFICIAL — http://localhost:${port}/WSColetas.asmx`);
  console.log('  Contas fictícias: prefeitura 01 · transportadora / demo1234  |  prefeitura 02 · outra-empresa / demo1234');
  console.log('  Aponte o SITRAC para cá com RCC_ENDPOINT=http://localhost:' + port + '/WSColetas.asmx\n');
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => server.close(() => process.exit(0)));
