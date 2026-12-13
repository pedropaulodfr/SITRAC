import type { MockRcc } from './core';

/**
 * `fetch` de mentira que entrega as requisições SOAP direto ao mock, sem rede. Usado nos testes do servidor.
 * Respeita `signal`, para que os tempos limite do cliente do RCC possam ser exercitados.
 */
export function mockFetch(mock: MockRcc): typeof fetch {
  return (async (_input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]): Promise<Response> => {
    const headers = new Headers(init?.headers);
    const pending = mock.handle(headers.get('soapaction'), String(init?.body ?? ''));
    const signal = init?.signal;
    const result = signal
      ? await Promise.race([
          pending,
          new Promise<never>((_resolve, reject) => {
            const abort = () => reject(signal.reason ?? new DOMException('aborted', 'AbortError'));
            if (signal.aborted) abort();
            else signal.addEventListener('abort', abort, { once: true });
          }),
        ])
      : await pending;
    return new Response(result.body, { status: result.status, headers: { 'content-type': result.contentType } });
  }) as typeof fetch;
}
