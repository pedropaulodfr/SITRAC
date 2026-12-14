/**
 * MOCK do RCC — NÃO É O SERVIÇO OFICIAL.
 *
 * Um RCC de mentira, em memória, para desenvolver e testar o SITRAC sem tocar nos dados oficiais (os testes
 * automatizados NUNCA devem alterar dados reais: ver docs/testes.md). Ele fala o mesmo SOAP do RCC e devolve as
 * MESMAS estruturas observadas no serviço real (fixtures em tools/mock-rcc/fixtures/real), com dados sintéticos.
 *
 * O que é fiel (observado no serviço real em 2026-12-12): envelopes, nomes de tags, listas, formato dos itens de
 * ConsultaCTRs/ListaMTRs, `stStatus` vazio = "00", número ignora a situação, ConsultarCTR com erro no `<link>`,
 * regras de placa/caçamba/local de EnviaCacambaObra*, SOAP Fault de EnviaBasculante com CTR inexistente.
 *
 * O que é SUPOSIÇÃO (o serviço real nunca foi chamado para isso): o retorno de sucesso das emissões e das
 * operações de caçamba, e a mudança de situação depois delas. A interface de teste mostra um aviso permanente.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { XMLParser } from 'fast-xml-parser';
import type { CtrStatusCode } from '../../shared/status';
import { isValidBrDate, isValidCpfOrCnpj, isValidPlate } from '../../shared/validators';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'real');
const NS = 'http://tempuri.org/';

/* =============================================================== utilidades */

const esc = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const tag = (name: string, value: string): string => `<${name}>${esc(value)}</${name}>`;

const envelope = (inner: string): string =>
  `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema"><soap:Body>${inner}</soap:Body></soap:Envelope>`;

const resposta = (method: string, resultado: string): string =>
  envelope(`<${method}Response xmlns="${NS}"><${method}Result><resultado xmlns="">${resultado}</resultado></${method}Result></${method}Response>`);

const sucesso = (method: string, corpo = ''): string => resposta(method, `<codigo>00</codigo><mensagem>Processamento ocorreu com sucesso</mensagem>${corpo}`);
const codigo = (method: string, code: string, mensagem: string): string => resposta(method, `${tag('codigo', code)}${tag('mensagem', mensagem)}`);

const fault = (text: string): string =>
  envelope(`<soap:Fault><faultcode>soap:Server</faultcode><faultstring>${esc(text)}</faultstring><detail /></soap:Fault>`);

function lerFixture(nome: string): string {
  return readFileSync(path.join(FIXTURES, nome), 'utf8');
}

function itensDe(xml: string): string[] {
  return xml.match(/<Item>[\s\S]*?<\/Item>/g) ?? [];
}

function campo(xml: string, nome: string): string {
  const m = new RegExp(`<${nome}>([^<]*)</${nome}>`).exec(xml);
  return m?.[1]?.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&') ?? '';
}

/* =================================================================== dados */

export interface MockCtr {
  fields: Array<[string, string]>;
  residuos: Array<{ id: string; qtde: string }>;
  grupo: CtrStatusCode;
  entregueEm?: Date;
  identificacaoCacamba?: string;
}

export interface MockAccount {
  cityCode: string;
  username: string;
  password: string;
  /** Prefixo dos números de CTR desta conta. */
  prefix: string;
}

interface MockCity {
  code: string;
  name: string;
  /** Sempre responde 99 ("Erro na conexao ou sistema indisponivel"), como a cidade 99 real com o banco fora. */
  down?: boolean;
}

export const MOCK_CITIES: MockCity[] = [
  { code: '01', name: 'Prefeitura Modelo (simulada)' },
  { code: '02', name: 'Prefeitura Exemplo do Sul (simulada)' },
  { code: '97', name: 'Prefeitura Fora do Ar (simulada)', down: true },
];

export const DEFAULT_ACCOUNTS: MockAccount[] = [
  { cityCode: '01', username: 'transportadora', password: 'demo1234', prefix: 'TS' },
  { cityCode: '02', username: 'outra-empresa', password: 'demo1234', prefix: 'OT' },
];

