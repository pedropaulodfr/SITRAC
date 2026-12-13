/**
 * Teste de fumaça REAL contra o serviço oficial do RCC, usando o mesmo cliente do servidor.
 *
 *   npm run rcc:smoke                          somente leitura
 *   npm run rcc:smoke -- --escritas-seguras    + chamadas de escrita contra uma CTR que NÃO existe
 *
 * Credenciais: RCC_TEST_CITY_CODE, RCC_TEST_USERNAME e RCC_TEST_PASSWORD, do ambiente ou do arquivo .env.
 *
 * O que NUNCA acontece aqui: emitir CTR, enviar/retirar caçamba de CTR real ou excluir qualquer coisa.
 * `--escritas-seguras` chama EnviaCacambaObra, RetirarCacambaObra e EnviaBasculante com o número "ZZ-00000000",
 * que não existe: o RCC responde "CTR não localizada" e nada é gravado. Serve para validar o formato dos
 * envelopes de escrita sem alterar dados oficiais.
 *
 * A saída traz só contagens, tempos, códigos e textos de situação: nenhum dado pessoal, usuário ou senha.
 */
import { existsSync } from 'node:fs';
import { lookup } from 'node:dns/promises';
import { CTR_STATUS, CTR_STATUS_CODES } from '../shared/status';
import { Semaphore } from '../server/src/lib/semaphore';
import { RccClient, type RccAuth } from '../server/src/rcc/client';
import { isRccError } from '../server/src/rcc/errors';
import { avaliarLinkFicha } from '../server/src/rcc/ficha-link';
import { SoapTransport } from '../server/src/rcc/soap/transport';

if (existsSync('.env')) process.loadEnvFile('.env');

const withSafeWrites = process.argv.includes('--escritas-seguras');
const NONEXISTENT_CTR = 'ZZ-00000000';

const env = (name: string): string => (process.env[name] ?? '').trim();
const auth: RccAuth = { cityCode: env('RCC_TEST_CITY_CODE'), username: env('RCC_TEST_USERNAME'), password: env('RCC_TEST_PASSWORD') };

const client = new RccClient({
  transport: new SoapTransport({
    endpoint: env('RCC_ENDPOINT') || 'https://ws.coletas.online/WSColetas.asmx',
    readTimeoutMs: Number(env('RCC_TIMEOUT_READ_MS')) || 40_000,
    writeTimeoutMs: Number(env('RCC_TIMEOUT_WRITE_MS')) || 60_000,
    maxResponseBytes: 25 * 1024 * 1024,
    userAgent: 'SITRAC-smoke/0.1',
  }),
  semaphore: new Semaphore({ max: 3 }),
});

let failures = 0;
const lines: string[] = [];
const say = (text: string): void => {
  lines.push(text);
  console.log(text);
};

async function step(name: string, run: () => Promise<string>): Promise<void> {
  const started = performance.now();
  try {
    const detail = await run();
    say(`OK     ${name} (${Math.round(performance.now() - started)} ms)${detail ? ` — ${detail}` : ''}`);
  } catch (error) {
    failures += 1;
    const what = isRccError(error)
      ? `${error.kind}${error.code ? ` código ${error.code}` : ''}${error.officialMessage ? ` "${error.officialMessage}"` : ''}${error.uncertain ? ' (incerto)' : ''}${error.detail ? ` [${error.detail}]` : ''}`
      : (error as Error).message;
    say(`FALHA  ${name} (${Math.round(performance.now() - started)} ms) — ${what}`);
  }
}

/**
 * Passo que PRECISA ser recusado pelo RCC (usado nas escritas seguras, sempre sobre uma CTR inexistente).
 * `allowKnownFault`: o RCC tem um defeito conhecido em EnviaBasculante: com CTR inexistente ele não devolve o
 * código 04, e sim um SOAP Fault (docs/rcc/integracao.md). É por isso que o SITRAC confere a CTR antes de enviar.
 */
async function expectBusinessRefusal(name: string, run: () => Promise<unknown>, options: { allowKnownFault?: boolean } = {}): Promise<void> {
  const started = performance.now();
  try {
    await run();
    failures += 1;
    say(`FALHA  ${name} — o RCC ACEITOU uma operação sobre CTR inexistente (inesperado)`);
  } catch (error) {
    if (isRccError(error) && error.kind === 'negocio') {
      say(`OK     ${name} (${Math.round(performance.now() - started)} ms) — recusada como esperado: código ${error.code} "${error.officialMessage}"`);
    } else if (options.allowKnownFault && isRccError(error) && error.kind === 'indisponivel' && error.detail?.startsWith('SOAP Fault')) {
      say(`OK     ${name} (${Math.round(performance.now() - started)} ms) — nada foi gravado; o RCC respondeu com SOAP Fault (defeito conhecido para CTR inexistente)`);
    } else {
      failures += 1;
      say(`FALHA  ${name} — resposta inesperada: ${isRccError(error) ? `${error.kind} ${error.code ?? ''} ${error.detail ?? ''}` : (error as Error).message}`);
    }
  }
}

