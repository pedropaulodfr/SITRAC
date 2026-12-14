/**
 * Localiza no mapa vários endereços SEM sobrecarregar o serviço de mapas (Nominatim/OpenStreetMap, gratuito).
 *
 * O serviço gratuito pede, no máximo, 1 pedido por segundo e não aceita carga em massa. O que protege isso:
 *  1. um ponto por OBRA (endereço), não por CTR: dez CTRs na mesma obra custam uma localização;
 *  2. cada endereço é localizado UMA vez e guardado para sempre (memória + banco, em `GeoService`): na segunda visita o mapa abre sem ir ao Nominatim;
 *  3. quem trabalha é uma fila única, em segundo plano, que passa pelo mesmo relógio de 1 pedido por segundo do `GeoService`,
 *     não importa quantas pessoas abram o mapa ao mesmo tempo;
 *  4. a fila tem tamanho máximo, e um endereço repetido nunca entra duas vezes;
 *  5. se o serviço falhar, o endereço fica de molho por alguns minutos em vez de insistir.
 * A tela recebe os pontos que já estão prontos na hora e pergunta de novo enquanto houver endereços na fila.
 */
import type { EnderecoDTO, LocalizacaoDTO } from '@shared/contracts';
import { localizarEndereco } from './localizar-endereco';
import type { AppContext } from '../context';
import { AppError } from '../http/errors';

export type EstadoDoEndereco = { tipo: 'ok'; local: LocalizacaoDTO } | { tipo: 'sem' } | { tipo: 'adiado'; ate: number } | { tipo: 'pendente' };

interface Opcoes {
  /** Tamanho máximo da fila de endereços ainda não localizados. */
  maxFila?: number;
  /** Quanto tempo um endereço fica de molho depois de o serviço de mapas falhar. */
  adiarMs?: number;
  /** Quantos resultados guardar na memória (o banco guarda todos). */
  maxResultados?: number;
  now?: () => number;
}

export class LocalizadorEmLote {
  private readonly resultados = new Map<string, EstadoDoEndereco>();
  private readonly fila: Array<{ chave: string; endereco: EnderecoDTO }> = [];
  private readonly naFila = new Set<string>();
  private trabalhando = false;
  private parado = false;
  private readonly maxFila: number;
  private readonly adiarMs: number;
  private readonly maxResultados: number;
  private readonly now: () => number;
  /** Para os testes esperarem a fila esvaziar. */
  private ociosa: Array<() => void> = [];

  constructor(
    private readonly context: AppContext,
    opcoes: Opcoes = {},
  ) {
    this.maxFila = opcoes.maxFila ?? 300;
    this.adiarMs = opcoes.adiarMs ?? 120_000;
    this.maxResultados = opcoes.maxResultados ?? 3000;
    this.now = opcoes.now ?? Date.now;
  }

  /**
   * Estado de cada endereço pedido. O que ainda não se sabe entra na fila (se couber) e volta como `pendente`.
   * Nunca chama o serviço de mapas por conta própria: quem chama é a fila, devagar.
   */
  consultar(itens: Array<{ chave: string; endereco: EnderecoDTO }>): Map<string, EstadoDoEndereco> {
    const out = new Map<string, EstadoDoEndereco>();
    for (const { chave, endereco } of itens) {
      const atual = this.resultados.get(chave);
      if (atual && atual.tipo !== 'adiado') {
        out.set(chave, atual);
        continue;
      }
      if (atual?.tipo === 'adiado' && atual.ate > this.now()) {
        out.set(chave, atual);
        continue;
      }
      out.set(chave, { tipo: 'pendente' });
      this.enfileirar(chave, endereco);
    }
    return out;
  }

  private enfileirar(chave: string, endereco: EnderecoDTO): void {
    if (this.parado || this.naFila.has(chave) || this.fila.length >= this.maxFila) return;
    this.naFila.add(chave);
    this.fila.push({ chave, endereco });
    void this.trabalhar();
  }

  private guardar(chave: string, estado: EstadoDoEndereco): void {
    this.resultados.delete(chave);
    this.resultados.set(chave, estado);
    while (this.resultados.size > this.maxResultados) {
      const maisAntigo = this.resultados.keys().next().value;
      if (maisAntigo === undefined) break;
      this.resultados.delete(maisAntigo);
    }
  }

  private async trabalhar(): Promise<void> {
    if (this.trabalhando) return;
    this.trabalhando = true;
    try {
      while (!this.parado) {
        const item = this.fila.shift();
        if (!item) break;
        try {
          const local = await localizarEndereco(this.context, item.endereco);
          this.guardar(item.chave, { tipo: 'ok', local });
        } catch (erro) {
          // 404 = o endereço não existe no mapa (resposta definitiva). Qualquer outra coisa (mapa fora do ar, limite, rede) = tentar mais tarde.
          if (erro instanceof AppError && erro.status === 404) this.guardar(item.chave, { tipo: 'sem' });
          else this.guardar(item.chave, { tipo: 'adiado', ate: this.now() + this.adiarMs });
        } finally {
          this.naFila.delete(item.chave);
        }
      }
    } finally {
      this.trabalhando = false;
      if (this.fila.length === 0) for (const resolver of this.ociosa.splice(0)) resolver();
    }
  }

  /** Quantos endereços ainda esperam a vez. */
  get pendentes(): number {
    return this.fila.length + (this.trabalhando ? 1 : 0);
  }

  /** Para os testes: espera a fila esvaziar. */
  esperarOciosa(): Promise<void> {
    if (!this.trabalhando && this.fila.length === 0) return Promise.resolve();
    return new Promise((resolve) => this.ociosa.push(resolve));
  }

  parar(): void {
    this.parado = true;
    this.fila.length = 0;
    this.naFila.clear();
  }
}
