/**
 * Transporte HTTP da camada SOAP: timeouts, limite de tamanho da resposta, classificação de falhas
 * de rede e a regra de repetição.
 *
 * Regras (medidas no serviço real, ver docs/rcc/integracao.md, seção 7):
 * - Leitura: timeout de 40 s e UMA nova tentativa, só em falha de rede transitória (reset, 502/503/504).
 * - Escrita: timeout de 60 s e NUNCA repete. Se a falha acontece depois do envio, o resultado é INCERTO
 *   (`uncertain`): o pedido pode ter sido registrado. A interface manda conferir a lista antes de repetir.
 * - Falha antes do envio (DNS, conexão recusada, certificado) não deixa dúvida: nada foi registrado.
 */
import { RccError } from '../errors';
import { soapAction } from './envelope';
import type { MethodSpec } from './methods';

export interface TransportConfig {
  endpoint: string;
  readTimeoutMs: number;
  writeTimeoutMs: number;
  maxResponseBytes: number;
  userAgent: string;
  /** Pausa antes da nova tentativa de leitura. */
  retryDelayMs?: number;
}

export interface TransportResponse {
  status: number;
  text: string;
  elapsedMs: number;
}

/** Códigos de erro de rede que garantem que a requisição NÃO chegou ao servidor. */
const BEFORE_SEND = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'CERT_HAS_EXPIRED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'ERR_SSL_WRONG_VERSION_NUMBER',
]);

/** Falhas de rede que valem uma segunda tentativa em LEITURA. */
const TRANSIENT = new Set(['ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET', 'ETIMEDOUT', 'EAI_AGAIN', 'ECONNABORTED']);

const errorCode = (error: unknown): string | undefined => {
  const e = error as { code?: unknown; cause?: { code?: unknown } } | null;
  const code = e?.cause?.code ?? e?.code;
  return typeof code === 'string' ? code : undefined;
};

const isTimeout = (error: unknown): boolean => {
  const name = (error as { name?: string } | null)?.name;
  return name === 'TimeoutError' || name === 'AbortError';
};

const isXmlContentType = (value: string | null): boolean => !value || /(?:^|[\s;/+])xml\b/i.test(value);

export class SoapTransport {
  constructor(
    private readonly config: TransportConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async post(spec: MethodSpec, envelope: string): Promise<TransportResponse> {
    const attempts = spec.kind === 'read' ? 2 : 1;
    let last: RccError | undefined;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        return await this.once(spec, envelope);
      } catch (error) {
        if (!(error instanceof RccError)) throw error;
        last = error;
        if (!error.retryable || attempt === attempts) throw error;
        await new Promise((resolve) => setTimeout(resolve, this.config.retryDelayMs ?? 400));
      }
    }
    throw last ?? new RccError({ kind: 'indisponivel', method: spec.name, detail: 'falha desconhecida' });
  }

  private async once(spec: MethodSpec, envelope: string): Promise<TransportResponse> {
    const write = spec.kind === 'write';
    const timeoutMs = write ? this.config.writeTimeoutMs : this.config.readTimeoutMs;
    const started = performance.now();

    let response: Response;
    try {
      response = await this.fetchImpl(this.config.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/xml; charset=utf-8',
          Accept: 'text/xml, application/soap+xml',
          SOAPAction: soapAction(spec),
          'User-Agent': this.config.userAgent,
        },
        body: envelope,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw this.networkError(spec, error);
    }

    let text: string;
    try {
      text = await this.readCapped(response);
    } catch (error) {
      if (error instanceof RccError) throw error;
      throw this.networkError(spec, error);
    }

    const elapsedMs = Math.round(performance.now() - started);
    const { status } = response;

    // 200 = resposta normal; 500 = SOAP Fault (o corpo é lido adiante). Todo o resto é falha de transporte.
    if (status !== 200 && status !== 500) {
      const transient = status === 502 || status === 503 || status === 504;
      throw new RccError({
        kind: transient || status >= 500 || status === 429 ? 'indisponivel' : 'protocolo',
        method: spec.name,
        uncertain: write && status >= 500,
        retryable: transient && !write,
        detail: `HTTP ${status}`,
      });
    }
    if (!isXmlContentType(response.headers.get('content-type'))) {
      throw new RccError({
        kind: 'protocolo',
        method: spec.name,
        uncertain: write,
        detail: `tipo de conteúdo inesperado (${(response.headers.get('content-type') ?? '').slice(0, 40)})`,
      });
    }
    return { status, text, elapsedMs };
  }

  private async readCapped(response: Response): Promise<string> {
    const max = this.config.maxResponseBytes;
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > max) {
      await response.body?.cancel().catch(() => undefined);
      throw new RccError({ kind: 'protocolo', method: 'transporte', detail: `resposta de ${declared} bytes acima do limite` });
    }
    if (!response.body) return '';

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => undefined);
        throw new RccError({ kind: 'protocolo', method: 'transporte', detail: `resposta acima do limite de ${max} bytes` });
      }
      chunks.push(value);
    }
    return new TextDecoder('utf-8').decode(Buffer.concat(chunks));
  }

  private networkError(spec: MethodSpec, error: unknown): RccError {
    const write = spec.kind === 'write';
    const code = errorCode(error);

    if (isTimeout(error)) {
      return new RccError({
        kind: 'timeout',
        method: spec.name,
        uncertain: write,
        detail: 'tempo esgotado',
        cause: error,
      });
    }
    const beforeSend = code !== undefined && BEFORE_SEND.has(code);
    return new RccError({
      kind: 'indisponivel',
      method: spec.name,
      uncertain: write && !beforeSend,
      retryable: !write && code !== undefined && TRANSIENT.has(code),
      detail: `falha de rede${code ? ` (${code})` : ''}`,
      cause: error,
    });
  }
}