export type InjectMode = 'indisponivel' | 'fault' | 'lento' | 'lixo';
export interface Injection {
  /** Método SOAP afetado; sem ele, todos. */
  method?: string;
  mode: InjectMode;
  /** Quantas respostas afetar (padrão: 1). */
  times?: number;
  /** Para `lento`: atraso em ms. */
  ms?: number;
}

export interface MockResponse {
  status: number;
  contentType: string;
  body: string;
}

const STATUS_TEXT: Record<CtrStatusCode, string> = {
  '00': 'Pendente',
  '01': 'Em Obra',
  '02': 'Em trânsito ao Destino Final',
  '03': 'Recebida Sem Divergência',
  '04': 'Recebida Com Divergência',
  '05': 'Recebida Com Inservível',
  '06': 'Recusada no Destino Final',
};

const PLACA_MSG = 'Placa de veículo inválida, utilize o formado (AAA-9X99). Sendo X letra ou número. Obs: Utilize hífen mesmo sendo placas MercoSul.';

function seedConta(conta: MockAccount): MockCtr[] {
  const itens: MockCtr[] = [];
  const grupos: Array<[CtrStatusCode, string]> = [
    ['00', 'ConsultaCTRs-situacao-00.xml'],
    ['01', 'ConsultaCTRs-situacao-01.xml'],
    ['02', 'ConsultaCTRs-situacao-02.xml'],
    ['03', 'ConsultaCTRs-situacao-03.xml'],
    ['04', 'ConsultaCTRs-situacao-04.xml'],
    ['06', 'ConsultaCTRs-situacao-06.xml'],
  ];
  let seq = 0;
  for (const [grupo, arquivo] of grupos) {
    for (const bruto of itensDe(lerFixture(arquivo))) {
      seq += 1;
      const residuos = [...bruto.matchAll(/<Residuo><Id>([^<]*)<\/Id><Qtde>([^<]*)<\/Qtde><\/Residuo>/g)].map((m) => ({ id: m[1] ?? '', qtde: m[2] ?? '' }));
      const semResiduo = bruto.replace(/<Residuo>[\s\S]*?<\/Residuo>/g, '');
      const fields = [...semResiduo.matchAll(/<([A-Za-z_]+)>([^<]*)<\/\1>/g)].map((m): [string, string] => [m[1] ?? '', campo(`<x>${m[0]}`, m[1] ?? '')]);
      const numero = `${conta.prefix}-${String(1000 + seq).padStart(8, '0')}`;
      for (const f of fields) {
        if (f[0] === 'Numero_CTR') f[1] = numero;
        if (f[0] === 'ID_CTR') f[1] = String(90_000_000 + seq + (conta.prefix === 'TS' ? 0 : 500));
      }
      const placa = fields.find((f) => f[0] === 'PlacaVeiculo');
      const ctr: MockCtr = { fields, residuos, grupo };
      if (grupo === '01') {
        ctr.identificacaoCacamba = String(10_000 + seq);
        ctr.entregueEm = new Date(Date.UTC(2026, 10, 1 + seq * 3, 14, 0, 0));
      }
      if (placa && grupo === '00') placa[1] = '';
      itens.push(ctr);
    }
  }
  // A segunda empresa vê só uma parte: prova o isolamento entre transportadores.
  return conta.prefix === 'TS' ? itens : itens.filter((_, i) => i % 7 === 0);
}

/* ================================================================== o mock */

export interface MockOptions {
  accounts?: MockAccount[];
  /** Endereço público do próprio mock, usado no link da ficha de impressão. */
  baseUrl?: string;
}

type Params = Record<string, unknown>;

export class MockRcc {
  private readonly accounts: MockAccount[];
  private readonly baseUrl: string;
  private readonly parser = new XMLParser({ removeNSPrefix: true, ignoreAttributes: true, parseTagValue: false, trimValues: true });
  private store = new Map<string, MockCtr[]>();
  private injections: Injection[] = [];
  private nextId = 91_000_000;
  /** Registro das chamadas recebidas (método e se a resposta foi sucesso), para os testes conferirem. Sem parâmetros. */
  readonly calls: Array<{ method: string; codigo: string | null }> = [];

