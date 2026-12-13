/**
 * Cliente do RCC: a ÚNICA porta de entrada para o serviço oficial. O navegador nunca fala com o RCC.
 *
 * Cada método público faz uma chamada SOAP, confere o código de retorno DAQUELE método (codes.ts) e
 * devolve DTOs. Nada aqui inventa dados: se o RCC não confirmou (código 00 lido e interpretado), a
 * chamada termina em `RccError`, e uma escrita incerta (timeout/queda) é marcada como `uncertain`.
 *
 * Logs: método, duração e resultado. Nunca parâmetros, envelope, usuário ou senha.
 */
import type {
  CtrDTO,
  EmitirCtrInput,
  EnviarBasculanteInput,
  EnviarCacambaInput,
  MtrDTO,
  OpcaoDTO,
  PrefeituraDTO,
  RetirarCacambaInput,
} from '@shared/contracts';
import { CTR_STATUS_CODES, isCtrStatusCode, type CtrStatusCode } from '@shared/status';
import { QueueLimitError, type Semaphore } from '../lib/semaphore';
import {
  buildEnviaBasculanteCall,
  buildEnviaCacambaCall,
  buildRetirarCacambaCall,
  buildSolicitaCall,
  type SoapCall,
} from './builders';
import { resolveCode } from './codes';
import { RccError } from './errors';
import { mapCtrs, mapEmissao, mapMtrs, mapOpcoes, mapPrefeituras } from './mappers';
import { buildEnvelope, RccArgumentError } from './soap/envelope';
import { METHODS, type MethodSpec } from './soap/methods';
import { parseSoapResponse, type RccResultado } from './soap/parse';
import type { SoapTransport } from './soap/transport';

/** Códigos de autenticação do RCC (cidade, usuário, senha). Valem como "credenciais" sem olhar o texto só no login. */
const LOGIN_CODES: ReadonlySet<string> = new Set(['01', '02', '03']);

export interface RccAuth {
  /** `id` da prefeitura em ListaPrefeituras (ex.: "03"). */
  cityCode: string;
  username: string;
  password: string;
}

export interface RccLogger {
  info(fields: Record<string, unknown>, message: string): void;
  warn(fields: Record<string, unknown>, message: string): void;
}

export interface RccClientOptions {
  transport: SoapTransport;
  semaphore: Semaphore;
  logger?: RccLogger;
  /** Trava de segurança: sem isto, `excluiCtr` recusa a chamada. Vem de RCC_FEATURE_EXCLUI_CTR. */
  allowDelete?: boolean;
}

export interface OperacaoRcc {
  codigo: string;
  mensagem: string;
}

export interface EmissaoRcc extends OperacaoRcc {
  numeroCtr: string | null;
  idCtr: string | null;
}

export class RccClient {
  private readonly transport: SoapTransport;
  private readonly semaphore: Semaphore;
  private readonly logger: RccLogger | undefined;
  private readonly allowDelete: boolean;

  constructor(options: RccClientOptions) {
    this.transport = options.transport;
    this.semaphore = options.semaphore;
    this.logger = options.logger;
    this.allowDelete = options.allowDelete ?? false;
  }

  /* ----------------------------------------------------------------- consultas */

  async listaPrefeituras(): Promise<PrefeituraDTO[]> {
    const res = await this.invoke(METHODS.ListaPrefeituras, {});
    return mapPrefeituras(res.corpo);
  }

  /**
   * Confere cidade, usuário e senha chamando a menor lista autenticada. Lança `RccError` se não conferirem.
   *
   * Aqui, e só aqui, os códigos 01, 02 e 03 valem como "credenciais" PELO CÓDIGO, sem olhar o texto. Nas escritas o serviço
   * real usa 02/03 para outras coisas (codes.ts), então lá o texto decide; mas esta chamada é a própria checagem de login, e
   * ListaClassificacao não tem outro uso para esses códigos. Se o RCC trocar o texto de "Senha informada é inválida", quem
   * erra a senha continua sendo contado pelo limite de tentativas e continua recebendo a resposta genérica, sem o código.
   */
  async verificarLogin(auth: RccAuth): Promise<OpcaoDTO[]> {
    try {
      return await this.listaClassificacao(auth);
    } catch (error) {
      if (error instanceof RccError && error.kind === 'negocio' && error.code !== null && LOGIN_CODES.has(error.code)) {
        throw new RccError({ kind: 'credenciais', method: error.method, code: error.code, officialMessage: error.officialMessage, cause: error });
      }
      throw error;
    }
  }

