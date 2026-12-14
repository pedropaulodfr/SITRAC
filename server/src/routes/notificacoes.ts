import type { NotificacaoBaixasResposta, NotificacaoResumoResposta } from '@shared/contracts';
import { SITUACOES_DO_SINO, type SituacaoDoSino } from '@shared/status';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context';
import { viaRcc } from '../context';

const fresh = z.enum(['1', '0']).optional().transform((v) => v === '1');
const query = z.object({ fresh });
const iso = (ms: number): string => new Date(ms).toISOString();

/**
 * Sino de CTRs baixadas. O SITRAC não guarda nada: estas rotas só repassam o que o RCC devolveu agora (com o cache de 30 s).
 * Quem decide o que é "novo" é o navegador, que lembra só uma impressão embaralhada das CTRs já vistas.
 */
export function notificacoesRoutes(app: FastifyInstance, context: AppContext): void {
  const { data, guard } = context;

  /** Barato: só quantidades por situação. O navegador chama a cada minuto. */
  app.get('/api/notificacoes/resumo', async (request, reply): Promise<NotificacaoResumoResposta> => {
    const session = guard.requireSession(request);
    const { fresh: novo } = query.parse(request.query);
    return viaRcc(context, session, reply, async (ctx) => {
      const grupos = await Promise.all(SITUACOES_DO_SINO.map((s) => data.ctrsPorSituacao(ctx, s, { fresh: novo })));
      const contagens = Object.fromEntries(SITUACOES_DO_SINO.map((s, i) => [s, grupos[i]!.value.length])) as Record<SituacaoDoSino, number>;
      return { contagens, obtidoEm: iso(Math.min(...grupos.map((g) => g.obtidoEm))) };
    });
  });

  /** Só número e situação. O navegador chama quando a contagem mudou, ou na primeira abertura. */
  app.get('/api/notificacoes/baixas', async (request, reply): Promise<NotificacaoBaixasResposta> => {
    const session = guard.requireSession(request);
    const { fresh: novo } = query.parse(request.query);
    return viaRcc(context, session, reply, async (ctx) => {
      const grupos = await Promise.all(SITUACOES_DO_SINO.map((s) => data.ctrsPorSituacao(ctx, s, { fresh: novo })));
      const itens = SITUACOES_DO_SINO.flatMap((status, i) => grupos[i]!.value.map((c) => ({ numero: c.numero, status })));
      return { itens, obtidoEm: iso(Math.min(...grupos.map((g) => g.obtidoEm))) };
    });
  });
}