  private readonly classes = itensDe(lerFixture('ListaClassesResiduos.xml'));
  private readonly tipos = itensDe(lerFixture('ListaTipoVeiculos.xml'));
  private readonly classif = itensDe(lerFixture('ListaClassificacao.xml'));
  private readonly destinos = itensDe(lerFixture('ListaDestinacao.xml'));

  constructor(options: MockOptions = {}) {
    // cópia: um teste que mude a senha de uma conta não pode vazar para os outros
    this.accounts = (options.accounts ?? DEFAULT_ACCOUNTS).map((a) => ({ ...a }));
    this.baseUrl = (options.baseUrl ?? 'http://localhost:4010').replace(/\/$/, '');
    this.reset();
  }

  reset(): void {
    this.store = new Map(this.accounts.map((a) => [`${a.cityCode}:${a.username}`, seedConta(a)]));
    this.injections = [];
    this.nextId = 91_000_000;
    this.calls.length = 0;
  }

  inject(spec: Injection): void {
    this.injections.push({ times: 1, ...spec });
  }

  /** Só para teste: o destino "baixa" a CTR (muda a situação), como acontece no RCC real fora do SITRAC. */
  moverCtr(conta: string, numero: string, grupo: CtrStatusCode): boolean {
    const ctr = this.store.get(conta)?.find((c) => this.get(c, 'Numero_CTR').toLowerCase() === numero.toLowerCase());
    if (!ctr) return false;
    ctr.grupo = grupo;
    return true;
  }

  /** Estado para depuração/teste: quantas CTRs por situação em cada conta. */
  snapshot(): Record<string, Record<string, number>> {
    const out: Record<string, Record<string, number>> = {};
    for (const [key, itens] of this.store) {
      const conta: Record<string, number> = {};
      for (const i of itens) conta[i.grupo] = (conta[i.grupo] ?? 0) + 1;
      out[key] = conta;
    }
    return out;
  }

