/**
 * Códigos de retorno do RCC, ORGANIZADOS POR MÉTODO.
 *
 * Fonte: "Especificação Técnica - Web Service Coletas Online.docx" (cada método tem a sua tabela).
 * Regra do projeto: códigos NÃO são generalizados entre métodos. O significado de `04`, por exemplo,
 * muda a cada operação. Um código que a tabela do método não conhece vira "negócio desconhecido":
 * mostramos o texto oficial recebido, sem inventar explicação.
 *
 * - `oficial`: texto da documentação (a resposta real traz o seu próprio texto, que sempre é exibido).
 * - `titulo` / `orientacao`: texto do SITRAC, em linguagem simples, para quem não conhece o sistema.
 * - `campo`: campo do formulário relacionado ao erro, para destacar na tela.
 */
export type CodeKind = 'credenciais' | 'negocio' | 'indisponivel';

export interface CodeInfo {
  kind: CodeKind;
  oficial: string;
  titulo: string;
  orientacao: string;
  campo?: string;
}

const info = (kind: CodeKind, oficial: string, titulo: string, orientacao: string, campo?: string): CodeInfo =>
  campo ? { kind, oficial, titulo, orientacao, campo } : { kind, oficial, titulo, orientacao };

const INDISPONIVEL = info(
  'indisponivel',
  'Sistema indisponível',
  'O RCC não está respondendo',
  'O sistema da prefeitura está fora do ar ou muito lento. Espere alguns minutos e tente de novo.',
);

const AUTENTICACAO: Record<string, CodeInfo> = {
  '01': info('credenciais', 'Cidade não localizada', 'Prefeitura não reconhecida', 'Volte e escolha a prefeitura de novo.', 'cityCode'),
  '02': info('credenciais', 'Usuário não localizado', 'Usuário ou senha não conferem', 'Confira o usuário e a senha. São os mesmos que você usa no RCC.', 'username'),
  '03': info('credenciais', 'Senha informada é inválida', 'Usuário ou senha não conferem', 'Confira o usuário e a senha. São os mesmos que você usa no RCC.', 'password'),
  '99': INDISPONIVEL,
};

/** Tabela das consultas: Lista*, ConsultaCTRs. */
const CONSULTAS: Record<string, CodeInfo> = { ...AUTENTICACAO };

const SOLICITA: Record<string, CodeInfo> = {
  ...AUTENTICACAO,
  '04': info('negocio', 'Endereço incompleto, deve-se informar Rua, Numero, Bairro e CEP do Gerador', 'Endereço do gerador incompleto', 'Preencha rua, número, bairro e CEP do gerador.', 'gerador.endereco'),
  '05': info('negocio', 'Endereço incompleto, deve-se informar Rua, Numero, Bairro e CEP da Obra', 'Endereço da obra incompleto', 'Preencha rua, número, bairro e CEP da obra.', 'obra'),
  '06': info('negocio', 'CEP não corresponde a cidade informada CTR', 'CEP da obra não confere com a cidade', 'Confira o CEP e a cidade do endereço da obra.', 'obra.cep'),
  '07': info('negocio', 'CEP não corresponde a cidade informada Gerador', 'CEP do gerador não confere com a cidade', 'Confira o CEP e a cidade do endereço do gerador.', 'gerador.endereco.cep'),
  '08': info('negocio', 'Tipo de Veículo Inválido', 'Tipo de veículo inválido', 'Escolha outro tipo de veículo na lista.', 'tipoVeiculo'),
  '09': info('negocio', 'Tipo GG Inválido', 'Tipo de solicitante inválido', 'Escolha quem pediu a coleta: o gerador ou você, em nome dele.', 'ggTipo'),
  '10': info('negocio', 'Transportador Inativo', 'Transportador inativo no RCC', 'Seu cadastro está inativo. Fale com a prefeitura para regularizar.'),
  '11': info('negocio', 'Classe Inativa ou Inválida', 'Tipo de resíduo inválido', 'Escolha outro tipo de resíduo na lista.', 'residuos'),
  '12': info('negocio', 'Volume enviado está acima da capacidade da caçamba', 'Volume maior que a caçamba', 'Diminua o volume ou escolha um equipamento com mais capacidade.', 'residuos'),
  '13': info('negocio', 'CPF ou CNPJ do Gerador Inválido', 'CPF ou CNPJ do gerador inválido', 'Confira os números do CPF ou do CNPJ.', 'gerador.documento'),
  '14': info('negocio', 'Classificação Inativa ou Inválida', 'Classificação inválida', 'Escolha outra classificação na lista.', 'classificacao'),
  '15': info('negocio', "Reveja os dados 'Classe' e 'Volume'", 'Resíduos e volumes não conferem', 'Confira cada tipo de resíduo e o seu volume.', 'residuos'),
  '16': info('negocio', 'Só é permitido emitir CTRs para a cidade da Prefeitura informada', 'Cidade diferente da prefeitura', 'A obra precisa ficar na cidade da prefeitura escolhida.', 'obra.cidade'),
};

