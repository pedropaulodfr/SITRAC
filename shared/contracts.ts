/**
 * Contrato da API interna do SITRAC (navegador ⇄ servidor).
 * Os schemas Zod são a fonte da verdade da validação no servidor; o navegador reaproveita os
 * mesmos validadores (shared/validators.ts) para dar feedback imediato.
 */
import { z } from 'zod';
import type { CtrStatusCode, SituacaoDoSino } from './status';
import {
  isValidBrDate,
  isValidCep,
  isValidCityCode,
  isValidCpfOrCnpj,
  isValidCtrNumber,
  isValidEmail,
  isValidPlate,
} from './validators';

/* ============================================================== Constantes */

/** Textos aceitos pelo RCC para o local de estacionamento (documentação: "Via Pública ou Canteiro de Obra"). */
export const LOCAIS_ESTACIONAMENTO = ['Via Pública', 'Canteiro de Obra'] as const;
export type LocalEstacionamento = (typeof LOCAIS_ESTACIONAMENTO)[number];

export const EMISSAO_MODOS = ['simples', 'multiplos', 'pgrcc', 'local'] as const;
export type EmissaoModo = (typeof EMISSAO_MODOS)[number];

export const MAX_RESIDUOS_POR_CTR = 20;

/* ================================================================ Schemas */

const texto = (max: number) => z.string().trim().max(max, `Use no máximo ${max} caracteres`);
const textoObrigatorio = (max: number, msg: string) => z.string().trim().min(1, msg).max(max, `Use no máximo ${max} caracteres`);

const inteiroPositivo = (msg: string) => z.number({ error: msg }).int(msg).positive(msg);

export const loginSchema = z.object({
  /** Ausente = o servidor descobre a prefeitura pelo usuário (assinaturas ligadas); com várias, pede para escolher. */
  cityCode: z.string().refine(isValidCityCode, 'Escolha a prefeitura').optional(),
  username: textoObrigatorio(80, 'Informe o usuário'),
  password: z.string().min(1, 'Informe a senha').max(128, 'Senha muito longa'),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const enderecoSchema = z.object({
  cep: z.string().refine(isValidCep, 'O CEP tem 8 números'),
  rua: textoObrigatorio(120, 'Informe a rua'),
  numero: textoObrigatorio(20, 'Informe o número (ou S/N)'),
  complemento: texto(60).default(''),
  bairro: textoObrigatorio(80, 'Informe o bairro'),
  cidade: textoObrigatorio(80, 'Informe a cidade'),
});
export type EnderecoInput = z.infer<typeof enderecoSchema>;

export const residuoSchema = z.object({
  classe: inteiroPositivo('Escolha o tipo de resíduo'),
  volume: z.number({ error: 'Informe o volume' }).positive('O volume deve ser maior que zero').max(1000, 'Volume muito alto'),
});
export type ResiduoInput = z.infer<typeof residuoSchema>;

const email = z
  .string()
  .trim()
  .max(120)
  .refine((v) => v === '' || isValidEmail(v), 'E-mail inválido')
  .default('');

export const emitirCtrSchema = z
  .object({
    modo: z.enum(EMISSAO_MODOS),
    tipoVeiculo: inteiroPositivo('Escolha o tipo de equipamento'),
    classificacao: inteiroPositivo('Escolha a classificação'),
    residuos: z.array(residuoSchema).min(1, 'Adicione ao menos um resíduo').max(MAX_RESIDUOS_POR_CTR),
    /** 0 = o gerador é o requisitante · 1 = o gerador pediu ao transportador, que registrou a CTR. */
    ggTipo: z.union([z.literal(0), z.literal(1)]),
    gerador: z.object({
      documento: z.string().refine(isValidCpfOrCnpj, 'CPF ou CNPJ inválido'),
      nome: texto(120).default(''),
      email,
      endereco: enderecoSchema,
    }),
    obra: enderecoSchema,
    localEstacionamento: z.enum(LOCAIS_ESTACIONAMENTO).optional(),
    numeroPgrcc: inteiroPositivo('O número do PGRCC deve ter só números').optional(),
  })
  .superRefine((v, ctx) => {
    const erro = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });

    const classes = v.residuos.map((r) => r.classe);
    if (new Set(classes).size !== classes.length) erro(['residuos'], 'Cada tipo de resíduo só pode aparecer uma vez');

    if (v.modo === 'simples') {
      if (v.residuos.length !== 1) erro(['residuos'], 'Este modelo aceita um único tipo de resíduo');
      const r = v.residuos[0];
      if (r && !Number.isInteger(r.volume)) erro(['residuos', 0, 'volume'], 'A CTR convencional só aceita volume inteiro. Para usar vírgula, volte e escolha "CTR com vários resíduos" ou "CTR informando o local".');
      if (v.localEstacionamento) erro(['localEstacionamento'], 'Use "Informar o local" para indicar onde a caçamba fica');
      if (v.numeroPgrcc) erro(['numeroPgrcc'], 'O número do PGRCC pertence ao modelo com PGRCC');
    }
    if (v.modo === 'multiplos') {
      if (v.localEstacionamento) erro(['localEstacionamento'], 'Use "Informar o local" para indicar onde a caçamba fica');
      if (v.numeroPgrcc) erro(['numeroPgrcc'], 'O número do PGRCC pertence ao modelo com PGRCC');
    }
    if (v.modo === 'pgrcc' && !v.numeroPgrcc) erro(['numeroPgrcc'], 'Informe o número do PGRCC');
    if (v.modo === 'local') {
      if (!v.localEstacionamento) erro(['localEstacionamento'], 'Escolha onde a caçamba vai ficar');
      if (v.numeroPgrcc) erro(['numeroPgrcc'], 'O número do PGRCC pertence ao modelo com PGRCC');
    }
  });
