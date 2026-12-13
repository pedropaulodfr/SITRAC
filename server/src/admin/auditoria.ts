/** Registro de alterações feitas no painel: um JSON por linha, só acrescenta. Nunca guarda senha. */
import { appendFileSync, closeSync, existsSync, openSync, readFileSync } from 'node:fs';

export interface RegistroAuditoria {
  em: string;
  admin: string;
  acao: string;
  empresa?: string;
  detalhe?: string;
  ip: string;
}

export class Auditoria {
  constructor(
    private readonly arquivo: string | undefined,
    private readonly now: () => number = Date.now,
  ) {}

  registrar(registro: Omit<RegistroAuditoria, 'em'>): void {
    if (!this.arquivo) return;
    const linha = `${JSON.stringify({ em: new Date(this.now()).toISOString(), ...registro })}\n`;
    if (!existsSync(this.arquivo)) closeSync(openSync(this.arquivo, 'a', 0o600));
    appendFileSync(this.arquivo, linha, 'utf8');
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
