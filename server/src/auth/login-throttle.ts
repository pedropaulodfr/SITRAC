/**
 * Limite de tentativas de login, só em memória, em três camadas. Só contam as falhas de CREDENCIAIS
 * (indisponibilidade do RCC não conta).
 *
 *  1. conta + endereço (`pairMax`): poucas falhas seguidas da MESMA conta vindas do MESMO endereço bloqueiam só esse par.
 *     É a camada que protege o RCC de ficar recebendo palpites de senha em nome de alguém;
 *  2. conta, somando todos os endereços (`accountMax`): um teto mais alto, para quem tenta de muitos endereços;
 *  3. endereço (`ipMax`): bloqueia quem testa muitas contas.
 *
 * Por que a conta NÃO é bloqueada logo na 5ª falha, como antes: o usuário do RCC é, na prática, o CNPJ da empresa, que é
 * público. Com um bloqueio só por conta, qualquer pessoa digitando 5 senhas erradas deixaria o transportador de verdade
 * sem entrar por 15 minutos, repetindo isso à vontade. Agora um único endereço não consegue travar a conta dos outros:
 * seriam precisos vários endereços para chegar ao teto da conta.
 */
export interface ThrottleLimits {
  pairMax: number;
  accountMax: number;
  ipMax: number;
  windowMs: number;
  blockMs: number;
}

export const DEFAULT_THROTTLE: ThrottleLimits = {
  pairMax: 5,
  accountMax: 30,
  ipMax: 25,
  windowMs: 15 * 60_000,
  blockMs: 15 * 60_000,
};

interface Entry {
  failures: number[];
  blockedUntil: number;
}

export class LoginThrottle {
  private readonly pairs = new Map<string, Entry>();
  private readonly accounts = new Map<string, Entry>();
  private readonly ips = new Map<string, Entry>();

  constructor(
    private readonly limits: ThrottleLimits = DEFAULT_THROTTLE,
    private readonly now: () => number = Date.now,
  ) {}

  /** Segundos até poder tentar de novo, ou 0 se pode tentar agora. */
  retryAfterSeconds(ip: string, account: string): number {
    const t = this.now();
    const wait = Math.max(
      this.remaining(this.pairs.get(pairKey(ip, account)), t),
      this.remaining(this.accounts.get(account), t),
      this.remaining(this.ips.get(ip), t),
    );
    return wait > 0 ? Math.ceil(wait / 1000) : 0;
  }

  registerFailure(ip: string, account: string): void {
    this.bump(this.pairs, pairKey(ip, account), this.limits.pairMax);
    this.bump(this.accounts, account, this.limits.accountMax);
    this.bump(this.ips, ip, this.limits.ipMax);
  }

  /** Entrou: zera a contagem deste par. As falhas de outros endereços contra a conta continuam valendo até a janela passar. */
  registerSuccess(ip: string, account: string): void {
    this.pairs.delete(pairKey(ip, account));
  }

  private remaining(entry: Entry | undefined, t: number): number {
    return entry && entry.blockedUntil > t ? entry.blockedUntil - t : 0;
  }

  private bump(map: Map<string, Entry>, key: string, max: number): void {
    const t = this.now();
    const entry = map.get(key) ?? { failures: [], blockedUntil: 0 };
    entry.failures = entry.failures.filter((at) => t - at < this.limits.windowMs);
    entry.failures.push(t);
    if (entry.failures.length >= max) {
      entry.blockedUntil = t + this.limits.blockMs;
      entry.failures = [];
    }
    map.set(key, entry);
    if (map.size > 10_000) this.prune(map, t);
  }

  private prune(map: Map<string, Entry>, t: number): void {
    for (const [key, entry] of map) {
      const quiet = entry.failures.every((at) => t - at >= this.limits.windowMs);
      if (quiet && entry.blockedUntil <= t) map.delete(key);
    }
  }
}

/** `ip` e `account` já chegam como HMAC (base64url), então o separador não aparece dentro deles. */
const pairKey = (ip: string, account: string): string => `${account}|${ip}`;
