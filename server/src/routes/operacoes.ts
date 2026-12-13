/**
 * Operações que ESCREVEM no RCC. Regras (briefing, seções 5.9 e 7):
 *  - validar tudo ANTES de chamar o RCC;
 *  - só considerar a operação feita quando o RCC devolveu o código 00 (lido e interpretado pelo cliente SOAP);
 *  - depois do 00, reconsultar a CTR no RCC (melhor esforço) e mostrar a situação que o RCC informa;
 *  - nunca repetir sozinho: o resultado incerto é mostrado como incerto (ver services/idempotency.ts).
 */
import {
  emitirCtrSchema,
  enviarBasculanteSchema,
  enviarCacambaSchema,
  excluirCtrSchema,
  retirarCacambaSchema,
  type OperacaoResposta,
} from '@shared/contracts';
import { isValidCtrNumber } from '@shared/validators';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { SessionRecord } from '../auth/session-store';
import type { AppContext } from '../context';
import { viaRcc } from '../context';
import { appError } from '../http/errors';
import type { RccAuth } from '../rcc/client';
import { readIdempotencyKey } from '../services/idempotency';

interface Resultado {
  codigo: string;
  mensagem: string;
  numeroCtr?: string | null;
  idCtr?: string | null;
  resumo: string;
  /** false quando a própria operação já reconsultou o RCC (exclusão). Padrão: reconsulta a CTR depois do 00. */
  reconsultar?: boolean;
}

