import type { LoginInput, SessaoDTO } from '@shared/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { ErroApi } from '@shared/contracts';
import { esquecerUltimoGerador } from '../lib/ultimo-gerador';
import { api, isApiError, setCsrfToken, setSessionLostHandler, ultimaRespostaEm } from '../api/client';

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
  /** Para perceber a virada "estava entrada → já não está" (servidor reiniciado, sessão vencida em silêncio, acesso suspenso). */
  const eraAutenticado = useRef(false);

  const query = useQuery({
    queryKey: ['sessao'],
    queryFn: async () => {
      const sessao = await api<SessaoDTO>('/api/sessao');
      // Estava entrada e agora não está: grava o motivo ANTES de a tela reagir (o AppShell lê isso ao redirecionar).
      if (!sessao.autenticado && eraAutenticado.current && !saindo.current) fim.current = 'expirada';
      setCsrfToken(sessao.autenticado ? (sessao.csrfToken ?? null) : null);
      return sessao;
    },
    staleTime: 60_000,
    // Voltar para a aba (ou o celular acordar) confere na hora se a sessão ainda vale.
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  });

  const login = useMutation({
    mutationFn: (input: LoginInput) => api<SessaoDTO>('/api/sessao/entrar', { method: 'POST', body: input }),
    onSuccess: (sessao) => {
      // Usuário e senha valem em mais de uma prefeitura: ainda não há sessão, a tela pede a escolha.
      if (!sessao.autenticado) return;
      fim.current = null;
      setCsrfToken(sessao.csrfToken ?? null);
      client.removeQueries({ predicate: (q) => q.queryKey[0] !== 'prefeituras' && q.queryKey[0] !== 'saude' });
      client.setQueryData(['sessao'], sessao);
    },
  });

  const encerrarLocal = useCallback(() => {
    eraAutenticado.current = false;
    esquecerUltimoGerador();
    setCsrfToken(null);
    client.removeQueries({ predicate: (q) => q.queryKey[0] !== 'prefeituras' && q.queryKey[0] !== 'saude' });
    client.setQueryData(['sessao'], { autenticado: false } satisfies SessaoDTO);
  }, [client]);

  // A sessão acabou (o servidor disse, ou a conferência periódica percebeu): a tela volta para o começo com um aviso.
  const sessaoPerdida = useCallback(
    (erro?: ErroApi) => {
      if (saindo.current) return;
      fim.current = 'expirada';
      // guarda a tela em que a pessoa estava: depois de entrar de novo ela volta para lá
      const from = window.location.pathname + window.location.search;
      encerrarLocal();
      void navigate('/', { replace: true, state: { aviso: erro?.tipo === 'assinatura' ? 'assinatura' : 'sessao-expirada', ...(from === '/' || from.startsWith('/entrar') ? {} : { from }) } });
    },
    [encerrarLocal, navigate],
  );

  useEffect(() => {
    setSessionLostHandler(sessaoPerdida);
    return () => setSessionLostHandler(null);
  }, [sessaoPerdida]);

  // Conferência que NÃO depende de a pessoa clicar: se a sessão virou "não autenticado" por qualquer motivo, a tela sai de cena.
  useEffect(() => {
    if (query.data?.autenticado) eraAutenticado.current = true;
    else if (query.data && eraAutenticado.current) sessaoPerdida(query.data.bloqueio);
  }, [query.data, sessaoPerdida]);

  // Relógio: no fim absoluto da sessão e depois do tempo parado, pergunta ao servidor (sem isso a tela ficaria aberta, parada, para sempre).
  const sessaoAtual = query.data;
  useEffect(() => {
    if (!sessaoAtual?.autenticado) return;
    const idleMs = (sessaoAtual.inatividadeMinutos ?? 30) * 60_000;
    const fimMs = sessaoAtual.expiraEm ? Date.parse(sessaoAtual.expiraEm) : Number.POSITIVE_INFINITY;
    const timer = window.setInterval(() => {
      const agora = Date.now();
      if (agora >= fimMs || agora - ultimaRespostaEm() >= idleMs + 1_000) void client.invalidateQueries({ queryKey: ['sessao'] });
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [sessaoAtual, client]);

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
