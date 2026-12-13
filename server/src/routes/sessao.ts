import { loginSchema, type PrefeiturasResposta, type SaudeResposta, type SessaoDTO } from '@shared/contracts';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context';
import { acessoSuspenso, appError } from '../http/errors';
import type { SessionRecord } from '../auth/session-store';
import { isRccError } from '../rcc/errors';

const LOGIN_RATE = { max: 30, timeWindow: '15 minutes' };

export function sessaoRoutes(app: FastifyInstance, context: AppContext): void {
  const { config, rcc, sessions, data, guard, throttle } = context;

  /** Pública: diz se o servidor está ligado ao RCC oficial ou a uma simulação. Não consulta o RCC. */
  const dto = (session: SessionRecord, assinatura?: ReturnType<typeof guard.assinaturaDe>): SessaoDTO => ({
    autenticado: true,
    csrfToken: session.csrf,
    prefeitura: { codigo: session.cityCode, nome: session.cityName ?? `Prefeitura ${session.cityCode}` },
    usuario: session.username,
    expiraEm: new Date(session.expiresAt).toISOString(),
    inatividadeMinutos: Math.round(config.sessionIdleMs / 60_000),
    recursos: { excluiCtr: config.rcc.allowExcluiCtr },
    ...(assinatura?.liberado && assinatura.situacao === 'aviso'
      ? { assinatura: { situacao: 'aviso' as const, mensagem: assinatura.mensagem, ...(assinatura.vencimento ? { vencimento: assinatura.vencimento } : {}) } }
      : {}),
  });

  app.get('/api/saude', async (): Promise<SaudeResposta> => ({ ok: true, versao: context.versao, ambiente: config.ambiente }));

  /** Primeira tela: as prefeituras vêm do RCC (ListaPrefeituras), nunca de uma lista fixa. */
  app.get('/api/prefeituras', async (): Promise<PrefeiturasResposta> => {
    const lista = await data.prefeituras();
    const itens = lista.value
      .map((p) => ({ codigo: p.codigo, nome: p.nome.trim().replace(/\s+/g, ' ') }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }) || a.codigo.localeCompare(b.codigo));
    return { itens, obtidoEm: new Date(lista.obtidoEm).toISOString(), desatualizada: lista.stale };
  });

  app.get('/api/sessao', async (request, reply): Promise<SessaoDTO> => {
    const session = guard.sessionFrom(request);
    if (!session) return { autenticado: false };
    const assinatura = guard.assinaturaDe(session);
    if (assinatura && !assinatura.liberado) {
      guard.clearCookie(reply);
      return { autenticado: false, bloqueio: acessoSuspenso().erro };
    }
    return dto(session, assinatura);
  });

  app.post('/api/sessao/entrar', { config: { rateLimit: LOGIN_RATE } }, async (request, reply): Promise<SessaoDTO> => {
    guard.checkOrigin(request);
    guard.requireJson(request);
    const input = loginSchema.parse(request.body);
    const username = input.username.trim();

    const ip = context.hmac('ip', request.ip);
    const conta = context.hmac('conta', input.cityCode, username.toLowerCase());
    const espera = throttle.retryAfterSeconds(ip, conta);
    if (espera > 0) {
      throw appError(429, 'limite', 'Muitas tentativas de entrada', 'Por segurança, o acesso foi pausado depois de várias tentativas que não deram certo.', {
        orientacao: `Espere ${Math.ceil(espera / 60)} minuto(s) e tente de novo. Confira o usuário e a senha no próprio RCC.`,
        tentarEmSegundos: espera,
      });
    }

    try {
      await rcc.verificarLogin({ cityCode: input.cityCode, username, password: input.password });
    } catch (error) {
      if (isRccError(error) && error.kind === 'credenciais') throw semDetalhes(error, () => throttle.registerFailure(ip, conta));
      throw error;
    }
    throttle.registerSuccess(ip, conta);

    // Só depois de provar que o login é do RCC: assim ninguém descobre, sem senha, quais empresas são clientes.
    const assinatura = context.assinaturas.consultar(input.cityCode, username);
    if (!assinatura.liberado) throw acessoSuspenso();

    // Sessão nova a cada login (nunca reaproveita um id antigo); a antiga, se houver, é encerrada.
    guard.destroy(guard.sessionFrom(request), reply);

    const nome = await nomeDaPrefeitura(context, input.cityCode);
    const session = sessions.create({
      tenant: context.tenantOf(input.cityCode, username),
      cityCode: input.cityCode,
      cityName: nome,
      username,
      password: input.password,
    });
    guard.setCookie(reply, session);
    // Quem acabou de entrar vê o RCC de agora: o que estava guardado como "operacional" desta empresa é descartado.
    data.invalidarOperacional(session.tenant);

    return dto(session, assinatura);
  });

  app.post('/api/sessao/sair', async (request, reply) => {
    const session = guard.requireSession(request);
    guard.destroy(session, reply);
    return { ok: true as const };
  });
}

/** Registra a falha e devolve o MESMO erro; a rota de login nunca diz se foi o usuário ou a senha que errou. */
function semDetalhes(error: unknown, registrar: () => void): unknown {
  registrar();
  return error;
}

async function nomeDaPrefeitura(context: AppContext, cityCode: string): Promise<string | null> {
  try {
    const lista = await context.data.prefeituras();
    return lista.value.find((p) => p.codigo === cityCode)?.nome.trim() ?? null;
  } catch {
    return null; // o nome é só um rótulo: a falha não impede o login
  }
}