export type EmitirCtrInput = z.infer<typeof emitirCtrSchema>;

const numeroCtr = z.string().trim().min(1, 'Informe o número da CTR').refine(isValidCtrNumber, 'Número da CTR inválido');
const dataBr = z.string().refine(isValidBrDate, 'Use uma data válida (dd/mm/aaaa)');
const placa = z.string().refine(isValidPlate, 'Use a placa no formato ABC-1234 ou ABC-1D23');
const destino = inteiroPositivo('Escolha o destino');

export const enviarCacambaSchema = z.object({
  numeroCtr,
  dataEnvio: dataBr,
  placa,
  /** O RCC recusa letras e símbolos: "O número da Caçamba deve conter apenas dígitos numéricos" (verificado). */
  identificacaoCacamba: z
    .string()
    .trim()
    .min(1, 'Informe o número da caçamba')
    .regex(/^\d{1,9}$/, 'Use só números no número da caçamba (até 9 dígitos)'),
  /** Se informado, o servidor usa `EnviaCacambaObra_Local`; senão `EnviaCacambaObra`. */
  localEstacionamento: z.enum(LOCAIS_ESTACIONAMENTO).optional(),
}).superRefine((v, ctx) => {
  // Verificado: EnviaCacambaObra_Local recusa mais de 5 dígitos ("...com o máximo de 5 dígitos"); EnviaCacambaObra aceitou 9.
  if (v.localEstacionamento && v.identificacaoCacamba.length > 5) {
    ctx.addIssue({ code: 'custom', path: ['identificacaoCacamba'], message: 'Com o local informado, o número da caçamba tem no máximo 5 dígitos' });
  }
});
export type EnviarCacambaInput = z.infer<typeof enviarCacambaSchema>;

export const retirarCacambaSchema = z.object({
  numeroCtr,
  dataRetirada: dataBr,
  placa,
  destino,
  /** A interface exige a confirmação explícita antes do envio (seção 5.9 do briefing). */
  confirmado: z.literal(true, { error: 'Confirme os dados antes de enviar' }),
});
export type RetirarCacambaInput = z.infer<typeof retirarCacambaSchema>;

export const enviarBasculanteSchema = z.object({
  numeroCtr,
  dataEnvio: dataBr,
  placa,
  destino,
});
export type EnviarBasculanteInput = z.infer<typeof enviarBasculanteSchema>;

export const excluirCtrSchema = z.object({
  motivo: textoObrigatorio(200, 'Explique o motivo da exclusão'),
  confirmado: z.literal(true, { error: 'Confirme a exclusão' }),
});
export type ExcluirCtrInput = z.infer<typeof excluirCtrSchema>;

/* ================================================================ Respostas */

export interface PrefeituraDTO {
  /** `id` do RCC, string com zero à esquerda (ex.: "03"). */
  codigo: string;
  nome: string;
}

export interface PrefeiturasResposta {
  itens: PrefeituraDTO[];
  obtidoEm: string;
  /** true quando o RCC estava indisponível e a lista veio de uma cópia anterior. */
  desatualizada: boolean;
}

