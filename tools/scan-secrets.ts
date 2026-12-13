/**
 * Procura segredos no projeto. Uso: `npm run scan:segredos`.
 *
 * Confere (1) se algum valor sensível do seu `.env` aparece em outro arquivo de texto e (2) se o `.env.example` tem só
 * nomes de variáveis. A saída traz nome da variável, arquivo e linha, NUNCA o valor. Sai com código 1 se achar algo.
 * Detalhes e limites: tools/secrets/scan.ts e docs/seguranca.md.
 */
import { scanSecrets } from './secrets/scan';

const relatorio = scanSecrets({ root: process.cwd() });

for (const aviso of relatorio.avisos) console.log(`AVISO   ${aviso}`);
for (const achado of relatorio.achados) {
  const porque =
    achado.motivo === 'exemplo-com-valor'
      ? 'o arquivo de exemplo traz um VALOR (deveria ter só o nome da variável)'
      : 'este arquivo contém o mesmo valor que está no seu .env';
  console.log(`ACHADO  ${achado.arquivo}:${achado.linha}  ${achado.variavel}  ${porque}`);
}

if (relatorio.achados.length === 0) {
  console.log(`OK      Nenhum segredo fora do .env (${relatorio.arquivosLidos} arquivos de texto lidos, ${relatorio.valoresConferidos} valor(es) do .env conferidos).`);
} else {
  console.log(`FALHA   ${relatorio.achados.length} ocorrência(s). Os valores NÃO são mostrados aqui de propósito. Apague-os do arquivo indicado e, se já foram compartilhados, troque a senha/chave.`);
  process.exitCode = 1;
}
