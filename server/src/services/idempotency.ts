/**
 * Proteção contra envio duplicado em operações que ESCREVEM no RCC (emitir CTR, enviar/retirar caçamba...).
 *
 * O navegador manda um `Idempotency-Key` (um id novo a cada tentativa de envio de um formulário):
 *  - o mesmo pedido chegando enquanto o primeiro ainda roda (duplo clique, rede lenta) é recusado com 409;
 *  - o mesmo pedido repetido depois de um SUCESSO devolve o mesmo resultado, sem escrever de novo no RCC;
 *  - o mesmo pedido repetido depois de um resultado INCERTO (timeout/queda após o envio) devolve o mesmo
 *    aviso, sem reenviar: quem decide repetir é a pessoa, com uma chave nova, depois de conferir a lista;
 *  - recusas definitivas (RCC disse "não") não ficam guardadas: dá para corrigir e enviar de novo.
 *
 * O cabeçalho é OBRIGATÓRIO nas rotas que escrevem: sem ele um duplo clique viraria duas CTRs no RCC.
 */
import { createHash } from 'node:crypto';
import { appError } from '../http/errors';
import { isRccError } from '../rcc/errors';

type Outcome = { state: 'running' } | { state: 'ok'; value: unknown; at: number } | { state: 'uncertain'; error: unknown; at: number };

export class Idempotency {
  private readonly entries = new Map<string, Outcome>();

  constructor(
    private readonly ttlMs = 10 * 60_000,
    private readonly now: () => number = Date.now,
    private readonly maxEntries = 5_000,
  ) {}

  async run<T>(scope: string, key: string, fingerprint: string, work: () => Promise<T>): Promise<{ value: T; replay: boolean }> {
    this.sweep();
    const id = `${scope}:${key}:${createHash('sha256').update(fingerprint).digest('base64url').slice(0, 22)}`;
    const known = this.entries.get(id);
    if (known?.state === 'running') {
      throw appError(409, 'duplicado', 'Este envio já está em andamento', 'O mesmo pedido já foi enviado ao RCC e a resposta ainda não chegou.', {
        orientacao: 'Aguarde a resposta. Não clique de novo.',
      });
    }
    if (known?.state === 'ok') return { value: known.value as T, replay: true };
    if (known?.state === 'uncertain') throw known.error;

    this.entries.set(id, { state: 'running' });
    try {
      const value = await work();
      this.entries.set(id, { state: 'ok', value, at: this.now() });
      return { value, replay: false };
    } catch (error) {
      if (isRccError(error) && error.uncertain) this.entries.set(id, { state: 'uncertain', error, at: this.now() });
      else this.entries.delete(id);
      throw error;
    }
  }

  private sweep(): void {
    const t = this.now();
    for (const [id, outcome] of this.entries) {
      if (outcome.state !== 'running' && t - outcome.at > this.ttlMs) this.entries.delete(id);
    }
    // Trava contra crescimento: sai primeiro o que já terminou há mais tempo (a Map guarda a ordem de inserção).
    // Entradas "em andamento" NUNCA saem daqui: perdê-las deixaria um duplo clique escrever duas vezes no RCC.
    if (this.entries.size > this.maxEntries) {
      for (const [id, outcome] of this.entries) {
        if (this.entries.size <= this.maxEntries * 0.8) break;
        if (outcome.state !== 'running') this.entries.delete(id);
      }
    }
  }
}

/** `Idempotency-Key`: obrigatório, 8 a 80 caracteres seguros. */
export function readIdempotencyKey(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === undefined || raw === '') {
    throw appError(422, 'validacao', 'Pedido incompleto', 'O envio não trouxe o identificador que impede o mesmo pedido de ser feito duas vezes (Idempotency-Key).', {
      orientacao: 'Recarregue a página e tente de novo. Se continuar, avise o suporte do SITRAC.',
    });
  }
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(raw)) {
    throw appError(422, 'validacao', 'Pedido inválido', 'O identificador do envio (Idempotency-Key) está fora do formato.');
  }
  return raw;
}
