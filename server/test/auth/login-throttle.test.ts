import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_THROTTLE, LoginThrottle } from '../../src/auth/login-throttle';

const MIN = 60_000;
const clock = { now: 0 };
let throttle: LoginThrottle;

beforeEach(() => {
  clock.now = 1_000_000;
  throttle = new LoginThrottle(DEFAULT_THROTTLE, () => clock.now);
});

const falhar = (ip: string, conta: string, vezes = 1) => {
  for (let i = 0; i < vezes; i++) throttle.registerFailure(ip, conta);
};

describe('LoginThrottle: conta + endereço', () => {
  it('bloqueia o par na 5ª falha, por 15 minutos, e libera depois', () => {
    falhar('ip-a', 'conta-x', 4);
    expect(throttle.retryAfterSeconds('ip-a', 'conta-x')).toBe(0);
    falhar('ip-a', 'conta-x');
    expect(throttle.retryAfterSeconds('ip-a', 'conta-x')).toBe(15 * 60);

    clock.now += 15 * MIN - 1;
    expect(throttle.retryAfterSeconds('ip-a', 'conta-x')).toBe(1); // arredonda para cima
    clock.now += 1;
    expect(throttle.retryAfterSeconds('ip-a', 'conta-x')).toBe(0);
  });

  it('um endereço NÃO consegue trancar a conta para os outros (o CNPJ do transportador é público)', () => {
    falhar('ip-do-atacante', 'conta-x', 5);
    expect(throttle.retryAfterSeconds('ip-do-atacante', 'conta-x')).toBeGreaterThan(0);
    expect(throttle.retryAfterSeconds('ip-do-dono', 'conta-x')).toBe(0);
  });

  it('falhas antigas saem da janela de 15 minutos', () => {
    falhar('ip-a', 'conta-x', 4);
    clock.now += 15 * MIN + 1;
    falhar('ip-a', 'conta-x');
    expect(throttle.retryAfterSeconds('ip-a', 'conta-x')).toBe(0);
  });

  it('entrar com sucesso zera a contagem do par', () => {
    falhar('ip-a', 'conta-x', 4);
    throttle.registerSuccess('ip-a', 'conta-x');
    falhar('ip-a', 'conta-x', 4);
    expect(throttle.retryAfterSeconds('ip-a', 'conta-x')).toBe(0);
    falhar('ip-a', 'conta-x');
    expect(throttle.retryAfterSeconds('ip-a', 'conta-x')).toBeGreaterThan(0);
  });
});

describe('LoginThrottle: teto da conta e do endereço', () => {
  it('muitos endereços contra a mesma conta chegam ao teto (30) e bloqueiam a conta para todos', () => {
    for (let i = 0; i < 29; i++) falhar(`ip-${i}`, 'conta-x');
    expect(throttle.retryAfterSeconds('ip-novo', 'conta-x')).toBe(0);
    falhar('ip-29', 'conta-x');
    expect(throttle.retryAfterSeconds('ip-novo', 'conta-x')).toBe(15 * 60);
    expect(throttle.retryAfterSeconds('ip-novo', 'outra-conta')).toBe(0); // outras contas seguem livres
  });

  it('um endereço que testa muitas contas (25) é bloqueado em qualquer conta', () => {
    for (let i = 0; i < 24; i++) falhar('ip-a', `conta-${i}`);
    expect(throttle.retryAfterSeconds('ip-a', 'conta-nova')).toBe(0);
    falhar('ip-a', 'conta-24');
    expect(throttle.retryAfterSeconds('ip-a', 'conta-nova')).toBe(15 * 60);
    expect(throttle.retryAfterSeconds('ip-b', 'conta-nova')).toBe(0);
  });

  it('o sucesso de um endereço não apaga as falhas que outros endereços acumularam contra a conta', () => {
    for (let i = 0; i < 29; i++) falhar(`ip-${i}`, 'conta-x');
    throttle.registerSuccess('ip-dono', 'conta-x');
    falhar('ip-29', 'conta-x'); // a 30ª falha ainda conta
    expect(throttle.retryAfterSeconds('ip-dono', 'conta-x')).toBeGreaterThan(0);
  });
});
