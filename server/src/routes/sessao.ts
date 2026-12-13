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

  app.get('/api/saude', async (): Promise<SaudeResposta> => ({ ok: true, versao: context.versao, ambiente: config.ambiente, escolhePrefeitura: !context.assinaturas.ligado }));

  /** Primeira tela: as prefeituras vêm do RCC (ListaPrefeituras), nunca de uma lista fixa. */
  app.get('/api/prefeituras', async (): Promise<PrefeiturasResposta> => listarPrefeituras(context));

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
    // Sem prefeitura informada a conta é só o usuário; com ela, o par prefeitura + usuário.
    const conta = context.hmac('conta', input.cityCode ?? '*', username.toLowerCase());
    const espera = throttle.retryAfterSeconds(ip, conta);
    if (espera > 0) {
      throw appError(429, 'limite', 'Muitas tentativas de entrada', 'Por segurança, o acesso foi pausado depois de várias tentativas que não deram certo.', {
        orientacao: `Espere ${Math.ceil(espera / 60)} minuto(s) e tente de novo. Confira o usuário e a senha no próprio RCC.`,
        tentarEmSegundos: espera,
      });
    }

    let cityCode = input.cityCode;
    if (!cityCode) {
      // O servidor descobre a prefeitura pela lista de assinaturas. Sem a lista (modo antigo) a pessoa precisa escolher.
      if (!context.assinaturas.ligado) {
        throw appError(422, 'validacao', 'Escolha a prefeitura', 'Informe a prefeitura para entrar.', { campos: { cityCode: 'Escolha a prefeitura' } });
      }
      const candidatas = context.assinaturas.prefeiturasDoUsuario(username);
      const aprovadas: string[] = [];
      let indisponivel: unknown;
      for (const candidata of candidatas) {
        try {
          await rcc.verificarLogin({ cityCode: candidata, username, password: input.password });
          aprovadas.push(candidata);
        } catch (error) {
          if (isRccError(error) && error.kind === 'credenciais') continue;
          indisponivel ??= error;
        }
      }
      if (aprovadas.length === 0) {
        if (indisponivel) throw indisponivel;
        // Usuário fora da lista e senha errada têm a MESMA resposta: não dá para descobrir quem é cliente.
        throttle.registerFailure(ip, conta);
        throw appError(401, 'credenciais', 'Usuário ou senha não conferem', 'O RCC não aceitou esse usuário e senha.', {
          orientacao: 'Confira o usuário e a senha: são os mesmos do RCC. Se estiverem certos, a sua empresa pode ainda não ter acesso ao SITRAC; fale com sitracgestao@gmail.com.',
        });
      }
      if (candidatas.length > 1) {
        // O login consta em mais de uma prefeitura e a senha valeu em pelo menos uma (a pessoa provou quem é): todas as vinculadas
        // são oferecidas, mesmo que o RCC tenha recusado ou não tenha respondido numa delas; a escolha chega num segundo envio, com `cityCode`.
        throttle.registerSuccess(ip, conta);
        const nomes = new Map((await listarPrefeituras(context).catch(() => ({ itens: [] }))).itens.map((p) => [p.codigo, p.nome]));
        return {
          autenticado: false,
          escolherPrefeitura: candidatas.map((codigo) => ({ codigo, nome: nomes.get(codigo) ?? `Prefeitura ${codigo}` })),
        };
      }
      cityCode = aprovadas[0] as string;
    } else {
      try {
        await rcc.verificarLogin({ cityCode, username, password: input.password });
      } catch (error) {
        if (isRccError(error) && error.kind === 'credenciais') throw semDetalhes(error, () => throttle.registerFailure(ip, conta));
        throw error;
      }
    }
    throttle.registerSuccess(ip, conta);

    // Só depois de provar que o login é do RCC: assim ninguém descobre, sem senha, quais empresas são clientes.
    const assinatura = context.assinaturas.consultar(cityCode, username);
    if (!assinatura.liberado) throw acessoSuspenso();

    // Sessão nova a cada login (nunca reaproveita um id antigo); a antiga, se houver, é encerrada.
    guard.destroy(guard.sessionFrom(request), reply);

    const nome = await nomeDaPrefeitura(context, cityCode);
    const session = sessions.create({
      tenant: context.tenantOf(cityCode, username),
      cityCode,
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

/** Prefeituras do RCC (ListaPrefeituras), em ordem alfabética. Usada pela tela de escolha e pelo painel de administração. */
export async function listarPrefeituras(context: AppContext): Promise<PrefeiturasResposta> {
  const lista = await context.data.prefeituras();
  const itens = lista.value
    .map((p) => ({ codigo: p.codigo, nome: p.nome.trim().replace(/\s+/g, ' ') }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }) || a.codigo.localeCompare(b.codigo));
  return { itens, obtidoEm: new Date(lista.obtidoEm).toISOString(), desatualizada: lista.stale };
}