const baseEnvio = (placaMsg: string): Record<string, CodeInfo> => ({
  ...AUTENTICACAO,
  '04': info('negocio', 'CTR não localizada', 'CTR não encontrada', 'Confira o número da CTR.', 'numeroCtr'),
  '05': info('negocio', 'CTR não registrada para sua empresa', 'Esta CTR não é da sua empresa', 'Só é possível usar CTRs emitidas pela sua empresa.', 'numeroCtr'),
  '07': info('negocio', placaMsg, 'Placa inválida', 'Use a placa no formato ABC-1234. Se for placa Mercosul e o RCC não aceitar, avise o suporte do RCC.', 'placa'),
});

const ENVIA_CACAMBA: Record<string, CodeInfo> = {
  ...baseEnvio('Placa de veículo inválida, utilize o formado (AAA-9999)'),
  '06': info('negocio', 'Data de Envio inválida, utilize o formado (dd/mm/aaaa)', 'Data de envio inválida', 'Informe uma data válida.', 'dataEnvio'),
  '08': info('negocio', 'Data de envio não pode ser inferior a data da requisição', 'Data de envio antes da emissão', 'A data de envio não pode ser anterior ao dia em que a CTR foi pedida.', 'dataEnvio'),
  '09': info('negocio', 'CTR já consta como em obra', 'CTR já está em obra', 'Esta caçamba já foi enviada à obra. Veja a situação em CTRs.', 'numeroCtr'),
  '10': info('negocio', 'CTR já consta como entregue', 'CTR já foi entregue', 'Esta CTR já foi entregue no destino.', 'numeroCtr'),
  '11': info('negocio', 'CTR já consta como retirada e destinada', 'CTR já foi retirada e destinada', 'Esta CTR já foi retirada e destinada.', 'numeroCtr'),
  '12': info('negocio', 'O número de identificação da caçamba está vinculado em outra CTR, que ainda está em obra', 'Caçamba já está em outra obra', 'Esta caçamba está ligada a outra CTR que ainda está em obra. Retire-a de lá antes.', 'identificacaoCacamba'),
};

const RETIRAR: Record<string, CodeInfo> = {
  ...baseEnvio('Placa de veículo inválida, utilize o formado (AAA-9999)'),
  '06': info('negocio', 'Data de Retirada inválida, utilize o formado (dd/mm/aaaa)', 'Data de retirada inválida', 'Informe uma data válida.', 'dataRetirada'),
  '08': info('negocio', 'Data de retirada não pode ser inferior a data de Envio', 'Data de retirada antes do envio', 'A retirada não pode ser anterior ao envio da caçamba à obra.', 'dataRetirada'),
  '09': info('negocio', 'CTR consta como pendente de envio', 'CTR ainda não foi enviada à obra', 'Primeiro envie a caçamba à obra.', 'numeroCtr'),
  '10': info('negocio', 'CTR já consta como entregue no destino', 'CTR já foi entregue', 'Esta CTR já foi entregue no destino.', 'numeroCtr'),
  '11': info('negocio', 'CTR já consta como retirada e destinada', 'CTR já foi retirada e destinada', 'Esta CTR já foi retirada e destinada.', 'numeroCtr'),
  '12': info('negocio', 'Destino final não encontrado', 'Destino não encontrado', 'Escolha o destino de novo na lista.', 'destino'),
  '13': info('negocio', 'Este Aterro possui seu Limite de Capacidade excedido. Não será permitido o recebimento.', 'Aterro sem capacidade', 'Este destino não pode receber agora. Escolha outro destino.', 'destino'),
};

