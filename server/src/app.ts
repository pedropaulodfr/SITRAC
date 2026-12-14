/**
 * Monta o servidor Fastify. Tudo que muda entre produção, desenvolvimento e teste entra por `options`:
 * a configuração, o cliente do RCC (ou um `fetch` de mentira) e o relógio.
 */
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { Assinaturas } from './assinaturas/assinaturas';
import { Guard } from './auth/guard';
import { LoginThrottle } from './auth/login-throttle';
import { deriveKey, hmac, SecretBox, tenantId } from './auth/crypto';
import { SessionStore } from './auth/session-store';
import { CepService, PgCepStore, type CepStore } from './cep/cep';
import { GeoService, PgGeoStore, type GeoStore } from './geo/geo';
import { TtlCache } from './cache/ttl-cache';
import type { AppConfig, TrustProxy } from './config/env';
import type { AppContext } from './context';
import { appError, traduzirErro } from './http/errors';
import { adminRoutes } from './admin/rotas';
import { agrupamentosRoutes } from './routes/agrupamentos';
import { cepRoutes } from './routes/cep';
import { mapaRoutes } from './routes/mapa';
import { notificacoesRoutes } from './routes/notificacoes';
import { consultasRoutes } from './routes/consultas';
import { operacoesRoutes } from './routes/operacoes';
import { sessaoRoutes } from './routes/sessao';
import type { RccClient } from './rcc/client';
import { createRccClient } from './rcc/factory';
import { Idempotency } from './services/idempotency';
import { RccData } from './services/rcc-data';

export const APP_VERSION = '0.1.0';

/** Mapa da CTR: as imagens do mapa vêm do OpenStreetMap. É a única origem externa que a CSP libera. */
const TILES_HOST = 'https://tile.openstreetmap.org';

export interface BuildOptions {
  config: AppConfig;
  /** Cliente do RCC pronto (testes). Sem ele, monta um a partir da configuração. */
  rcc?: RccClient;
  /** `fetch` usado pelo cliente do RCC (testes injetam um RCC de mentira). */
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** Destino dos logs (testes capturam para provar que nada sensível é registrado). */
  logStream?: NodeJS.WritableStream;
  /** Banco de CEPs e `fetch` do ViaCEP (testes injetam os seus; sem eles, valem a configuração e o `fetch` do Node). */
  cepStore?: CepStore | null;
  cepFetch?: typeof fetch;
  geoStore?: GeoStore | null;
  geoFetch?: typeof fetch;
  /** Só para testes: intervalo entre pedidos ao serviço de mapas (o normal é 1100 ms). */
  geoIntervaloMs?: number;
}

/** Opções de log do Fastify: sem cookies, sem tokens, sem corpo e sem query string (que pode ter nome ou CPF). */
export function loggerOptions(config: AppConfig, stream?: NodeJS.WritableStream) {
  if (config.logLevel === 'silent') return false as const;
  return {
    level: config.logLevel,
    ...(stream ? { stream } : {}),
    redact: {
      paths: [
        'req.headers.cookie',
        'req.headers.authorization',
        'req.headers["x-csrf-token"]',
        'res.headers["set-cookie"]',
        '*.password',
        '*.senha',
        '*.stSenhaUser',
      ],
      censor: '[oculto]',
    },
    serializers: {
      req(request: { method?: string; url?: string; id?: string }) {
        return { method: request.method, path: request.url?.split('?')[0], id: request.id };
      },
      res(response: { statusCode?: number }) {
        return { statusCode: response.statusCode };
      },
    },
  };
}

/**
 * Quem o Fastify considera proxy. Número = "os N primeiros saltos a partir da conexão são proxies nossos" (é como o próprio
 * Fastify trata números; a tipagem dele só não lista esse caso). O endereço do cliente é o primeiro que NÃO é de confiança,
 * contado a partir da direita de X-Forwarded-For: o que o cliente escreve à esquerda não conta.
 */
function fastifyTrust(trust: TrustProxy): boolean | string[] | ((address: string, hop: number) => boolean) {
  return typeof trust === 'number' ? (_address, hop) => hop < trust : trust;
}

