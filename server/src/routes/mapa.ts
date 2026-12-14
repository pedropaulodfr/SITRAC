import { isCtrStatusCode, type CtrStatusCode } from '@shared/status';
import type { MapaPontoDTO, MapaResposta } from '@shared/contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context';
import { viaRcc } from '../context';
import { LocalizadorEmLote } from '../geo/localizador-em-lote';
import { appError } from '../http/errors';
import { obrasComEndereco } from '../services/agrupamentos';

const fresh = z.enum(['1', '0']).optional().transform((v) => v === '1');
const query = z.object({ fresh, situacao: z.string().max(10).optional() });
const iso = (ms: number): string => new Date(ms).toISOString();
/** O mapa mostra, no máximo, as obras com mais CTRs: mais que isso não se lê num mapa e custaria muitos endereços novos. */
const MAX_OBRAS = 300;

/**
 * Mapa único com a localização das obras (um ponto por endereço). A rota só LÊ o que já foi localizado; os endereços novos
 * vão para uma fila em segundo plano (LocalizadorEmLote) que respeita o limite do serviço gratuito de mapas.
 * A tela volta a perguntar enquanto `pendentes` for maior que zero.
 */
export function mapaRoutes(app: FastifyInstance, context: AppContext): void {
  const { data, guard } = context;
  const localizador = new LocalizadorEmLote(context);
  app.addHook('onClose', async () => localizador.parar());

  app.get('/api/mapa', { config: { rateLimit: { max: 90, timeWindow: '1 minute' } } }, async (request, reply): Promise<MapaResposta> => {
    const session = guard.requireSession(request);
    const { fresh: novo, situacao: pedida } = query.parse(request.query);
    const situacao = !pedida || pedida === 'todas' ? 'todas' : pedida;
    if (situacao !== 'todas' && !isCtrStatusCode(situacao)) throw appError(422, 'validacao', 'Situação inválida', 'Use uma das situações 00 a 06 ou "todas".');

    return viaRcc(context, session, reply, async (ctx) => {
      const base = situacao === 'todas' ? await data.todasAsCtrs(ctx, { fresh: novo }) : await data.ctrsPorSituacao(ctx, situacao as CtrStatusCode, { fresh: novo });
      const todas = obrasComEndereco(base.value).sort((a, b) => b.grupo.total - a.grupo.total || a.grupo.titulo.localeCompare(b.grupo.titulo, 'pt-BR'));
      const mostradas = todas.slice(0, MAX_OBRAS);
      // A memória do localizador é por empresa: a mesma chave de endereço de duas empresas nunca se mistura.
      const estados = localizador.consultar(mostradas.map((o) => ({ chave: `${ctx.tenant}|${o.grupo.chave}`, endereco: o.endereco })));

      const pontos: MapaPontoDTO[] = [];
      const semLocal: MapaResposta['semLocal'] = [];
      let pendentes = 0;
      for (const { grupo } of mostradas) {
        const estado = estados.get(`${ctx.tenant}|${grupo.chave}`);
        if (estado?.tipo === 'ok') pontos.push({ ...grupo, lat: estado.local.lat, lon: estado.local.lon, precisao: estado.local.precisao });
        else if (estado?.tipo === 'sem') semLocal.push({ chave: grupo.chave, titulo: grupo.titulo, subtitulo: grupo.subtitulo, total: grupo.total });
        else pendentes += 1; // pendente ou de molho depois de uma falha do serviço de mapas
      }
      return { situacao, pontos, semLocal, pendentes, totalObras: todas.length, truncado: todas.length > MAX_OBRAS, obtidoEm: iso(base.obtidoEm) };
    });
  });
}