const BASCULANTE: Record<string, CodeInfo> = {
  ...baseEnvio('Placa de veículo inválida, utilize o formado (AAA-9999)'),
  '06': info('negocio', 'Data de Envio inválida, utilize o formado (dd/mm/aaaa)', 'Data de envio inválida', 'Informe uma data válida.', 'dataEnvio'),
  '08': info('negocio', 'Data de envio não pode ser inferior a data da requisição', 'Data de envio antes da emissão', 'A data de envio não pode ser anterior ao dia em que a CTR foi pedida.', 'dataEnvio'),
  '09': info('negocio', 'CTR já consta como enviada', 'CTR já foi enviada', 'Esta CTR já foi enviada. Veja a situação em CTRs.', 'numeroCtr'),
  '10': info('negocio', 'CTR já consta como entregue', 'CTR já foi entregue', 'Esta CTR já foi entregue no destino.', 'numeroCtr'),
  '11': info('negocio', 'CTR já consta como retirada e destinada', 'CTR já foi retirada e destinada', 'Esta CTR já foi retirada e destinada.', 'numeroCtr'),
  '12': info('negocio', 'Destino final não encontrado', 'Destino não encontrado', 'Escolha o destino de novo na lista.', 'destino'),
  '13': info('negocio', 'Este Aterro possui seu Limite de Capacidade excedido. Não será permitido o recebimento.', 'Aterro sem capacidade', 'Este destino não pode receber agora. Escolha outro destino.', 'destino'),
};

/** `ConsultarCTR` (no .docx: ConsultaCTR). */
const CONSULTAR_CTR: Record<string, CodeInfo> = {
  ...AUTENTICACAO,
  '04': info('negocio', 'Esta CTR não pertence a este transportador', 'CTR de outro transportador', 'Só é possível consultar CTRs emitidas pela sua empresa.', 'numeroCtr'),
};

/**
 * `ExcluiCTR` NÃO tem tabela de códigos na documentação. Só o que foi observado no serviço real:
 * `01` para cidade inexistente. Todo o resto é tratado como "negócio desconhecido".
 */
const EXCLUI: Record<string, CodeInfo> = {
  '01': AUTENTICACAO['01'] as CodeInfo,
  '99': INDISPONIVEL,
};

export const RCC_CODES: Readonly<Record<string, Readonly<Record<string, CodeInfo>>>> = {
  ListaPrefeituras: { '99': INDISPONIVEL },
  ListaClassesResiduos: CONSULTAS,
  ListaClassificacao: CONSULTAS,
  ListaDestinacao: CONSULTAS,
  ListaTipoVeiculos: CONSULTAS,
  ListaMTRs: CONSULTAS,
  ConsultaCTRs: CONSULTAS,
  ConsultarCTR: CONSULTAR_CTR,
  SolicitaCTR: SOLICITA,
  SolicitaCTR_MultiplosResiduos: SOLICITA,
  SolicitaCTR_PGRCC: SOLICITA,
  SolicitaCTR_Local: SOLICITA,
  SolicitaCTR_LocalMultiplosResiduos: SOLICITA,
  EnviaCacambaObra: ENVIA_CACAMBA,
  EnviaCacambaObra_Local: ENVIA_CACAMBA,
  RetirarCacambaObra: RETIRAR,
  EnviaBasculante: BASCULANTE,
  ExcluiCTR: EXCLUI,
};

