import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseEnvLine, scanSecrets } from '../../../tools/secrets/scan';

// Valores inventados só para este teste: nenhum é credencial de ninguém.
const SENHA = 'zq-Falsa-Senha-9981';
const USUARIO = 'usuario-falso-de-teste';

let dir: string | undefined;
const projeto = (arquivos: Record<string, string | Buffer>): string => {
  dir = mkdtempSync(path.join(tmpdir(), 'sitrac-scan-'));
  for (const [nome, conteudo] of Object.entries(arquivos)) {
    const destino = path.join(dir, nome);
    mkdirSync(path.dirname(destino), { recursive: true });
    writeFileSync(destino, conteudo);
  }
  return dir;
};
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

const ENV = `RCC_TEST_USERNAME=${USUARIO}\nRCC_TEST_PASSWORD=${SENHA}\nPORT=3001\n`;

describe('parseEnvLine', () => {
  it('lê nome e valor, com aspas, espaços, export e comentário', () => {
    expect(parseEnvLine('A=1')).toEqual({ nome: 'A', valor: '1' });
    expect(parseEnvLine('  export B = "com espaço # não é comentário"  ')).toEqual({ nome: 'B', valor: 'com espaço # não é comentário' });
    expect(parseEnvLine("C='x y'")).toEqual({ nome: 'C', valor: 'x y' });
    expect(parseEnvLine('D=valor # comentário')).toEqual({ nome: 'D', valor: 'valor' });
    expect(parseEnvLine('E=')).toEqual({ nome: 'E', valor: '' });
  });
  it('ignora comentários e linhas sem "="', () => {
    expect(parseEnvLine('# F=1')).toBeNull();
    expect(parseEnvLine('sem igual')).toBeNull();
    expect(parseEnvLine('')).toBeNull();
  });
});

describe('scanSecrets', () => {
  it('um projeto limpo não tem achados', () => {
    const root = projeto({ '.env': ENV, '.env.example': 'RCC_TEST_USERNAME=\nRCC_TEST_PASSWORD=\nPORT=3001\n', 'README.md': 'nada secreto aqui' });
    const r = scanSecrets({ root });
    expect(r.achados).toEqual([]);
    expect(r.valoresConferidos).toBe(2);
  });

  it('acha o valor do .env em outro arquivo e diz o arquivo e a linha, sem repetir o valor', () => {
    const root = projeto({ '.env': ENV, 'docs/guia.md': `linha 1\nuse a senha ${SENHA} para entrar\n` });
    const r = scanSecrets({ root });
    expect(r.achados).toEqual([{ arquivo: 'docs/guia.md', linha: 2, variavel: 'RCC_TEST_PASSWORD', motivo: 'valor-do-env' }]);
    expect(JSON.stringify(r)).not.toContain(SENHA);
    expect(JSON.stringify(r)).not.toContain(USUARIO);
  });

  it('o .env.example com valor preenchido é achado, mesmo sem .env, e o valor não aparece no relatório', () => {
    const root = projeto({ '.env.example': `RCC_TEST_CITY_CODE=99\nRCC_TEST_PASSWORD=${SENHA}\nSESSION_ENCRYPTION_KEY=\n` });
    const r = scanSecrets({ root });
    expect(r.achados.map((a) => [a.arquivo, a.linha, a.variavel, a.motivo])).toEqual([
      ['.env.example', 1, 'RCC_TEST_CITY_CODE', 'exemplo-com-valor'],
      ['.env.example', 2, 'RCC_TEST_PASSWORD', 'exemplo-com-valor'],
    ]);
    expect(r.avisos.join(' ')).toContain('.env não encontrado');
    expect(JSON.stringify(r)).not.toContain(SENHA);
  });

  it('marcadores óbvios no exemplo são aceitos; variáveis comuns com valor também', () => {
    const root = projeto({ '.env.example': 'SESSION_ENCRYPTION_KEY=<gere com openssl rand -base64 32>\nRCC_TEST_PASSWORD=troque-isto\nAPI_TOKEN=xxxxxxxx\nPORT=3001\nNODE_ENV=development\n' });
    expect(scanSecrets({ root }).achados).toEqual([]);
  });

  it('o mesmo valor em um exemplo conta uma vez só, como "exemplo-com-valor"', () => {
    const root = projeto({ '.env': ENV, '.env.example': `RCC_TEST_PASSWORD=${SENHA}\n` });
    expect(scanSecrets({ root }).achados).toEqual([{ arquivo: '.env.example', linha: 1, variavel: 'RCC_TEST_PASSWORD', motivo: 'exemplo-com-valor' }]);
  });

  it('não olha dentro do .env, de .env.local, de node_modules, de dist nem de binários', () => {
    const root = projeto({
      '.env': ENV,
      '.env.local': `OUTRA=${SENHA}\n`,
      'node_modules/pacote/index.js': `const x = "${SENHA}";`,
      'dist/app.js': `"${SENHA}"`,
      'docs/arquivo.bin': Buffer.concat([Buffer.from([0, 1, 2, 3]), Buffer.from(SENHA)]),
    });
    expect(scanSecrets({ root }).achados).toEqual([]);
  });

  it('valor curto demais não é procurado (e avisa), para não gerar falso alarme', () => {
    const root = projeto({ '.env': 'APP_PASSWORD=abc\n', 'a.md': 'abc abc abc' });
    const r = scanSecrets({ root });
    expect(r.achados).toEqual([]);
    expect(r.valoresConferidos).toBe(0);
    expect(r.avisos.join(' ')).toContain('APP_PASSWORD');
    expect(JSON.stringify(r)).not.toContain('abc abc');
  });

  it('valor com caracteres especiais é procurado literalmente (não como expressão regular)', () => {
    const estranho = 'a+b*c(d)[e]?^$|\\x.9';
    const root = projeto({ '.env': `MEU_SEGREDO="${estranho}"\n`, 'nota.txt': `copiei ${estranho} sem querer` });
    expect(scanSecrets({ root }).achados).toEqual([{ arquivo: 'nota.txt', linha: 1, variavel: 'MEU_SEGREDO', motivo: 'valor-do-env' }]);
  });

  it('um valor que aparece demais é limitado e explicado, sem listar centenas de linhas', () => {
    const muitas = Array.from({ length: 40 }, () => 'palavra-comum-demais').join('\n');
    const root = projeto({ '.env': 'APP_SECRET=palavra-comum-demais\n', 'a.txt': muitas });
    const r = scanSecrets({ root });
    expect(r.achados).toHaveLength(25);
    expect(r.avisos.join(' ')).toContain('40 ocorrências');
  });
});