export async function buildApp(options: BuildOptions): Promise<{ app: FastifyInstance; context: AppContext }> {
  const { config } = options;
  const now = options.now ?? Date.now;

  const app = Fastify({
    logger: loggerOptions(config, options.logStream),
    trustProxy: fastifyTrust(config.trustProxy),
    bodyLimit: 128 * 1024,
    // Tempo para o cliente ENVIAR a requisição inteira (não limita o tempo da resposta, que depende do RCC): protege contra conexões lentas de propósito.
    requestTimeout: 30_000,
    genReqId: () => randomUUID(),
    // Erros que o próprio Fastify gera antes das nossas rotas (ex.: endereço malformado como "/%"): sem o código nem o texto do framework.
    frameworkErrors: (_error, request, reply) => {
      const erro = appError(400, 'validacao', 'Pedido inválido', 'O endereço ou o conteúdo do pedido não é válido.').erro;
      const resposta: FastifyReply = reply;
      void resposta.header('x-request-id', request.id).status(400).send({ ok: false, erro });
    },
  });

  // Cliente do RCC: loga só método, duração e código (nunca parâmetros).
  const rccLogger = {
    info: (fields: Record<string, unknown>, message: string) => app.log.info(fields, message),
    warn: (fields: Record<string, unknown>, message: string) => app.log.warn(fields, message),
  };
  const rcc = options.rcc ?? createRccClient(config, { ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}), logger: rccLogger });

  const box = new SecretBox(config.sessionKey);
  const macKey = deriveKey(config.sessionKey, 'hmac'); // outra chave que a da cifra
  const sessions = new SessionStore({ idleMs: config.sessionIdleMs, maxMs: config.sessionMaxMs, box, now });
  const cache = new TtlCache(2_000, now);
  const assinaturas = new Assinaturas({
    arquivo: config.assinaturas.arquivo,
    carenciaDias: config.assinaturas.carenciaDias,
    now,
    log: (m) => app.log.info(m),
  });
  const cep = new CepService({
    store: options.cepStore !== undefined ? options.cepStore : config.cep.databaseUrl ? new PgCepStore(config.cep.databaseUrl) : null,
    viacepBase: config.cep.viacepUrl,
    ...(options.cepFetch ? { fetchImpl: options.cepFetch } : {}),
    now,
    log: (nivel, campos, msg) => app.log[nivel](campos, msg),
  });
  const geo = new GeoService({
    store: options.geoStore !== undefined ? options.geoStore : config.cep.databaseUrl ? new PgGeoStore(config.cep.databaseUrl) : null,
    nominatimBase: config.geo.nominatimUrl,
    userAgent: config.geo.userAgent,
    ...(options.geoFetch ? { fetchImpl: options.geoFetch } : {}),
    ...(options.geoIntervaloMs !== undefined ? { intervaloMs: options.geoIntervaloMs, esperar: async () => {} } : {}),
    now,
    log: (nivel, campos, msg) => app.log[nivel](campos, msg),
  });
  const context: AppContext = {
    config,
    cep,
    geo,
    rcc,
    sessions,
    cache,
    data: new RccData(rcc, cache),
    throttle: new LoginThrottle(undefined, now),
    idempotency: new Idempotency(undefined, now),
    assinaturas,
    guard: new Guard(config, sessions, assinaturas),
    hmac: (...parts) => hmac(macKey, ...parts),
    tenantOf: (cityCode, username) => tenantId(macKey, cityCode, username),
    versao: APP_VERSION,
  };

  await app.register(helmet, {
    // A API só devolve JSON; a CSP importa para o HTML do próprio app (servido abaixo, em produção).
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'"],
        'img-src': ["'self'", 'data:', TILES_HOST],
        'font-src': ["'self'"],
        'connect-src': ["'self'"],
        'object-src': ["'none'"],
        'base-uri': ["'none'"],
        'form-action': ["'self'"],
        'frame-ancestors': ["'none'"],
        ...(config.isProduction ? { 'upgrade-insecure-requests': [] } : {}),
      },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    strictTransportSecurity: config.isProduction ? { maxAge: 31_536_000, includeSubDomains: true } : false,
  });
  await app.register(cookie);
  await app.register(rateLimit, {
    global: true,
    max: 600,
    timeWindow: '1 minute',
    keyGenerator: (request) => request.ip,
    allowList: config.env === 'test' ? () => true : undefined,
  });

  // Toda resposta da API sai com identificador do pedido e sem cache (dado de sessão e operacional).
  app.addHook('onSend', async (request, reply, payload) => {
    void reply.header('x-request-id', request.id);
    if (request.url.startsWith('/api/') || request.url.startsWith('/admin/api/')) void reply.header('cache-control', 'no-store');
    return payload;
  });

  app.setErrorHandler((error, request, reply) => {
    const { status, corpo, causa } = traduzirErro(error, request.id);
    const campos = { requestId: request.id, status, tipo: corpo.tipo, causa };
    if (status >= 500) request.log.error({ ...campos, err: error instanceof Error ? { name: error.name, message: error.message, stack: error.stack } : undefined }, 'falha');
    else request.log.info(campos, 'pedido recusado');
    if (corpo.tentarEmSegundos) void reply.header('retry-after', String(corpo.tentarEmSegundos));
    void reply.status(status).send({ ok: false, erro: corpo });
  });

  sessaoRoutes(app, context);
  consultasRoutes(app, context);
  cepRoutes(app, context);
  agrupamentosRoutes(app, context);
  notificacoesRoutes(app, context);
  mapaRoutes(app, context);
  operacoesRoutes(app, context);
  if (config.admin.ativo) adminRoutes(app, context);

  // ---- interface web (produção, ou quando SERVE_WEB=true)
  const webDir = path.resolve(config.webDistDir);
  const indexHtml = path.join(webDir, 'index.html');
  if (config.serveWeb && existsSync(indexHtml)) {
    await app.register(fastifyStatic, {
      root: webDir,
      wildcard: false,
      // Arquivos com hash no nome (assets/) nunca mudam; o HTML sempre é revalidado.
      setHeaders(reply, file) {
        void reply.header('cache-control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/') || request.url.startsWith('/admin/api/')) {
        const erro = appError(404, 'negocio', 'Endereço não encontrado', 'Esta rota da API não existe.').erro;
        return reply.status(404).send({ ok: false, erro });
      }
      if (request.method === 'GET' && (request.headers.accept ?? '').includes('text/html')) {
        return reply.header('cache-control', 'no-cache').type('text/html; charset=utf-8').sendFile('index.html');
      }
      return reply.status(404).send('Não encontrado');
    });
  } else {
    app.setNotFoundHandler((_request, reply) => {
      const erro = appError(404, 'negocio', 'Endereço não encontrado', 'Esta rota não existe.').erro;
      return reply.status(404).send({ ok: false, erro });
    });
  }

  sessions.startSweeper();
  app.addHook('onClose', async () => {
    sessions.stopSweeper();
    await cep.close().catch(() => undefined);
    await geo.close().catch(() => undefined);
  });

  return { app, context };
}
