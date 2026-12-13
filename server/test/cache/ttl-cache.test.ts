import { describe, expect, it } from 'vitest';
import { globalKey, tenantKey, tenantPrefix, TtlCache } from '../../src/cache/ttl-cache';

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

function setup(maxEntries = 100) {
  const clock = { now: 1_000_000 };
  return { clock, cache: new TtlCache(maxEntries, () => clock.now) };
}

describe('TtlCache: validade e busca única', () => {
  it('serve do cache até o TTL acabar e busca de novo depois', async () => {
    const { cache, clock } = setup();
    let buscas = 0;
    const load = async () => ++buscas;

    const primeira = await cache.get('k', { ttlMs: 1000 }, load);
    expect(primeira).toMatchObject({ value: 1, stale: false, obtidoEm: clock.now });

    clock.now += 999;
    expect((await cache.get('k', { ttlMs: 1000 }, load)).value).toBe(1);
    clock.now += 1;
    expect((await cache.get('k', { ttlMs: 1000 }, load)).value).toBe(2);
  });

  it('várias leituras iguais ao mesmo tempo dividem UMA ida ao RCC', async () => {
    const { cache } = setup();
    const espera = deferred<number>();
    let buscas = 0;
    const load = () => {
      buscas += 1;
      return espera.promise;
    };
    const a = cache.get('k', { ttlMs: 1000 }, load);
    const b = cache.get('k', { ttlMs: 1000 }, load);
    espera.resolve(7);
    expect((await Promise.all([a, b])).map((r) => r.value)).toEqual([7, 7]);
    expect(buscas).toBe(1);
  });

  it('dado operacional (sem staleOnError) NUNCA é entregue velho depois de um erro do RCC', async () => {
    const { cache, clock } = setup();
    await cache.get('k', { ttlMs: 1000 }, async () => 1);
    clock.now += 5000;
    await expect(
      cache.get('k', { ttlMs: 1000 }, async () => {
        throw new Error('RCC fora do ar');
      }),
    ).rejects.toThrow('RCC fora do ar');
  });

  it('dado de referência pode ser entregue velho, marcado stale, só até o limite pedido', async () => {
    const { cache, clock } = setup();
    const opcoes = { ttlMs: 1000, staleOnErrorMs: 60_000 };
    const cai = async (): Promise<number> => {
      throw new Error('RCC fora do ar');
    };
    await cache.get('k', opcoes, async () => 1);

    clock.now += 5000;
    expect(await cache.get('k', opcoes, cai)).toMatchObject({ value: 1, stale: true });

    clock.now += 60_000; // a cópia já tem mais de 60 s
    await expect(cache.get('k', opcoes, cai)).rejects.toThrow('RCC fora do ar');
  });

  it('o limite de entradas descarta as mais antigas', async () => {
    const { cache } = setup(2);
    for (const k of ['a', 'b', 'c']) await cache.get(k, { ttlMs: 1000 }, async () => k);
    expect(cache.size).toBe(2);
    let buscas = 0;
    await cache.get('a', { ttlMs: 1000 }, async () => ++buscas); // 'a' foi descartada: busca de novo
    expect(buscas).toBe(1);
  });
});

describe('TtlCache: invalidar depois de uma escrita', () => {
  it('invalidate remove por prefixo; forget remove UMA chave exata', async () => {
    const { cache } = setup();
    for (const k of ['t:a:ctr:00', 't:a:ctr:01', 't:a:obras']) await cache.get(k, { ttlMs: 1000 }, async () => k);

    // O defeito que existiu: o prefixo "t:a:obras:" (com ":") nunca alcançava a chave "t:a:obras".
    expect(cache.invalidate('t:a:obras:')).toBe(0);
    expect(cache.size).toBe(3);

    expect(cache.forget('t:a:obras')).toBe(true);
    expect(cache.size).toBe(2);
    expect(cache.invalidate('t:a:ctr:')).toBe(2);
    expect(cache.size).toBe(0);
    expect(cache.forget('nao-existe')).toBe(false);
  });

  it('uma leitura que estava no ar quando a escrita aconteceu entrega o valor a quem esperava, mas não fica guardada', async () => {
    const { cache } = setup();
    const espera = deferred<string>();
    let buscas = 0;
    const leitura = cache.get('t:a:obras', { ttlMs: 30_000 }, () => {
      buscas += 1;
      return espera.promise;
    });

    cache.forget('t:a:obras'); // escrita no RCC enquanto a leitura ainda não voltou
    espera.resolve('de-antes-da-escrita');

    expect((await leitura).value).toBe('de-antes-da-escrita');
    expect(cache.size).toBe(0); // a resposta pode ser anterior à escrita: não vira cache

    const depois = await cache.get('t:a:obras', { ttlMs: 30_000 }, async () => {
      buscas += 1;
      return 'de-depois-da-escrita';
    });
    expect(depois.value).toBe('de-depois-da-escrita');
    expect(buscas).toBe(2);
  });

  it('o mesmo vale para invalidate por prefixo, e quem pede DEPOIS não entra na busca descartada', async () => {
    const { cache } = setup();
    const antiga = deferred<string>();
    const nova = deferred<string>();
    let buscas = 0;

    const leituraAntiga = cache.get('t:a:ctr:00', { ttlMs: 30_000 }, () => {
      buscas += 1;
      return antiga.promise;
    });
    cache.invalidate('t:a:ctr:');
    const leituraNova = cache.get('t:a:ctr:00', { ttlMs: 30_000 }, () => {
      buscas += 1;
      return nova.promise;
    });
    expect(buscas).toBe(2); // a segunda leitura abriu a própria ida ao RCC

    nova.resolve('novo');
    expect((await leituraNova).value).toBe('novo');
    antiga.resolve('antigo'); // chega por último e NÃO pode sobrescrever o que é mais recente
    expect((await leituraAntiga).value).toBe('antigo');

    const guardada = await cache.get('t:a:ctr:00', { ttlMs: 30_000 }, async () => 'não deveria buscar');
    expect(guardada.value).toBe('novo');
    expect(buscas).toBe(2);
  });
});

describe('TtlCache: chaves isoladas por transportador', () => {
  it('as chaves levam o escopo: g: para dado público, t:<tenant>: para um transportador', () => {
    expect(globalKey('prefeituras')).toBe('g:prefeituras');
    expect(tenantKey('abc', 'ctr', '00')).toBe('t:abc:ctr:00');
    expect(tenantPrefix('abc', 'ctr')).toBe('t:abc:ctr:');
  });

  it('invalidar um transportador não toca o outro, nem um cujo id começa igual', async () => {
    const { cache } = setup();
    for (const tenant of ['abc', 'abcd', 'xyz']) await cache.get(tenantKey(tenant, 'ctr', '00'), { ttlMs: 1000 }, async () => tenant);

    expect(cache.invalidate(tenantPrefix('abc', 'ctr'))).toBe(1);
    let buscas = 0;
    const outro = await cache.get(tenantKey('abcd', 'ctr', '00'), { ttlMs: 1000 }, async () => {
      buscas += 1;
      return 'refeito';
    });
    expect(outro.value).toBe('abcd'); // continua em cache
    expect(buscas).toBe(0);
  });
});
