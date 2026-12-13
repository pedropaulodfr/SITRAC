import { describe, expect, it } from 'vitest';
import { AppError } from '../../src/http/errors';
import { RccError } from '../../src/rcc/errors';
import { Idempotency, readIdempotencyKey } from '../../src/services/idempotency';

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

const falha = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('deveria ter falhado');
};

describe('readIdempotencyKey', () => {
  it('é OBRIGATÓRIA: sem ela, um duplo clique viraria duas CTRs no RCC', () => {
    for (const ausente of [undefined, '']) {
      const erro = (() => {
        try {
          readIdempotencyKey(ausente);
        } catch (e) {
          return e;
        }
        return null;
      })();
      expect(erro).toBeInstanceOf(AppError);
      expect(erro).toMatchObject({ status: 422, erro: { tipo: 'validacao', titulo: 'Pedido incompleto' } });
    }
  });

  it('aceita 8 a 80 caracteres seguros e usa o primeiro quando vêm vários cabeçalhos', () => {
    expect(readIdempotencyKey('12345678')).toBe('12345678');
    expect(readIdempotencyKey('a'.repeat(80))).toBe('a'.repeat(80));
    expect(readIdempotencyKey('0b9e4c1a-6f3d-4a52-9d1e-3c2b1a0f9e8d')).toBe('0b9e4c1a-6f3d-4a52-9d1e-3c2b1a0f9e8d');
    expect(readIdempotencyKey(['aaaaaaaa', 'bbbbbbbb'])).toBe('aaaaaaaa');
  });

  it('recusa formato fora do padrão', () => {
    for (const ruim of ['curta', 'a'.repeat(81), 'com espaço no meio', 'com/barra/aqui', 'acentuação-ão', 'quebra\nde-linha']) {
      expect(() => readIdempotencyKey(ruim)).toThrow(AppError);
    }
  });
});

describe('Idempotency.run', () => {
  it('o mesmo pedido repetido depois de um sucesso devolve o mesmo resultado, sem escrever de novo', async () => {
    const idem = new Idempotency();
    let escritas = 0;
    const work = async () => ({ numero: ++escritas });
    const a = await idem.run('tenant', 'chave-0001', 'emitir:{}', work);
    const b = await idem.run('tenant', 'chave-0001', 'emitir:{}', work);
    expect(a).toEqual({ value: { numero: 1 }, replay: false });
    expect(b).toEqual({ value: { numero: 1 }, replay: true });
    expect(escritas).toBe(1);
  });

  it('o mesmo pedido enquanto o primeiro ainda roda é recusado com 409 (duplo clique)', async () => {
    const idem = new Idempotency();
    const espera = deferred<string>();
    let escritas = 0;
    const primeiro = idem.run('tenant', 'chave-0001', 'x', () => {
      escritas += 1;
      return espera.promise;
    });
    const segundo = await falha(idem.run('tenant', 'chave-0001', 'x', async () => 'não deveria rodar'));
    expect(segundo).toMatchObject({ status: 409, erro: { tipo: 'duplicado' } });
    espera.resolve('ok');
    expect((await primeiro).value).toBe('ok');
    expect(escritas).toBe(1);
  });

  it('a chave vale por transportador e por conteúdo: outro transportador, ou o mesmo código com outro corpo, roda de novo', async () => {
    const idem = new Idempotency();
    let escritas = 0;
    const work = async () => ++escritas;
    await idem.run('tenant-a', 'chave-0001', 'emitir:A', work);
    await idem.run('tenant-b', 'chave-0001', 'emitir:A', work);
    await idem.run('tenant-a', 'chave-0001', 'emitir:B', work);
    expect(escritas).toBe(3);
  });

  it('resultado INCERTO (timeout/queda após o envio) é repetido como incerto, sem reenviar ao RCC', async () => {
    const idem = new Idempotency();
    const incerto = new RccError({ kind: 'timeout', method: 'SolicitaCTR', uncertain: true });
    let envios = 0;
    const work = async (): Promise<never> => {
      envios += 1;
      throw incerto;
    };
    expect(await falha(idem.run('tenant', 'chave-0001', 'x', work))).toBe(incerto);
    expect(await falha(idem.run('tenant', 'chave-0001', 'x', work))).toBe(incerto);
    expect(envios).toBe(1);
    // quem decide repetir é a pessoa, com uma chave nova
    await falha(idem.run('tenant', 'chave-0002', 'x', work));
    expect(envios).toBe(2);
  });

  it('recusa definitiva do RCC (ou erro qualquer) não fica guardada: dá para corrigir e enviar de novo', async () => {
    const idem = new Idempotency();
    let tentativas = 0;
    const recusa = new RccError({ kind: 'negocio', method: 'SolicitaCTR', code: '04' });
    await falha(
      idem.run('tenant', 'chave-0001', 'x', async () => {
        tentativas += 1;
        throw recusa;
      }),
    );
    await falha(
      idem.run('tenant', 'chave-0001', 'x', async () => {
        tentativas += 1;
        throw new Error('bug qualquer');
      }),
    );
    const certo = await idem.run('tenant', 'chave-0001', 'x', async () => {
      tentativas += 1;
      return 'ok';
    });
    expect(certo).toEqual({ value: 'ok', replay: false });
    expect(tentativas).toBe(3);
  });

  it('o resultado guardado expira depois do prazo', async () => {
    const clock = { now: 0 };
    const idem = new Idempotency(1000, () => clock.now);
    let escritas = 0;
    const work = async () => ++escritas;
    await idem.run('tenant', 'chave-0001', 'x', work);
    clock.now += 1000;
    expect((await idem.run('tenant', 'chave-0001', 'x', work)).replay).toBe(true); // ainda dentro do prazo (não passou de 1000)
    clock.now += 1;
    expect((await idem.run('tenant', 'chave-0001', 'x', work)).replay).toBe(false);
    expect(escritas).toBe(2);
  });

  it('ao passar do limite de entradas descarta primeiro as mais antigas JÁ TERMINADAS e nunca uma em andamento', async () => {
    const idem = new Idempotency(60 * 60_000, () => 0, 10);
    const esperas = [deferred<string>(), deferred<string>(), deferred<string>()];
    const emAndamento = esperas.map((e, i) => idem.run('tenant', `andamento-${i}`, 'x', () => e.promise));

    let escritas = 0;
    for (let i = 0; i < 12; i++) await idem.run('tenant', `pronta-${String(i).padStart(2, '0')}`, 'x', async () => ++escritas);

    // as três em andamento continuam protegidas contra o duplo clique
    for (let i = 0; i < 3; i++) {
      expect(await falha(idem.run('tenant', `andamento-${i}`, 'x', async () => 'não deveria rodar'))).toMatchObject({ status: 409 });
    }
    // a mais nova ainda repete o resultado; a mais antiga já saiu e roda de novo
    expect((await idem.run('tenant', 'pronta-11', 'x', async () => ++escritas)).replay).toBe(true);
    expect((await idem.run('tenant', 'pronta-00', 'x', async () => ++escritas)).replay).toBe(false);

    for (const e of esperas) e.resolve('fim');
    await Promise.all(emAndamento);
  });
});