const countBy = <T>(items: T[], key: (item: T) => string): string =>
  [...items.reduce((m, i) => m.set(key(i), (m.get(key(i)) ?? 0) + 1), new Map<string, number>())]
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k} ×${n}`)
    .join('; ');

async function main(): Promise<void> {
  say(`SITRAC — teste de fumaça do RCC (${withSafeWrites ? 'leitura + escritas seguras' : 'somente leitura'})`);

  const missing = ['RCC_TEST_CITY_CODE', 'RCC_TEST_USERNAME', 'RCC_TEST_PASSWORD'].filter((n) => !env(n));
  if (missing.length > 0) {
    say(`FALHA  credenciais de teste ausentes: ${missing.join(', ')}. Preencha o .env (veja .env.example).`);
    process.exitCode = 2;
    return;
  }

  await step('ListaPrefeituras (sem login)', async () => {
    const lista = await client.listaPrefeituras();
    const mine = lista.find((p) => p.codigo === auth.cityCode);
    return `${lista.length} prefeituras; a de teste ${mine ? `existe na lista ("${mine.nome}")` : 'NÃO está na lista'}`;
  });

  await step('Login (ListaClassificacao)', async () => `${(await client.verificarLogin(auth)).length} classificação(ões)`);

  await step('Listas de referência', async () => {
    const [classes, veiculos, destinos] = await Promise.all([client.listaClassesResiduos(auth), client.listaTipoVeiculos(auth), client.listaDestinacao(auth)]);
    return `${classes.length} classes de resíduo, ${veiculos.length} tipos de veículo, ${destinos.length} destinos`;
  });

  const porSituacao = new Map<string, Awaited<ReturnType<RccClient['consultaCtrs']>>>();
  await step('ConsultaCTRs das 7 situações (em paralelo, máx. 3 simultâneas)', async () => {
    const results = await Promise.allSettled(CTR_STATUS_CODES.map((s) => client.consultaCtrs(auth, { situacao: s })));
    const partes: string[] = [];
    results.forEach((r, i) => {
      const code = CTR_STATUS_CODES[i]!;
      if (r.status === 'fulfilled') {
        porSituacao.set(code, r.value);
        partes.push(`${code} ${CTR_STATUS[code].short}: ${r.value.length}`);
      } else throw r.reason;
    });
    return partes.join(' | ');
  });
  for (const code of CTR_STATUS_CODES) {
    const lista = porSituacao.get(code) ?? [];
    if (lista.length > 0) say(`         situação ${code}: textos do RCC → ${countBy(lista, (c) => c.statusRcc ?? '(vazio)')}`);
  }

  const amostra = [...porSituacao.values()].flat().find((c) => c.numero);
  if (amostra) {
    await step('ConsultaCTRs por número', async () => {
      const achadas = await client.consultaCtrs(auth, { numero: amostra.numero });
      if (achadas.length !== 1 || achadas[0]?.numero !== amostra.numero) throw new Error(`esperava 1 CTR, veio ${achadas.length}`);
      return `1 CTR encontrada; grupo deduzido: ${achadas[0]?.status ?? 'indeterminado (texto ambíguo)'}`;
    });

    await step('ConsultarCTR (ficha de impressão)', async () => {
      const { link } = await client.consultarCtr(auth, amostra.numero);
      const ficha = avaliarLinkFicha(link);
      if (!link) return 'sem link';
      const url = new URL(link);
      let dns = 'resolve';
      try {
        await lookup(url.hostname);
      } catch {
        dns = 'NÃO RESOLVE na internet pública';
      }
      return `${url.protocol}//${url.hostname}${url.pathname} — link ${ficha.confiavel ? 'aceito' : 'RECUSADO'}; domínio ${dns}`;
    });
  } else {
    say('AVISO  nenhuma CTR na conta de teste: consulta por número e ficha não foram exercitadas');
  }

  await step('ListaMTRs (CTRs em obra e fiscalizações)', async () => {
    const mtrs = await client.listaMtrs(auth);
    const entregas = mtrs.map((m) => m.entregueEm).filter((d): d is string => d !== null).sort();
    return `${mtrs.length} itens (${countBy(mtrs, (m) => m.tipo)}); entrega mais antiga: ${entregas[0]?.slice(0, 10) ?? 'n/d'}`;
  });

  if (withSafeWrites) {
    const destinos = await client.listaDestinacao(auth);
    const destino = Number(destinos[0]?.codigo);
    await expectBusinessRefusal('EnviaCacambaObra em CTR inexistente', () =>
      client.enviaCacambaObra(auth, { numeroCtr: NONEXISTENT_CTR, dataEnvio: '01/12/2026', placa: 'TST-0000', identificacaoCacamba: '999999999' }),
    );
    await expectBusinessRefusal('EnviaCacambaObra_Local em CTR inexistente', () =>
      client.enviaCacambaObra(auth, { numeroCtr: NONEXISTENT_CTR, dataEnvio: '01/12/2026', placa: 'TST-0000', identificacaoCacamba: '999999999', localEstacionamento: 'Via Pública' }),
    );
    await expectBusinessRefusal('RetirarCacambaObra em CTR inexistente', () =>
      client.retirarCacambaObra(auth, { numeroCtr: NONEXISTENT_CTR, dataRetirada: '02/12/2026', placa: 'TST-0000', destino, confirmado: true }),
    );
    await expectBusinessRefusal(
      'EnviaBasculante em CTR inexistente',
      () => client.enviaBasculante(auth, { numeroCtr: NONEXISTENT_CTR, dataEnvio: '02/12/2026', placa: 'TST-0000', destino }),
      { allowKnownFault: true },
    );
  }

  say(failures === 0 ? 'RESULTADO: tudo certo.' : `RESULTADO: ${failures} passo(s) com falha.`);
  if (failures > 0) process.exitCode = 1;
}

await main();