  async listaClassificacao(auth: RccAuth): Promise<OpcaoDTO[]> {
    return mapOpcoes((await this.invoke(METHODS.ListaClassificacao, authArgs(auth))).corpo);
  }

  async listaTipoVeiculos(auth: RccAuth): Promise<OpcaoDTO[]> {
    return mapOpcoes((await this.invoke(METHODS.ListaTipoVeiculos, authArgs(auth))).corpo);
  }

  async listaClassesResiduos(auth: RccAuth): Promise<OpcaoDTO[]> {
    return mapOpcoes((await this.invoke(METHODS.ListaClassesResiduos, authArgs(auth))).corpo);
  }

  async listaDestinacao(auth: RccAuth): Promise<OpcaoDTO[]> {
    return mapOpcoes((await this.invoke(METHODS.ListaDestinacao, authArgs(auth))).corpo);
  }

  async listaMtrs(auth: RccAuth): Promise<MtrDTO[]> {
    return mapMtrs((await this.invoke(METHODS.ListaMTRs, authArgs(auth))).corpo);
  }

  /**
   * Lista as CTRs de UMA situação (00–06) ou busca uma CTR pelo número.
   *
   * Verificado no serviço real: `stStatus` vazio equivale a "00" (não lista tudo), um status inválido
   * devolve lista vazia sem erro e, havendo número, o filtro de situação é ignorado. Por isso a situação é
   * validada aqui, e quem quer "todas" precisa consultar as sete.
   */
  async consultaCtrs(auth: RccAuth, filtro: { situacao?: CtrStatusCode; numero?: string }): Promise<CtrDTO[]> {
    const numero = filtro.numero?.trim() ?? '';
    const situacao = filtro.situacao ?? '';
    if (numero === '' && !isCtrStatusCode(situacao)) {
      throw new RccArgumentError(`ConsultaCTRs: informe a situação (${CTR_STATUS_CODES.join(', ')}) ou o número da CTR`);
    }
    const res = await this.invoke(METHODS.ConsultaCTRs, { ...authArgs(auth), stStatus: numero ? '' : situacao, stNumeroCTR: numero });
    return mapCtrs(res.corpo, numero ? null : isCtrStatusCode(situacao) ? situacao : null);
  }

  /** Link da ficha de impressão. Com código 00 o texto de `<link>` é a URL; sem 00 vira `RccError`. */
  async consultarCtr(auth: RccAuth, numero: string): Promise<{ link: string | null }> {
    const res = await this.invoke(METHODS.ConsultarCTR, { ...authArgs(auth), stNumeroCTR: numero.trim() });
    return { link: res.link };
  }

  /* ------------------------------------------------------------------- escritas */

  async solicitaCtr(auth: RccAuth, input: EmitirCtrInput): Promise<EmissaoRcc> {
    const call = buildSolicitaCall(input);
    const res = await this.invokeCall(auth, call);
    const { numeroCtr, idCtr } = mapEmissao(res.corpo);
    return { codigo: res.codigo, mensagem: res.mensagem ?? '', numeroCtr, idCtr };
  }

  async enviaCacambaObra(auth: RccAuth, input: EnviarCacambaInput): Promise<OperacaoRcc> {
    return this.operacao(await this.invokeCall(auth, buildEnviaCacambaCall(input)));
  }

  async retirarCacambaObra(auth: RccAuth, input: RetirarCacambaInput): Promise<OperacaoRcc> {
    return this.operacao(await this.invokeCall(auth, buildRetirarCacambaCall(input)));
  }