/**
 * Onde o servidor está ligado: `oficial` = o RCC de verdade (ws.coletas.online); `simulado` = o mock de
 * desenvolvimento/testes (dados fictícios). A interface mostra um aviso fixo quando é `simulado`, para que
 * nada de um ambiente simulado seja confundido com uma confirmação do RCC.
 */
export interface AmbienteDTO {
  tipo: 'oficial' | 'simulado';
  rotulo: string;
}

export interface SaudeResposta {
  ok: true;
  versao: string;
  ambiente: AmbienteDTO;
  /** true = o servidor não sabe a prefeitura de cada login (sem lista de assinaturas): a tela inicial pede para escolher. */
  escolhePrefeitura: boolean;
}

export interface SessaoDTO {
  autenticado: boolean;
  csrfToken?: string;
  prefeitura?: PrefeituraDTO;
  usuario?: string;
  /** Fim absoluto da sessão (ISO). */
  expiraEm?: string;
  inatividadeMinutos?: number;
  recursos?: { excluiCtr: boolean };
  /** Pendência na assinatura (a pessoa ainda entra, mas vê um aviso). */
  assinatura?: { situacao: 'aviso'; mensagem: string; vencimento?: string };
  /** Só no login: o usuário e a senha valem em mais de uma prefeitura; a pessoa escolhe e envia de novo com `cityCode`. */
  escolherPrefeitura?: PrefeituraDTO[];
  /** Preenchido quando uma sessão foi encerrada porque o acesso do cliente foi suspenso. */
  bloqueio?: ErroApi;
}

export interface OpcaoDTO {
  codigo: string;
  descricao: string;
  /** Só em classes de resíduos (ex.: "m³"). */
  unidade?: string | null;
}

export interface ReferenciasDTO {
  classes: OpcaoDTO[];
  classificacoes: OpcaoDTO[];
  tiposVeiculo: OpcaoDTO[];
  destinacoes: OpcaoDTO[];
  obtidoEm: string;
  /** true quando o RCC estava indisponível e as listas vieram de uma cópia anterior (até 24 h). */
  desatualizada: boolean;
}

export interface EnderecoDTO {
  cep: string;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
}

export interface ResiduoDTO {
  /** `Id` da classe (ListaClassesResiduos). */
  classe: string;
  /** Nome da classe, vindo da lista de referência da prefeitura. `null` se a classe não está mais na lista. */
  classeDescricao: string | null;
  /** `Qtde` devolvida pelo RCC, na unidade da classe (normalmente m³). */
  quantidade: number | null;
  unidade: string | null;
}

export interface CtrDTO {
  /** `ID_CTR` do RCC. */
  id: string | null;
  /** `Numero_CTR` (ex.: "AB-12345678"). É a chave usada em todas as operações. */
  numero: string;
  /**
   * Situação 00–06 da consulta que trouxe a CTR. É o agrupamento oficial do filtro `stStatus`.
   * `null` quando a CTR veio de busca por número e o texto do RCC não identifica o grupo sem ambiguidade.
   */
  status: CtrStatusCode | null;
  /** Texto de situação exatamente como o RCC devolveu (mais detalhado que 00–06: "Apreendida", "Pendente de Retirada da Obra"...). */
  statusRcc: string | null;
  tipoVeiculo: { codigo: string | null; descricao: string | null };
  /** Placa do veículo. Vazia enquanto a caçamba não foi enviada. */
  placa: string | null;
  classificacao: { codigo: string | null; descricao: string | null };
  residuos: ResiduoDTO[];
  /** Texto de `GGTipo` como o RCC devolve (ex.: "Transportador"). */
  ggTipo: string | null;
  gerador: { documento: string | null; nome: string | null; email: string | null; endereco: EnderecoDTO };
  obra: EnderecoDTO;
  /** Campos devolvidos pelo RCC que o SITRAC ainda não conhece. */
  extras: Record<string, string>;
}

/** Ponto da obra no mapa. `precisao` diz até onde o endereço foi achado: `endereco` é o número na rua; as demais são aproximadas. */
export interface LocalizacaoDTO {
  lat: number;
  lon: number;
  precisao: 'endereco' | 'rua' | 'bairro' | 'cidade';
}

/* ------------------------------------------------------------------ Mapa das caçambas */

/** Uma obra (endereço) no mapa, com o que há de CTRs ali. */
export interface MapaPontoDTO extends GrupoResumoDTO {
  lat: number;
  lon: number;
  precisao: LocalizacaoDTO['precisao'];
}

