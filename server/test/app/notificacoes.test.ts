import type { NotificacaoBaixasResposta, NotificacaoResumoResposta } from '@shared/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { CONTA_B, makeHarness, type Harness } from '../helpers/app-harness';

describe('/api/notificacoes', () => {
  let h: Harness | undefined;
  afterEach(async () => {
    await h?.close();
    h = undefined;
  });

  it('exige sessão', async () => {
    h = await makeHarness();
    expect((await h.app.inject({ method: 'GET', url: '/api/notificacoes/resumo' })).statusCode).toBe(401);
    expect((await h.app.inject({ method: 'GET', url: '/api/notificacoes/baixas' })).statusCode).toBe(401);
  });

  it('o resumo traz só quantidades e bate com a lista de baixas', async () => {
    h = await makeHarness();
    const s = await h.login();
    const resumo = (await s.get('/api/notificacoes/resumo')).json() as NotificacaoResumoResposta;
    const baixas = (await s.get('/api/notificacoes/baixas')).json() as NotificacaoBaixasResposta;
    expect(Object.keys(resumo.contagens).sort()).toEqual(['03', '04', '05', '06']);
    expect(Object.keys(resumo)).toEqual(['contagens', 'obtidoEm']);
    for (const sit of ['03', '04', '05', '06'] as const) {
      expect(baixas.itens.filter((i) => i.status === sit)).toHaveLength(resumo.contagens[sit]);
    }
    // Só número e situação: nada de endereço, gerador ou resíduo.
    for (const item of baixas.itens) expect(Object.keys(item).sort()).toEqual(['numero', 'status']);
    expect(baixas.itens.length).toBeGreaterThan(0);
  });

  it('uma empresa nunca vê as baixas de outra', async () => {
    h = await makeHarness();
    const a = (await (await h.login()).get('/api/notificacoes/baixas')).json() as NotificacaoBaixasResposta;
    const b = (await (await h.login(CONTA_B)).get('/api/notificacoes/baixas')).json() as NotificacaoBaixasResposta;
    // A conta B tem menos CTRs que a A: se as listas se misturassem, B veria o mesmo tanto.
    expect(b.itens.length).toBeLessThan(a.itens.length);
  });
});
