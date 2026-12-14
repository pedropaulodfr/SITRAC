import {
  type CtrDetalheResposta,
  type CtrListaResposta,
  type LocalizacaoDTO,
  type MtrListaResposta,
  type ReferenciasDTO,
  type ResumoSituacaoResposta,
} from '@shared/contracts';
import { CTR_STATUS_CODES, isCtrStatusCode, type CtrStatusCode } from '@shared/status';
import { isValidCtrNumber } from '@shared/validators';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context';
import { viaRcc } from '../context';
import { appError } from '../http/errors';
import { isRccError } from '../rcc/errors';
import { avaliarLinkFicha } from '../rcc/ficha-link';
import { traduzirRcc } from '../http/errors';
import { enriquecerCtr, filtrarCtrs, ordenarCtrs, paginar, resumir } from '../services/ctr-query';

/** `fresh=1`: botão "Atualizar" da tela; ignora a cópia de até 30 s. */
const fresh = z.enum(['1', '0']).optional().transform((v) => v === '1');

const listaQuery = z.object({
  fresh,
  situacao: z.string().optional(),
  busca: z.string().trim().max(80).optional(),
  pagina: z.coerce.number().int().min(1).max(10_000).default(1),
  porPagina: z.coerce.number().int().min(5).max(100).default(20),
});

const iso = (ms: number): string => new Date(ms).toISOString();

