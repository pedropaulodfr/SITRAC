/**
 * Localização de um endereço no mapa: banco próprio do SITRAC (Postgres) primeiro, depois o Nominatim (OpenStreetMap).
 *
 * Regras do Nominatim público que este módulo cumpre: no máximo 1 pedido por segundo (fila única, com intervalo),
 * identificação do programa no User-Agent, nenhum resultado pedido duas vezes (cache em memória + banco) e nada de
 * busca "enquanto digita". Quem usa o resultado precisa mostrar a atribuição ao OpenStreetMap (o mapa da tela faz isso).
 *
 * O banco guarda só uma chave (hash do endereço normalizado) e as coordenadas, sem o texto do endereço.
 * Como no CEP, o banco é um apoio: se cair, a consulta segue para o Nominatim; se o Nominatim também falhar, a tela
 * avisa que o mapa não está disponível e o resto da CTR continua funcionando.
 */
import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { z } from 'zod';

/** Quão perto do endereço pedido o ponto está. Define o zoom e o aviso de "localização aproximada" na tela. */
export type PrecisaoLocal = 'endereco' | 'rua' | 'bairro' | 'cidade';

export interface Localizacao {
  lat: number;
  lon: number;
  precisao: PrecisaoLocal;
}

export interface EnderecoParaMapa {
  rua: string;
  numero: string;
  bairro: string;
  cidade: string;
  /** Sigla do estado, quando conhecida (vem da consulta do CEP). Melhora a busca; não é obrigatória. */
  uf: string;
}

export interface GeoStore {
  get(chave: string): Promise<Localizacao | null>;
  save(chave: string, local: Localizacao): Promise<void>;
  close(): Promise<void>;
}

export type GeoLog = (nivel: 'info' | 'warn', campos: Record<string, unknown>, mensagem: string) => void;

export type GeoResultado = { tipo: 'ok'; local: Localizacao; origem: 'banco' | 'nominatim' | 'memoria' } | { tipo: 'naoEncontrado' } | { tipo: 'indisponivel' };

const PRECISOES: readonly PrecisaoLocal[] = ['endereco', 'rua', 'bairro', 'cidade'];

export class PgGeoStore implements GeoStore {
  private readonly pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString, max: 2, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 8_000, statement_timeout: 8_000 });
    this.pool.on('error', () => undefined);
  }

  async get(chave: string): Promise<Localizacao | null> {
    const res = await this.pool.query<{ lat: number; lon: number; precisao: string }>('SELECT lat, lon, precisao FROM geocodificacao WHERE chave = $1', [chave]);
    const linha = res.rows[0];
    if (!linha || !PRECISOES.includes(linha.precisao as PrecisaoLocal)) return null;
    return { lat: Number(linha.lat), lon: Number(linha.lon), precisao: linha.precisao as PrecisaoLocal };
  }

  async save(chave: string, local: Localizacao): Promise<void> {
    await this.pool.query('INSERT INTO geocodificacao (chave, lat, lon, precisao) VALUES ($1, $2, $3, $4) ON CONFLICT (chave) DO NOTHING', [chave, local.lat, local.lon, local.precisao]);
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}

const respostaSchema = z.array(z.object({ lat: z.string(), lon: z.string() }));

const NEGATIVO_MS = 60 * 60_000;
const MEMORIA_MAX = 500;
/** O Nominatim público pede no máximo 1 pedido por segundo; uma folga evita ficar no limite. */
const INTERVALO_MS = 1_100;

/** Minúsculas, sem acento, sem pontuação e sem espaço repetido: "Av. São João" e "AV SAO JOAO" viram a mesma chave. */
export function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "S/N", "sn", "sem número" e vazio não são número de verdade: a busca cai para a rua. */
export function numeroUtil(numero: string): string {
  const n = numero.trim();
  if (!n || /^(s\s*\/?\s*n|sem\s+n[uú]mero|0+)\.?$/i.test(n)) return '';
  return n.slice(0, 12);
}

export function chaveDoEndereco(e: EnderecoParaMapa): string {
  const partes = [e.rua, numeroUtil(e.numero), e.bairro, e.cidade, e.uf].map(normalizar);
  return createHash('sha256').update(partes.join('|')).digest('hex');
}

/** Caixa que contém o Brasil: um ponto fora dela é resposta errada (ou lixo), não um endereço daqui. */
const dentroDoBrasil = (lat: number, lon: number): boolean => Number.isFinite(lat) && Number.isFinite(lon) && lat >= -34 && lat <= 6 && lon >= -75 && lon <= -32;

export class GeoService {
  private readonly memoria = new Map<string, Localizacao>();
  private readonly inexistentes = new Map<string, number>();
  private readonly emAndamento = new Map<string, Promise<GeoResultado>>();
  /** Fila única: todo pedido ao Nominatim espera a vez, para nunca passar de 1 por segundo. */
  private fila: Promise<unknown> = Promise.resolve();
  private ultimoPedido = 0;

  constructor(
    private readonly opcoes: {
      store: GeoStore | null;
      nominatimBase: string;
      userAgent: string;
      fetchImpl?: typeof fetch;
      now?: () => number;
      log?: GeoLog;
      timeoutMs?: number;
      intervaloMs?: number;
      esperar?: (ms: number) => Promise<void>;
    },
  ) {}

  localizar(endereco: EnderecoParaMapa): Promise<GeoResultado> {
    const chave = chaveDoEndereco(endereco);
    const existente = this.emAndamento.get(chave);
    if (existente) return existente;
    const trabalho = this.buscar(chave, endereco).finally(() => this.emAndamento.delete(chave));
    this.emAndamento.set(chave, trabalho);
    return trabalho;
  }

