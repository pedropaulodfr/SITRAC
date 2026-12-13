/**
 * Leituras do RCC com cache. Duas famílias, com regras diferentes (ver docs/cache.md):
 *
 *  REFERÊNCIA (prefeituras, classes, veículos, classificações, destinos): muda raramente. Cache de 15 min e,
 *  se o RCC cair, entrega a cópia anterior (até 24 h) MARCADA como desatualizada.
 *
 *  OPERACIONAL (CTRs por situação, obras): muda a toda hora. Cache de 30 s só para não repetir a mesma
 *  consulta em rajada (o painel pede 7 situações; a lista pede de novo). NUNCA entrega cópia velha depois de
 *  um erro: se o RCC falhou, o erro aparece. Toda escrita bem-sucedida descarta o cache do transportador.
 */
import type { CtrDTO, MtrDTO, OpcaoDTO, PrefeituraDTO } from '@shared/contracts';
import { CTR_STATUS_CODES, type CtrStatusCode } from '@shared/status';
import { globalKey, tenantKey, tenantPrefix, type Cached, type TtlCache } from '../cache/ttl-cache';
import type { RccAuth, RccClient } from '../rcc/client';

export interface Ctx {
  tenant: string;
  auth: RccAuth;
}

/** `fresh`: o usuário pediu "atualizar agora"; ignora a cópia em cache (mas várias chamadas iguais ainda dividem UMA ida ao RCC). */
export interface ReadOptions {
  fresh?: boolean;
}

export interface Referencias {
  classes: OpcaoDTO[];
  classificacoes: OpcaoDTO[];
  tiposVeiculo: OpcaoDTO[];
  destinacoes: OpcaoDTO[];
}

export interface CachePolicy {
  referenciaMs: number;
  referenciaStaleMs: number;
  operacionalMs: number;
}

export const DEFAULT_POLICY: CachePolicy = {
  referenciaMs: 15 * 60_000,
  referenciaStaleMs: 24 * 3_600_000,
  operacionalMs: 30_000,
};

export class RccData {
  constructor(
    private readonly rcc: RccClient,
    private readonly cache: TtlCache,
    private readonly policy: CachePolicy = DEFAULT_POLICY,
  ) {}

  /* ------------------------------------------------------------ referência */

  prefeituras(): Promise<Cached<PrefeituraDTO[]>> {
    return this.cache.get(globalKey('prefeituras'), { ttlMs: this.policy.referenciaMs, staleOnErrorMs: this.policy.referenciaStaleMs }, () =>
      this.rcc.listaPrefeituras(),
    );
  }

  classes(ctx: Ctx, options: ReadOptions = {}): Promise<Cached<OpcaoDTO[]>> {
    return this.lista(ctx, 'classes', () => this.rcc.listaClassesResiduos(ctx.auth), options);
  }

  async referencias(ctx: Ctx, options: ReadOptions = {}): Promise<Cached<Referencias>> {
    const [classes, classificacoes, tiposVeiculo, destinacoes] = await Promise.all([
      this.classes(ctx, options),
      this.lista(ctx, 'classificacoes', () => this.rcc.listaClassificacao(ctx.auth), options),
      this.lista(ctx, 'tipos-veiculo', () => this.rcc.listaTipoVeiculos(ctx.auth), options),
      this.lista(ctx, 'destinacoes', () => this.rcc.listaDestinacao(ctx.auth), options),
    ]);
    const partes = [classes, classificacoes, tiposVeiculo, destinacoes];
    return {
      value: { classes: classes.value, classificacoes: classificacoes.value, tiposVeiculo: tiposVeiculo.value, destinacoes: destinacoes.value },
      obtidoEm: Math.min(...partes.map((p) => p.obtidoEm)),
      stale: partes.some((p) => p.stale),
    };
  }

  private lista(ctx: Ctx, nome: string, load: () => Promise<OpcaoDTO[]>, options: ReadOptions): Promise<Cached<OpcaoDTO[]>> {
    return this.cache.get(
      tenantKey(ctx.tenant, 'ref', nome),
      { ttlMs: options.fresh ? 0 : this.policy.referenciaMs, staleOnErrorMs: this.policy.referenciaStaleMs },
      load,
    );
  }

  /* ----------------------------------------------------------- operacional */

  ctrsPorSituacao(ctx: Ctx, situacao: CtrStatusCode, options: ReadOptions = {}): Promise<Cached<CtrDTO[]>> {
    return this.cache.get(tenantKey(ctx.tenant, 'ctr', situacao), { ttlMs: options.fresh ? 0 : this.policy.operacionalMs }, () =>
      this.rcc.consultaCtrs(ctx.auth, { situacao }),
    );
  }

  /** As sete situações. Se UMA falhar, a leitura toda falha: nunca se entrega uma "lista completa" com buraco. */
  async todasAsCtrs(ctx: Ctx, options: ReadOptions = {}): Promise<Cached<CtrDTO[]>> {
    const grupos = await Promise.all(CTR_STATUS_CODES.map((s) => this.ctrsPorSituacao(ctx, s, options)));
    const vistas = new Map<string, CtrDTO>();
    for (const grupo of grupos) for (const ctr of grupo.value) vistas.set(`${ctr.id ?? ctr.numero}`, ctr);
    return { value: [...vistas.values()], obtidoEm: Math.min(...grupos.map((g) => g.obtidoEm)), stale: false };
  }

  obras(ctx: Ctx, options: ReadOptions = {}): Promise<Cached<MtrDTO[]>> {
    return this.cache.get(tenantKey(ctx.tenant, 'obras'), { ttlMs: options.fresh ? 0 : this.policy.operacionalMs }, () => this.rcc.listaMtrs(ctx.auth));
  }

  /** Depois de qualquer escrita: descarta o que era "operacional" daquele transportador. */
  invalidarOperacional(tenant: string): void {
    this.cache.invalidate(tenantPrefix(tenant, 'ctr'));
    // A chave das obras é `t:<tenant>:obras`, SEM dois-pontos no fim: o prefixo `…:obras:` nunca a alcançava.
    this.cache.forget(tenantKey(tenant, 'obras'));
  }
}
