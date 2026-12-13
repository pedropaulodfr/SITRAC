/**
 * Assinaturas: quem pode usar o SITRAC.
 *
 * O SITRAC não tem cadastro de usuários (o login é o do RCC), então a "lista de liberação" é um arquivo JSON simples,
 * com UMA entrada por empresa cliente (prefeitura + os usuários do RCC dela). Só dados comerciais: nunca CTRs.
 * Quem cuida da lista é o dono do SITRAC, pelo comando `npm run assinaturas` (tools/assinaturas.ts).
 *
 * Regras (quando `ASSINATURAS_ARQUIVO` está definido):
 *  - empresa fora da lista        → bloqueada ("sem contrato");
 *  - situação `suspensa`          → bloqueada;
 *  - situação `aviso`             → entra, com faixa de aviso no app;
 *  - situação `ativa`             → entra; se o `vencimento` passou, vira aviso e, depois da carência, bloqueio automático.
 * Sem `ASSINATURAS_ARQUIVO` o controle fica desligado e todos entram (comportamento anterior).
 */
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { z } from 'zod';

export const SITUACOES = ['ativa', 'aviso', 'suspensa'] as const;
export type Situacao = (typeof SITUACOES)[number];

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use a data no formato AAAA-MM-DD');

export const clienteSchema = z.object({
  empresa: z.string().trim().min(1),
  prefeitura: z.string().trim().min(1),
  usuarios: z.array(z.string().trim().min(1)).min(1),
  situacao: z.enum(SITUACOES),
  vencimento: dataIso.optional(),
  observacao: z.string().optional(),
  /** E-mail de contato do cliente (opcional; só para o painel, o login não usa). */
  email: z.string().trim().email().max(120).optional(),
});
export type Cliente = z.infer<typeof clienteSchema>;

export const arquivoSchema = z.object({ clientes: z.array(clienteSchema) });
export type Arquivo = z.infer<typeof arquivoSchema>;

export type Veredito =
  | { liberado: true; situacao: 'desligado' | 'ativa' }
  | { liberado: true; situacao: 'aviso'; mensagem: string; vencimento?: string }
  | { liberado: false; situacao: 'suspensa' | 'sem-contrato' | 'vencida'; empresa?: string };

export const chaveUsuario = (prefeitura: string, usuario: string): string => `${prefeitura.trim()}\u0000${usuario.trim().toLowerCase()}`;

const DIA_MS = 86_400_000;
const diaDe = (iso: string): number => Date.parse(`${iso}T00:00:00Z`);

