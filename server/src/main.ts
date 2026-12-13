import { existsSync } from 'node:fs';
import { buildApp } from './app';
import { ConfigError, isLoopbackHost, loadConfig } from './config/env';

// Em desenvolvimento lê o .env da pasta atual. Em produção as variáveis vêm do ambiente (Railway, Docker, systemd...):
// um .env esquecido na pasta do servidor não pode preencher o que faltou (ex.: NODE_ENV) e mudar o modo de execução.
if (process.env['NODE_ENV'] !== 'production' && existsSync('.env')) process.loadEnvFile('.env');

async function main(): Promise<void> {
  const config = loadConfig();
  const { app } = await buildApp({ config });

  if (config.sessionKeyEphemeral) {
    app.log.warn('SESSION_ENCRYPTION_KEY não definida: usando uma chave temporária. As sessões terminam quando o servidor reinicia.');
  }
  if (config.ambiente.tipo === 'simulado') {
    app.log.warn(`RCC_ENDPOINT não é o RCC oficial: ambiente SIMULADO (${new URL(config.rcc.endpoint).host}). Os dados são fictícios.`);
  }
  if (config.rcc.allowExcluiCtr) {
    app.log.warn('RCC_FEATURE_EXCLUI_CTR=true: a exclusão de CTR (ExcluiCTR, sem documentação do RCC) está LIGADA.');
  }
  if (!config.isProduction && !isLoopbackHost(config.host)) {
    app.log.warn(`HOST=${config.host}: o servidor de DESENVOLVIMENTO está aberto para a rede (ALLOW_NON_LOOPBACK_HOST=true). Use só em rede de confiança.`);
  }
  if (config.isProduction && config.trustProxy === false) {
    app.log.warn(
      'TRUST_PROXY não configurado: o endereço de cada visitante será o da conexão. Se há um proxy reverso na frente (Railway, Nginx, Cloudflare), ' +
        'todos parecerão o mesmo visitante e o limite de tentativas de login passa a valer para todos juntos. Informe quantos proxies existem (ex.: TRUST_PROXY=1).',
    );
  }

  const stop = async (signal: string): Promise<void> => {
    app.log.info({ signal }, 'encerrando');
    await app.close();
    process.exit(0);
  };
  process.once('SIGINT', () => void stop('SIGINT'));
  process.once('SIGTERM', () => void stop('SIGTERM'));

  await app.listen({ host: config.host, port: config.port });
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) {
    console.error(error.message);
  } else {
    console.error('Falha ao iniciar o SITRAC:', error instanceof Error ? error.message : error);
  }
  process.exit(1);
});
