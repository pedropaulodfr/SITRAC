/**
 * Catálogo dos métodos SOAP do RCC usados pelo SITRAC: nomes, tipos e ORDEM dos parâmetros,
 * exatamente como no contrato oficial (docs/referencia/WSColetas.wsdl, `xs:sequence`).
 *
 * Um teste automatizado (server/test/rcc/methods.wsdl.test.ts) compara este catálogo com o WSDL:
 * se o serviço mudar ou se alguém errar um nome/ordem aqui, o teste falha.
 *
 * Fora de escopo (Destino Final): RecebeCtrGG, RecebeCtrATT, ListaCTRDestino.
 */
export type ParamType = 'int' | 'float' | 'string' | 'intArray' | 'floatArray';

export interface ParamSpec {
  readonly name: string;
  readonly type: ParamType;
}

/** `read` não altera dados no RCC; `write` altera (nunca repetir sozinho, ver transport.ts). */
export type MethodKind = 'read' | 'write';

export interface MethodSpec {
  readonly name: string;
  readonly kind: MethodKind;
  readonly params: readonly ParamSpec[];
}

const param = (name: string, type: ParamType = 'string'): ParamSpec => ({ name, type });

const AUTH: readonly ParamSpec[] = [param('iCodCidade', 'int'), param('stLoginUser'), param('stSenhaUser')];

/** Gerador (GG_*) e endereço da obra (CTR_*), comuns a todas as emissões. */
const GERADOR_E_OBRA: readonly ParamSpec[] = [
  param('iGGTipo', 'int'),
  param('GG_CPF'),
  param('GG_Nome'),
  param('GG_Email'),
  param('GG_Endereco_CEP'),
  param('GG_Endereco_Rua'),
  param('GG_Endereco_Num'),
  param('GG_Endereco_Compl'),
  param('GG_Endereco_Bairro'),
  param('GG_Endereco_Cidade'),
  param('CTR_CEP'),
  param('CTR_Rua'),
  param('CTR_Num'),
  param('CTR_Compl'),
  param('CTR_Bairro'),
  param('CTR_Cidade'),
];

const define = (name: string, kind: MethodKind, params: readonly ParamSpec[]): MethodSpec => ({ name, kind, params });
const authed = (name: string, kind: MethodKind, ...extra: ParamSpec[]): MethodSpec => define(name, kind, [...AUTH, ...extra]);

const VEICULO_E_CLASSIFICACAO: readonly ParamSpec[] = [param('iTipoVeiculo', 'int'), param('iClassificacao', 'int')];

export const METHODS = {
  /** Única chamada sem autenticação. */
  ListaPrefeituras: define('ListaPrefeituras', 'read', []),

  ListaClassificacao: authed('ListaClassificacao', 'read'),
  ListaTipoVeiculos: authed('ListaTipoVeiculos', 'read'),
  ListaClassesResiduos: authed('ListaClassesResiduos', 'read'),
  ListaDestinacao: authed('ListaDestinacao', 'read'),
  ListaMTRs: authed('ListaMTRs', 'read'),

  ConsultaCTRs: authed('ConsultaCTRs', 'read', param('stStatus'), param('stNumeroCTR')),
  ConsultarCTR: authed('ConsultarCTR', 'read', param('stNumeroCTR')),

  SolicitaCTR: authed(
    'SolicitaCTR',
    'write',
    ...VEICULO_E_CLASSIFICACAO,
    param('iClasse', 'int'),
    param('ivolume', 'int'),
    ...GERADOR_E_OBRA,
  ),
  SolicitaCTR_MultiplosResiduos: authed(
    'SolicitaCTR_MultiplosResiduos',
    'write',
    ...VEICULO_E_CLASSIFICACAO,
    param('iClasse', 'intArray'),
    param('ivolume', 'floatArray'),
    ...GERADOR_E_OBRA,
  ),
  SolicitaCTR_Local: authed(
    'SolicitaCTR_Local',
    'write',
    ...VEICULO_E_CLASSIFICACAO,
    param('iClasse', 'int'),
    param('ivolume', 'float'),
    ...GERADOR_E_OBRA,
    param('CTR_LocalEstacionamento'),
  ),
  SolicitaCTR_LocalMultiplosResiduos: authed(
    'SolicitaCTR_LocalMultiplosResiduos',
    'write',
    ...VEICULO_E_CLASSIFICACAO,
    param('iClasse', 'intArray'),
    param('ivolume', 'floatArray'),
    ...GERADOR_E_OBRA,
    param('CTR_LocalEstacionamento'),
  ),
  SolicitaCTR_PGRCC: authed(
    'SolicitaCTR_PGRCC',
    'write',
    ...VEICULO_E_CLASSIFICACAO,
    param('iClasse', 'intArray'),
    param('ivolume', 'floatArray'),
    ...GERADOR_E_OBRA,
    param('CTR_LocalEstacionamento'),
    param('NumeroPGRCC', 'int'),
  ),

  EnviaCacambaObra: authed(
    'EnviaCacambaObra',
    'write',
    param('stNumeroCTR'),
    param('stDataEnvio'),
    param('stPlacaVeiculo'),
    param('stIDentificacaoCacamba'),
  ),
  EnviaCacambaObra_Local: authed(
    'EnviaCacambaObra_Local',
    'write',
    param('stNumeroCTR'),
    param('stDataEnvio'),
    param('stPlacaVeiculo'),
    param('stIDentificacaoCacamba'),
    param('stLocalEstacionamento'),
  ),
  RetirarCacambaObra: authed(
    'RetirarCacambaObra',
    'write',
    param('stNumeroCTR'),
    param('stDataRetirada'),
    param('stPlacaVeiculo'),
    param('idDestino', 'int'),
  ),
  EnviaBasculante: authed(
    'EnviaBasculante',
    'write',
    param('stNumeroCTR'),
    param('stDataEnvio'),
    param('stPlacaVeiculo'),
    param('idDestino', 'int'),
  ),

  /** Não documentado pelo RCC. Exposto só atrás de RCC_FEATURE_EXCLUI_CTR (ver docs/rcc/integracao.md, seção 6). */
  ExcluiCTR: authed('ExcluiCTR', 'write', param('stNumeroCTR'), param('stMotivoAlteracao')),
} as const satisfies Record<string, MethodSpec>;

export type MethodName = keyof typeof METHODS;
