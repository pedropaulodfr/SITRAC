/**
 * Cache em memória com TTL e "uma busca por vez" (várias requisições iguais esperam a mesma resposta).
 *
 * Regras do projeto (ver docs/cache.md):
 *  - toda chave começa com o escopo: `g:` (dado público, igual para todos) ou `t:<tenant>:` (um transportador);
 *    nunca se mistura dado de um transportador com o de outro;
 *  - dado OPERACIONAL (CTRs, obras) tem TTL curto e NUNCA é entregue velho depois de um erro do RCC;
 *  - só dado de REFERÊNCIA (prefeituras, listas) pode ser entregue velho quando o RCC cai, e vem marcado `stale`.
 */
export interface Cached<T> {
  value: T;
  /** Quando o SITRAC consultou o RCC (ms desde 1970). */
  obtidoEm: number;
  /** true: o RCC falhou e esta é uma cópia anterior (só quando `staleOnErrorMs` foi pedido). */
  stale: boolean;
}

export interface GetOptions {
  ttlMs: number;
  /** Se informado, em caso de erro devolve a cópia anterior que tenha até este tempo de vida. */
  staleOnErrorMs?: number;
}

interface Entry {
  value: unknown;
  obtidoEm: number;
}

/** Uma busca ao RCC em andamento, compartilhada por quem pediu a mesma chave. */
interface Flight {
  promise: Promise<Entry>;
  state: {
    /** Uma escrita invalidou a chave enquanto a busca estava no ar: a resposta pode ser de ANTES da escrita e não é guardada. */
    discarded: boolean;
  };
}

export class TtlCache {
  private readonly entries = new Map<string, Entry>();
  private readonly inflight = new Map<string, Flight>();

  constructor(
    private readonly maxEntries = 2_000,
    private readonly now: () => number = Date.now,
  ) {}

  async get<T>(key: string, options: GetOptions, load: () => Promise<T>): Promise<Cached<T>> {
    const t = this.now();
    const hit = this.entries.get(key);
    if (hit && t - hit.obtidoEm < options.ttlMs) {
      return { value: hit.value as T, obtidoEm: hit.obtidoEm, stale: false };
    }

    let flight = this.inflight.get(key);
    if (!flight) {
      const state = { discarded: false };
      const promise = (async () => {
        const value = await load();
        const entry: Entry = { value, obtidoEm: this.now() };
        // Se uma escrita invalidou esta chave enquanto a busca estava no ar, quem pediu antes recebe a resposta
        // (ela vale "até o momento em que foi lida"), mas ela NÃO é guardada: os próximos pedidos vão ao RCC e já enxergam a escrita.
        if (!state.discarded) {
          this.entries.delete(key); // reinsere no fim (ordem de uso)
          this.entries.set(key, entry);
          this.trim();
        }
        return entry;
      })();
      const started: Flight = { promise, state };
      flight = started;
      this.inflight.set(key, started);
      const clear = () => {
        if (this.inflight.get(key) === started) this.inflight.delete(key);
      };
      promise.then(clear, clear);
    }

    try {
      const entry = await flight.promise;
      return { value: entry.value as T, obtidoEm: entry.obtidoEm, stale: false };
    } catch (error) {
      if (options.staleOnErrorMs !== undefined && hit && this.now() - hit.obtidoEm < options.staleOnErrorMs) {
        return { value: hit.value as T, obtidoEm: hit.obtidoEm, stale: true };
      }
      throw error;
    }
  }

  /**
   * Remove todas as chaves que começam com o prefixo (ex.: `t:<tenant>:ctr:` depois de uma escrita) e descarta as
   * buscas em andamento dessas chaves. Para UMA chave exata (sem `:` no fim) use `forget`.
   */
  invalidate(prefix: string): number {
    let removed = 0;
    for (const key of this.entries.keys()) {
      if (key.startsWith(prefix)) {
        this.entries.delete(key);
        removed += 1;
      }
    }
    for (const [key, flight] of this.inflight) {
      if (key.startsWith(prefix)) this.dropInflight(key, flight);
    }
    return removed;
  }

  /** Remove UMA chave exata (e descarta a busca em andamento dela). */
  forget(key: string): boolean {
    const flight = this.inflight.get(key);
    if (flight) this.dropInflight(key, flight);
    return this.entries.delete(key);
  }

  private dropInflight(key: string, flight: Flight): void {
    flight.state.discarded = true;
    this.inflight.delete(key); // o próximo pedido começa uma busca nova, em vez de esperar esta
  }

  get size(): number {
    return this.entries.size;
  }

  private trim(): void {
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }
}

/** Chave de dado público (igual para todos). */
export const globalKey = (...parts: string[]): string => ['g', ...parts].join(':');
/** Chave de dado de um transportador. O prefixo isola o cache entre transportadores. */
export const tenantKey = (tenant: string, ...parts: string[]): string => ['t', tenant, ...parts].join(':');
export const tenantPrefix = (tenant: string, ...parts: string[]): string => `${tenantKey(tenant, ...parts)}:`;
