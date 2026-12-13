/**
 * Cliente do RCC ligado a um `fetch` falso, para testar timeout, repetição, códigos e logs sem rede.
 * As respostas que alimentam os testes vêm das fixtures reais anonimizadas.
 */
import { RccClient, type RccAuth, type RccLogger } from '../../src/rcc/client';
import { SoapTransport, type TransportConfig } from '../../src/rcc/soap/transport';
import { Semaphore } from '../../src/lib/semaphore';

export const AUTH: RccAuth = { cityCode: '03', username: 'usuario-teste', password: 'senha-teste' };

export interface FakeCall {
  method: string;
  body: string;
  signal: AbortSignal;
}

export type Handler = (call: FakeCall) => Response | Promise<Response>;

export const xmlResponse = (xml: string, status = 200, contentType = 'text/xml; charset=utf-8'): Response =>
  new Response(xml, { status, headers: { 'content-type': contentType } });

/** Resposta SOAP de um resultado com o formato real do RCC. */
export const rccResult = (method: string, inner: string): string =>
  `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema"><soap:Body><${method}Response xmlns="http://tempuri.org/"><${method}Result><resultado xmlns="">${inner}</resultado></${method}Result></${method}Response></soap:Body></soap:Envelope>`;

export const rccCode = (method: string, codigo: string, mensagem: string): string =>
  rccResult(method, `<codigo>${codigo}</codigo><mensagem>${mensagem}</mensagem>`);

/** Erro de rede como o `fetch` do Node o devolve: `TypeError: fetch failed` com `cause.code`. */
export const networkError = (code: string): Error => Object.assign(new TypeError('fetch failed'), { cause: { code } });

/** Fica pendurado até o `AbortSignal` disparar, como um servidor que não responde. */
export const hang: Handler = ({ signal }) =>
  new Promise<Response>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  });

export interface Harness {
  client: RccClient;
  calls: FakeCall[];
  semaphore: Semaphore;
}

export function makeClient(
  handler: Handler,
  options: { allowDelete?: boolean; logger?: RccLogger; transport?: Partial<TransportConfig>; maxConcurrent?: number } = {},
): Harness {
  const calls: FakeCall[] = [];
  const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
    const headers = init?.headers as Record<string, string>;
    const method = String(headers['SOAPAction']).replace(/"/g, '').replace('http://tempuri.org/', '');
    const call: FakeCall = { method, body: String(init?.body), signal: init?.signal as AbortSignal };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;

  const transport = new SoapTransport(
    {
      endpoint: 'https://rcc.invalid/WSColetas.asmx',
      readTimeoutMs: 250,
      writeTimeoutMs: 250,
      maxResponseBytes: 1_000_000,
      userAgent: 'SITRAC-test',
      retryDelayMs: 1,
      ...options.transport,
    },
    fetchImpl,
  );
  const semaphore = new Semaphore({ max: options.maxConcurrent ?? 4 });
  const client = new RccClient({
    transport,
    semaphore,
    ...(options.logger ? { logger: options.logger } : {}),
    allowDelete: options.allowDelete ?? false,
  });
  return { client, calls, semaphore };
}