export function consultasRoutes(app: FastifyInstance, context: AppContext): void {
  const { data, guard, config } = context;

  app.get('/api/referencias', async (request, reply): Promise<ReferenciasDTO> => {
    const session = guard.requireSession(request);
    const { fresh: novo } = z.object({ fresh }).parse(request.query);
    const refs = await viaRcc(context, session, reply, (ctx) => data.referencias(ctx, { fresh: novo }));
    return { ...refs.value, obtidoEm: iso(refs.obtidoEm), desatualizada: refs.stale };
  });

  /** Lista de CTRs: UMA situação (00–06) ou todas. Busca e paginação são feitas aqui, sobre a lista do RCC. */
  app.get('/api/ctrs', async (request, reply): Promise<CtrListaResposta> => {
    const session = guard.requireSession(request);
    const query = listaQuery.parse(request.query);
    const situacao = query.situacao && query.situacao !== 'todas' ? query.situacao : null;
    if (situacao !== null && !isCtrStatusCode(situacao)) {
      throw appError(422, 'validacao', 'Situação inválida', `Use uma das situações ${CTR_STATUS_CODES.join(', ')} ou "todas".`);
    }

    return viaRcc(context, session, reply, async (ctx) => {
      const [base, classes] = await Promise.all([
        situacao ? data.ctrsPorSituacao(ctx, situacao as CtrStatusCode, { fresh: query.fresh }) : data.todasAsCtrs(ctx, { fresh: query.fresh }),
        // O nome da classe é um enfeite: se a lista de classes falhar, a lista de CTRs continua.
        data.classes(ctx).then((c) => c.value, () => undefined),
      ]);
      const filtradas = ordenarCtrs(filtrarCtrs(base.value.map((c) => enriquecerCtr(c, classes)), query.busca ?? null));
      const pagina = paginar(filtradas, query.pagina, query.porPagina);
      return {
        filtro: { situacao: situacao as CtrStatusCode | null, busca: query.busca ? query.busca : null },
        itens: pagina.itens,
        total: pagina.total,
        pagina: pagina.pagina,
        porPagina: query.porPagina,
        paginas: pagina.paginas,
        obtidoEm: iso(base.obtidoEm),
      };
    });
  });

  /** Resumo de UMA situação (o painel pede as sete, cada uma carrega e falha sozinha). */
  app.get<{ Params: { situacao: string } }>('/api/ctrs/resumo/:situacao', async (request, reply): Promise<ResumoSituacaoResposta> => {
    const session = guard.requireSession(request);
    const { situacao } = request.params;
    if (!isCtrStatusCode(situacao)) throw appError(422, 'validacao', 'Situação inválida', `Use uma das situações ${CTR_STATUS_CODES.join(', ')}.`);

    const { fresh: novo } = z.object({ fresh }).parse(request.query);
    return viaRcc(context, session, reply, async (ctx) => {
      const [base, classes] = await Promise.all([data.ctrsPorSituacao(ctx, situacao, { fresh: novo }), data.classes(ctx).then((c) => c.value, () => undefined)]);
      return resumir(situacao, base.value, classes, iso(base.obtidoEm));
    });
  });

  /** CTRs em obra e fiscalizações (ListaMTRs). Da mais antiga para a mais nova entrega. */
  app.get('/api/obras', async (request, reply): Promise<MtrListaResposta> => {
    const session = guard.requireSession(request);
    const { fresh: novo } = z.object({ fresh }).parse(request.query);
    return viaRcc(context, session, reply, async (ctx) => {
      const obras = await data.obras(ctx, { fresh: novo });
      const itens = [...obras.value].sort((a, b) => (a.entregueEm ?? '9999').localeCompare(b.entregueEm ?? '9999'));
      return { itens, obtidoEm: iso(obras.obtidoEm) };
    });
  });

  /** Detalhe: consulta por número (sempre direto no RCC, sem cache) e, se achou, a ficha de impressão. */
  app.get<{ Params: { numero: string } }>('/api/ctrs/:numero', async (request, reply): Promise<CtrDetalheResposta> => {
    const session = guard.requireSession(request);
    const numero = request.params.numero.trim();
    if (!isValidCtrNumber(numero)) throw appError(422, 'validacao', 'Número da CTR inválido', 'Confira o número e tente de novo.', { campos: { numeroCtr: 'Número da CTR inválido' } });

    return viaRcc(context, session, reply, async (ctx, auth) => {
      const [achadas, classes] = await Promise.all([
        context.rcc.consultaCtrs(auth, { numero }),
        data.classes(ctx).then((c) => c.value, () => undefined),
      ]);
      const ctr = achadas.find((c) => c.numero.toLowerCase() === numero.toLowerCase()) ?? achadas[0];
      if (!ctr) {
        throw appError(404, 'negocio', 'CTR não encontrada', `O RCC não tem a CTR ${numero} entre as CTRs deste transportador.`, {
          orientacao: 'Confira o número. Ele tem duas letras, um hífen e números, como AB-12345678.',
        });
      }

      // A ficha é um complemento: se falhar, a CTR continua sendo mostrada, com o motivo.
      let ficha: CtrDetalheResposta['ficha'] = null;
      let fichaErro: CtrDetalheResposta['fichaErro'] = null;
      try {
        const { link } = await context.rcc.consultarCtr(auth, ctr.numero);
        ficha = avaliarLinkFicha(link, config.rcc.fichaAllowedHosts);
      } catch (error) {
        if (isRccError(error) && error.kind === 'credenciais') throw error;
        fichaErro = isRccError(error)
          ? traduzirRcc(error).corpo
          : { tipo: 'interno', titulo: 'Ficha indisponível', mensagem: 'Não foi possível obter a ficha de impressão agora.' };
      }

      return { ctr: enriquecerCtr(ctr, classes), ficha, fichaErro, obtidoEm: iso(Date.now()) };
    });
  });

  /**
   * Onde fica a obra da CTR, para o mapa. O endereço vem da própria CTR no RCC (nunca do navegador), então esta rota
   * não serve de buscador de endereços para quem não tem a CTR. É chamada à parte do detalhe: o mapa pode demorar
   * (o serviço de mapas é público e atende um pedido por segundo) e a CTR não espera por ele.
   */
  app.get<{ Params: { numero: string } }>('/api/ctrs/:numero/localizacao', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply): Promise<LocalizacaoDTO> => {
    const session = guard.requireSession(request);
    const numero = request.params.numero.trim();
    if (!isValidCtrNumber(numero)) throw appError(422, 'validacao', 'Número da CTR inválido', 'Confira o número e tente de novo.', { campos: { numeroCtr: 'Número da CTR inválido' } });

    const obra = await viaRcc(context, session, reply, async (_ctx, auth) => {
      const achadas = await context.rcc.consultaCtrs(auth, { numero });
      const ctr = achadas.find((c) => c.numero.toLowerCase() === numero.toLowerCase()) ?? achadas[0];
      if (!ctr) throw appError(404, 'negocio', 'CTR não encontrada', `O RCC não tem a CTR ${numero} entre as CTRs deste transportador.`);
      return ctr.obra;
    });

    // O CEP completa o que o RCC não trouxe (a sigla do estado melhora muito a busca) e já está no banco próprio na maioria das vezes.
    let { rua, bairro, cidade } = obra;
    let uf = '';
    const cep = obra.cep.replace(/\D/g, '');
    if (cep.length === 8) {
      const porCep = await context.cep.consultar(cep);
      if (porCep.tipo === 'ok') {
        uf = porCep.endereco.uf;
        rua = rua.trim() || porCep.endereco.logradouro;
        bairro = bairro.trim() || porCep.endereco.bairro;
        cidade = cidade.trim() || porCep.endereco.localidade;
      }
    }
    if (!cidade.trim()) throw appError(404, 'negocio', 'Endereço da obra incompleto', 'Sem a cidade da obra não dá para mostrar no mapa.');

    const resultado = await context.geo.localizar({ rua, numero: obra.numero, bairro, cidade, uf });
    if (resultado.tipo === 'naoEncontrado') throw appError(404, 'negocio', 'Endereço não encontrado no mapa', 'Não achamos esse endereço no mapa. Confira o endereço da obra acima.');
    if (resultado.tipo === 'indisponivel') throw appError(503, 'indisponivel', 'Mapa indisponível', 'Não deu para localizar a obra no mapa agora. Tente de novo em instantes.');
    return resultado.local;
  });
}
