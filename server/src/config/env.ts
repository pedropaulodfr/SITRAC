/**
 * Configuração do servidor, lida UMA vez das variáveis de ambiente e validada com zod.
 *
 * Regras:
 * - Nenhum segredo tem valor padrão em produção (a chave de sessão é obrigatória).
 * - As credenciais de TESTE do RCC (RCC_TEST_*) NÃO são lidas aqui: o servidor só usa o que a pessoa digita no login.
 * - Em produção o endereço do RCC precisa ser HTTPS, a origem pública também, e o cookie é `__Host-` + Secure.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { isIP } from 'node:net';
import path from 'node:path';
import { z } from 'zod';
import { parseKey } from '../auth/crypto';
import { formatoDeHashValido } from '../auth/password';
import { formatoDeSegredoValido } from '../auth/totp';

const DEFAULT_RCC_ENDPOINT = 'https://ws.coletas.online/WSColetas.asmx';
const OFFICIAL_RCC_HOST = 'ws.coletas.online';

const flag = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined || value.trim() === '') return fallback;
      const v = value.trim().toLowerCase();
      if (['1', 'true', 'sim', 'yes', 'on'].includes(v)) return true;
      if (['0', 'false', 'nao', 'não', 'no', 'off'].includes(v)) return false;
      ctx.addIssue({ code: 'custom', message: `valor "${value}" não é verdadeiro/falso` });
      return z.NEVER;
    });

const intInRange = (name: string, fallback: number, min: number, max: number) =>
  z
    .string()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined || value.trim() === '') return fallback;
      const n = Number(value);
      if (!Number.isInteger(n) || n < min || n > max) {
        ctx.addIssue({ code: 'custom', message: `${name} deve ser um inteiro entre ${min} e ${max}` });
        return z.NEVER;
      }
      return n;
    });

const list = z
  .string()
  .optional()
  .transform((value) =>
    (value ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );

/** Endereços de loopback: o servidor só é alcançável pela própria máquina. */
export const isLoopbackHost = (host: string): boolean => {
  const h = host.trim().toLowerCase();
  return h === 'localhost' || h === '::1' || h === '[::1]' || /^127(\.\d{1,3}){3}$/.test(h);
};

/** Nomes que nunca existem na internet de verdade (RFC 2606 / 6761): servem a mocks e testes sem TLS. */
const isReservedTestHost = (host: string): boolean => isLoopbackHost(host) || /\.(localhost|test)$/.test(host.toLowerCase());

/** Atalhos aceitos pelo `proxy-addr` do Fastify, além de endereços e faixas CIDR. */
const PROXY_KEYWORDS = new Set(['loopback', 'linklocal', 'uniquelocal']);

/** O que confiar em `X-Forwarded-For`: nada, N proxies à frente do servidor, ou uma lista de endereços/faixas de proxy. */
export type TrustProxy = false | number | string[];

/**
 * `TRUST_PROXY` NUNCA vale "true". Com "confie em todo mundo" o endereço do cliente passa a ser o primeiro item de
 * `X-Forwarded-For`, que quem faz a requisição escreve como quiser: o limite de tentativas de login (por endereço) deixa
 * de limitar. Em vez disso: o número de proxies que existem de fato na frente do servidor (1 = um Nginx/Railway/Cloudflare),
 * ou os endereços deles (`10.0.0.0/8`, `loopback`...). Vazio, `0` ou `false` = não há proxy (o endereço é o da conexão).
 */
export function parseTrustProxy(text: string | undefined): { valor: TrustProxy } | { erro: string } {
  const value = (text ?? '').trim();
  const lower = value.toLowerCase();
  if (lower === '' || ['0', 'false', 'no', 'nao', 'não', 'off'].includes(lower)) return { valor: false };
  if (['true', 'sim', 'yes', 'on'].includes(lower)) {
    return {
      erro:
        'TRUST_PROXY=true confiaria em qualquer X-Forwarded-For (quem faz a requisição escolheria o próprio endereço e escaparia do limite de tentativas). ' +
        'Informe quantos proxies existem na frente do servidor (ex.: 1) ou os endereços deles (ex.: 10.0.0.0/8,loopback)',
    };
  }
  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    return hops >= 1 && hops <= 10 ? { valor: hops } : { erro: 'TRUST_PROXY: o número de proxies deve ficar entre 1 e 10' };
  }
  const items = value.split(',').map((item) => item.trim()).filter(Boolean);
  for (const item of items) {
    const problem = proxyItemProblem(item);
    if (problem) return { erro: `TRUST_PROXY: "${item}" ${problem}` };
  }
  return items.length > 0 ? { valor: items } : { valor: false };
}