  /** Equivalente ao endpoint SOAP. `soapAction` é o cabeçalho SOAPAction (com aspas, como o RCC recebe). */
  async handle(soapAction: string | null, body: string): Promise<MockResponse> {
    let method = '';
    let params: Params = {};
    try {
      const doc = this.parser.parse(body) as { Envelope?: { Body?: Record<string, unknown> } };
      const corpo = doc.Envelope?.Body ?? {};
      method = Object.keys(corpo)[0] ?? '';
      params = (corpo[method] as Params | undefined) ?? {};
    } catch {
      return { status: 400, contentType: 'text/plain', body: 'XML inválido' };
    }
    const acao = soapAction?.replace(/"/g, '').replace(NS, '') ?? '';
    if (acao && method && acao !== method) return { status: 500, contentType: 'text/xml; charset=utf-8', body: fault('Server did not recognize the value of HTTP Header SOAPAction.') };

    const injetado = this.consumirInjecao(method);
    if (injetado) {
      if (injetado.mode === 'lento') await new Promise((r) => setTimeout(r, injetado.ms ?? 1000));
      else if (injetado.mode === 'indisponivel') return this.xml(method, codigo(method, '99', 'Erro na conexao ou sistema indisponivel'), '99');
      else if (injetado.mode === 'fault') return this.semXml(method, { status: 500, contentType: 'text/xml; charset=utf-8', body: fault('System.Web.Services.Protocols.SoapException: Server was unable to process request. ---> System.Data.SqlClient.SqlException: (mock)') });
      else return this.semXml(method, { status: 200, contentType: 'text/html', body: '<html><body>Gateway Error (mock)</body></html>' });
    }

    const xml = this.executar(method, params);
    if (xml.startsWith('FAULT:')) {
      this.calls.push({ method, codigo: null });
      return { status: 500, contentType: 'text/xml; charset=utf-8', body: fault(xml.slice(6)) };
    }
    return this.xml(method, xml, campo(xml, 'codigo') || null);
  }

  /* ----------------------------------------------------------------- núcleo */

  private semXml(method: string, response: MockResponse): MockResponse {
    this.calls.push({ method, codigo: null });
    return response;
  }

  private xml(method: string, body: string, code: string | null): MockResponse {
    this.calls.push({ method, codigo: code });
    return { status: 200, contentType: 'text/xml; charset=utf-8', body };
  }

  private consumirInjecao(method: string): Injection | undefined {
    const i = this.injections.findIndex((x) => !x.method || x.method === method);
    if (i < 0) return undefined;
    const spec = this.injections[i] as Injection;
    spec.times = (spec.times ?? 1) - 1;
    if (spec.times <= 0) this.injections.splice(i, 1);
    return spec;
  }

  private executar(method: string, p: Params): string {
    if (method === 'ListaPrefeituras') {
      return sucesso(method, MOCK_CITIES.map((c) => `<Item>${tag('id', c.code)}${tag('desc', c.name)}</Item>`).join(''));
    }
    const LISTAS: Record<string, string[]> = {
      ListaClassificacao: this.classif,
      ListaTipoVeiculos: this.tipos,
      ListaClassesResiduos: this.classes,
      ListaDestinacao: this.destinos,
    };
    const METODOS = new Set([...Object.keys(LISTAS), 'ListaMTRs', 'ConsultaCTRs', 'ConsultarCTR', 'SolicitaCTR', 'SolicitaCTR_MultiplosResiduos', 'SolicitaCTR_PGRCC', 'SolicitaCTR_Local', 'SolicitaCTR_LocalMultiplosResiduos', 'EnviaCacambaObra', 'EnviaCacambaObra_Local', 'RetirarCacambaObra', 'EnviaBasculante', 'ExcluiCTR']);
    if (!METODOS.has(method)) return 'FAULT:System.Web.Services.Protocols.SoapException: Server did not recognize the value of HTTP Header SOAPAction.';

    // ---- autenticação (códigos 01, 02, 03 e 99 das tabelas do RCC)
    const cityCode = String(p['iCodCidade'] ?? '').padStart(2, '0');
    const user = String(p['stLoginUser'] ?? '');
    const senha = String(p['stSenhaUser'] ?? '');
    const cidade = MOCK_CITIES.find((c) => c.code === cityCode);
    if (!cidade) return codigo(method, '01', 'Cidade Não Localizada');
    if (cidade.down) return codigo(method, '99', 'Erro na conexao ou sistema indisponivel');
    const conta = this.accounts.find((a) => a.cityCode === cityCode && a.username === user);
    if (!conta) return codigo(method, '02', 'Usuário não localizado');
    if (conta.password !== senha) return codigo(method, '03', 'Senha informada é inválida');
    const ctrs = this.store.get(`${conta.cityCode}:${conta.username}`) ?? [];

    if (method in LISTAS) return sucesso(method, (LISTAS[method] ?? []).join(''));
    if (method === 'ConsultaCTRs') return this.consultaCtrs(method, ctrs, String(p['stStatus'] ?? ''), String(p['stNumeroCTR'] ?? ''));
    if (method === 'ConsultarCTR') return this.consultarCtr(method, ctrs, String(p['stNumeroCTR'] ?? ''));
    if (method === 'ListaMTRs') return this.listaMtrs(method, ctrs);
    if (method.startsWith('SolicitaCTR')) return this.solicita(method, conta, ctrs, p);
    if (method === 'EnviaCacambaObra' || method === 'EnviaCacambaObra_Local') return this.enviaCacamba(method, ctrs, p);
    if (method === 'RetirarCacambaObra') return this.retirar(method, ctrs, p);
    if (method === 'EnviaBasculante') return this.basculante(method, ctrs, p);
    // ExcluiCTR: o RCC real não documenta; o mock recusa de propósito, para ninguém confiar nele.
    return codigo(method, '99', 'ExcluiCTR não é simulado pelo mock');
  }

  private itemCtr(ctr: MockCtr): string {
    const campos = ctr.fields.map(([n, v]) => tag(n, v));
    const residuos = ctr.residuos.map((r) => `<Residuo>${tag('Id', r.id)}${tag('Qtde', r.qtde)}</Residuo>`).join('');
    // `Residuo` fica depois de Classificacao_Descricao, como no serviço real
    const pos = ctr.fields.findIndex(([n]) => n === 'Classificacao_Descricao');
    campos.splice(pos + 1, 0, residuos);
    return `<Item>${campos.join('')}</Item>`;
  }

  private achar(ctrs: MockCtr[], numero: string): MockCtr | undefined {
    return ctrs.find((c) => c.fields.find(([n]) => n === 'Numero_CTR')?.[1]?.toLowerCase() === numero.trim().toLowerCase());
  }

  private get(ctr: MockCtr, nome: string): string {
    return ctr.fields.find(([n]) => n === nome)?.[1] ?? '';
  }

  private set(ctr: MockCtr, nome: string, valor: string): void {
    const f = ctr.fields.find(([n]) => n === nome);
    if (f) f[1] = valor;
    else ctr.fields.push([nome, valor]);
  }

  private consultaCtrs(method: string, ctrs: MockCtr[], status: string, numero: string): string {
    // Observado no serviço real: com número, a situação é ignorada; `stStatus` vazio equivale a "00"; status inválido = lista vazia.
    const achadas = numero.trim() ? ctrs.filter((c) => this.get(c, 'Numero_CTR').toLowerCase() === numero.trim().toLowerCase()) : ctrs.filter((c) => c.grupo === (status === '' ? '00' : status));
    return sucesso(method, achadas.map((c) => this.itemCtr(c)).join(''));
  }

  private consultarCtr(method: string, ctrs: MockCtr[], numero: string): string {
    const ctr = this.achar(ctrs, numero);
    // Observado: erro de ConsultarCTR vem em <link>, não em <mensagem>.
    if (!ctr) return resposta(method, `${tag('codigo', '04')}${tag('link', 'Número da CTR inválido')}`);
    const token = Buffer.from(`MOCK:${this.get(ctr, 'Numero_CTR')}`).toString('base64url');
    return resposta(method, `${tag('codigo', '00')}${tag('link', `${this.baseUrl}/ficha?id=${token}`)}`);
  }

  private listaMtrs(method: string, ctrs: MockCtr[]): string {
    const emObra = ctrs.filter((c) => c.grupo === '01');
    const itens = emObra.map((c, i) => {
      const entrega = c.entregueEm ?? new Date(Date.UTC(2026, 10, 20 + i, 13, 0, 0));
      const dh = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()} ${String(d.getUTCHours()).padStart(2, '0')}:00:00`;
      return `<Item>${[
        tag('Processo', 'CTR'),
        tag('Registro', dh(new Date(entrega.getTime() - 86_400_000))),
        tag('NumeroMTR', this.get(c, 'Numero_CTR')),
        tag('IdentificacaoCacamba', c.identificacaoCacamba ?? ''),
        tag('DataEntrega', dh(entrega)),
        tag('Endereco', this.get(c, 'CTR_Rua')),
        tag('Numero', this.get(c, 'CTR_Num')),
        tag('Complemento', this.get(c, 'CTR_Compl')),
        tag('Bairro', this.get(c, 'CTR_Bairro')),
        tag('Cidade', this.get(c, 'CTR_Cidade')),
        tag('UF', 'SP'),
        tag('cep', this.get(c, 'CTR_CEP')),
        tag('Latitude', '-23.510000'),
        tag('Longitude', '-46.610000'),
        tag('Gerador', this.get(c, 'GG_CPF')),
        tag('NomeGerador', this.get(c, 'GG_Nome')),
        tag('Transportador', '11222346000150'),
        tag('NomeTransportador', 'TRANSPORTADORA EXEMPLO LTDA'),
        tag('Licenca', ''),
        tag('QtdeCacambas', '250'),
        tag('Classe', 'Classe A'),
        tag('Qtde', c.residuos[0]?.qtde ?? '0'),
      ].join('')}</Item>`;
    });
    // fiscalização: vem sem gerador, sem identificação da caçamba e sem classe (observado no serviço real)
    const fiscal = [1, 2].map((n) => `<Item>${[
      tag('Processo', 'CLANDESTINA'),
      tag('Registro', `0${n}/12/2026 08:00:00`),
      tag('NumeroMTR', `FS-0000000${n}`),
      tag('IdentificacaoCacamba', ''),
      tag('DataEntrega', `0${n}/12/2026 08:00:00`),
      tag('Endereco', `Avenida Exemplo ${n}`),
      tag('Numero', String(300 + n)),
      tag('Complemento', ''),
      tag('Bairro', 'Bairro Exemplo'),
      tag('Cidade', 'Cidade Exemplo'),
      tag('UF', 'SP'),
      tag('cep', '01010-000'),
      tag('Latitude', '-23.550000'),
      tag('Longitude', '-46.630000'),
      tag('Gerador', ''),
      tag('NomeGerador', ''),
      tag('Transportador', '11222346000150'),
      tag('NomeTransportador', 'TRANSPORTADORA EXEMPLO LTDA'),
      tag('Licenca', ''),
      tag('QtdeCacambas', '250'),
      tag('Classe', ''),
      tag('Qtde', ''),
    ].join('')}</Item>`);
    return sucesso(method, [...itens, ...fiscal].join(''));
  }

  /* --------------------------------------------------------------- escritas */

  private lista(itens: string[], id: string): string | undefined {
    return itens.find((i) => campo(i, 'id') === id);
  }

  private array(valor: unknown, filho: string): string[] {
    if (valor && typeof valor === 'object') {
      const inner = (valor as Record<string, unknown>)[filho];
      if (Array.isArray(inner)) return inner.map(String);
      if (inner !== undefined) return [String(inner)];
    }
    return valor === undefined || valor === '' ? [] : [String(valor)];
  }

  private solicita(method: string, conta: MockAccount, ctrs: MockCtr[], p: Params): string {
    const s = (nome: string) => String(p[nome] ?? '').trim();
    const classes = method.includes('Multiplos') || method === 'SolicitaCTR_PGRCC' ? this.array(p['iClasse'], 'int') : [s('iClasse')];
    const volumes = method.includes('Multiplos') || method === 'SolicitaCTR_PGRCC' ? this.array(p['ivolume'], 'float') : [s('ivolume')];

    const veiculo = this.lista(this.tipos, s('iTipoVeiculo'));
    if (!veiculo) return codigo(method, '08', 'Tipo de Veículo Inválido');
    if (!['0', '1'].includes(s('iGGTipo'))) return codigo(method, '09', 'Tipo GG Inválido');
    const classif = this.lista(this.classif, s('iClassificacao'));
    if (!classif) return codigo(method, '14', 'Classificação Inativa ou Inválida');
    if (classes.length === 0 || classes.length !== volumes.length) return codigo(method, '15', "Reveja os dados 'Classe' e 'Volume'");
    if (classes.some((c) => !this.lista(this.classes, c))) return codigo(method, '11', 'Classe Inativa ou Inválida');
    const numeros = volumes.map((v) => Number(v.replace(',', '.')));
    if (numeros.some((n) => !Number.isFinite(n) || n <= 0)) return codigo(method, '15', "Reveja os dados 'Classe' e 'Volume'");
    const capacidade = Number(/(\d+(?:,\d+)?)\s*m/i.exec(campo(veiculo, 'desc'))?.[1]?.replace(',', '.') ?? 'NaN');
    if (Number.isFinite(capacidade) && numeros.reduce((a, b) => a + b, 0) > capacidade) {
      return codigo(method, '12', 'Volume enviado está acima da capacidade da caçamba');
    }
    if (!isValidCpfOrCnpj(s('GG_CPF'))) return codigo(method, '13', 'CPF ou CNPJ do Gerador Inválido');
    if (!s('GG_Endereco_Rua') || !s('GG_Endereco_Num') || !s('GG_Endereco_Bairro') || !s('GG_Endereco_CEP')) {
      return codigo(method, '04', 'Endereço incompleto, deve-se informar Rua, Numero, Bairro e CEP do Gerador');
    }
    if (!s('CTR_Rua') || !s('CTR_Num') || !s('CTR_Bairro') || !s('CTR_CEP')) {
      return codigo(method, '05', 'Endereço incompleto, deve-se informar Rua, Numero, Bairro e CEP da Obra');
    }
    // Ganchos de teste (só do mock) para exercitar as mensagens de erro da interface:
    if (s('CTR_CEP').replace(/\D/g, '') === '99999999') return codigo(method, '06', 'CEP não corresponde a cidade informada CTR');
    if (s('GG_Endereco_CEP').replace(/\D/g, '') === '99999999') return codigo(method, '07', 'CEP não corresponde a cidade informada Gerador');
    if (s('CTR_Cidade').toLowerCase() === 'fora da cidade') return codigo(method, '16', 'Só é permitido emitir CTRs para a cidade da Prefeitura informada');

    this.nextId += 1;
    const numero = `${conta.prefix}-${String(this.nextId - 90_000_000).padStart(8, '0')}`;
    const fields: Array<[string, string]> = [
      ['ID_CTR', String(this.nextId)],
      ['Numero_CTR', numero],
      ['Status', STATUS_TEXT['00']],
      ['TipoVeiculo', s('iTipoVeiculo')],
      ['TipoVeiculo_Descricao', campo(veiculo, 'desc')],
      ['PlacaVeiculo', ''],
      ['Classificacao', s('iClassificacao')],
      ['Classificacao_Descricao', campo(classif, 'desc')],
      ['GGTipo', s('iGGTipo') === '1' ? 'Transportador' : 'Gerador'],
      ['GG_CPF', s('GG_CPF').replace(/\D/g, '')],
      ['GG_Nome', s('GG_Nome')],
      ['GG_Email', s('GG_Email')],
      ['GG_Endereco_CEP', s('GG_Endereco_CEP')],
      ['GG_Endereco_Rua', s('GG_Endereco_Rua')],
      ['GG_Endereco_Num', s('GG_Endereco_Num')],
      ['GG_Endereco_Compl', s('GG_Endereco_Compl')],
      ['GG_Endereco_Bairro', s('GG_Endereco_Bairro')],
      ['GG_Endereco_Cidade', s('GG_Endereco_Cidade')],
      ['CTR_CEP', s('CTR_CEP')],
      ['CTR_Rua', s('CTR_Rua')],
      ['CTR_Num', s('CTR_Num')],
      ['CTR_Compl', s('CTR_Compl')],
      ['CTR_Bairro', s('CTR_Bairro')],
      ['CTR_Cidade', s('CTR_Cidade')],
      ['ID_Hash', Buffer.from(`MOCK${this.nextId}`).toString('base64')],
    ];
    ctrs.push({ fields, residuos: classes.map((id, i) => ({ id, qtde: String(numeros[i]) })), grupo: '00' });
    return resposta(method, `<codigo>00</codigo><mensagem>Processamento ocorreu com sucesso</mensagem>${tag('numero_CTR', numero)}${tag('ID_CTR', String(this.nextId))}`);
  }

  private dataValida(valor: string): boolean {
    return isValidBrDate(valor);
  }

  private enviaCacamba(method: string, ctrs: MockCtr[], p: Params): string {
    const local = method.endsWith('_Local');
    const cacamba = String(p['stIDentificacaoCacamba'] ?? '').trim();
    // Ordem de validação OBSERVADA no serviço real: caçamba, local, placa, depois a busca da CTR.
    if (!cacamba) return codigo(method, '03', 'Por favor, informe o número da Caçamba.');
    if (!/^\d+$/.test(cacamba)) return codigo(method, '03', 'O número da Caçamba deve conter apenas dígitos numéricos.');
    if (local && cacamba.length > 5) return codigo(method, '03', 'Por favor, informe o número da Caçamba com o máximo de 5 dígitos.');
    const localTxt = String(p['stLocalEstacionamento'] ?? '');
    if (local && !['Via Pública', 'Canteiro de Obra'].includes(localTxt)) return codigo(method, '16', "Local de Estacionamento inválido. Utilize 'Via Pública' ou 'Canteiro de Obra'.");
    const placa = String(p['stPlacaVeiculo'] ?? '');
    if (!isValidPlate(placa)) return codigo(method, '07', PLACA_MSG);
    const ctr = this.achar(ctrs, String(p['stNumeroCTR'] ?? ''));
    if (!ctr) return codigo(method, local ? '04' : '02', 'CTR não localizada');
    if (!this.dataValida(String(p['stDataEnvio'] ?? ''))) return codigo(method, '06', 'Data de Envio inválida, utilize o formado (dd/mm/aaaa)');
    if (ctr.grupo === '01') return codigo(method, '09', 'CTR já consta como em obra');
    if (ctr.grupo !== '00') return codigo(method, ctr.grupo === '02' ? '11' : '10', ctr.grupo === '02' ? 'CTR já consta como retirada e destinada' : 'CTR já consta como entregue');
    if (ctrs.some((c) => c !== ctr && c.grupo === '01' && c.identificacaoCacamba === cacamba)) {
      return codigo(method, '12', 'O número de identificação da caçamba está vinculado em outra CTR, que ainda está em obra');
    }
    ctr.grupo = '01';
    this.set(ctr, 'Status', STATUS_TEXT['01']);
    this.set(ctr, 'PlacaVeiculo', placa.toUpperCase());
    ctr.identificacaoCacamba = cacamba;
    ctr.entregueEm = new Date();
    return sucesso(method);
  }

  private retirar(method: string, ctrs: MockCtr[], p: Params): string {
    const placa = String(p['stPlacaVeiculo'] ?? '');
    const ctr = this.achar(ctrs, String(p['stNumeroCTR'] ?? ''));
    // Observado: a busca da CTR vem ANTES da validação de data e destino.
    if (!ctr) return codigo(method, '04', 'CTR não localizada');
    if (!isValidPlate(placa)) return codigo(method, '07', PLACA_MSG);
    if (!this.dataValida(String(p['stDataRetirada'] ?? ''))) return codigo(method, '06', 'Data de Retirada inválida, utilize o formado (dd/mm/aaaa)');
    if (!this.lista(this.destinos, String(p['idDestino'] ?? ''))) return codigo(method, '12', 'Destino final não encontrado');
    if (ctr.grupo === '00') return codigo(method, '09', 'CTR consta como pendente de envio');
    if (ctr.grupo !== '01') return codigo(method, ctr.grupo === '02' ? '11' : '10', ctr.grupo === '02' ? 'CTR já consta como retirada e destinada' : 'CTR já consta como entregue no destino');
    ctr.grupo = '02';
    this.set(ctr, 'Status', STATUS_TEXT['02']);
    this.set(ctr, 'PlacaVeiculo', placa.toUpperCase());
    return sucesso(method);
  }

  private basculante(method: string, ctrs: MockCtr[], p: Params): string {
    const placa = String(p['stPlacaVeiculo'] ?? '');
    if (!isValidPlate(placa)) return codigo(method, '07', PLACA_MSG);
    const ctr = this.achar(ctrs, String(p['stNumeroCTR'] ?? ''));
    // Defeito observado no serviço real: CTR inexistente em EnviaBasculante vira SOAP Fault.
    if (!ctr) return 'FAULT:System.Web.Services.Protocols.SoapException: Server was unable to process request. ---> System.ArgumentException: Valor inválido para o parâmetro @idCTR';
    if (!this.dataValida(String(p['stDataEnvio'] ?? ''))) return codigo(method, '06', 'Data de Envio inválida, utilize o formado (dd/mm/aaaa)');
    if (!this.lista(this.destinos, String(p['idDestino'] ?? ''))) return codigo(method, '12', 'Destino final não encontrado');
    if (ctr.grupo !== '00') return codigo(method, ctr.grupo === '01' || ctr.grupo === '02' ? '09' : '10', ctr.grupo === '01' || ctr.grupo === '02' ? 'CTR já consta como enviada' : 'CTR já consta como entregue');
    ctr.grupo = '02';
    this.set(ctr, 'Status', STATUS_TEXT['02']);
    this.set(ctr, 'PlacaVeiculo', placa.toUpperCase());
    return sucesso(method);
  }
}
