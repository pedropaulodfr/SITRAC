/**
 * Procura segredos que não deveriam estar no repositório. A SAÍDA NUNCA TRAZ O VALOR encontrado:
 * só o nome da variável, o arquivo e a linha.
 *
 * Duas verificações:
 *  1. os VALORES sensíveis do `.env` (senhas, chaves, tokens, usuários) não podem aparecer em nenhum outro arquivo de texto;
 *  2. os arquivos de exemplo (`.env.example`) só podem ter NOMES de variáveis, com o valor em branco (ou um marcador óbvio).
 *
 * Limites honestos: só lê arquivos de texto (um `.docx` ou `.zip` é compactado e não é examinado), ignora `node_modules`,
 * `dist` e relatórios, e não procura segredos que não estejam no `.env` (para isso existem ferramentas de varredura de
 * histórico do Git, que este projeto não usa porque a pasta não é um repositório).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

export type MotivoAchado = 'valor-do-env' | 'exemplo-com-valor';

export interface Achado {
  /** Caminho relativo à raiz, com `/`. */
  arquivo: string;
  linha: number;
  /** Nome da variável (nunca o valor). */
  variavel: string;
  motivo: MotivoAchado;
}

export interface Relatorio {
  achados: Achado[];
  arquivosLidos: number;
  valoresConferidos: number;
  avisos: string[];
}

const IGNORED_DIRS = new Set(['node_modules', 'dist', 'coverage', 'playwright-report', 'test-results', '.git', '.taste-skill']);
const EXAMPLE_FILES = new Set(['.env.example', '.env.sample', '.env.template']);
const MAX_FILE_BYTES = 2 * 1024 * 1024;
/** Valores menores que isso casariam com palavras comuns: não dá para procurá-los sem falso alarme. */
const MIN_VALUE_LENGTH = 6;
/** Acima disto numa única variável, o valor é comum demais para ser conclusivo. */
const MAX_HITS_PER_VARIABLE = 25;

/** Nomes que guardam segredo (ou metade de uma credencial), em inglês e em português. */
const SENSITIVE_NAME = /(PASSWORD|DATABASE|SENHA|SECRET|SEGREDO|TOKEN|KEY|CHAVE|USERNAME|USUARIO)/i;
const PLACEHOLDER = /^(<[^>]*>|\$\{[^}]*\}|(change|troque|seu|sua|your)[-_ a-z0-9]*|x{3,}|\*{3,}|\.{3})$/i;
const NAME_VALUE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/;

export function parseEnvLine(line: string): { nome: string; valor: string } | null {
  const match = NAME_VALUE.exec(line);
  if (!match) return null;
  const nome = match[1] as string;
  let valor = (match[2] ?? '').trim();
  const aspas = valor[0];
  if (aspas === '"' || aspas === "'") {
    const fim = valor.indexOf(aspas, 1);
    valor = fim === -1 ? valor.slice(1) : valor.slice(1, fim);
  } else {
    const comentario = valor.search(/\s#/);
    if (comentario !== -1) valor = valor.slice(0, comentario).trim();
  }
  return { nome, valor };
}

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) yield* walk(full);
    } else if (entry.isFile()) {
      yield full;
    }
  }
}

/** Os arquivos `.env` de verdade (e `.env.local` etc.) são o lugar certo dos segredos: não entram na busca. */
const isRealEnvFile = (name: string): boolean => (name === '.env' || name.startsWith('.env.')) && !EXAMPLE_FILES.has(name);

function readText(file: string): string[] | null {
  if (statSync(file).size > MAX_FILE_BYTES) return null;
  const bytes = readFileSync(file);
  if (bytes.subarray(0, 8000).includes(0)) return null; // binário
  return bytes.toString('utf8').split(/\r?\n/);
}

export function scanSecrets(options: { root: string }): Relatorio {
  const root = path.resolve(options.root);
  const avisos: string[] = [];
  const segredos = new Map<string, string>();

  const envPath = path.join(root, '.env');
  if (existsSync(envPath)) {
    for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const kv = parseEnvLine(line);
      if (!kv || kv.valor === '' || !SENSITIVE_NAME.test(kv.nome)) continue;
      if (kv.valor.length < MIN_VALUE_LENGTH) {
        avisos.push(`${kv.nome}: valor curto demais (menos de ${MIN_VALUE_LENGTH} caracteres) para procurar sem falsos alarmes; não foi conferido`);
        continue;
      }
      segredos.set(kv.nome, kv.valor);
    }
  } else {
    avisos.push('Arquivo .env não encontrado: só os arquivos de exemplo foram conferidos (os valores reais não puderam ser procurados).');
  }

  const achados: Achado[] = [];
  const vistos = new Set<string>();
  const hitsPorVariavel = new Map<string, number>();
  const registrar = (achado: Achado): void => {
    const chave = `${achado.arquivo}:${achado.linha}:${achado.variavel}`;
    if (vistos.has(chave)) return;
    vistos.add(chave);
    achados.push(achado);
  };

  let arquivosLidos = 0;
  for (const file of walk(root)) {
    const name = path.basename(file);
    if (isRealEnvFile(name)) continue;
    const lines = readText(file);
    if (!lines) continue;
    arquivosLidos += 1;
    const arquivo = path.relative(root, file).split(path.sep).join('/');

    // 2) arquivo de exemplo: nada de valor em variável de segredo (nem nas RCC_TEST_*)
    if (EXAMPLE_FILES.has(name)) {
      lines.forEach((line, index) => {
        const kv = parseEnvLine(line);
        if (!kv || kv.valor === '' || PLACEHOLDER.test(kv.valor) || kv.valor === kv.nome) return;
        if (SENSITIVE_NAME.test(kv.nome) || kv.nome.startsWith('RCC_TEST_')) {
          registrar({ arquivo, linha: index + 1, variavel: kv.nome, motivo: 'exemplo-com-valor' });
        }
      });
    }

    // 1) o valor do .env aparecendo fora dele
    for (const [variavel, valor] of segredos) {
      lines.forEach((line, index) => {
        if (!line.includes(valor)) return;
        const total = (hitsPorVariavel.get(variavel) ?? 0) + 1;
        hitsPorVariavel.set(variavel, total);
        if (total <= MAX_HITS_PER_VARIABLE) registrar({ arquivo, linha: index + 1, variavel, motivo: 'valor-do-env' });
      });
    }
  }

  for (const [variavel, total] of hitsPorVariavel) {
    if (total > MAX_HITS_PER_VARIABLE) {
      avisos.push(`${variavel}: ${total} ocorrências; só as ${MAX_HITS_PER_VARIABLE} primeiras foram listadas. O valor é curto ou comum demais para ser conclusivo.`);
    }
  }

  return { achados, arquivosLidos, valoresConferidos: segredos.size, avisos };
}