function proxyItemProblem(item: string): string | null {
  if (PROXY_KEYWORDS.has(item.toLowerCase())) return null;
  const [address, prefix, ...extra] = item.split('/');
  const family = address ? isIP(address) : 0;
  if (extra.length > 0 || family === 0) return 'não é um endereço IP, uma faixa (ex.: 10.0.0.0/8) nem loopback/linklocal/uniquelocal';
  if (prefix === undefined) return null;
  if (!/^\d{1,3}$/.test(prefix) || Number(prefix) > (family === 4 ? 32 : 128)) return 'tem um tamanho de faixa inválido';
  if (Number(prefix) === 0) return 'cobre a internet inteira, o mesmo que confiar em qualquer endereço';
  return null;
}

const rawSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  ALLOW_NON_LOOPBACK_HOST: flag(false),
  PORT: intInRange('PORT', 3001, 0, 65535),
  PUBLIC_ORIGIN: z.string().trim().optional(),
  ALLOWED_ORIGINS: list,
  SESSION_ENCRYPTION_KEY: z.string().trim().optional(),
  SESSION_IDLE_MINUTES: intInRange('SESSION_IDLE_MINUTES', 30, 1, 24 * 60),
  SESSION_MAX_HOURS: intInRange('SESSION_MAX_HOURS', 8, 1, 72),
  TRUST_PROXY: z.string().optional(),
  RCC_ENDPOINT: z.string().trim().default(DEFAULT_RCC_ENDPOINT),
  RCC_ALLOW_INSECURE_ENDPOINT: flag(false),
  RCC_TIMEOUT_READ_MS: intInRange('RCC_TIMEOUT_READ_MS', 40_000, 1_000, 300_000),
  RCC_TIMEOUT_WRITE_MS: intInRange('RCC_TIMEOUT_WRITE_MS', 60_000, 1_000, 300_000),
  RCC_MAX_CONCURRENCY: intInRange('RCC_MAX_CONCURRENCY', 8, 1, 64),
  RCC_FEATURE_EXCLUI_CTR: flag(false),
  RCC_FICHA_ALLOWED_HOSTS: list,
  ASSINATURAS_ARQUIVO: z.string().trim().optional(),
  ASSINATURAS_CARENCIA_DIAS: intInRange('ASSINATURAS_CARENCIA_DIAS', 5, 0, 90),
  ASSINATURAS_AUDITORIA: z.string().trim().optional(),
  /** Quantos dias o histórico do painel é mantido; registros mais antigos são apagados sozinhos. */
  AUDITORIA_RETENCAO_DIAS: intInRange('AUDITORIA_RETENCAO_DIAS', 180, 30, 3650),
  ADMIN_ATIVO: flag(false),
  ADMIN_CREDENCIAIS: z.string().optional(),
  ADMIN_TOTP: z.string().optional(),
  CEP_DATABASE_URL: z.string().trim().optional(),
  CEP_VIACEP_URL: z.string().trim().default('https://viacep.com.br/ws'),
  /** Geocodificação para o mapa da CTR (Nominatim/OpenStreetMap) e a identificação que ele exige nos pedidos. */
  GEOCODE_URL: z.string().trim().default('https://nominatim.openstreetmap.org'),
  GEOCODE_USER_AGENT: z.string().trim().max(200).default('SITRAC/0.1'),
  SERVE_WEB: flag(false),
  WEB_DIST_DIR: z.string().trim().default('dist/web'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
});

export type AmbienteTipo = 'oficial' | 'simulado';

