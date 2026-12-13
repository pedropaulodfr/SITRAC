import type { LoginInput, SessaoDTO } from '@shared/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { api, isApiError, setCsrfToken, setSessionLostHandler } from '../api/client';

/**
 * Por que a sessão desta aba acabou:
 *  - `saiu`: a pessoa saiu e o servidor CONFIRMOU (ou já não conhecia a sessão);
 *  - `saiu-sem-confirmar`: a pessoa saiu, mas o pedido ao servidor falhou (sem internet, erro): a sessão dele pode continuar aberta;
 *  - `expirada`: o servidor disse que a sessão terminou.
 */
export type FimDaSessao = 'saiu' | 'saiu-sem-confirmar' | 'expirada' | null;

interface SessionValue {
  status: 'loading' | 'anonimo' | 'autenticado';
  sessao: SessaoDTO | undefined;
  /** Lido na hora de redirecionar (um ref, não estado: precisa valer no mesmo instante em que a sessão é apagada). */
  motivoDoFim: () => FimDaSessao;
  /** Minutos de inatividade que encerram a sessão no servidor (para o aviso de `saiu-sem-confirmar`). */
  minutosDoFim: () => number | undefined;
  entrar: (input: LoginInput) => Promise<SessaoDTO>;
  sair: () => Promise<void>;
}

const Context = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const fim = useRef<FimDaSessao>(null);
  const minutosFim = useRef<number | undefined>(undefined);
  /** true enquanto o pedido de saída está no ar: nesse intervalo "a sessão terminou" é consequência da saída, não um aviso à parte. */
  const saindo = useRef(false);

  const query = useQuery({
    queryKey: ['sessao'],
    queryFn: async () => {
      const sessao = await api<SessaoDTO>('/api/sessao');
      setCsrfToken(sessao.autenticado ? (sessao.csrfToken ?? null) : null);
      return sessao;
    },
    staleTime: 60_000,
  });

  const login = useMutation({
    mutationFn: (input: LoginInput) => api<SessaoDTO>('/api/sessao/entrar', { method: 'POST', body: input }),
    onSuccess: (sessao) => {
      fim.current = null;
      setCsrfToken(sessao.csrfToken ?? null);
      client.removeQueries({ predicate: (q) => q.queryKey[0] !== 'prefeituras' && q.queryKey[0] !== 'saude' });
      client.setQueryData(['sessao'], sessao);
    },
  });

  const encerrarLocal = useCallback(() => {
    setCsrfToken(null);
    client.removeQueries({ predicate: (q) => q.queryKey[0] !== 'prefeituras' && q.queryKey[0] !== 'saude' });
    client.setQueryData(['sessao'], { autenticado: false } satisfies SessaoDTO);
  }, [client]);

  // Quando o servidor diz que a sessão acabou, a tela volta para o começo com um aviso.
  useEffect(() => {
    setSessionLostHandler((erro) => {
      if (saindo.current) return;
      fim.current = 'expirada';
      // guarda a tela em que a pessoa estava: depois de entrar de novo ela volta para lá
      const from = window.location.pathname + window.location.search;
      encerrarLocal();
      void navigate('/', { replace: true, state: { aviso: erro?.tipo === 'assinatura' ? 'assinatura' : 'sessao-expirada', ...(from === '/' || from.startsWith('/entrar') ? {} : { from }) } });
    });
    return () => setSessionLostHandler(null);
  }, [encerrarLocal, navigate]);

  const logout = useMutation({
    mutationFn: () => api<{ ok: true }>('/api/sessao/sair', { method: 'POST', body: {} }),
  });

  const value = useMemo<SessionValue>(
    () => ({
      status: query.isPending ? 'loading' : query.data?.autenticado ? 'autenticado' : 'anonimo',
      sessao: query.data,
      entrar: (input) => login.mutateAsync(input),
      motivoDoFim: () => fim.current,
      minutosDoFim: () => minutosFim.current,
      sair: async () => {
        if (saindo.current) return; // clique duplo
        saindo.current = true;
        const minutos = query.data?.inatividadeMinutos;
        let confirmada = true;
        try {
          await logout.mutateAsync();
        } catch (error) {
          // 401: o servidor já não conhecia a sessão (ela tinha terminado), então a pessoa de fato está fora.
          // Qualquer outra falha (sem internet, erro do servidor): a sessão DELE pode continuar válida até terminar sozinha.
          confirmada = isApiError(error) && error.status === 401;
        }
        // O motivo só é gravado AGORA, depois de saber o resultado, e antes de apagar a sessão desta aba: é o que o
        // AppShell lê ao redirecionar. (Gravar "saiu" antes do pedido fazia o aviso otimista vencer a falha.)
        fim.current = confirmada ? 'saiu' : 'saiu-sem-confirmar';
        minutosFim.current = minutos;
        // Mesmo sem resposta do servidor esta aba esquece a sessão; o que muda é o aviso, que não pode dizer "você saiu" sem saber.
        encerrarLocal();
        saindo.current = false;
        void navigate('/', {
          replace: true,
          state: confirmada ? { aviso: 'saiu' } : { aviso: 'saiu-sem-confirmar', ...(minutos ? { minutos } : {}) },
        });
      },
    }),
    [query.isPending, query.data, login, logout, encerrarLocal, navigate],
  );

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(Context);
  if (!value) throw new Error('useSession fora do SessionProvider');
  return value;
}
