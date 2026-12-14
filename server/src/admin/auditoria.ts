/**
 * Registro de alterações feitas no painel: um JSON por linha, só acrescenta. Nunca guarda senha.
 * LGPD: o IP é guardado já truncado (`ipAnonimo`) e registros mais velhos que a retenção são apagados sozinhos.
 */
import { appendFileSync, closeSync, existsSync, openSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

export interface RegistroAuditoria {
  em: string;
  admin: string;
  acao: string;
  empresa?: string;
  detalhe?: string;
  ip: string;
}

const DIA_MS = 86_400_000;

/**
 * Corta o final do endereço: IPv4 perde o último número (1.2.3.4 → 1.2.3.0) e IPv6 guarda só os 3 primeiros grupos.
 * Dá para saber a rede de origem sem identificar o aparelho. Valor que não parece IP vira "desconhecido".
 */
export function ipAnonimo(ip: string): string {
  const v4 = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/i.exec(ip);
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}.0`;
  if (ip.includes(':') && /^[0-9a-f:]+$/i.test(ip)) {
    const grupos = ip.split(':').filter((g) => g !== '');
    return `${grupos.slice(0, 3).join(':')}::`;
  }
  return 'desconhecido';
}

export class Auditoria {
  private ultimaPoda = 0;

  constructor(
    private readonly arquivo: string | undefined,
    private readonly now: () => number = Date.now,
    /** Dias de retenção; sem valor, nada é apagado. */
    private readonly retencaoDias?: number,
  ) {
    this.podar();
  }

  registrar(registro: Omit<RegistroAuditoria, 'em'>): void {
    if (!this.arquivo) return;
    this.podarSePreciso();
    const linha = `${JSON.stringify({ em: new Date(this.now()).toISOString(), ...registro })}\n`;
    if (!existsSync(this.arquivo)) closeSync(openSync(this.arquivo, 'a', 0o600));
    appendFileSync(this.arquivo, linha, 'utf8');
  }

  /** Apaga os registros mais velhos que a retenção. Retorna quantos saíram. */
  podar(): number {
    if (!this.arquivo || !this.retencaoDias || !existsSync(this.arquivo)) return 0;
    this.ultimaPoda = this.now();
    const limite = this.now() - this.retencaoDias * DIA_MS;
    const linhas = readFileSync(this.arquivo, 'utf8').split('\n').filter(Boolean);
    const ficam = linhas.filter((l) => {
      try {
        const em = Date.parse((JSON.parse(l) as RegistroAuditoria).em);
        return Number.isNaN(em) || em >= limite;
      } catch {
        return false; // linha corrompida não tem valor de auditoria
      }
    });
    if (ficam.length === linhas.length) return 0;
    const tmp = `${this.arquivo}.tmp`;
    writeFileSync(tmp, ficam.length ? `${ficam.join('\n')}\n` : '', { encoding: 'utf8', mode: 0o600 });
    renameSync(tmp, this.arquivo);
    return linhas.length - ficam.length;
  }

  /** No máximo uma poda por dia: o arquivo é pequeno, mas não precisa ser relido a cada ação. */
  private podarSePreciso(): void {
    if (this.now() - this.ultimaPoda >= DIA_MS) this.podar();
  }

  /** Uma página do histórico, do mais novo para o mais antigo. */
  pagina(pagina: number, porPagina: number): { itens: RegistroAuditoria[]; total: number } {
    const todos = this.recentes(Number.MAX_SAFE_INTEGER);
    return { itens: todos.slice((pagina - 1) * porPagina, pagina * porPagina), total: todos.length };
  }

  recentes(max = 200): RegistroAuditoria[] {
    if (!this.arquivo || !existsSync(this.arquivo)) return [];
    const linhas = readFileSync(this.arquivo, 'utf8').split('\n').filter(Boolean).slice(-max);
    const itens: RegistroAuditoria[] = [];
    for (const l of linhas) {
      try {
        itens.push(JSON.parse(l) as RegistroAuditoria);
      } catch {
        /* linha corrompida: ignora */
      }
    }
    return itens.reverse();
  }
}
