/**
 * Cliente da API do SITRAC. O navegador só fala com o servidor do SITRAC (nunca com o RCC).
 * Cookie de sessão: HttpOnly, o JavaScript não o enxerga. O token CSRF fica só na memória desta aba.
 */
import type { ErroApi, ErroResposta } from '@shared/contracts';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly erro: ErroApi,
  ) {
    super(erro.titulo);
    this.name = 'ApiError';
  }
}

export const isApiError = (value: unknown): value is ApiError => value instanceof ApiError;

let csrfToken: string | null = null;
let onSessionLost: ((erro?: ErroApi) => void) | null = null;
/** Quando o servidor respondeu pela última vez: é o que renova a inatividade da sessão lá. */
let ultimaResposta = Date.now();
export const ultimaRespostaEm = (): number => ultimaResposta;

export const setCsrfToken = (token: string | null): void => {
  csrfToken = token;
};
export const setSessionLostHandler = (handler: ((erro?: ErroApi) => void) | null): void => {
  onSessionLost = handler;
};

interface Options {
  method?: 'GET' | 'POST';
  body?: unknown;
  /** Identifica UMA tentativa de envio (evita registrar duas vezes no RCC). */
  idempotencyKey?: string;
  signal?: AbortSignal;
}

const SEM_CONEXAO: ErroApi = {
  tipo: 'indisponivel',
  titulo: 'Sem conexão com o SITRAC',
  mensagem: 'Não foi possível falar com o servidor do SITRAC. Pode ser a sua internet.',
  orientacao: 'Confira a conexão e tente de novo. Se você acabou de enviar algo, confira a lista antes de repetir.',
};

export async function api<T>(path: string, options: Options = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && csrfToken) headers['x-csrf-token'] = csrfToken;
  if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(0, SEM_CONEXAO);
  }

  ultimaResposta = Date.now();
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    parsed = undefined;
  }

  if (!response.ok) {
    const erro =
      (parsed as ErroResposta | undefined)?.erro ??
      ({
        tipo: 'interno',
        titulo: 'Resposta inesperada do SITRAC',
        mensagem: 'O servidor respondeu de um jeito que a tela não entende.',
        orientacao: 'Atualize a página e tente de novo.',
      } satisfies ErroApi);
    if (response.status === 401 && erro.tipo === 'sessao') onSessionLost?.();
    // Assinatura suspensa no meio do uso: o servidor já encerrou a sessão; a tela volta ao começo com o aviso.
    if (response.status === 403 && erro.tipo === 'assinatura') onSessionLost?.(erro);
    throw new ApiError(response.status, erro);
  }
  return parsed as T;
}

/** Uma chave nova para cada tentativa de envio de formulário. */
export const newIdempotencyKey = (): string => crypto.randomUUID();
