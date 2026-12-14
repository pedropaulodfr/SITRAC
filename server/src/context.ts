import type { FastifyReply } from 'fastify';
import { Guard } from './auth/guard';
import type { LoginThrottle } from './auth/login-throttle';
import type { Assinaturas } from './assinaturas/assinaturas';
import type { SessionRecord, SessionStore } from './auth/session-store';
import type { TtlCache } from './cache/ttl-cache';
import type { CepService } from './cep/cep';
import type { GeoService } from './geo/geo';
import type { AppConfig } from './config/env';
import { appError } from './http/errors';
import type { RccAuth, RccClient } from './rcc/client';
import { isRccError } from './rcc/errors';
import type { Idempotency } from './services/idempotency';
import type { Ctx, RccData } from './services/rcc-data';

export interface AppContext {
  config: AppConfig;
  rcc: RccClient;
  sessions: SessionStore;
  cache: TtlCache;
  data: RccData;
  throttle: LoginThrottle;
  idempotency: Idempotency;
  guard: Guard;
  assinaturas: Assinaturas;
  cep: CepService;
  geo: GeoService;
  /** HMAC com a chave do servidor (chaves de limite de tentativas). */
  hmac: (...parts: string[]) => string;
  tenantOf: (cityCode: string, username: string) => string;
  versao: string;
}

/**
 * Executa algo no RCC em nome da sessão. Se o RCC deixar de aceitar a senha (ex.: trocada no próprio RCC), a sessão
 * do SITRAC é encerrada e a pessoa é mandada entrar de novo, em vez de ficar vendo erros soltos.
 */
export async function viaRcc<T>(
  context: AppContext,
  session: SessionRecord,
  reply: FastifyReply,
  work: (ctx: Ctx, auth: RccAuth) => Promise<T>,
): Promise<T> {
  const auth = context.guard.authFor(session);
  try {
    return await work({ tenant: session.tenant, auth }, auth);
  } catch (error) {
    if (isRccError(error) && error.kind === 'credenciais') {
      context.guard.destroy(session, reply);
      throw appError(401, 'sessao', 'O RCC não aceitou mais o seu acesso', 'Se você trocou a senha no RCC, entre de novo com a nova.', {
        orientacao: 'Escolha a prefeitura e entre de novo.',
      });
    }
    throw error;
  }
}
