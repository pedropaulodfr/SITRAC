/**
 * Gera o segundo fator (código do app autenticador) de um administrador: `npm run admin:totp -- <usuario>`.
 * Mostra o segredo uma única vez: cadastre no app autenticador (digitando a chave) e guarde o item de ADMIN_TOTP no .env.prod.
 */
import { gerarSegredoTotp, uriOtpauth } from '../server/src/auth/totp';

const usuario = (process.argv[2] ?? '').trim().toLowerCase();
if (!/^[a-z0-9._-]{3,40}$/.test(usuario)) {
  console.error('Uso: npm run admin:totp -- <usuario>   (o mesmo usuário de ADMIN_CREDENCIAIS)');
  process.exit(1);
}
const segredo = gerarSegredoTotp();
console.log('No app autenticador: adicionar conta > inserir chave de configuração (baseada em tempo).');
console.log(`  Chave: ${segredo}`);
console.log(`  (ou abra no app o endereço: ${uriOtpauth(usuario, segredo)})\n`);
console.log('Coloque no .env.prod (vários administradores: junte com vírgula, dentro das mesmas aspas):\n');
console.log(`ADMIN_TOTP='${usuario}:${segredo}'`);
