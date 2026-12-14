import { describe, expect, it } from 'vitest';
import { avaliar, contagensMudaram, gravarMemoria, impressao, lerMemoria, marcarComoVistas, novaMemoria, type BaixaDaLista } from './notificacoes';

const lista = (...numeros: Array<[string, BaixaDaLista['status']]>): BaixaDaLista[] => numeros.map(([numero, status]) => ({ numero, status }));

/** Armazém falso, igual ao localStorage no que importa. */
const armazem = () => {
  const dados = new Map<string, string>();
  return {
    dados,
    getItem: (k: string) => dados.get(k) ?? null,
    setItem: (k: string, v: string) => void dados.set(k, v),
    removeItem: (k: string) => void dados.delete(k),
  };
};

describe('sino de CTRs baixadas: memória só com impressões', () => {
  it('na primeira vez tudo o que já estava baixado vira visto, sem avisos', async () => {
    const r = await avaliar(null, '01|ana', lista(['TS-1', '03'], ['TS-2', '04']));
    expect(r.novas).toEqual([]);
    expect(r.memoria.vistas).toHaveLength(2);
    expect(r.memoria.contagens).toEqual({ '03': 1, '04': 1, '05': 0, '06': 0 });
  });

  it('uma CTR que aparece depois vira aviso; marcar como vista zera; some da memória quando sai da lista', async () => {
    const base = (await avaliar(null, 'e', lista(['TS-1', '03']))).memoria;
    const depois = await avaliar(base, 'e', lista(['TS-1', '03'], ['TS-2', '05'], ['TS-3', '06']));
    expect(depois.novas.map((n) => n.numero)).toEqual(['TS-2', 'TS-3']);

    const vistaUma = await marcarComoVistas(depois.memoria, [depois.novas[0]!]);
    const outra = await avaliar(vistaUma, 'e', lista(['TS-1', '03'], ['TS-2', '05'], ['TS-3', '06']));
    expect(outra.novas.map((n) => n.numero)).toEqual(['TS-3']);

    // TS-1 saiu da lista do RCC: a impressão dela não precisa mais ser lembrada.
    const podada = await avaliar(outra.memoria, 'e', lista(['TS-2', '05'], ['TS-3', '06']));
    expect(podada.memoria.vistas).toHaveLength(1);
    expect(podada.novas.map((n) => n.numero)).toEqual(['TS-3']);
  });

  it('a impressão não contém o número, depende do sal e não confunde maiúsculas', async () => {
    const a = await impressao('sal-a', 'e', 'TS-00001004');
    expect(a).toHaveLength(10);
    expect(a).not.toContain('1004');
    expect(await impressao('sal-a', 'e', 'ts-00001004')).toBe(a);
    expect(await impressao('sal-b', 'e', 'TS-00001004')).not.toBe(a);
    expect(await impressao('sal-a', 'outro', 'TS-00001004')).not.toBe(a);
  });

  it('o que vai para o navegador nunca tem o número da CTR', async () => {
    const guardado = armazem();
    const r = await avaliar(null, 'e', lista(['TS-00001004', '03'], ['AB-12345678', '04']));
    gravarMemoria(r.memoria, guardado);
    const texto = [...guardado.dados.values()].join(' ');
    expect(texto).not.toMatch(/TS-0000|1004|AB-1234|12345678/i);
    expect((await lerMemoria('e', Date.now(), guardado))?.vistas).toHaveLength(2);
  });

  it('outro usuário, memória vencida ou conteúdo estragado começam do zero', async () => {
    const guardado = armazem();
    const m = await novaMemoria('01|ana');
    gravarMemoria(m, guardado);
    expect(await lerMemoria('01|ana', Date.now(), guardado)).not.toBeNull();
    // O usuário não fica legível no armazenamento.
    expect([...guardado.dados.values()].join(' ')).not.toMatch(/ana/);
    expect(await lerMemoria('01|bia', Date.now(), guardado)).toBeNull();
    expect(await lerMemoria('01|ana', Date.now() + 91 * 24 * 3_600_000, guardado)).toBeNull();
    guardado.setItem('sitrac.notificacoes.v1', '{"escopoMarca":"x","sal":1}');
    expect(await lerMemoria('01|ana', Date.now(), guardado)).toBeNull();
    guardado.setItem('sitrac.notificacoes.v1', 'não é json');
    expect(await lerMemoria('01|ana', Date.now(), guardado)).toBeNull();
  });

  it('só pede a lista de novo quando alguma contagem mudou', async () => {
    const r = await avaliar(null, 'e', lista(['TS-1', '03']));
    expect(contagensMudaram(r.memoria, { '03': 1, '04': 0, '05': 0, '06': 0 })).toBe(false);
    expect(contagensMudaram(r.memoria, { '03': 1, '04': 1, '05': 0, '06': 0 })).toBe(true);
    expect(contagensMudaram(null, { '03': 0, '04': 0, '05': 0, '06': 0 })).toBe(true);
  });
});