export interface MapaResposta {
  situacao: CtrStatusCode | 'todas';
  pontos: MapaPontoDTO[];
  /** Obras que o mapa não conseguiu localizar (endereço não achado). */
  semLocal: Array<{ chave: string; titulo: string; subtitulo: string; total: number }>;
  /** Quantas ainda estão na fila de localização. Enquanto for maior que 0, a tela pergunta de novo. */
  pendentes: number;
  /** Quantas obras a situação tem, ao todo (as mostradas podem ser menos: ver `truncado`). */
  totalObras: number;
  /** `true` quando há mais obras do que o mapa mostra de uma vez. */
  truncado: boolean;
  obtidoEm: string;
}

/* ------------------------------------------------------------------ Notificações (sino) */


/** Só quantidades: é o que o navegador consulta a cada minuto. Não traz nenhum número de CTR. */
export interface NotificacaoResumoResposta {
  contagens: Record<SituacaoDoSino, number>;
  obtidoEm: string;
}

/** Número e situação, nada mais (sem endereço, gerador ou resíduo). */
export interface NotificacaoBaixasResposta {
  itens: Array<{ numero: string; status: SituacaoDoSino }>;
  obtidoEm: string;
}

/* ------------------------------------------------------------------ Obras e geradores (agrupamento das CTRs) */

/** O RCC não tem cadastro de obras nem de geradores: os grupos saem das CTRs que ele devolve. */
export type TipoAgrupamento = 'obras' | 'geradores';

export interface VolumeDTO {
  unidade: string | null;
  quantidade: number;
}

export interface GrupoResumoDTO {
  /** Identificador do grupo na URL (não é segredo: sai do endereço ou do documento). */
  chave: string;
  /** Obra: "Rua, número". Gerador: nome. */
  titulo: string;
  /** Obra: "Bairro · Cidade". Gerador: CPF ou CNPJ. */
  subtitulo: string;
  total: number;
  /** Quantas CTRs em cada situação (00–06). Situação que não aparece = 0. */
  porSituacao: Partial<Record<CtrStatusCode, number>>;
  /** Volume somado, por unidade (quase sempre m³). */
  volumes: VolumeDTO[];
}

export interface GrupoListaResposta {
  tipo: TipoAgrupamento;
  itens: GrupoResumoDTO[];
  /** CTRs de todos os grupos juntos (a soma geral). */
  totais: { grupos: number; ctrs: number; porSituacao: Partial<Record<CtrStatusCode, number>>; volumes: VolumeDTO[] };
  obtidoEm: string;
}

export interface GrupoRelacionadoDTO {
  chave: string;
  titulo: string;
  subtitulo: string;
  total: number;
}

export interface GrupoDetalheResposta {
  tipo: TipoAgrupamento;
  grupo: GrupoResumoDTO;
  /** Obra: o endereço da obra. Gerador: o endereço do gerador. */
  endereco: EnderecoDTO;
  /** Só no gerador. */
  gerador: { nome: string | null; documento: string | null; email: string | null } | null;
  residuos: Array<{ classe: string; classeDescricao: string | null; unidade: string | null; quantidade: number }>;
  equipamentos: Array<{ descricao: string; total: number }>;
  /** Obra: os geradores que emitiram para ela. Gerador: as obras para onde emitiu. */
  relacionados: GrupoRelacionadoDTO[];
  ctrs: CtrDTO[];
  obtidoEm: string;
}

export interface CtrListaResposta {
  filtro: { situacao: CtrStatusCode | null; busca: string | null };
  itens: CtrDTO[];
  /** Total depois do filtro de busca, antes de paginar. */
  total: number;
  pagina: number;
  porPagina: number;
  paginas: number;
  /** Quando o SITRAC consultou o RCC (a lista pode ter até ~30 s). Sempre exibido na tela. */
  obtidoEm: string;
}

export interface FichaDTO {
  /** Link da ficha de impressão, só quando o RCC respondeu com sucesso e o endereço é considerado seguro. */
  url: string | null;
  /** false quando o RCC devolveu um endereço fora do padrão esperado (não vira link clicável). */
  confiavel: boolean;
}

export interface CtrDetalheResposta {
  ctr: CtrDTO | null;
  ficha: FichaDTO | null;
  /** Mensagem quando a ficha não pôde ser obtida (a CTR ainda é mostrada). */
  fichaErro: ErroApi | null;
  obtidoEm: string;
}

/**
 * Resumo de UMA situação (00–06). O painel pede as sete em paralelo: cada uma carrega e falha
 * sozinha, então um número nunca aparece como 0 quando na verdade a consulta falhou.
 */
