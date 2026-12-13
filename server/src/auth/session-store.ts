/**
 * Sessões do SITRAC, guardadas só na memória do servidor.
 *
 * - O cookie leva apenas um id aleatório de 256 bits; nada do RCC vai ao navegador.
 * - Expira por inatividade (padrão 30 min) e por tempo total (padrão 8 h), o que vier primeiro.
 * - Um limite por usuário (prefeitura + usuário) e um limite geral evitam crescimento sem fim.
 * - Reiniciar o servidor encerra todas as sessões (consequência aceita: ver docs/seguranca.md).
 */
import { newToken, type SecretBox } from './crypto';

export interface SessionRecord {
  id: string;
  /** Token CSRF desta sessão (cabeçalho `x-csrf-token` nas requisições que alteram dados). */
  csrf: string;
  /** HMAC de (prefeitura + usuário): isola cache e idempotência entre transportadores. */
  tenant: string;
  cityCode: string;
  cityName: string | null;
  username: string;
  /** Senha do RCC, cifrada (AES-256-GCM, amarrada ao id da sessão). */
  sealedPassword: string;
  createdAt: number;
  lastSeenAt: number;
  /** Fim absoluto. */
  expiresAt: number;
}

export interface SessionStoreOptions {
  idleMs: number;
  maxMs: number;
  box: SecretBox;
  maxSessions?: number;
  maxPerTenant?: number;
  now?: () => number;
}

export interface NewSession {
  tenant: string;
  cityCode: string;
  cityName: string | null;
  username: string;
  password: string;
}

export class SessionStore {
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly idleMs: number;
  private readonly maxMs: number;
  private readonly box: SecretBox;
  private readonly maxSessions: number;
  private readonly maxPerTenant: number;
  private readonly now: () => number;
  private sweeper: NodeJS.Timeout | undefined;

  constructor(options: SessionStoreOptions) {
    this.idleMs = options.idleMs;
    this.maxMs = options.maxMs;
    this.box = options.box;
    this.maxSessions = options.maxSessions ?? 5_000;
    this.maxPerTenant = options.maxPerTenant ?? 5;
    this.now = options.now ?? Date.now;
  }

  get size(): number {
    return this.sessions.size;
  }

  /** Cria uma sessão NOVA (sempre um id novo: evita fixação de sessão). */
  create(input: NewSession): SessionRecord {
    this.sweep();
    this.evictOldestOf(input.tenant, this.maxPerTenant - 1);
    this.evictOldestOf(undefined, this.maxSessions - 1);

    const id = newToken(32);
    const now = this.now();
    const record: SessionRecord = {
      id,
      csrf: newToken(32),
      tenant: input.tenant,
      cityCode: input.cityCode,
      cityName: input.cityName,
      username: input.username,
      sealedPassword: this.box.seal(input.password, id),
      createdAt: now,
      lastSeenAt: now,
      expiresAt: now + this.maxMs,
    };
    this.sessions.set(id, record);
    return record;
  }

  /** Devolve a sessão válida e renova a inatividade; `undefined` se não existe ou expirou. */
  touch(id: string | undefined): SessionRecord | undefined {
    if (!id) return undefined;
    const record = this.sessions.get(id);
    if (!record) return undefined;
    const now = this.now();
    if (now >= record.expiresAt || now - record.lastSeenAt >= this.idleMs) {
      this.sessions.delete(id);
      return undefined;
    }
    record.lastSeenAt = now;
    return record;
  }

  /** Senha do RCC em texto, só para montar a chamada SOAP. Nunca guarde o resultado. */
  password(record: SessionRecord): string {
    return this.box.open(record.sealedPassword, record.id);
  }

  destroy(id: string | undefined): void {
    if (id) this.sessions.delete(id);
  }

  /** Remove as expiradas. Chamado ao criar sessões e por um timer. */
  sweep(): number {
    const now = this.now();
    let removed = 0;
    for (const [id, record] of this.sessions) {
      if (now >= record.expiresAt || now - record.lastSeenAt >= this.idleMs) {
        this.sessions.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  startSweeper(everyMs = 60_000): void {
    if (this.sweeper) return;
    this.sweeper = setInterval(() => this.sweep(), everyMs);
    this.sweeper.unref();
  }

  stopSweeper(): void {
    if (this.sweeper) clearInterval(this.sweeper);
    this.sweeper = undefined;
  }

  private evictOldestOf(tenant: string | undefined, keep: number): void {
    const mine = [...this.sessions.values()].filter((s) => tenant === undefined || s.tenant === tenant);
    if (mine.length <= keep) return;
    mine.sort((a, b) => a.lastSeenAt - b.lastSeenAt);
    for (const old of mine.slice(0, mine.length - keep)) this.sessions.delete(old.id);
  }
}
