import type { EnderecoDTO } from '@shared/contracts';
import { describe, expect, it } from 'vitest';
import type { AppContext } from '../../src/context';
import { LocalizadorEmLote } from '../../src/geo/localizador-em-lote';

const endereco = (rua: string): EnderecoDTO => ({ cep: '', rua, numero: '1', complemento: '', bairro: 'Centro', cidade: 'Rio de Janeiro' });

/** Só o que o localizador usa: o serviço de mapas, que aqui conta os pedidos e responde o que o teste mandar. */
function contexto(resposta: () => { tipo: 'ok' } | { tipo: 'naoEncontrado' } | { tipo: 'indisponivel' }) {
  const chamadas: string[] = [];
  const context = {
    cep: { consultar: async () => ({ tipo: 'naoEncontrado' }) },
    geo: {
      localizar: async (e: { rua: string }) => {
        chamadas.push(e.rua);
        const r = resposta();
        return r.tipo === 'ok' ? { tipo: 'ok', local: { lat: -22.9, lon: -43.1, precisao: 'endereco' }, origem: 'nominatim' } : r;
      },
    },
  } as unknown as AppContext;
  return { context, chamadas };
}

describe('LocalizadorEmLote', () => {
  it('um endereço repetido ou já localizado nunca é pedido duas vezes', async () => {
    const { context, chamadas } = contexto(() => ({ tipo: 'ok' }));
    const l = new LocalizadorEmLote(context);
    const itens = [
      { chave: 'a', endereco: endereco('Rua A') },
      { chave: 'a', endereco: endereco('Rua A') },
      { chave: 'b', endereco: endereco('Rua B') },
    ];
    expect([...l.consultar(itens).values()].every((e) => e.tipo === 'pendente')).toBe(true);
    await l.esperarOciosa();
    expect(chamadas.sort()).toEqual(['Rua A', 'Rua B']);
    expect(l.consultar(itens).get('a')?.tipo).toBe('ok');
    await l.esperarOciosa();
    expect(chamadas).toHaveLength(2);
  });

  it('a fila tem tamanho máximo: o que não cabe volta como pendente e entra quando houver vaga', async () => {
    const { context, chamadas } = contexto(() => ({ tipo: 'ok' }));
    const l = new LocalizadorEmLote(context, { maxFila: 3 });
    const itens = Array.from({ length: 8 }, (_, i) => ({ chave: `k${i}`, endereco: endereco(`Rua ${i}`) }));
    l.consultar(itens);
    expect(l.pendentes).toBeLessThanOrEqual(4); // 3 na fila + 1 em andamento
    await l.esperarOciosa();
    expect(chamadas.length).toBeLessThan(8);
    for (let i = 0; i < 6 && chamadas.length < 8; i++) {
      l.consultar(itens);
      await l.esperarOciosa();
    }
    expect(chamadas).toHaveLength(8);
  });

  it('endereço que o mapa não acha vira "sem" para sempre; falha do mapa deixa de molho antes de tentar de novo', async () => {
    let agora = 1_000;
    let resposta: { tipo: 'naoEncontrado' } | { tipo: 'indisponivel' } | { tipo: 'ok' } = { tipo: 'naoEncontrado' };
    const { context, chamadas } = contexto(() => resposta);
    const l = new LocalizadorEmLote(context, { adiarMs: 60_000, now: () => agora });
    const item = [{ chave: 'x', endereco: endereco('Rua X') }];

    l.consultar(item);
    await l.esperarOciosa();
    expect(l.consultar(item).get('x')?.tipo).toBe('sem');
    expect(chamadas).toHaveLength(1);

    const outro = [{ chave: 'y', endereco: endereco('Rua Y') }];
    resposta = { tipo: 'indisponivel' };
    l.consultar(outro);
    await l.esperarOciosa();
    expect(chamadas).toHaveLength(2);
    // De molho: perguntar de novo não faz nenhum pedido.
    expect(l.consultar(outro).get('y')?.tipo).toBe('adiado');
    await l.esperarOciosa();
    expect(chamadas).toHaveLength(2);
    // Passado o tempo, tenta de novo (agora o mapa voltou).
    agora += 61_000;
    resposta = { tipo: 'ok' };
    l.consultar(outro);
    await l.esperarOciosa();
    expect(l.consultar(outro).get('y')?.tipo).toBe('ok');
  });
});
