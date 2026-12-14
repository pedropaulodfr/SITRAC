import type {
  CtrDetalheResposta,
  CtrListaResposta,
  GrupoDetalheResposta,
  GrupoListaResposta,
  LocalizacaoDTO,
  MapaResposta,
  MtrListaResposta,
  OperacaoResposta,
  PrefeiturasResposta,
  ReferenciasDTO,
  ResumoSituacaoResposta,
  SaudeResposta,
  TipoAgrupamento,
} from '@shared/contracts';
import type { CtrStatusCode } from '@shared/status';
import { keepPreviousData, QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, isApiError } from './client';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // uma segunda tentativa só quando foi a conexão com o SITRAC que caiu; erro do RCC aparece na hora
      retry: (count, error) => isApiError(error) && error.status === 0 && count < 1,
    },
  },
});

/**
 * "Atualizar agora": enquanto as consultas ativas são refeitas, elas pedem `fresh=1` e o servidor ignora a cópia de até
 * 30 s. Sem isso, apertar "Atualizar" logo depois de abrir a tela devolveria os mesmos dados e a mesma hora.
 */
let freshMode = false;
export async function atualizarAgora(prefixes: string[]): Promise<void> {
  freshMode = true;
  try {
    await Promise.all(prefixes.map((prefix) => queryClient.refetchQueries({ queryKey: [prefix], type: 'active' })));
  } finally {
    freshMode = false;
  }
}
const fresh = (first: boolean): string => (freshMode ? `${first ? '?' : '&'}fresh=1` : '');

export const useSaude = () => useQuery({ queryKey: ['saude'], queryFn: () => api<SaudeResposta>('/api/saude'), staleTime: Infinity });

export const usePrefeituras = (enabled = true) =>
  useQuery({ queryKey: ['prefeituras'], queryFn: () => api<PrefeiturasResposta>('/api/prefeituras'), staleTime: 10 * 60_000, enabled });

export const useReferencias = () =>
  useQuery({ queryKey: ['referencias'], queryFn: () => api<ReferenciasDTO>(`/api/referencias${fresh(true)}`), staleTime: 10 * 60_000 });

export interface CtrFiltro {
  situacao: CtrStatusCode | 'todas';
  busca: string;
  pagina: number;
  porPagina: number;
}

export const useCtrs = (filtro: CtrFiltro) =>
  useQuery({
    queryKey: ['ctrs', filtro],
    queryFn: () => {
      const q = new URLSearchParams({ situacao: filtro.situacao, pagina: String(filtro.pagina), porPagina: String(filtro.porPagina) });
      if (filtro.busca.trim()) q.set('busca', filtro.busca.trim());
      return api<CtrListaResposta>(`/api/ctrs?${q}${fresh(false)}`);
    },
    placeholderData: keepPreviousData,
  });

export const resumoOptions = (situacao: CtrStatusCode) => ({
  queryKey: ['resumo', situacao] as const,
  queryFn: () => api<ResumoSituacaoResposta>(`/api/ctrs/resumo/${situacao}${fresh(true)}`),
});
export const useResumo = (situacao: CtrStatusCode) => useQuery(resumoOptions(situacao));

export const useCtr = (numero: string) =>
  useQuery({ queryKey: ['ctr', numero], queryFn: () => api<CtrDetalheResposta>(`/api/ctrs/${encodeURIComponent(numero)}`) });

/** Onde fica a obra da CTR. Endereço de CTR não muda, então o ponto não precisa ser pedido de novo enquanto a tela está aberta. */
export const useLocalizacaoCtr = (numero: string) =>
  useQuery({ queryKey: ['ctr-local', numero], queryFn: () => api<LocalizacaoDTO>(`/api/ctrs/${encodeURIComponent(numero)}/localizacao`), staleTime: Infinity });

/** Obras ou geradores, agrupados a partir das CTRs. A busca é feita no servidor, sobre a lista que o RCC devolveu. */
export const useGrupos = (tipo: TipoAgrupamento, busca: string) =>
  useQuery({
    queryKey: ['grupos', 'lista', tipo, busca],
    queryFn: () => api<GrupoListaResposta>(`/api/agrupamentos/${tipo}?${new URLSearchParams(busca.trim() ? { busca: busca.trim() } : {})}${fresh(false)}`),
    placeholderData: keepPreviousData,
  });

export const useGrupo = (tipo: TipoAgrupamento, chave: string) =>
  useQuery({ queryKey: ['grupos', 'detalhe', tipo, chave], queryFn: () => api<GrupoDetalheResposta>(`/api/agrupamentos/${tipo}/${encodeURIComponent(chave)}${fresh(true)}`) });

/** Ponto no mapa do endereço do grupo. Não muda enquanto a tela está aberta. */
export const useLocalizacaoGrupo = (tipo: TipoAgrupamento, chave: string) =>
  useQuery({ queryKey: ['grupo-local', tipo, chave], queryFn: () => api<LocalizacaoDTO>(`/api/agrupamentos/${tipo}/${encodeURIComponent(chave)}/localizacao`), staleTime: Infinity });

/**
 * Obras no mapa. Os pontos novos são localizados em segundo plano no servidor (devagar, para não sobrecarregar o serviço de mapas),
 * então enquanto houver `pendentes` a tela pergunta de novo a cada poucos segundos e o mapa vai enchendo.
 */
export const useMapa = (situacao: CtrStatusCode | 'todas') =>
  useQuery({
    queryKey: ['mapa', situacao],
    queryFn: () => api<MapaResposta>(`/api/mapa?situacao=${situacao}${fresh(false)}`),
    placeholderData: keepPreviousData,
    refetchInterval: (query) => ((query.state.data?.pendentes ?? 0) > 0 ? 3_000 : false),
  });

export const useObras = () => useQuery({ queryKey: ['obras'], queryFn: () => api<MtrListaResposta>(`/api/obras${fresh(true)}`) });

/** Escrita no RCC. Depois de um sucesso, tudo que era operacional é lido de novo. */
export function useOperacao(path: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (args: { body: unknown; key: string }) => api<OperacaoResposta>(path, { method: 'POST', body: args.body, idempotencyKey: args.key }),
    onSuccess: () => {
      for (const key of ['ctrs', 'resumo', 'ctr', 'obras', 'grupos', 'mapa']) void client.invalidateQueries({ queryKey: [key] });
    },
  });
}

export interface EnderecoDoCep {
  cep: string;
  logradouro: string;
  bairro: string;
  localidade: string;
  uf: string;
}

/** Endereço de um CEP (8 números). Erro 404 = CEP não existe; 503 = consulta fora do ar agora. */
export const buscarCep = (cep: string, signal?: AbortSignal): Promise<EnderecoDoCep> => api<EnderecoDoCep>(`/api/cep/${cep}`, signal ? { signal } : {});
