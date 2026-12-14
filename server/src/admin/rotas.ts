/**
 * Painel de administração das assinaturas (/admin/api/*). SÓ existe com ADMIN_ATIVO=true (senão as rotas nem são registradas: 404).
 *
 * Camadas: (1) a Cloudflare Access na frente, se configurada; (2) login próprio (usuário + hash scrypt do .env), com limite de
 * tentativas; (3) cookie de sessão HttpOnly/SameSite=Strict, curto; (4) Origin + token CSRF em tudo que altera; (5) auditoria.
 * Não passa pelo RCC e não enxerga CTRs: só a lista de clientes.
 */
import type { AdminAuditoriaDTO, AdminClienteDTO, AdminClientesResposta, AdminSessaoDTO, AssinaturaEfetiva, PrefeiturasResposta } from '@shared/contracts';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { SITUACOES, type Cliente } from '../assinaturas/assinaturas';
import { LoginThrottle } from '../auth/login-throttle';
import { newToken, safeEqual } from '../auth/crypto';
import { conferirSenha, HASH_FALSO } from '../auth/password';
import { conferirTotp } from '../auth/totp';
import type { AppContext } from '../context';
import { AppError, appError } from '../http/errors';
import { listarPrefeituras } from '../routes/sessao';
import { Auditoria, ipAnonimo } from './auditoria';

const IDLE_MS = 15 * 60_000;
const MAX_MS = 2 * 3_600_000;
const LOGIN_RATE = { max: 20, timeWindow: '15 minutes' };

interface AdminSession {
  id: string;
  csrf: string;
  usuario: string;
  criadaEm: number;
  vistaEm: number;
}

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use a data no formato AAAA-MM-DD');
const texto = z.string().trim().min(1).max(120);
/** E-mail opcional: vazio vale como não informado. */
const emailOpcional = z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), z.string().trim().email('Informe um e-mail válido').max(120).optional());
const usuarioRcc = z.string().trim().min(1).max(60);

const entrarSchema = z.object({ usuario: z.string().trim().min(1).max(60), senha: z.string().min(1).max(200), codigo: z.string().max(20).optional() });
const empresaSchema = z.object({ empresa: texto });
const adicionarSchema = z.object({
  empresa: texto,
  prefeitura: z.string().trim().min(1).max(20),
  usuarios: z.array(usuarioRcc).min(1).max(20),
  situacao: z.enum(SITUACOES).default('ativa'),
  vencimento: dataIso.optional(),
  observacao: z.string().trim().max(300).optional(),
  email: emailOpcional,
});
const emailSchema = z.object({ empresa: texto, email: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().email('Informe um e-mail válido').max(120).nullable()) });
const auditoriaQuery = z.object({ pagina: z.coerce.number().int().min(1).max(100_000).default(1), porPagina: z.coerce.number().int().min(5).max(50).default(10) });
const situacaoSchema = z.object({ empresa: texto, situacao: z.enum(SITUACOES) });
const vencimentoSchema = z.object({ empresa: texto, vencimento: dataIso.nullable() });
const usuariosSchema = z.object({ empresa: texto, adicionar: z.array(usuarioRcc).max(20).default([]), remover: z.array(usuarioRcc).max(20).default([]) });

