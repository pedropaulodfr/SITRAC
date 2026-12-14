import type { NotificacaoBaixasResposta, NotificacaoResumoResposta } from '@shared/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef } from 'react';
import { avaliar, contagensMudaram, gravarMemoria, lerMemoria, marcarComoVistas, type BaixaDaLista, type Memoria } from '../lib/notificacoes';
import { api } from './client';

const INTERVALO_MS = 60_000;

interface Estado {
  novas: BaixaDaLista[];
}

/**
 * CTRs baixadas que a pessoa ainda não viu. A cada minuto (só com a aba visível) pergunta ao servidor APENAS as contagens por
 * situação; a lista de números só é baixada quando alguma contagem mudou (ou na primeira consulta desta tela).
 * A lista fica só na memória da tela: no navegador é gravada somente a impressão embaralhada das já vistas (lib/notificacoes.ts).
 */
export function useNotificacoes(escopo: string | null) {
  const client = useQueryClient();
  const chave = ['notificacoes', escopo] as const;
  const memoria = useRef<Memoria | null>(null);
  const itens = useRef<BaixaDaLista[] | null>(null);
  const escopoAtual = useRef<string | null>(null);

  const query = useQuery<Estado>({
    queryKey: chave,
    enabled: escopo !== null,
    refetchInterval: INTERVALO_MS,
    refetchOnWindowFocus: true,
    staleTime: INTERVALO_MS / 2,
    // Se o sino falhar, o resto do sistema segue; o erro não aparece para a pessoa.
    retry: false,
    queryFn: async () => {
      if (escopo === null) return { novas: [] };
      if (escopoAtual.current !== escopo) {
        escopoAtual.current = escopo;
        memoria.current = await lerMemoria(escopo);
        itens.current = null;
      }
      const resumo = await api<NotificacaoResumoResposta>('/api/notificacoes/resumo');
      if (itens.current === null || contagensMudaram(memoria.current, resumo.contagens)) {
        itens.current = (await api<NotificacaoBaixasResposta>('/api/notificacoes/baixas')).itens;
      }
      const resultado = await avaliar(memoria.current, escopo, itens.current);
      memoria.current = resultado.memoria;
      gravarMemoria(resultado.memoria);
      return { novas: resultado.novas };
    },
  });

  /** Sem argumento, marca todas as novas como vistas. */
  const marcar = useCallback(
    async (alvo?: BaixaDaLista[]) => {
      const atual = client.getQueryData<Estado>(chave);
      if (!atual || !memoria.current) return;
      const lista = alvo ?? atual.novas;
      memoria.current = await marcarComoVistas(memoria.current, lista);
      gravarMemoria(memoria.current);
      const numeros = new Set(lista.map((i) => i.numero));
      client.setQueryData<Estado>(chave, { novas: atual.novas.filter((n) => !numeros.has(n.numero)) });
    },
    // `chave` é recriada a cada render, mas só depende de `escopo`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [client, escopo],
  );

  return { novas: query.data?.novas ?? [], pronto: query.isSuccess, marcar };
}
