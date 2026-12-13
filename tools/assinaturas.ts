/**
 * Administração da lista de clientes do SITRAC (quem pode entrar). Uso: `npm run assinaturas -- <comando> ...`
 * O arquivo é o mesmo que o servidor lê (ASSINATURAS_ARQUIVO); o servidor percebe a mudança em poucos segundos,
 * sem reiniciar. Quem já está logado perde o acesso no pedido seguinte quando a empresa é suspensa.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chaveUsuario, lerArquivo, type Arquivo, type Cliente } from '../server/src/assinaturas/assinaturas';

const AJUDA = `Comandos:
  listar
  adicionar   --empresa "Nome" --prefeitura 01 --usuario joao[,maria] [--vencimento AAAA-MM-DD]
  suspender   <prefeitura> <usuario>        bloqueia o acesso agora
  avisar      <prefeitura> <usuario>        entra, mas vê a faixa de pendência
  reativar    <prefeitura> <usuario>        volta ao normal
  vencimento  <prefeitura> <usuario> AAAA-MM-DD|nenhum
  remover     <prefeitura> <usuario>        tira a empresa da lista (passa a ser "sem contrato")
Opções: --arquivo caminho.json (padrão: variável ASSINATURAS_ARQUIVO)`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    arquivo: { type: 'string' },
    empresa: { type: 'string' },
    prefeitura: { type: 'string' },
    usuario: { type: 'string' },
    vencimento: { type: 'string' },
  },
});

function falhar(mensagem: string): never {
  console.error(`Erro: ${mensagem}\n\n${AJUDA}`);
  process.exit(1);
}

const caminho = values.arquivo ?? process.env['ASSINATURAS_ARQUIVO'];
if (!caminho) falhar('informe --arquivo ou defina ASSINATURAS_ARQUIVO');
const [comando, ...resto] = positionals;
if (!comando) falhar('faltou o comando');

const ler = (): Arquivo => (existsSync(caminho) ? lerArquivo(readFileSync(caminho, 'utf8')) : { clientes: [] });
const gravar = (dados: Arquivo): void => {
  lerArquivo(JSON.stringify(dados)); // nunca grava um arquivo que o servidor recusaria
  const tmp = `${caminho}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(dados, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 }); // só o dono lê e escreve
  renameSync(tmp, caminho);
};
const achar = (dados: Arquivo, prefeitura: string, usuario: string): Cliente => {
  const k = chaveUsuario(prefeitura, usuario);
  const c = dados.clientes.find((x) => x.usuarios.some((u) => chaveUsuario(x.prefeitura, u) === k));
  if (!c) falhar(`não há cliente com prefeitura ${prefeitura} e usuário "${usuario}"`);
  return c;
};

try {
  const dados = ler();
  switch (comando) {
    case 'listar': {
      if (dados.clientes.length === 0) console.log('(lista vazia)');
      for (const c of dados.clientes) {
        console.log(`${c.situacao.toUpperCase().padEnd(8)} ${c.empresa} | prefeitura ${c.prefeitura} | ${c.usuarios.join(', ')}${c.vencimento ? ` | vence ${c.vencimento}` : ''}`);
      }
      break;
    }
    case 'adicionar': {
      if (!values.empresa || !values.prefeitura || !values.usuario) falhar('adicionar precisa de --empresa, --prefeitura e --usuario');
      dados.clientes.push({
        empresa: values.empresa,
        prefeitura: values.prefeitura,
        usuarios: values.usuario.split(',').map((u) => u.trim()).filter(Boolean),
        situacao: 'ativa',
        ...(values.vencimento ? { vencimento: values.vencimento } : {}),
      });
      gravar(dados);
      console.log('Cliente adicionado.');
      break;
    }
    case 'suspender':
    case 'avisar':
    case 'reativar': {
      const [prefeitura, usuario] = resto;
      if (!prefeitura || !usuario) falhar(`${comando} precisa de <prefeitura> <usuario>`);
      const c = achar(dados, prefeitura, usuario);
      c.situacao = comando === 'suspender' ? 'suspensa' : comando === 'avisar' ? 'aviso' : 'ativa';
      gravar(dados);
      console.log(`${c.empresa}: situação agora é "${c.situacao}".`);
      break;
    }
    case 'vencimento': {
      const [prefeitura, usuario, data] = resto;
      if (!prefeitura || !usuario || !data) falhar('vencimento precisa de <prefeitura> <usuario> AAAA-MM-DD|nenhum');
      const c = achar(dados, prefeitura, usuario);
      if (data === 'nenhum') delete c.vencimento;
      else c.vencimento = data;
      gravar(dados);
      console.log(`${c.empresa}: vencimento ${c.vencimento ?? 'removido'}.`);
      break;
    }
    case 'remover': {
      const [prefeitura, usuario] = resto;
      if (!prefeitura || !usuario) falhar('remover precisa de <prefeitura> <usuario>');
      const c = achar(dados, prefeitura, usuario);
      dados.clientes = dados.clientes.filter((x) => x !== c);
      gravar(dados);
      console.log(`${c.empresa} removida da lista.`);
      break;
    }
    default:
      falhar(`comando desconhecido: ${comando}`);
  }
} catch (error) {
  console.error(`Erro: ${(error as Error).message}`);
  process.exit(1);
}
