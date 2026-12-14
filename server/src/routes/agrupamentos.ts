import type { GrupoDetalheResposta, GrupoListaResposta, LocalizacaoDTO, TipoAgrupamento } from '@shared/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context';
import { viaRcc } from '../context';
import { localizarEndereco } from '../geo/localizar-endereco';
import { appError } from '../http/errors';
import { detalharGrupo, listarGrupos } from '../services/agrupamentos';
import { enriquecerCtr } from '../services/ctr-query';

const tipoSchema = z.enum(['obras', 'geradores']);
const chaveSchema = z.string().regex(/^[a-z0-9-]{1,40}$/);
const fresh = z.enum(['1', '0']).optional().transform((v) => v === '1');
const listaQuery = z.object({ fresh, busca: z.string().trim().max(80).optional() });

const iso = (ms: number): string => new Date(ms).toISOString();

/** Obras e geradores: as CTRs que o RCC devolveu, agrupadas por endereço de obra ou por CPF/CNPJ de gerador. */
export function agrupamentosRoutes(app: FastifyInstance, context: AppContext): void {
  const { data, guard } = context;

  const lerTipo = (valor: string): TipoAgrupamento => {
    const r = tipoSchema.safeParse(valor);
    if (!r.success) throw appError(404, 'negocio', 'Página não encontrada', 'Use "obras" ou "geradores".');
    return r.data;
  };
  const lerChave = (valor: string): string => {
    const r = chaveSchema.safeParse(valor);
    if (!r.success) throw appError(404, 'negocio', 'Não encontrado', 'Essa obra ou esse gerador não foi encontrado.');
    return r.data;
  };

  app.get<{ Params: { tipo: string } }>('/api/agrupamentos/:tipo', async (request, reply): Promise<GrupoListaResposta> => {
    const session = guard.requireSession(request);
    const tipo = lerTipo(request.params.tipo);
    const query = listaQuery.parse(request.query);
    return viaRcc(context, session, reply, async (ctx) => {
      const [base, classes] = await Promise.all([data.todasAsCtrs(ctx, { fresh: query.fresh }), data.classes(ctx).then((c) => c.value, () => undefined)]);
      return listarGrupos(tipo, base.value.map((c) => enriquecerCtr(c, classes)), query.busca ?? null, iso(base.obtidoEm));
    });
  });

  app.get<{ Params: { tipo: string; chave: string } }>('/api/agrupamentos/:tipo/:chave', async (request, reply): Promise<GrupoDetalheResposta> => {
    const session = guard.requireSession(request);
    const tipo = lerTipo(request.params.tipo);
    const chave = lerChave(request.params.chave);
    const { fresh: novo } = z.object({ fresh }).parse(request.query);
    return viaRcc(context, session, reply, async (ctx) => {
      const [base, classes] = await Promise.all([data.todasAsCtrs(ctx, { fresh: novo }), data.classes(ctx).then((c) => c.value, () => undefined)]);
      const enriquecidas = base.value.map((c) => enriquecerCtr(c, classes));
      const detalhe = detalharGrupo(tipo, chave, enriquecidas, iso(base.obtidoEm));
      if (!detalhe) throw appError(404, 'negocio', tipo === 'obras' ? 'Obra não encontrada' : 'Gerador não encontrado', 'Ela não aparece mais nas CTRs que o RCC devolveu. Volte para a lista.');
      return detalhe;
    });
  });

  /** Ponto no mapa do endereço do grupo (obra: o endereço da obra; gerador: o endereço do gerador). */
  app.get<{ Params: { tipo: string; chave: string } }>(
    '/api/agrupamentos/:tipo/:chave/localizacao',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply): Promise<LocalizacaoDTO> => {
      const session = guard.requireSession(request);
      const tipo = lerTipo(request.params.tipo);
      const chave = lerChave(request.params.chave);
      const endereco = await viaRcc(context, session, reply, async (ctx) => {
        const base = await data.todasAsCtrs(ctx, {});
        const detalhe = detalharGrupo(tipo, chave, base.value, iso(base.obtidoEm));
        if (!detalhe) throw appError(404, 'negocio', 'Não encontrado', 'Essa obra ou esse gerador não aparece mais nas CTRs do RCC.');
        return detalhe.endereco;
      });
      return localizarEndereco(context, endereco);
    },
  );
}
