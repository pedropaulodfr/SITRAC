/**
 * Erros da camada de integração com o RCC.
 *
 * `kind` diz o que aconteceu; quem decide como mostrar (HTTP, texto para o usuário) é a rota.
 * Nenhum campo desta classe carrega credenciais, XML bruto ou stack trace do servidor do RCC.
 */
export type RccErrorKind =
  /** Cidade, usuário ou senha não conferem (códigos 01, 02 e 03 nas tabelas de cada método). */
  | 'credenciais'
  /** O RCC recusou a operação com um código de negócio documentado (ou desconhecido). */
  | 'negocio'
  /** RCC fora do ar: código 99, falha de rede/TLS, HTTP 5xx ou SOAP Fault. */
  | 'indisponivel'
  /** O RCC não respondeu dentro do tempo. */
  | 'timeout'
  /** Resposta que não segue o contrato (XML inválido, sem `<codigo>`, DOCTYPE, tamanho excessivo...). */
  | 'protocolo'
  /** Proteção local (limite de chamadas simultâneas). */
  | 'limite';

export interface RccErrorInit {
  kind: RccErrorKind;
  method: string;
  /** Código oficial do RCC, quando houve resposta. */
  code?: string | null;
  /** Texto oficial do RCC, quando houve resposta. */
  officialMessage?: string | null;
  /**
   * Só em operações de escrita: não dá para saber se o RCC chegou a processar o pedido
   * (timeout ou queda depois do envio). Nunca repetir automaticamente.
   */
  uncertain?: boolean;
  /** Falha de rede transitória em LEITURA: vale uma segunda tentativa. Nunca é verdade em escrita. */
  retryable?: boolean;
  /** Detalhe técnico para log (sem dados sensíveis). Nunca exibido ao usuário. */
  detail?: string;
  cause?: unknown;
}

export class RccError extends Error {
  readonly kind: RccErrorKind;
  readonly method: string;
  readonly code: string | null;
  readonly officialMessage: string | null;
  readonly uncertain: boolean;
  readonly retryable: boolean;
  readonly detail: string | undefined;

  constructor(init: RccErrorInit) {
    super(`RCC ${init.method}: ${init.kind}${init.code ? ` (código ${init.code})` : ''}`, { cause: init.cause });
    this.name = 'RccError';
    this.kind = init.kind;
    this.method = init.method;
    this.code = init.code ?? null;
    this.officialMessage = init.officialMessage ?? null;
    this.uncertain = init.uncertain ?? false;
    this.retryable = init.retryable ?? false;
    this.detail = init.detail;
  }
}

export const isRccError = (value: unknown): value is RccError => value instanceof RccError;