export interface AppConfig {
  env: 'development' | 'production' | 'test';
  isProduction: boolean;
  host: string;
  port: number;
  /** Origem (esquema + host + porta) pela qual o navegador acessa o SITRAC. */
  publicOrigin: string;
  /** Origens aceitas no cabeçalho Origin das requisições que alteram dados. */
  allowedOrigins: ReadonlySet<string>;
  /** Chave de 32 bytes que cifra a senha do RCC guardada na sessão. */
  sessionKey: Buffer;
  /** true quando a chave foi gerada na hora (sessões somem ao reiniciar). Só fora de produção. */
  sessionKeyEphemeral: boolean;
  sessionIdleMs: number;
  sessionMaxMs: number;
  /** Em quem confiar para o endereço do cliente (`X-Forwarded-For`). `false` = ninguém: vale o endereço da conexão. */
  trustProxy: TrustProxy;
  cookieName: string;
  cookieSecure: boolean;
  rcc: {
    endpoint: string;
    readTimeoutMs: number;
    writeTimeoutMs: number;
    maxConcurrency: number;
    allowExcluiCtr: boolean;
    fichaAllowedHosts: string[] | undefined;
  };
  /** `simulado` quando o endereço do RCC não é o oficial (mock de desenvolvimento): a interface avisa. */
  ambiente: { tipo: AmbienteTipo; rotulo: string };
  /** Lista de liberação de clientes (ver server/src/assinaturas). `undefined` = controle desligado. */
  assinaturas: { arquivo: string | undefined; carenciaDias: number };
  /** Painel de administração das assinaturas. Desligado por padrão: com `ativo=false` as rotas /admin/api não existem (404). */
  admin: { ativo: boolean; credenciais: ReadonlyMap<string, string>; totp: ReadonlyMap<string, string>; auditoria: string | undefined; auditoriaRetencaoDias: number };
  /** Banco próprio de CEPs (Postgres) e endereço do ViaCEP. Sem banco, só o ViaCEP é usado. */
  cep: { databaseUrl: string | undefined; viacepUrl: string };
  /** Serviço que acha a coordenada de um endereço (mapa da CTR). O banco é o mesmo dos CEPs. */
  geo: { nominatimUrl: string; userAgent: string };
  serveWeb: boolean;
  webDistDir: string;
  logLevel: string;
}

export class ConfigError extends Error {
  constructor(public readonly problemas: string[]) {
    super(`Configuração inválida:\n- ${problemas.join('\n- ')}`);
    this.name = 'ConfigError';
  }
}

