import { Semaphore } from '../lib/semaphore';
import type { AppConfig } from '../config/env';
import { RccClient, type RccLogger } from './client';
import { SoapTransport } from './soap/transport';

/** Monta o cliente do RCC a partir da configuração. `fetchImpl` existe para os testes injetarem um RCC de mentira. */
export function createRccClient(config: AppConfig, options: { fetchImpl?: typeof fetch; logger?: RccLogger } = {}): RccClient {
  const transport = new SoapTransport(
    {
      endpoint: config.rcc.endpoint,
      readTimeoutMs: config.rcc.readTimeoutMs,
      writeTimeoutMs: config.rcc.writeTimeoutMs,
      maxResponseBytes: 16 * 1024 * 1024,
      userAgent: 'SITRAC/0.1',
      retryDelayMs: config.env === 'test' ? 0 : 400,
    },
    options.fetchImpl,
  );
  return new RccClient({
    transport,
    semaphore: new Semaphore({ max: config.rcc.maxConcurrency }),
    allowDelete: config.rcc.allowExcluiCtr,
    ...(options.logger ? { logger: options.logger } : {}),
  });
}
