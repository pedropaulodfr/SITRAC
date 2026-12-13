/** Cliente da API do painel de administração (/admin/api). Token CSRF só na memória desta aba. */
import type { AdminAuditoriaDTO, AdminClientesResposta, AdminSessaoDTO, ErroApi, ErroResposta, PrefeiturasResposta } from '@shared/contracts';
import { ApiError } from './client';

let csrf: string | null = null;
let aoPerderSessao: (() => void) | null = null;
/** A tela registra o que fazer quando o servidor diz que a sessão do administrador terminou (voltar ao login). */
export const aoPerderSessaoAdmin = (fn: (() => void) | null): void => {
  aoPerderSessao = fn;
};

const FALHA: ErroApi = { tipo: 'indisponivel', titulo: 'Sem conexão com o SITRAC', mensagem: 'Não foi possível falar com o servidor.', orientacao: 'Confira a conexão e tente de novo.' };

async function chamar<T>(path: string, method: 'GET' | 'POST' = 'GET', body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method === 'POST' && csrf) headers['x-csrf-token'] = csrf;
  let res: Response;
  try {
    res = await fetch(`/admin/api${path}`, { method, headers, credentials: 'same-origin', ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  } catch {
    throw new ApiError(0, FALHA);
  }
  const text = await res.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  if (!res.ok) {
    const erro =
      (json as ErroResposta | undefined)?.erro ??
      (res.status === 404
        ? ({ tipo: 'desativado', titulo: 'Painel indisponível', mensagem: 'O painel de administração não está ligado neste servidor.' } satisfies ErroApi)
        : ({ tipo: 'interno', titulo: 'Resposta inesperada', mensagem: 'O servidor respondeu de um jeito que a tela não entende.' } satisfies ErroApi));
    // Sessão do administrador terminou (inatividade, servidor reiniciado): a tela não pode continuar mostrando o painel.
    if (res.status === 401 && erro.tipo === 'sessao' && !path.startsWith('/entrar')) {
      csrf = null;
      aoPerderSessao?.();
    }
    throw new ApiError(res.status, erro);
  }
  return json as T;
}

export const admin = {
  sessao: async (): Promise<AdminSessaoDTO> => {
    const s = await chamar<AdminSessaoDTO>('/sessao');
    csrf = s.autenticado ? (s.csrfToken ?? null) : null;
    return s;
  },
  entrar: async (usuario: string, senha: string, codigo?: string): Promise<AdminSessaoDTO> => {
    const s = await chamar<AdminSessaoDTO>('/entrar', 'POST', { usuario, senha, ...(codigo ? { codigo } : {}) });
    csrf = s.csrfToken ?? null;
    return s;
  },
  sair: async (): Promise<void> => {
    try {
      await chamar('/sair', 'POST', {});
    } finally {
      csrf = null;
    }
  },
  prefeituras: () => chamar<PrefeiturasResposta>('/prefeituras'),
  clientes: () => chamar<AdminClientesResposta>('/clientes'),
  auditoria: (pagina: number, porPagina = 10) => chamar<{ itens: AdminAuditoriaDTO[]; total: number; pagina: number; porPagina: number }>(`/auditoria?pagina=${pagina}&porPagina=${porPagina}`),
  acao: (rota: 'adicionar' | 'situacao' | 'vencimento' | 'usuarios' | 'email' | 'remover', corpo: unknown) => chamar<{ ok: true }>(`/clientes/${rota}`, 'POST', corpo),
};