export function operacoesRoutes(app: FastifyInstance, context: AppContext): void {
  const { data, guard, idempotency, rcc, config } = context;

  /** Reconsulta a CTR no RCC. Falhar aqui NÃO desfaz nem invalida a operação já confirmada pelo código 00. */
  async function conferir(auth: RccAuth, numero: string | null | undefined): Promise<OperacaoResposta['verificacao']> {
    if (!numero) return undefined;
    try {
      const [ctr] = await rcc.consultaCtrs(auth, { numero });
      if (!ctr) return { confirmada: false, detalhe: 'O RCC confirmou a operação, mas a CTR ainda não apareceu na consulta. Confira a lista em instantes.' };
      return { confirmada: true, detalhe: ctr.statusRcc ? `Situação da CTR no RCC agora: ${ctr.statusRcc}.` : 'A CTR foi encontrada no RCC.' };
    } catch {
      return { confirmada: false, detalhe: 'A operação foi confirmada pelo RCC, mas não foi possível reconsultar a CTR agora.' };
    }
  }

  async function escrever<S extends z.ZodType>(
    request: FastifyRequest,
    reply: FastifyReply,
    rota: string,
    schema: S,
    executar: (auth: RccAuth, input: z.infer<S>) => Promise<Resultado>,
    session: SessionRecord = guard.requireSession(request),
  ): Promise<OperacaoResposta> {
    const input = schema.parse(request.body);
    const chave = readIdempotencyKey(request.headers['idempotency-key']);

    const { value, replay } = await idempotency.run(session.tenant, chave, `${rota}:${JSON.stringify(input)}`, () =>
      viaRcc(context, session, reply, async (_ctx, auth) => {
        const resultado = await executar(auth, input);
        data.invalidarOperacional(session.tenant);
        const verificacao = resultado.reconsultar === false ? undefined : await conferir(auth, resultado.numeroCtr);
        return {
          ok: true as const,
          codigo: resultado.codigo,
          mensagem: resultado.mensagem,
          ...(resultado.numeroCtr ? { numeroCtr: resultado.numeroCtr } : {}),
          ...(resultado.idCtr ? { idCtr: resultado.idCtr } : {}),
          resumo: resultado.resumo,
          ...(verificacao ? { verificacao } : {}),
        } satisfies OperacaoResposta;
      }),
    );
    if (replay) void reply.header('idempotent-replay', 'true');
    return value;
  }

  app.post('/api/ctrs', async (request, reply) =>
    escrever(request, reply, 'emitir', emitirCtrSchema, async (auth, input) => {
      const r = await rcc.solicitaCtr(auth, input);
      return { ...r, resumo: r.numeroCtr ? `CTR ${r.numeroCtr} emitida no RCC.` : 'CTR emitida no RCC.' };
    }),
  );

  app.post('/api/ctrs/enviar-cacamba', async (request, reply) =>
    escrever(request, reply, 'enviar-cacamba', enviarCacambaSchema, async (auth, input) => {
      const r = await rcc.enviaCacambaObra(auth, input);
      return { ...r, numeroCtr: input.numeroCtr, resumo: `Caçamba enviada para a obra da CTR ${input.numeroCtr}.` };
    }),
  );

  app.post('/api/ctrs/retirar-cacamba', async (request, reply) =>
    escrever(request, reply, 'retirar-cacamba', retirarCacambaSchema, async (auth, input) => {
      const r = await rcc.retirarCacambaObra(auth, input);
      return { ...r, numeroCtr: input.numeroCtr, resumo: `Retirada da caçamba registrada para a CTR ${input.numeroCtr}.` };
    }),
  );

  app.post('/api/ctrs/enviar-basculante', async (request, reply) =>
    escrever(request, reply, 'enviar-basculante', enviarBasculanteSchema, async (auth, input) => {
      // Defeito conhecido do RCC: com CTR inexistente, EnviaBasculante devolve SOAP Fault em vez de um código.
      // Conferir antes dá uma resposta clara e evita uma escrita de resultado incerto (docs/rcc/integracao.md, #21).
      const achadas = await rcc.consultaCtrs(auth, { numero: input.numeroCtr });
      if (achadas.length === 0) {
        throw appError(422, 'negocio', 'CTR não encontrada', `O RCC não tem a CTR ${input.numeroCtr} entre as CTRs deste transportador.`, {
          orientacao: 'Confira o número da CTR.',
          campos: { numeroCtr: 'CTR não encontrada' },
        });
      }
      const r = await rcc.enviaBasculante(auth, input);
      return { ...r, numeroCtr: input.numeroCtr, resumo: `Envio do basculante registrado para a CTR ${input.numeroCtr}.` };
    }),
  );

  /**
   * Exclusão: DESLIGADA por padrão. O RCC não documenta `ExcluiCTR` (regras, situações aceitas, códigos), então
   * ela só funciona com RCC_FEATURE_EXCLUI_CTR=true e, ainda assim, só vale depois de reconsultar o RCC.
   */
  app.post<{ Params: { numero: string } }>('/api/ctrs/:numero/excluir', async (request, reply) => {
    const session = guard.requireSession(request);
    if (!config.rcc.allowExcluiCtr) {
      throw appError(403, 'desativado', 'Excluir CTR não está disponível', 'O RCC não documenta a exclusão de CTR, por isso o SITRAC não oferece essa operação.', {
        orientacao: 'Para cancelar uma CTR, use o próprio RCC ou fale com a prefeitura.',
      });
    }
    const numero = request.params.numero.trim();
    if (!isValidCtrNumber(numero)) throw appError(422, 'validacao', 'Número da CTR inválido', 'Confira o número e tente de novo.');

    return escrever(
      request,
      reply,
      `excluir:${numero}`,
      excluirCtrSchema,
      async (auth, input) => {
        const antes = await rcc.consultaCtrs(auth, { numero });
        if (antes.length === 0) throw appError(404, 'negocio', 'CTR não encontrada', `O RCC não tem a CTR ${numero}.`);
        const r = await rcc.excluiCtr(auth, { numeroCtr: numero, motivo: input.motivo });
        // O código 00 sozinho não prova nada (o método não é documentado): só vale se a CTR sumiu.
        const depois = await rcc.consultaCtrs(auth, { numero });
        if (depois.length > 0) {
          throw appError(502, 'incerto', 'O RCC não confirmou a exclusão', 'O RCC respondeu, mas a CTR continua aparecendo na consulta.', {
            incerto: true,
            orientacao: 'Confira a CTR na lista antes de tentar de novo.',
            rcc: { metodo: 'ExcluiCTR', codigo: r.codigo, mensagem: r.mensagem },
          });
        }
        return { ...r, numeroCtr: numero, reconsultar: false, resumo: `CTR ${numero} excluída. O RCC não a mostra mais.` };
      },
      session,
    );
  });
}