/** Lê e valida a configuração. Lança `ConfigError` listando TODOS os problemas (sem imprimir valores secretos). */
export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = rawSchema.safeParse(
    // variáveis vazias valem como "não definidas"
    Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== '')),
  );
  if (!parsed.success) {
    throw new ConfigError(parsed.error.issues.map((i) => `${i.path.join('.') || 'env'}: ${i.message}`));
  }
  const raw = parsed.data;
  const problemas: string[] = [];
  const isProduction = raw.NODE_ENV === 'production';

  // ---- origem pública
  const defaultOrigin = isProduction ? undefined : `http://localhost:${raw.PORT}`;
  const originText = raw.PUBLIC_ORIGIN ?? defaultOrigin;
  let publicOrigin = '';
  if (!originText) {
    problemas.push('PUBLIC_ORIGIN é obrigatório em produção (ex.: https://sitrac.suaempresa.com.br)');
  } else {
    try {
      const url = new URL(originText);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        problemas.push('PUBLIC_ORIGIN precisa começar com http:// ou https://');
      } else {
        publicOrigin = url.origin;
        if (isProduction && url.protocol !== 'https:') problemas.push('PUBLIC_ORIGIN precisa ser https em produção');
      }
    } catch {
      problemas.push('PUBLIC_ORIGIN não é uma URL válida');
    }
  }
  const allowedOrigins = new Set<string>(publicOrigin ? [publicOrigin] : []);
  for (const item of raw.ALLOWED_ORIGINS) {
    try {
      const url = new URL(item);
      // `file:`, `data:` e afins têm origem "opaca" ("null"): aceitá-la deixaria páginas locais ou sandboxadas passarem na checagem de Origin.
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        problemas.push(`ALLOWED_ORIGINS: "${item}" precisa começar com http:// ou https://`);
      } else if (isProduction && url.protocol !== 'https:') {
        problemas.push(`ALLOWED_ORIGINS: "${item}" precisa ser https em produção`);
      } else {
        allowedOrigins.add(url.origin);
      }
    } catch {
      problemas.push(`ALLOWED_ORIGINS contém uma URL inválida: "${item}"`);
    }
  }

  // ---- onde o servidor escuta
  // Fora de produção a chave de sessão pode ser temporária e o cookie não é Secure: só a própria máquina deve alcançar o servidor.
  if (!isProduction && !isLoopbackHost(raw.HOST) && !raw.ALLOW_NON_LOOPBACK_HOST) {
    problemas.push(
      `HOST=${raw.HOST} abre o servidor para a rede, mas NODE_ENV não é "production" (chave de sessão temporária, cookie sem Secure). ` +
        'Use NODE_ENV=production com HTTPS, ou ALLOW_NON_LOOPBACK_HOST=true só para testar numa rede de confiança',
    );
  }

  // ---- proxy reverso
  const proxy = parseTrustProxy(raw.TRUST_PROXY);
  let trustProxy: TrustProxy = false;
  if ('erro' in proxy) problemas.push(proxy.erro);
  else trustProxy = proxy.valor;

  // ---- chave de sessão
  let sessionKey: Buffer = Buffer.alloc(0);
  let sessionKeyEphemeral = false;
  if (raw.SESSION_ENCRYPTION_KEY) {
    try {
      sessionKey = parseKey(raw.SESSION_ENCRYPTION_KEY);
    } catch (error) {
      problemas.push(`SESSION_ENCRYPTION_KEY: ${(error as Error).message}`);
    }
  } else if (isProduction) {
    problemas.push('SESSION_ENCRYPTION_KEY é obrigatória em produção (32 bytes em base64 ou 64 caracteres hexadecimais)');
  } else {
    sessionKey = randomBytes(32);
    sessionKeyEphemeral = true;
  }

  // ---- RCC
  let rccHost = '';
  try {
    const endpoint = new URL(raw.RCC_ENDPOINT);
    rccHost = endpoint.hostname.toLowerCase();
    // http (sem TLS) leva o usuário e a senha do RCC em texto puro: só para mocks na própria máquina ou com a trava aberta de propósito.
    const httpOk = endpoint.protocol === 'http:' && (raw.RCC_ALLOW_INSECURE_ENDPOINT || (!isProduction && isReservedTestHost(rccHost)));
    if (endpoint.protocol !== 'https:' && !httpOk) {
      problemas.push(
        isProduction
          ? 'RCC_ENDPOINT precisa ser https em produção'
          : 'RCC_ENDPOINT precisa ser https (http só vale para localhost, 127.0.0.1 ou nomes .test/.localhost; senão use RCC_ALLOW_INSECURE_ENDPOINT=true sabendo que a senha do RCC viaja sem criptografia)',
      );
    }
    if (isProduction && raw.RCC_ALLOW_INSECURE_ENDPOINT) {
      problemas.push('RCC_ALLOW_INSECURE_ENDPOINT não é permitido em produção');
    }
    if (endpoint.username || endpoint.password) problemas.push('RCC_ENDPOINT não pode conter usuário ou senha');
  } catch {
    problemas.push('RCC_ENDPOINT não é uma URL válida');
  }

  // ---- lista de clientes e auditoria: nunca dentro de pasta que o servidor entrega ao navegador
  const real = (p: string): string => {
    const abs = path.resolve(p);
    try {
      return existsSync(abs) ? realpathSync(abs) : abs;
    } catch {
      return abs;
    }
  };
  const dentro = (arquivo: string, pasta: string): boolean => {
    const rel = path.relative(pasta, arquivo);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  };
  const auditoriaArquivo = raw.ASSINATURAS_AUDITORIA ?? (raw.ASSINATURAS_ARQUIVO ? `${raw.ASSINATURAS_ARQUIVO}.auditoria.jsonl` : undefined);
  for (const [nome, valor] of [
    ['ASSINATURAS_ARQUIVO', raw.ASSINATURAS_ARQUIVO],
    ['ASSINATURAS_AUDITORIA', auditoriaArquivo],
  ] as const) {
    if (!valor) continue;
    for (const servida of [real(raw.WEB_DIST_DIR), real('web')]) {
      if (dentro(real(valor), servida)) {
        problemas.push(`${nome} está dentro de uma pasta que o servidor entrega ao navegador (${path.basename(servida)}): mova o arquivo para fora do código e da interface`);
      }
    }
  }

  // ---- painel de administração
  const adminCreds = new Map<string, string>();
  const adminTotp = new Map<string, string>();
  if (raw.ADMIN_ATIVO) {
    if (!raw.ASSINATURAS_ARQUIVO) problemas.push('ADMIN_ATIVO exige ASSINATURAS_ARQUIVO (o painel edita essa lista)');
    // formato: usuario:hash,usuario2:hash2  (o hash não tem vírgula nem dois-pontos)
    for (const item of (raw.ADMIN_CREDENCIAIS ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
      const i = item.indexOf(':');
      const usuario = i > 0 ? item.slice(0, i).trim().toLowerCase() : '';
      const hash = i > 0 ? item.slice(i + 1).trim() : '';
      if (!/^[a-z0-9._-]{3,40}$/.test(usuario) || !formatoDeHashValido(hash)) {
        problemas.push('ADMIN_CREDENCIAIS: cada item precisa ser usuario:hash (usuario com 3 a 40 letras minúsculas, números, ponto, hífen ou sublinhado; hash gerado por "npm run admin:senha")');
        break;
      }
      adminCreds.set(usuario, hash);
    }
    if (adminCreds.size === 0 && !problemas.some((p) => p.startsWith('ADMIN_CREDENCIAIS'))) problemas.push('ADMIN_ATIVO exige ADMIN_CREDENCIAIS com ao menos um administrador');

    // segundo fator (opcional por administrador): usuario:SEGREDO_BASE32
    for (const item of (raw.ADMIN_TOTP ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
      const i = item.indexOf(':');
      const usuario = i > 0 ? item.slice(0, i).trim().toLowerCase() : '';
      const segredo = i > 0 ? item.slice(i + 1).trim().toUpperCase() : '';
      if (!adminCreds.has(usuario) || !formatoDeSegredoValido(segredo)) {
        problemas.push('ADMIN_TOTP: cada item precisa ser usuario:segredo (usuário já listado em ADMIN_CREDENCIAIS; segredo gerado por "npm run admin:totp")');
        break;
      }
      adminTotp.set(usuario, segredo);
    }
  }

  try {
    const viacep = new URL(raw.CEP_VIACEP_URL);
    if (viacep.protocol !== 'https:' && !(viacep.protocol === 'http:' && !isProduction && isReservedTestHost(viacep.hostname))) problemas.push('CEP_VIACEP_URL precisa ser https');
  } catch {
    problemas.push('CEP_VIACEP_URL não é uma URL válida');
  }
  try {
    const geo = new URL(raw.GEOCODE_URL);
    if (geo.protocol !== 'https:' && !(geo.protocol === 'http:' && !isProduction && isReservedTestHost(geo.hostname))) problemas.push('GEOCODE_URL precisa ser https');
  } catch {
    problemas.push('GEOCODE_URL não é uma URL válida');
  }
  if (raw.CEP_DATABASE_URL && !/^postgres(ql)?:\/\//.test(raw.CEP_DATABASE_URL)) problemas.push('CEP_DATABASE_URL precisa começar com postgresql://');

  if (problemas.length > 0) throw new ConfigError(problemas);

  const oficial = rccHost === OFFICIAL_RCC_HOST;
  return {
    env: raw.NODE_ENV,
    isProduction,
    host: raw.HOST,
    port: raw.PORT,
    publicOrigin,
    allowedOrigins,
    sessionKey,
    sessionKeyEphemeral,
    sessionIdleMs: raw.SESSION_IDLE_MINUTES * 60_000,
    sessionMaxMs: raw.SESSION_MAX_HOURS * 3_600_000,
    trustProxy,
    // `__Host-` exige Secure, Path=/ e nenhum Domain: só faz sentido com HTTPS.
    cookieName: isProduction ? '__Host-sitrac.sid' : 'sitrac.sid',
    cookieSecure: isProduction,
    rcc: {
      endpoint: raw.RCC_ENDPOINT,
      readTimeoutMs: raw.RCC_TIMEOUT_READ_MS,
      writeTimeoutMs: raw.RCC_TIMEOUT_WRITE_MS,
      maxConcurrency: raw.RCC_MAX_CONCURRENCY,
      allowExcluiCtr: raw.RCC_FEATURE_EXCLUI_CTR,
      fichaAllowedHosts: raw.RCC_FICHA_ALLOWED_HOSTS.length > 0 ? raw.RCC_FICHA_ALLOWED_HOSTS : undefined,
    },
    ambiente: oficial
      ? { tipo: 'oficial', rotulo: 'RCC oficial' }
      : { tipo: 'simulado', rotulo: 'Ambiente de demonstração: o RCC é simulado e os dados são fictícios' },
    assinaturas: { arquivo: raw.ASSINATURAS_ARQUIVO, carenciaDias: raw.ASSINATURAS_CARENCIA_DIAS },
    admin: { ativo: raw.ADMIN_ATIVO, credenciais: adminCreds, totp: adminTotp, auditoria: auditoriaArquivo, auditoriaRetencaoDias: raw.AUDITORIA_RETENCAO_DIAS },
    cep: { databaseUrl: raw.CEP_DATABASE_URL, viacepUrl: raw.CEP_VIACEP_URL },
    geo: { nominatimUrl: raw.GEOCODE_URL, userAgent: raw.GEOCODE_USER_AGENT },
    serveWeb: raw.SERVE_WEB || isProduction,
    webDistDir: raw.WEB_DIST_DIR,
    logLevel: raw.LOG_LEVEL ?? (raw.NODE_ENV === 'test' ? 'silent' : isProduction ? 'info' : 'debug'),
  };
}
