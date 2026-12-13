/**
 * Limita quantas chamadas ao RCC rodam ao mesmo tempo. O serviço oficial é lento sob carga e não
 * documenta limites: melhor enfileirar aqui do que derrubar o RCC (ou estourar o tempo por fila).
 */
export class QueueLimitError extends Error {
  constructor(reason: 'queue-full' | 'wait-timeout') {
    super(reason === 'queue-full' ? 'Fila de chamadas ao RCC cheia' : 'Tempo de espera na fila esgotado');
    this.name = 'QueueLimitError';
  }
}

export interface SemaphoreOptions {
  /** Máximo de execuções simultâneas. */
  max: number;
  /** Máximo de chamadas esperando vaga. Acima disso a chamada é recusada na hora. */
  maxQueue?: number;
  /** Quanto uma chamada espera por vaga antes de desistir. */
  waitTimeoutMs?: number;
}

export class Semaphore {
  private active = 0;
  private readonly waiting: Array<{ start: () => void; timer: NodeJS.Timeout | undefined; cancelled: boolean }> = [];
  private readonly max: number;
  private readonly maxQueue: number;
  private readonly waitTimeoutMs: number;

  constructor(options: SemaphoreOptions) {
    this.max = Math.max(1, options.max);
    this.maxQueue = options.maxQueue ?? 200;
    this.waitTimeoutMs = options.waitTimeoutMs ?? 30_000;
  }

  get running(): number {
    return this.active;
  }

  get queued(): number {
    return this.waiting.filter((w) => !w.cancelled).length;
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await task();
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    if (this.active < this.max) {
      this.active += 1;
      return Promise.resolve();
    }
    if (this.queued >= this.maxQueue) return Promise.reject(new QueueLimitError('queue-full'));

    return new Promise<void>((resolve, reject) => {
      const entry = {
        cancelled: false,
        timer: undefined as NodeJS.Timeout | undefined,
        start: () => {
          if (entry.timer) clearTimeout(entry.timer);
          this.active += 1;
          resolve();
        },
      };
      entry.timer = setTimeout(() => {
        entry.cancelled = true;
        const index = this.waiting.indexOf(entry);
        if (index >= 0) this.waiting.splice(index, 1);
        reject(new QueueLimitError('wait-timeout'));
      }, this.waitTimeoutMs);
      entry.timer.unref?.();
      this.waiting.push(entry);
    });
  }

  private release(): void {
    this.active -= 1;
    const next = this.waiting.shift();
    if (next) next.start();
  }
}
