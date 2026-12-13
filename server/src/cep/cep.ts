/**
 * Consulta de CEP: primeiro no banco próprio do SITRAC (Postgres), depois no ViaCEP.
 *
 * Por que o banco: o ViaCEP bloqueia quem faz muitas consultas. Cada CEP novo vira uma linha aqui, então ele é
 * consultado no máximo uma vez por CEP, não importa quantas pessoas digitem o mesmo.
 *
 * O banco é um apoio, nunca um requisito: se estiver fora do ar (ou sem `CEP_DATABASE_URL`), a consulta segue direto
 * para o ViaCEP, e se o ViaCEP também falhar a pessoa digita o endereço à mão, como antes.
 */
import { Pool } from 'pg';
import { z } from 'zod';

export interface EnderecoCep {
  cep: string; // 8 dígitos
  logradouro: string;
  bairro: string;
  localidade: string;
  uf: string;
}

export interface CepStore {
  get(cep: string): Promise<EnderecoCep | null>;
  save(endereco: EnderecoCep): Promise<void>;
  close(): Promise<void>;
}

export type CepLog = (nivel: 'info' | 'warn', campos: Record<string, unknown>, mensagem: string) => void;

/** Resultado: o endereço, `naoEncontrado` (o CEP não existe) ou `indisponivel` (não deu para consultar agora). */
export type CepResultado = { tipo: 'ok'; endereco: EnderecoCep; origem: 'banco' | 'viacep' | 'memoria' } | { tipo: 'naoEncontrado' } | { tipo: 'indisponivel' };

export class PgCepStore implements CepStore {
  private readonly pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString, max: 3, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 8_000, statement_timeout: 8_000 });
    // Conexão ociosa derrubada pelo servidor não pode derrubar o processo.
    this.pool.on('error', () => undefined);
  }

  async get(cep: string): Promise<EnderecoCep | null> {
    const res = await this.pool.query<EnderecoCep>('SELECT cep, logradouro, bairro, localidade, uf FROM cep WHERE cep = $1', [cep]);
    return res.rows[0] ?? null;
  }

  async save(e: EnderecoCep): Promise<void> {
    await this.pool.query(
      'INSERT INTO cep (cep, logradouro, bairro, localidade, uf) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (cep) DO NOTHING',
      [e.cep, e.logradouro, e.bairro, e.localidade, e.uf],
    );
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}

const viaCepSchema = z.union([
  z.object({ erro: z.union([z.boolean(), z.string()]) }),
  z.object({
    cep: z.string(),
    logradouro: z.string().default(''),
    bairro: z.string().default(''),
    localidade: z.string().default(''),
    uf: z.string().default(''),
  }),
]);

const NEGATIVO_MS = 10 * 60_000;
const MEMORIA_MAX = 500;

export class CepService {
  private readonly memoria = new Map<string, EnderecoCep>();
  private readonly inexistentes = new Map<string, number>();
  /** Consultas em andamento: dois pedidos do mesmo CEP ao mesmo tempo viram uma ida só ao ViaCEP. */
  private readonly emAndamento = new Map<string, Promise<CepResultado>>();

  constructor(
    private readonly opcoes: {
      store: CepStore | null;
      viacepBase: string;
      fetchImpl?: typeof fetch;
      now?: () => number;
      log?: CepLog;
      timeoutMs?: number;
    },
  ) {}

  consultar(cep: string): Promise<CepResultado> {
    const existente = this.emAndamento.get(cep);
    if (existente) return existente;
    const trabalho = this.buscar(cep).finally(() => this.emAndamento.delete(cep));
    this.emAndamento.set(cep, trabalho);
    return trabalho;
  }

  private async buscar(cep: string): Promise<CepResultado> {
    const now = this.opcoes.now ?? Date.now;
    const log = this.opcoes.log ?? (() => undefined);

    const naMemoria = this.memoria.get(cep);
    if (naMemoria) return { tipo: 'ok', endereco: naMemoria, origem: 'memoria' };
    const ate = this.inexistentes.get(cep);
    if (ate !== undefined && ate > now()) return { tipo: 'naoEncontrado' };

    // 1) banco próprio
    if (this.opcoes.store) {
      try {
        const salvo = await this.opcoes.store.get(cep);
        if (salvo) {
          this.lembrar(salvo);
          return { tipo: 'ok', endereco: salvo, origem: 'banco' };
        }
      } catch (error) {
        log('warn', { erro: (error as Error).name }, 'banco de CEPs indisponível: seguindo para o ViaCEP');
      }
    }

    // 2) ViaCEP
    const doViaCep = await this.consultarViaCep(cep, log);
    if (doViaCep.tipo === 'naoEncontrado') {
      this.inexistentes.set(cep, now() + NEGATIVO_MS);
      return doViaCep;
    }
    if (doViaCep.tipo !== 'ok') return doViaCep;

    this.lembrar(doViaCep.endereco);
    if (this.opcoes.store) {
      try {
        await this.opcoes.store.save(doViaCep.endereco);
      } catch (error) {
        log('warn', { erro: (error as Error).name }, 'não foi possível guardar o CEP no banco');
      }
    }
    return doViaCep;
  }

  private lembrar(endereco: EnderecoCep): void {
    if (this.memoria.size >= MEMORIA_MAX) {
      const primeira = this.memoria.keys().next().value;
      if (primeira !== undefined) this.memoria.delete(primeira);
    }
    this.memoria.set(endereco.cep, endereco);
  }

  private async consultarViaCep(cep: string, log: CepLog): Promise<CepResultado> {
    const doFetch = this.opcoes.fetchImpl ?? fetch;
    try {
      const res = await doFetch(`${this.opcoes.viacepBase.replace(/\/+$/, '')}/${cep}/json/`, {
        headers: { accept: 'application/json', 'user-agent': 'SITRAC' },
        signal: AbortSignal.timeout(this.opcoes.timeoutMs ?? 6_000),
        redirect: 'error',
      });
      // 400 = CEP malformado para o ViaCEP; 429/403 = bloqueio por excesso; 5xx = fora do ar.
      if (res.status === 400 || res.status === 404) return { tipo: 'naoEncontrado' };
      if (!res.ok) {
        log('warn', { status: res.status }, 'ViaCEP não respondeu como esperado');
        return { tipo: 'indisponivel' };
      }
      const corpo = viaCepSchema.safeParse(await res.json());
      if (!corpo.success) return { tipo: 'indisponivel' };
      if ('erro' in corpo.data) return { tipo: 'naoEncontrado' };
      const d = corpo.data;
      // Garante que o que veio é mesmo o CEP pedido (e não um valor qualquer que acabaria no banco).
      if (d.cep.replace(/\D/g, '') !== cep) return { tipo: 'indisponivel' };
      const limpo = (texto: string, max: number): string => texto.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
      return {
        tipo: 'ok',
        origem: 'viacep',
        endereco: { cep, logradouro: limpo(d.logradouro, 120), bairro: limpo(d.bairro, 80), localidade: limpo(d.localidade, 80), uf: limpo(d.uf, 2).toUpperCase() },
      };
    } catch (error) {
      log('warn', { erro: (error as Error).name }, 'falha ao consultar o ViaCEP');
      return { tipo: 'indisponivel' };
    }
  }

  close(): Promise<void> {
    return this.opcoes.store?.close() ?? Promise.resolve();
  }
}
