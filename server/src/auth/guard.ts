/**
 * Porteiro das rotas: lê o cookie, acha a sessão, confere CSRF e origem, e monta as credenciais do RCC.
 *
 * Camadas de proteção das rotas que ALTERAM dados (POST/PUT/PATCH/DELETE):
 *  1. cookie de sessão HttpOnly + SameSite=Strict (o navegador não o envia em requisições de outro site);
 *  2. cabeçalho `Origin` (ou `Referer`) precisa ser uma origem permitida; `Sec-Fetch-Site: cross-site` é recusado;
 *  3. cabeçalho `x-csrf-token` precisa ser igual ao token da sessão (comparação em tempo constante).
 * O login não tem sessão ainda: usa só a camada 2 e exige corpo JSON (um formulário de outro site não consegue enviar JSON).
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../config/env';
import { acessoSuspenso, appError, sessaoExpirada } from '../http/errors';
import type { Assinaturas } from '../assinaturas/assinaturas';
import type { RccAuth } from '../rcc/client';
import { safeEqual } from './crypto';
import type { SessionRecord, SessionStore } from './session-store';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export class Guard {
  constructor(
    private readonly config: AppConfig,
    private readonly sessions: SessionStore,
    private readonly assinaturas?: Assinaturas,
  ) {}

  /** Aviso/bloqueio de assinatura desta sessão. Se foi suspensa, a sessão é encerrada na hora. */
  assinaturaDe(session: SessionRecord) {
    const v = this.assinaturas?.consultar(session.cityCode, session.username);
    if (v && !v.liberado) this.sessions.destroy(session.id);
    return v;
  }

  /** Sessão válida do cookie (renova a inatividade) ou `undefined`. */
  sessionFrom(request: FastifyRequest): SessionRecord | undefined {
    const id = request.cookies?.[this.config.cookieName];
    return this.sessions.touch(typeof id === 'string' && id.length >= 20 && id.length <= 128 ? id : undefined);
  }

  requireSession(request: FastifyRequest): SessionRecord {
    const session = this.sessionFrom(request);
    if (!session) throw sessaoExpirada();
    if (this.assinaturaDe(session)?.liberado === false) throw acessoSuspenso();
    if (!SAFE_METHODS.has(request.method)) {
      this.checkOrigin(request);
      const token = request.headers['x-csrf-token'];
      if (typeof token !== 'string' || !safeEqual(token, session.csrf)) {
        throw appError(403, 'sessao', 'Pedido não autorizado', 'Não foi possível confirmar que este pedido veio da sua tela.', {
          orientacao: 'Atualize a página e tente de novo.',
        });
      }
    }
    return session;
  }

  checkOrigin(request: FastifyRequest): void {
    const recusar = () =>
      appError(403, 'sessao', 'Pedido não autorizado', 'O pedido veio de um endereço que o SITRAC não reconhece.', {
        orientacao: 'Abra o SITRAC pelo endereço normal e tente de novo.',
      });

    if (request.headers['sec-fetch-site'] === 'cross-site') throw recusar();

    const origin = request.headers.origin;
    if (typeof origin === 'string') {
      if (!this.config.allowedOrigins.has(origin)) throw recusar();
      return;
    }
    const referer = request.headers.referer;
    if (typeof referer === 'string') {
      try {
        if (this.config.allowedOrigins.has(new URL(referer).origin)) return;
      } catch {
        /* cai no recusar */
      }
    }
    throw recusar();
  }

  /** O corpo do login precisa ser JSON de verdade (formulário de outro site não consegue). */
  requireJson(request: FastifyRequest): void {
    const type = request.headers['content-type'];
    if (typeof type !== 'string' || !/^application\/json\b/i.test(type)) {
      throw appError(415, 'validacao', 'Formato não aceito', 'Envie os dados em JSON.');
    }
  }

  /** Credenciais do RCC desta sessão. A senha é decifrada só aqui, só para a chamada. */
  authFor(session: SessionRecord): RccAuth {
    return { cityCode: session.cityCode, username: session.username, password: this.sessions.password(session) };
  }

  setCookie(reply: FastifyReply, session: SessionRecord): void {
    void reply.setCookie(this.config.cookieName, session.id, {
      httpOnly: true,
      secure: this.config.cookieSecure,
      sameSite: 'strict',
      path: '/',
      maxAge: Math.floor(this.config.sessionMaxMs / 1000),
    });
  }

  clearCookie(reply: FastifyReply): void {
    void reply.clearCookie(this.config.cookieName, { path: '/', httpOnly: true, secure: this.config.cookieSecure, sameSite: 'strict' });
  }

  destroy(session: SessionRecord | undefined, reply: FastifyReply): void {
    this.sessions.destroy(session?.id);
    this.clearCookie(reply);
  }
}
