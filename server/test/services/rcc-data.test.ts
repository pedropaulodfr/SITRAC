import { describe, expect, it } from 'vitest';
import { TtlCache } from '../../src/cache/ttl-cache';
import type { RccClient } from '../../src/rcc/client';
import { RccData, type Ctx } from '../../src/services/rcc-data';

/** Cliente do RCC de mentira: só conta quantas vezes cada leitura foi ao "RCC". */
function fakeRcc() {
  const idas = { obras: 0, ctrs: 0, classes: 0 };
  const rcc = {
    listaMtrs: async () => {
      idas.obras += 1;
      return [];
    },
    consultaCtrs: async () => {
      idas.ctrs += 1;
      return [];
    },
    listaClassesResiduos: async () => {
      idas.classes += 1;
      return [];
    },
  } as unknown as RccClient;
  return { rcc, idas };
}

const ctx = (tenant: string): Ctx => ({ tenant, auth: { cityCode: '01', username: 'usuario-ficticio', password: 'senha-ficticia' } });

describe('RccData.invalidarOperacional', () => {
  it('depois de uma escrita, as obras e as CTRs do transportador voltam a ser lidas no RCC; as listas de referência não', async () => {
    const { rcc, idas } = fakeRcc();
    const data = new RccData(rcc, new TtlCache());
    const a = ctx('tenant-a');

    await data.obras(a);
    await data.ctrsPorSituacao(a, '00');
    await data.classes(a);
    await data.obras(a); // tudo isto vem do cache
    await data.ctrsPorSituacao(a, '00');
    await data.classes(a);
    expect(idas).toEqual({ obras: 1, ctrs: 1, classes: 1 });

    data.invalidarOperacional('tenant-a');

    await data.obras(a);
    await data.ctrsPorSituacao(a, '00');
    await data.classes(a);
    expect(idas).toEqual({ obras: 2, ctrs: 2, classes: 1 }); // a lista de referência continua em cache
  });

  it('não mexe no cache de outro transportador', async () => {
    const { rcc, idas } = fakeRcc();
    const data = new RccData(rcc, new TtlCache());
    await data.obras(ctx('tenant-a'));
    await data.obras(ctx('tenant-b'));
    expect(idas.obras).toBe(2);

    data.invalidarOperacional('tenant-a');

    await data.obras(ctx('tenant-b'));
    expect(idas.obras).toBe(2); // o B continua em cache
    await data.obras(ctx('tenant-a'));
    expect(idas.obras).toBe(3);
  });

  it('uma leitura de obras que estava no ar quando a escrita aconteceu não vira cache', async () => {
    let liberar!: () => void;
    const portao = new Promise<void>((resolve) => {
      liberar = resolve;
    });
    let idas = 0;
    const rcc = {
      listaMtrs: async () => {
        idas += 1;
        if (idas === 1) await portao; // a primeira leitura demora
        return [];
      },
    } as unknown as RccClient;
    const data = new RccData(rcc, new TtlCache());
    const a = ctx('tenant-a');

    const lenta = data.obras(a);
    data.invalidarOperacional('tenant-a'); // a escrita termina enquanto a leitura ainda não voltou
    liberar();
    await lenta;

    await data.obras(a);
    expect(idas).toBe(2); // a resposta da primeira (de antes da escrita) não foi guardada
  });
});
