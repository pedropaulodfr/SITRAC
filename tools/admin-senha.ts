/**
 * Gera o item de ADMIN_CREDENCIAIS para um administrador: `npm run admin:senha -- <usuario>`.
 * A senha é digitada sem aparecer na tela (não vai para o histórico) e só o HASH é mostrado.
 */
import { hashSenha } from '../server/src/auth/password';

const usuario = (process.argv[2] ?? '').trim().toLowerCase();
if (!/^[a-z0-9._-]{3,40}$/.test(usuario)) {
  console.error('Uso: npm run admin:senha -- <usuario>   (3 a 40 letras minúsculas, números, ponto, hífen ou sublinhado)');
  process.exit(1);
}

function perguntar(rotulo: string): Promise<string> {
  return new Promise((resolve) => {
    process.stdout.write(rotulo);
    const stdin = process.stdin;
    if (!stdin.isTTY) {
      // sem terminal (entrada redirecionada): lê uma linha
      let dados = '';
      stdin.setEncoding('utf8');
      stdin.on('data', (c) => (dados += c));
      stdin.on('end', () => resolve(dados.split(/\r?\n/)[0] ?? ''));
      return;
    }
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let senha = '';
    const onData = (ch: string): void => {
      for (const c of ch) {
        if (c === '\r' || c === '\n' || c === '\u0004') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', onData);
          process.stdout.write('\n');
          resolve(senha);
          return;
        }
        if (c === '\u0003') process.exit(130);
        if (c === '\u007f' || c === '\b') senha = senha.slice(0, -1);
        else senha += c;
      }
    };
    stdin.on('data', onData);
  });
}

const senha = await perguntar('Senha do administrador (mínimo 12 caracteres): ');
if (senha.length < 12) {
  console.error('Senha curta demais: use pelo menos 12 caracteres.');
  process.exit(1);
}
if (process.stdin.isTTY) {
  const de_novo = await perguntar('Repita a senha: ');
  if (de_novo !== senha) {
    console.error('As senhas não são iguais.');
    process.exit(1);
  }
}
console.log('\nColoque no .env.prod (junte vários administradores com vírgula):\n');
// Aspas simples: o hash tem "$", e o start.sh do servidor lê o .env.prod como script de shell (sem aspas o "$" seria expandido).
console.log(`ADMIN_CREDENCIAIS='${usuario}:${await hashSenha(senha)}'`);