  async enviaBasculante(auth: RccAuth, input: EnviarBasculanteInput): Promise<OperacaoRcc> {
    return this.operacao(await this.invokeCall(auth, buildEnviaBasculanteCall(input)));
  }

  /**
   * `ExcluiCTR` não é documentado pelo RCC (docs/rcc/integracao.md, seção 6). Só funciona com a trava
   * `allowDelete` ligada, e quem chama precisa reconsultar o RCC para confirmar que a CTR saiu da lista.
   */
  async excluiCtr(auth: RccAuth, input: { numeroCtr: string; motivo: string }): Promise<OperacaoRcc> {
    if (!this.allowDelete) {
      throw new RccError({ kind: 'negocio', method: METHODS.ExcluiCTR.name, detail: 'exclusão desativada (RCC_FEATURE_EXCLUI_CTR=false)' });
    }
    const res = await this.invoke(METHODS.ExcluiCTR, {
      ...authArgs(auth),
      stNumeroCTR: input.numeroCtr.trim(),
      stMotivoAlteracao: input.motivo.trim(),
    });
    return this.operacao(res);
  }

  /* -------------------------------------------------------------------- núcleo */

  private operacao(res: RccResultado): OperacaoRcc {
    return { codigo: res.codigo, mensagem: res.mensagem ?? '' };
  }

  private invokeCall(auth: RccAuth, call: SoapCall): Promise<RccResultado> {
    return this.invoke(call.spec, { ...authArgs(auth), ...call.args });
  }

  private async invoke(spec: MethodSpec, args: Record<string, unknown>): Promise<RccResultado> {
    const envelope = buildEnvelope(spec, args); // contém a senha: não sai deste método
    const started = performance.now();
    let resultado = 'ok';
    let codigo: string | undefined;
    try {
      const response = await this.semaphore.run(() => this.transport.post(spec, envelope));
      const parsed = parseSoapResponse(spec.name, response.text);
      if (parsed.kind === 'fault') {
        throw new RccError({
          kind: 'indisponivel',
          method: spec.name,
          uncertain: spec.kind === 'write',
          detail: `SOAP Fault (${parsed.faultCode}): ${parsed.faultText}`,
        });
      }
      codigo = parsed.resultado.codigo;
      if (codigo !== '00') throw this.businessError(spec, parsed.resultado);
      return parsed.resultado;
    } catch (error) {
      const rcc = error instanceof QueueLimitError ? new RccError({ kind: 'limite', method: spec.name, detail: error.message, cause: error }) : error;
      if (rcc instanceof RccError) resultado = rcc.uncertain ? `${rcc.kind}-incerto` : rcc.kind;
      else resultado = 'erro-interno';
      throw rcc;
    } finally {
      const fields = { metodo: spec.name, ms: Math.round(performance.now() - started), resultado, codigo };
      if (resultado === 'ok') this.logger?.info(fields, 'rcc');
      else this.logger?.warn(fields, 'rcc');
    }
  }

  private businessError(spec: MethodSpec, res: RccResultado): RccError {
    // ConsultarCTR devolve o texto do erro em <link>, não em <mensagem> (verificado).
    const officialMessage = spec.name === 'ConsultarCTR' ? (res.link ?? res.mensagem) : (res.mensagem ?? res.link);
    const known = resolveCode(spec.name, res.codigo, officialMessage);
    const indisponivel = res.codigo === '99';
    return new RccError({
      kind: indisponivel ? 'indisponivel' : (known?.kind ?? 'negocio'),
      method: spec.name,
      code: res.codigo,
      officialMessage,
      // `99` numa escrita: o serviço falhou por dentro; não dá para garantir que nada foi gravado.
      uncertain: indisponivel && spec.kind === 'write',
    });
  }
}

function authArgs(auth: RccAuth): { iCodCidade: number; stLoginUser: string; stSenhaUser: string } {
  const city = Number.parseInt(auth.cityCode, 10);
  if (!Number.isInteger(city) || city < 0) throw new RccArgumentError('autenticação: código da prefeitura inválido');
  return { iCodCidade: city, stLoginUser: auth.username, stSenhaUser: auth.password };
}