export function adminRoutes(app: FastifyInstance, context: AppContext): void {
  const { config, guard, assinaturas } = context;
  const auditoria = new Auditoria(config.admin.auditoria, () => Date.now(), config.admin.auditoriaRetencaoDias);
  const sessions = new Map<string, AdminSession>();
  /** Último passo de TOTP aceito por administrador (impede reutilizar um código visto por alguém). */
  const ultimoPasso = new Map<string, number>();
  const throttle = new LoginThrottle({ pairMax: 5, accountMax: 15, ipMax: 20, windowMs: 15 * 60_000, blockMs: 15 * 60_000 });
  const cookieName = config.isProduction ? '__Host-sitrac.adm' : 'sitrac.adm';

  const setCookie = (reply: FastifyReply, s: AdminSession): void => {
    void reply.setCookie(cookieName, s.id, { httpOnly: true, secure: config.cookieSecure, sameSite: 'strict', path: '/', maxAge: Math.floor(MAX_MS / 1000) });
  };
  const clearCookie = (reply: FastifyReply): void => {
    void reply.clearCookie(cookieName, { path: '/', httpOnly: true, secure: config.cookieSecure, sameSite: 'strict' });
  };

  const sessionFrom = (request: FastifyRequest): AdminSession | undefined => {
    const id = request.cookies?.[cookieName];
    if (typeof id !== 'string' || id.length < 20 || id.length > 128) return undefined;
    const s = sessions.get(id);
    if (!s) return undefined;
    const t = Date.now();
    if (t - s.vistaEm > IDLE_MS || t - s.criadaEm > MAX_MS) {
      sessions.delete(id);
      return undefined;
    }
    s.vistaEm = t;
    return s;
  };
  const exigir = (request: FastifyRequest): AdminSession => {
    const s = sessionFrom(request);
    if (!s) throw appError(401, 'sessao', 'Sua sessão de administrador terminou', 'Entre de novo no painel.');
    if (request.method !== 'GET') {
      guard.checkOrigin(request);
      guard.requireJson(request);
      const token = request.headers['x-csrf-token'];
      if (typeof token !== 'string' || !safeEqual(token, s.csrf)) {
        throw appError(403, 'sessao', 'Pedido não autorizado', 'Não foi possível confirmar que este pedido veio da tela do painel.', { orientacao: 'Atualize a página e tente de novo.' });
      }
    }
    return s;
  };
  const varrer = (): void => {
    const t = Date.now();
    for (const [id, s] of sessions) if (t - s.vistaEm > IDLE_MS || t - s.criadaEm > MAX_MS) sessions.delete(id);
  };

  const efetiva = (c: Cliente): AssinaturaEfetiva => {
    const v = assinaturas.avaliar(c);
    if (v.liberado) return v.situacao === 'aviso' ? 'aviso' : 'ativa';
    return v.situacao === 'vencida' ? 'vencida' : 'suspensa';
  };
  const dto = (c: Cliente): AdminClienteDTO => ({
    empresa: c.empresa,
    prefeitura: c.prefeitura,
    usuarios: c.usuarios,
    situacao: c.situacao,
    efetiva: efetiva(c),
    ...(c.vencimento ? { vencimento: c.vencimento } : {}),
    ...(c.observacao ? { observacao: c.observacao } : {}),
    ...(c.email ? { email: c.email } : {}),
  });
  const sessaoDto = (s: AdminSession): AdminSessaoDTO => ({
    autenticado: true,
    usuario: s.usuario,
    csrfToken: s.csrf,
    expiraEm: new Date(Math.min(s.criadaEm + MAX_MS, s.vistaEm + IDLE_MS)).toISOString(),
  });

  /** Aplica uma alteração na lista; erro de validação vira 422 com a mensagem (nada é gravado). */
  const alterar = (mudar: (clientes: Cliente[]) => void): void => {
    try {
      assinaturas.alterar((dados) => mudar(dados.clientes));
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw appError(422, 'validacao', 'Não foi possível salvar', (error as Error).message.replace(/^arquivo de assinaturas inválido: /, ''));
    }
  };
  const achar = (clientes: Cliente[], empresa: string): Cliente => {
    const c = clientes.find((x) => x.empresa.toLowerCase() === empresa.toLowerCase());
    if (!c) throw appError(404, 'negocio', 'Empresa não encontrada', `Não há cliente chamado "${empresa}".`);
    return c;
  };
  /** O histórico guarda o IP truncado (LGPD: só a rede de origem, nunca o aparelho). */
  const ip = (request: FastifyRequest): string => ipAnonimo(request.ip);
  const registrar = (s: AdminSession, request: FastifyRequest, acao: string, empresa?: string, detalhe?: string): void =>
    auditoria.registrar({ admin: s.usuario, acao, ip: ip(request), ...(empresa ? { empresa } : {}), ...(detalhe ? { detalhe } : {}) });

  app.post('/admin/api/entrar', { config: { rateLimit: LOGIN_RATE } }, async (request, reply): Promise<AdminSessaoDTO> => {
    guard.checkOrigin(request);
    guard.requireJson(request);
    const { usuario, senha, codigo } = entrarSchema.parse(request.body);
    const nome = usuario.toLowerCase();
    const kIp = context.hmac('admip', request.ip);
    const kConta = context.hmac('admconta', nome);
    const espera = throttle.retryAfterSeconds(kIp, kConta);
    if (espera > 0) {
      throw appError(429, 'limite', 'Muitas tentativas', 'O acesso ao painel foi pausado depois de várias tentativas que não deram certo.', {
        orientacao: `Espere ${Math.ceil(espera / 60)} minuto(s) e tente de novo.`,
        tentarEmSegundos: espera,
      });
    }
    const guardado = config.admin.credenciais.get(nome);
    // sempre gasta o tempo de conferir um hash, exista o usuário ou não
    const ok = await conferirSenha(senha, guardado ?? HASH_FALSO);
    // Segundo fator (quando o administrador tem segredo): confere sempre, e a falha tem a mesma mensagem da senha errada.
    const segredo = config.admin.totp.get(nome);
    let passoOk = true;
    if (segredo) {
      const passo = conferirTotp(segredo, codigo ?? '', Date.now());
      passoOk = passo !== undefined && passo > (ultimoPasso.get(nome) ?? -1);
      if (passoOk && passo !== undefined) ultimoPasso.set(nome, passo); // o mesmo código não vale duas vezes
    }
    if (!guardado || !ok || !passoOk) {
      throttle.registerFailure(kIp, kConta);
      auditoria.registrar({ admin: nome.slice(0, 40), acao: 'login-falhou', ip: ip(request) });
      throw appError(401, 'credenciais', 'Usuário, senha ou código não conferem', 'Confira os dados e tente de novo.');
    }
    throttle.registerSuccess(kIp, kConta);
    varrer();
    const s: AdminSession = { id: newToken(), csrf: newToken(), usuario: nome, criadaEm: Date.now(), vistaEm: Date.now() };
    sessions.set(s.id, s);
    setCookie(reply, s);
    registrar(s, request, 'login');
    return sessaoDto(s);
  });

  app.get('/admin/api/sessao', async (request): Promise<AdminSessaoDTO> => {
    const s = sessionFrom(request);
    return s ? sessaoDto(s) : { autenticado: false };
  });

  app.post('/admin/api/sair', async (request, reply) => {
    const s = exigir(request);
    sessions.delete(s.id);
    clearCookie(reply);
    registrar(s, request, 'logout');
    return { ok: true as const };
  });

  app.get('/admin/api/clientes', async (request): Promise<AdminClientesResposta> => {
    exigir(request);
    return { itens: assinaturas.listar().map(dto), carenciaDias: config.assinaturas.carenciaDias };
  });

  /** Prefeituras do RCC (ListaPrefeituras): o painel escolhe de uma lista, não digita código. */
  app.get('/admin/api/prefeituras', async (request): Promise<PrefeiturasResposta> => {
    exigir(request);
    return listarPrefeituras(context);
  });

  app.get('/admin/api/auditoria', async (request): Promise<{ itens: AdminAuditoriaDTO[]; total: number; pagina: number; porPagina: number }> => {
    exigir(request);
    const q = auditoriaQuery.parse(request.query);
    const { itens, total } = auditoria.pagina(q.pagina, q.porPagina);
    return { itens, total, pagina: q.pagina, porPagina: q.porPagina };
  });

  app.post('/admin/api/clientes/adicionar', async (request) => {
    const s = exigir(request);
    const b = adicionarSchema.parse(request.body);
    // O código tem que existir no RCC. Se a lista do RCC não puder ser lida agora, não dá para conferir: recusa em vez de gravar um código às cegas.
    const lista = await listarPrefeituras(context).catch(() => undefined);
    if (!lista) throw appError(503, 'indisponivel', 'Não foi possível conferir a prefeitura', 'O RCC não respondeu a lista de prefeituras.', { orientacao: 'Tente de novo em alguns instantes.' });
    if (!lista.itens.some((p) => p.codigo === b.prefeitura)) throw appError(422, 'validacao', 'Prefeitura não encontrada', 'Escolha uma prefeitura da lista.', { campos: { prefeitura: 'Escolha uma prefeitura da lista' } });
    alterar((clientes) => {
      clientes.push({
        empresa: b.empresa,
        prefeitura: b.prefeitura,
        usuarios: b.usuarios,
        situacao: b.situacao,
        ...(b.vencimento ? { vencimento: b.vencimento } : {}),
        ...(b.observacao ? { observacao: b.observacao } : {}),
        ...(b.email ? { email: b.email } : {}),
      });
    });
    registrar(s, request, 'adicionar', b.empresa, `prefeitura ${b.prefeitura}, ${b.usuarios.length} usuário(s), ${b.situacao}`);
    return { ok: true as const };
  });

  app.post('/admin/api/clientes/situacao', async (request) => {
    const s = exigir(request);
    const b = situacaoSchema.parse(request.body);
    let antes = '';
    alterar((clientes) => {
      const c = achar(clientes, b.empresa);
      antes = c.situacao;
      c.situacao = b.situacao;
    });
    registrar(s, request, 'situacao', b.empresa, `${antes} → ${b.situacao}`);
    return { ok: true as const };
  });

  app.post('/admin/api/clientes/vencimento', async (request) => {
    const s = exigir(request);
    const b = vencimentoSchema.parse(request.body);
    let antes = '';
    alterar((clientes) => {
      const c = achar(clientes, b.empresa);
      antes = c.vencimento ?? 'nenhum';
      if (b.vencimento) c.vencimento = b.vencimento;
      else delete c.vencimento;
    });
    registrar(s, request, 'vencimento', b.empresa, `${antes} → ${b.vencimento ?? 'nenhum'}`);
    return { ok: true as const };
  });

  app.post('/admin/api/clientes/usuarios', async (request) => {
    const s = exigir(request);
    const b = usuariosSchema.parse(request.body);
    alterar((clientes) => {
      const c = achar(clientes, b.empresa);
      const sai = new Set(b.remover.map((u) => u.toLowerCase()));
      c.usuarios = c.usuarios.filter((u) => !sai.has(u.toLowerCase()));
      for (const u of b.adicionar) if (!c.usuarios.some((x) => x.toLowerCase() === u.toLowerCase())) c.usuarios.push(u);
    });
    registrar(s, request, 'usuarios', b.empresa, `+${b.adicionar.length} −${b.remover.length}`);
    return { ok: true as const };
  });

  app.post('/admin/api/clientes/email', async (request) => {
    const s = exigir(request);
    const b = emailSchema.parse(request.body);
    alterar((clientes) => {
      const c = achar(clientes, b.empresa);
      if (b.email) c.email = b.email;
      else delete c.email;
    });
    registrar(s, request, 'email', b.empresa, b.email ? 'definido' : 'removido'); // o e-mail em si não vai para o histórico
    return { ok: true as const };
  });

  app.post('/admin/api/clientes/remover', async (request) => {
    const s = exigir(request);
    const b = empresaSchema.parse(request.body);
    alterar((clientes) => {
      const c = achar(clientes, b.empresa);
      clientes.splice(clientes.indexOf(c), 1);
    });
    registrar(s, request, 'remover', b.empresa);
    return { ok: true as const };
  });
}