export interface ResumoSituacaoResposta {
  situacao: CtrStatusCode;
  quantidade: number;
  /** Quebra pelo texto de situação que o RCC devolve (ex.: "Apreendida" dentro de "Em obra"). */
  porTextoRcc: Array<{ texto: string; quantidade: number }>;
  /** Soma das quantidades por classe de resíduo (na unidade da classe). */
  porClasse: Array<{ classe: string; descricao: string | null; unidade: string | null; quantidade: number }>;
  obtidoEm: string;
}

/** `ctr` = CTR em obra · `fiscalizacao` = caçamba clandestina registrada pela fiscalização. */
export type MtrTipo = 'ctr' | 'fiscalizacao' | 'outro';

export interface MtrDTO {
  tipo: MtrTipo;
  /** Texto de `Processo` como o RCC devolve ("CTR", "CLANDESTINA"). */
  processo: string | null;
  /** `NumeroMTR`: o número da CTR ou, na fiscalização, o código do registro. */
  numero: string;
  /** `Registro` (data e hora de registro), `AAAA-MM-DDTHH:mm:ss`, horário de Brasília. */
  registroEm: string | null;
  /** `DataEntrega` (entrega da caçamba à obra), `AAAA-MM-DDTHH:mm:ss`, horário de Brasília. */
  entregueEm: string | null;
  identificacaoCacamba: string | null;
  endereco: EnderecoDTO & { uf: string | null };
  latitude: number | null;
  longitude: number | null;
  gerador: { documento: string | null; nome: string | null };
  classe: string | null;
  /** `Qtde`: quantidade de resíduos em m³. */
  quantidade: number | null;
  extras: Record<string, string>;
}

export interface MtrListaResposta {
  itens: MtrDTO[];
  obtidoEm: string;
}

export interface OperacaoResposta {
  ok: true;
  /** Código oficial do RCC (sempre "00" em sucesso). */
  codigo: string;
  /** Texto oficial do RCC. */
  mensagem: string;
  numeroCtr?: string;
  idCtr?: string;
  /** Texto de apoio do SITRAC, em linguagem simples. */
  resumo: string;
  /** Quando a operação ainda precisa ser conferida no RCC (ex.: exclusão). */
  verificacao?: { confirmada: boolean; detalhe: string };
}

export type ErroTipo =
  | 'validacao'
  | 'sessao'
  | 'credenciais'
  | 'negocio'
  | 'indisponivel'
  | 'timeout'
  | 'incerto'
  | 'protocolo'
  | 'limite'
  | 'desativado'
  | 'assinatura'
  | 'duplicado'
  | 'interno';

export interface ErroApi {
  tipo: ErroTipo;
  /** Título curto, para o alto do aviso. */
  titulo: string;
  /** O que aconteceu, em linguagem simples. */
  mensagem: string;
  /** O que fazer agora. */
  orientacao?: string;
  /** Dados oficiais do RCC, mostrados para conferência e suporte. */
  rcc?: { metodo: string; codigo: string; mensagem: string };
  /** Erros por campo (validação). */
  campos?: Record<string, string>;
  /** true quando não se sabe se a operação foi registrada no RCC. */
  incerto?: boolean;
  /** Segundos até poder tentar de novo (limite de tentativas). */
  tentarEmSegundos?: number;
  /** Identificador do pedido, para o suporte achar o registro no log (só em erros internos). */
  referencia?: string;
}

export interface ErroResposta {
  ok: false;
  erro: ErroApi;
}

/* ------------------------------------------------------------------ painel de administração (assinaturas) */

export type AssinaturaSituacao = 'ativa' | 'aviso' | 'suspensa';
/** Situação de fato, já considerando vencimento e carência. */
export type AssinaturaEfetiva = 'ativa' | 'aviso' | 'suspensa' | 'vencida';

export interface AdminClienteDTO {
  empresa: string;
  prefeitura: string;
  usuarios: string[];
  situacao: AssinaturaSituacao;
  efetiva: AssinaturaEfetiva;
  vencimento?: string;
  observacao?: string;
  email?: string;
}

export interface AdminSessaoDTO {
  autenticado: boolean;
  usuario?: string;
  csrfToken?: string;
  expiraEm?: string;
}

export interface AdminClientesResposta {
  itens: AdminClienteDTO[];
  carenciaDias: number;
}

export interface AdminAuditoriaDTO {
  em: string;
  admin: string;
  acao: string;
  empresa?: string;
  detalhe?: string;
  ip: string;
}