/** Lê e valida o texto do arquivo. Lança com a lista dos problemas (sem imprimir nada sensível). */
export function lerArquivo(texto: string): Arquivo {
  let json: unknown;
  try {
    json = JSON.parse(texto);
  } catch {
    throw new Error('o arquivo de assinaturas não é um JSON válido');
  }
  const r = arquivoSchema.safeParse(json);
  if (!r.success) throw new Error(`arquivo de assinaturas inválido: ${r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  const vistos = new Set<string>();
  const empresas = new Set<string>();
  for (const c of r.data.clientes) {
    const nome = c.empresa.toLowerCase();
    if (empresas.has(nome)) throw new Error(`arquivo de assinaturas inválido: a empresa "${c.empresa}" aparece mais de uma vez`);
    empresas.add(nome);
    for (const u of c.usuarios) {
      const k = chaveUsuario(c.prefeitura, u);
      if (vistos.has(k)) throw new Error(`arquivo de assinaturas inválido: o usuário "${u}" da prefeitura ${c.prefeitura} aparece mais de uma vez`);
      vistos.add(k);
    }
  }
  return r.data;
}

export interface AssinaturasOptions {
  /** Caminho do arquivo; ausente = controle desligado. */
  arquivo?: string | undefined;
  carenciaDias: number;
  now?: () => number;
  /** Intervalo mínimo entre conferências do arquivo. */
  recargaMs?: number;
  log?: (mensagem: string) => void;
}

export class Assinaturas {
  private readonly arquivo: string | undefined;
  private readonly carenciaDias: number;
  private readonly now: () => number;
  private readonly recargaMs: number;
  private readonly log: (mensagem: string) => void;
  private indice = new Map<string, Cliente>();
  private mtime = -1;
  private conferidoEm = 0;

  constructor(options: AssinaturasOptions) {
    this.arquivo = options.arquivo;
    this.carenciaDias = options.carenciaDias;
    this.now = options.now ?? Date.now;
    this.recargaMs = options.recargaMs ?? 5_000;
    this.log = options.log ?? (() => undefined);
    // Na partida o arquivo precisa existir e estar certo: melhor não subir do que subir liberando (ou bloqueando) todo mundo por engano.
    if (this.arquivo) this.carregar(true);
  }

  get ligado(): boolean {
    return this.arquivo !== undefined;
  }

  /** Situação de quem acabou de provar que tem login no RCC. */
  consultar(prefeitura: string, usuario: string): Veredito {
    if (!this.arquivo) return { liberado: true, situacao: 'desligado' };
    this.recarregarSePreciso();
    const cliente = this.indice.get(chaveUsuario(prefeitura, usuario));
    if (!cliente) return { liberado: false, situacao: 'sem-contrato' };
    return this.avaliar(cliente);
  }

  /** Prefeituras em que este login consta na lista (sem olhar a situação: quem decide é `consultar`, depois de provar a senha). */
  prefeiturasDoUsuario(usuario: string): string[] {
    if (!this.arquivo) return [];
    this.recarregarSePreciso();
    const alvo = usuario.trim().toLowerCase();
    const achadas = new Set<string>();
    for (const chave of this.indice.keys()) {
      const [prefeitura, nome] = chave.split('\u0000');
      if (prefeitura && nome === alvo) achadas.add(prefeitura);
    }
    return [...achadas];
  }

  /** Situação efetiva de um cliente (aplica vencimento e carência). */
  avaliar(cliente: Cliente): Veredito {
    if (cliente.situacao === 'suspensa') return { liberado: false, situacao: 'suspensa', empresa: cliente.empresa };
    if (cliente.situacao === 'aviso') {
      return {
        liberado: true,
        situacao: 'aviso',
        mensagem: 'Há uma pendência na assinatura do SITRAC. Regularize para não perder o acesso.',
        ...(cliente.vencimento ? { vencimento: cliente.vencimento } : {}),
      };
    }
    if (cliente.vencimento) {
      const atraso = Math.floor((this.now() - diaDe(cliente.vencimento)) / DIA_MS); // vale até o fim do dia do vencimento
      if (atraso > this.carenciaDias) return { liberado: false, situacao: 'vencida', empresa: cliente.empresa };
      if (atraso > 0) {
        return {
          liberado: true,
          situacao: 'aviso',
          mensagem: `A assinatura do SITRAC venceu em ${cliente.vencimento.split('-').reverse().join('/')}. Regularize para não perder o acesso.`,
          vencimento: cliente.vencimento,
        };
      }
    }
    return { liberado: true, situacao: 'ativa' };
  }

  /** Lista atual, relida do arquivo (para o painel de administração). */
  listar(): Cliente[] {
    if (!this.arquivo) return [];
    this.carregar(false);
    return [...new Set(this.indice.values())];
  }

  /**
   * Altera a lista de forma segura: relê o arquivo, aplica a mudança, VALIDA o resultado e só então troca o arquivo
   * (gravação em arquivo temporário + renomear, permissão 600). Se a mudança deixar a lista inválida, nada é gravado.
   * O Node roda uma operação por vez, então duas alterações do painel não se misturam.
   */
  alterar(mudar: (dados: Arquivo) => void): Arquivo {
    const caminho = this.arquivo;
    if (!caminho) throw new Error('o controle de assinaturas está desligado (ASSINATURAS_ARQUIVO não definido)');
    const dados = lerArquivo(readFileSync(caminho, 'utf8'));
    mudar(dados);
    const texto = `${JSON.stringify(dados, null, 2)}\n`;
    const valido = lerArquivo(texto);
    const tmp = `${caminho}.tmp`;
    writeFileSync(tmp, texto, { encoding: 'utf8', mode: 0o600 });
    renameSync(tmp, caminho);
    this.mtime = -1;
    this.carregar(false);
    return valido;
  }

  private recarregarSePreciso(): void {
    const agora = this.now();
    if (agora - this.conferidoEm < this.recargaMs) return;
    this.conferidoEm = agora;
    this.carregar(false);
  }

  /** Falha ao reler = continua valendo a última lista boa (um erro de digitação não pode liberar nem derrubar todo mundo). */
  private carregar(estrito: boolean): void {
    const caminho = this.arquivo;
    if (!caminho) return;
    try {
      if (!existsSync(caminho)) throw new Error(`arquivo de assinaturas não encontrado: ${caminho}`);
      const info = statSync(caminho);
      const mtime = info.mtimeMs;
      if (mtime !== this.mtime && process.platform !== 'win32' && (info.mode & 0o022) !== 0) {
        this.log(`assinaturas: ATENÇÃO, o arquivo permite escrita por outros usuários (permissão ${(info.mode & 0o777).toString(8)}); use chmod 600`);
      }
      if (mtime !== this.mtime && process.platform !== 'win32' && (info.mode & 0o004) !== 0) {
        this.log('assinaturas: ATENÇÃO, o arquivo pode ser lido por qualquer usuário do servidor; use chmod 600');
      }
      if (mtime === this.mtime) return;
      const dados = lerArquivo(readFileSync(caminho, 'utf8'));
      const indice = new Map<string, Cliente>();
      for (const c of dados.clientes) for (const u of c.usuarios) indice.set(chaveUsuario(c.prefeitura, u), c);
      this.indice = indice;
      this.mtime = mtime;
      this.log(`assinaturas: ${dados.clientes.length} cliente(s) carregado(s)`);
    } catch (error) {
      if (estrito) throw error;
      this.log(`assinaturas: não foi possível reler o arquivo, mantida a última lista válida (${(error as Error).message})`);
    }
  }
}