  private async buscar(chave: string, endereco: EnderecoParaMapa): Promise<GeoResultado> {
    const now = this.opcoes.now ?? Date.now;
    const log = this.opcoes.log ?? (() => undefined);

    const naMemoria = this.memoria.get(chave);
    if (naMemoria) return { tipo: 'ok', local: naMemoria, origem: 'memoria' };
    const ate = this.inexistentes.get(chave);
    if (ate !== undefined && ate > now()) return { tipo: 'naoEncontrado' };

    if (this.opcoes.store) {
      try {
        const salvo = await this.opcoes.store.get(chave);
        if (salvo) {
          this.lembrar(chave, salvo);
          return { tipo: 'ok', local: salvo, origem: 'banco' };
        }
      } catch (error) {
        log('warn', { erro: (error as Error).name }, 'banco de localizações indisponível: seguindo para o Nominatim');
      }
    }

    const achado = await this.procurar(endereco, log);
    if (achado.tipo === 'naoEncontrado') {
      this.inexistentes.set(chave, now() + NEGATIVO_MS);
      return achado;
    }
    if (achado.tipo !== 'ok') return achado;

    this.lembrar(chave, achado.local);
    if (this.opcoes.store) {
      try {
        await this.opcoes.store.save(chave, achado.local);
      } catch (error) {
        log('warn', { erro: (error as Error).name }, 'não foi possível guardar a localização no banco');
      }
    }
    return achado;
  }

  private lembrar(chave: string, local: Localizacao): void {
    if (this.memoria.size >= MEMORIA_MAX) {
      const primeira = this.memoria.keys().next().value;
      if (primeira !== undefined) this.memoria.delete(primeira);
    }
    this.memoria.set(chave, local);
  }

  /** Tenta do mais preciso para o menos preciso e para na primeira resposta. Falha de rede em qualquer passo = indisponível. */
  private async procurar(e: EnderecoParaMapa, log: GeoLog): Promise<GeoResultado> {
    const rua = e.rua.trim();
    const numero = numeroUtil(e.numero);
    const tentativas: { precisao: PrecisaoLocal; params: Record<string, string> }[] = [];
    const base = { country: 'Brazil', city: e.cidade.trim(), ...(e.uf.trim() ? { state: e.uf.trim() } : {}) };
    if (rua && e.cidade.trim()) {
      if (numero) tentativas.push({ precisao: 'endereco', params: { street: `${numero} ${rua}`, ...base } });
      tentativas.push({ precisao: 'rua', params: { street: rua, ...base } });
    }
    if (e.bairro.trim() && e.cidade.trim()) tentativas.push({ precisao: 'bairro', params: { q: [e.bairro.trim(), e.cidade.trim(), e.uf.trim(), 'Brasil'].filter(Boolean).join(', ') } });
    if (e.cidade.trim()) tentativas.push({ precisao: 'cidade', params: { ...base } });

    for (const tentativa of tentativas) {
      const resposta = await this.consultar(tentativa.params, log);
      if (resposta === 'falhou') return { tipo: 'indisponivel' };
      if (resposta) return { tipo: 'ok', local: { ...resposta, precisao: tentativa.precisao }, origem: 'nominatim' };
    }
    return { tipo: 'naoEncontrado' };
  }

  /** Um pedido ao Nominatim, na vez da fila. `null` = sem resultado; `'falhou'` = não deu para perguntar. */
  private consultar(params: Record<string, string>, log: GeoLog): Promise<{ lat: number; lon: number } | null | 'falhou'> {
    const trabalho = this.fila.then(() => this.pedir(params, log));
    this.fila = trabalho.catch(() => undefined);
    return trabalho;
  }

  private async pedir(params: Record<string, string>, log: GeoLog): Promise<{ lat: number; lon: number } | null | 'falhou'> {
    const now = this.opcoes.now ?? Date.now;
    const esperar = this.opcoes.esperar ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const intervalo = this.opcoes.intervaloMs ?? INTERVALO_MS;
    const falta = this.ultimoPedido + intervalo - now();
    if (this.ultimoPedido > 0 && falta > 0) await esperar(falta);
    this.ultimoPedido = now();

    const doFetch = this.opcoes.fetchImpl ?? fetch;
    const url = new URL(`${this.opcoes.nominatimBase.replace(/\/+$/, '')}/search`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('limit', '1');
    url.searchParams.set('countrycodes', 'br');
    url.searchParams.set('accept-language', 'pt-BR');
    try {
      const res = await doFetch(url, {
        headers: { accept: 'application/json', 'user-agent': this.opcoes.userAgent },
        signal: AbortSignal.timeout(this.opcoes.timeoutMs ?? 8_000),
        redirect: 'error',
      });
      if (!res.ok) {
        log('warn', { status: res.status }, 'Nominatim respondeu com erro');
        return 'falhou';
      }
      const lista = respostaSchema.safeParse(await res.json());
      if (!lista.success) {
        log('warn', {}, 'resposta do Nominatim fora do formato esperado');
        return 'falhou';
      }
      const primeiro = lista.data[0];
      if (!primeiro) return null;
      const lat = Number.parseFloat(primeiro.lat);
      const lon = Number.parseFloat(primeiro.lon);
      // Ponto fora do Brasil: tratado como "não achei", para a busca seguir para um passo menos preciso.
      return dentroDoBrasil(lat, lon) ? { lat, lon } : null;
    } catch (error) {
      log('warn', { erro: (error as Error).name }, 'Nominatim indisponível');
      return 'falhou';
    }
  }

  close(): Promise<void> {
    return this.opcoes.store?.close() ?? Promise.resolve();
  }
}
