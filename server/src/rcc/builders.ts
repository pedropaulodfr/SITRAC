/**
 * Traduz as entradas já validadas da API (shared/contracts.ts) para a chamada SOAP correta:
 * escolhe o método certo e formata cada campo do jeito que o RCC espera.
 *
 * Nenhuma regra de negócio vive aqui (CPF existe? CEP bate com a cidade? CTR existe?): isso é do RCC,
 * que responde com um código por método (codes.ts).
 */
import type {
  EmitirCtrInput,
  EnderecoInput,
  EnviarBasculanteInput,
  EnviarCacambaInput,
  RetirarCacambaInput,
} from '@shared/contracts';
import { cepForRcc, cleanText, documentForRcc, normalizePlate } from '@shared/validators';
import { METHODS, type MethodSpec } from './soap/methods';

export interface SoapCall {
  spec: MethodSpec;
  args: Record<string, unknown>;
}

function enderecoArgs(prefix: 'GG_Endereco_' | 'CTR_', e: EnderecoInput): Record<string, string> {
  return {
    [`${prefix}CEP`]: cepForRcc(e.cep),
    [`${prefix}Rua`]: cleanText(e.rua),
    [`${prefix}Num`]: cleanText(e.numero),
    [`${prefix}Compl`]: cleanText(e.complemento ?? ''),
    [`${prefix}Bairro`]: cleanText(e.bairro),
    [`${prefix}Cidade`]: cleanText(e.cidade),
  };
}

/**
 * Escolha do método (docs/rcc/integracao.md, seção 3):
 *   simples   → SolicitaCTR (1 resíduo, volume inteiro)
 *   multiplos → SolicitaCTR_MultiplosResiduos
 *   pgrcc     → SolicitaCTR_PGRCC (1 ou vários resíduos)
 *   local     → SolicitaCTR_Local (1 resíduo) ou SolicitaCTR_LocalMultiplosResiduos
 */
export function buildSolicitaCall(input: EmitirCtrInput): SoapCall {
  const base = {
    iTipoVeiculo: input.tipoVeiculo,
    iClassificacao: input.classificacao,
  };
  const geradorEObra = {
    iGGTipo: input.ggTipo,
    GG_CPF: documentForRcc(input.gerador.documento),
    GG_Nome: cleanText(input.gerador.nome ?? ''),
    GG_Email: (input.gerador.email ?? '').trim(),
    ...enderecoArgs('GG_Endereco_', input.gerador.endereco),
    ...enderecoArgs('CTR_', input.obra),
  };
  const classes = input.residuos.map((r) => r.classe);
  const volumes = input.residuos.map((r) => r.volume);
  const local = input.localEstacionamento ?? '';
  const [primeiro] = input.residuos;

  switch (input.modo) {
    case 'simples':
      if (!primeiro) throw new Error('Emissão simples sem resíduo');
      return {
        spec: METHODS.SolicitaCTR,
        args: { ...base, iClasse: primeiro.classe, ivolume: primeiro.volume, ...geradorEObra },
      };
    case 'multiplos':
      return {
        spec: METHODS.SolicitaCTR_MultiplosResiduos,
        args: { ...base, iClasse: classes, ivolume: volumes, ...geradorEObra },
      };
    case 'pgrcc':
      return {
        spec: METHODS.SolicitaCTR_PGRCC,
        args: {
          ...base,
          iClasse: classes,
          ivolume: volumes,
          ...geradorEObra,
          CTR_LocalEstacionamento: local,
          NumeroPGRCC: input.numeroPgrcc,
        },
      };
    case 'local':
      if (input.residuos.length === 1 && primeiro) {
        return {
          spec: METHODS.SolicitaCTR_Local,
          args: { ...base, iClasse: primeiro.classe, ivolume: primeiro.volume, ...geradorEObra, CTR_LocalEstacionamento: local },
        };
      }
      return {
        spec: METHODS.SolicitaCTR_LocalMultiplosResiduos,
        args: { ...base, iClasse: classes, ivolume: volumes, ...geradorEObra, CTR_LocalEstacionamento: local },
      };
  }
}

export function buildEnviaCacambaCall(input: EnviarCacambaInput): SoapCall {
  const args: Record<string, unknown> = {
    stNumeroCTR: input.numeroCtr.trim(),
    stDataEnvio: input.dataEnvio,
    stPlacaVeiculo: normalizePlate(input.placa),
    stIDentificacaoCacamba: cleanText(input.identificacaoCacamba),
  };
  if (input.localEstacionamento) {
    return { spec: METHODS.EnviaCacambaObra_Local, args: { ...args, stLocalEstacionamento: input.localEstacionamento } };
  }
  return { spec: METHODS.EnviaCacambaObra, args };
}

export function buildRetirarCacambaCall(input: RetirarCacambaInput): SoapCall {
  return {
    spec: METHODS.RetirarCacambaObra,
    args: {
      stNumeroCTR: input.numeroCtr.trim(),
      stDataRetirada: input.dataRetirada,
      stPlacaVeiculo: normalizePlate(input.placa),
      idDestino: input.destino,
    },
  };
}

export function buildEnviaBasculanteCall(input: EnviarBasculanteInput): SoapCall {
  return {
    spec: METHODS.EnviaBasculante,
    args: {
      stNumeroCTR: input.numeroCtr.trim(),
      stDataEnvio: input.dataEnvio,
      stPlacaVeiculo: normalizePlate(input.placa),
      idDestino: input.destino,
    },
  };
}
