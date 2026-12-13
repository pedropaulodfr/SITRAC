/** Trava de segurança: os testes E2E só rodam contra o RCC simulado. Se o ambiente não for "simulado", nada é executado. */
export default async function globalSetup(): Promise<void> {
  const base = process.env['E2E_BASE_URL'] ?? 'http://localhost:3100';
  const resposta = await fetch(`${base}/api/saude`);
  const corpo = (await resposta.json()) as { ambiente?: { tipo?: string } };
  if (corpo.ambiente?.tipo !== 'simulado') {
    throw new Error(
      `Os testes E2E recusam rodar: ${base} não está apontando para o RCC simulado (ambiente: ${corpo.ambiente?.tipo ?? 'desconhecido'}). ` +
        'Eles criam e alteram CTRs; nunca podem tocar no serviço oficial.',
    );
  }
}