/** Informação de um código para um método. `undefined` = o código não está na tabela daquele método. */
export function lookupCode(method: string, code: string): CodeInfo | undefined {
  return RCC_CODES[method]?.[code];
}

/**
 * O serviço real NÃO segue as tabelas do .docx em alguns casos (verificado em 2026-12-12, ver
 * docs/rcc/integracao.md, seção 5): `EnviaCacambaObra` devolve `02 "CTR não localizada"` (a tabela diz que 02 é
 * "usuário não localizado") e `03 "O número da Caçamba deve conter apenas dígitos numéricos"` (a tabela diz que
 * 03 é "senha inválida"). Tratar isso como erro de login deslogaria o usuário por causa de um erro de digitação.
 *
 * Por isso a TEXTO oficial manda: 01, 02 e 03 só valem como credenciais se a mensagem falar de cidade, usuário
 * ou senha. O mesmo vale para a leitura de textos já vistos no serviço (`MESSAGE_HINTS`).
 */
const AUTH_WORDING: Readonly<Record<string, RegExp>> = {
  '01': /cidade/i,
  '02': /usu[aá]rio/i,
  '03': /senha/i,
};

/** Textos reais já vistos no serviço, com explicação simples e o campo do formulário a destacar. */
const MESSAGE_HINTS: ReadonlyArray<{ pattern: RegExp; info: CodeInfo }> = [
  {
    pattern: /^CTR n[aã]o localizada/i,
    info: info('negocio', 'CTR não localizada', 'CTR não encontrada', 'Confira o número da CTR. Ela precisa ter sido emitida pela sua empresa.', 'numeroCtr'),
  },
  {
    pattern: /n[uú]mero da Ca[cç]amba deve conter apenas d[ií]gitos/i,
    info: info('negocio', 'O número da Caçamba deve conter apenas dígitos numéricos.', 'Número da caçamba inválido', 'Use só números no número da caçamba.', 'identificacaoCacamba'),
  },
  {
    // Vem de EnviaCacambaObra_Local. Precisa vir ANTES do aviso genérico logo abaixo, que também casaria.
    pattern: /n[uú]mero da Ca[cç]amba com o m[aá]ximo de \d+ d[ií]gitos/i,
    info: info('negocio', 'Por favor, informe o número da Caçamba com o máximo de 5 dígitos.', 'Número da caçamba inválido', 'Use só números, com no máximo 5 dígitos, quando o local é informado.', 'identificacaoCacamba'),
  },
  {
    pattern: /informe o n[uú]mero da Ca[cç]amba/i,
    info: info('negocio', 'Por favor, informe o número da Caçamba.', 'Falta o número da caçamba', 'Informe o número da caçamba.', 'identificacaoCacamba'),
  },
  {
    pattern: /Local de Estacionamento inv[aá]lido/i,
    info: info('negocio', "Local de Estacionamento inválido. Utilize 'Via Pública' ou 'Canteiro de Obra'.", 'Local da caçamba inválido', 'Escolha "Via Pública" ou "Canteiro de Obra".', 'localEstacionamento'),
  },
  {
    pattern: /Placa de ve[ií]culo inv[aá]lida/i,
    info: info('negocio', 'Placa de veículo inválida', 'Placa inválida', 'Use a placa com hífen: ABC-1234 ou, na placa Mercosul, ABC-1D23.', 'placa'),
  },
];

/**
 * Classificação final de um retorno do RCC: tabela do método + texto oficial.
 * `undefined` = "negócio desconhecido": mostrar o texto oficial, sem inventar explicação.
 */
export function resolveCode(method: string, code: string, officialMessage: string | null): CodeInfo | undefined {
  const hint = officialMessage ? MESSAGE_HINTS.find((h) => h.pattern.test(officialMessage)) : undefined;
  if (hint) return hint.info;

  const base = lookupCode(method, code);
  if (base?.kind === 'credenciais') {
    const wording = AUTH_WORDING[code];
    if (wording && officialMessage && !wording.test(officialMessage)) return undefined;
  }
  return base;
}
