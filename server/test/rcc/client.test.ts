import { describe, expect, it } from 'vitest';
import { emitirCtrSchema, type EmitirCtrInput } from '@shared/contracts';
import { isRccError, RccError } from '../../src/rcc/errors';
import { RccArgumentError } from '../../src/rcc/soap/envelope';
import { fixture } from '../helpers/fixtures';
import { AUTH, hang, makeClient, networkError, rccCode, xmlResponse } from '../helpers/rcc-harness';

async function falha(promise: Promise<unknown>): Promise<RccError> {
  try {
    await promise;
  } catch (error) {
    if (isRccError(error)) return error;
    throw error;
  }
  throw new Error('a chamada deveria ter falhado');
}

describe('RccClient: leituras', () => {
  it('ListaPrefeituras não envia credenciais', async () => {
    const { client, calls } = makeClient(() => xmlResponse(fixture('ListaPrefeituras.xml')));
    const lista = await client.listaPrefeituras();
    expect(lista.length).toBeGreaterThan(5);
    expect(calls[0]?.body).not.toContain('stLoginUser');
    expect(calls[0]?.body).not.toContain('iCodCidade');
  });

  it('login: converte o código da prefeitura ("03") em inteiro e devolve a lista', async () => {
    const { client, calls } = makeClient(() => xmlResponse(fixture('ListaClassificacao.xml')));
    const opcoes = await client.verificarLogin(AUTH);
    expect(opcoes).toHaveLength(1);
    expect(calls[0]?.method).toBe('ListaClassificacao');
    expect(calls[0]?.body).toContain('<iCodCidade>3</iCodCidade>');
  });

  it('usuário não localizado (02) vira erro de credenciais com o texto oficial', async () => {
    const { client } = makeClient(() => xmlResponse(rccCode('ListaClassificacao', '02', 'Usuário não localizado')));
    const erro = await falha(client.verificarLogin(AUTH));
    expect(erro).toMatchObject({ kind: 'credenciais', code: '02', officialMessage: 'Usuário não localizado', uncertain: false });
  });

  it('login: 01, 02 e 03 valem como credenciais PELO CÓDIGO, mesmo que o RCC mude o texto da mensagem', async () => {
    for (const code of ['01', '02', '03']) {
      const { client } = makeClient(() => xmlResponse(rccCode('ListaClassificacao', code, 'Texto novo que o RCC passou a usar')));
      const erro = await falha(client.verificarLogin(AUTH));
      expect(erro).toMatchObject({ kind: 'credenciais', code, method: 'ListaClassificacao', uncertain: false });
    }
  });

  it('login: outros códigos não viram credenciais (04 é negócio, 99 é indisponibilidade)', async () => {
    const quatro = makeClient(() => xmlResponse(rccCode('ListaClassificacao', '04', 'Algo qualquer')));
    expect(await falha(quatro.client.verificarLogin(AUTH))).toMatchObject({ kind: 'negocio', code: '04' });
    const noventaENove = makeClient(() => xmlResponse(fixture('erro-99-conexao.xml')));
    expect(await falha(noventaENove.client.verificarLogin(AUTH))).toMatchObject({ kind: 'indisponivel', code: '99' });
  });

  it('já nas ESCRITAS o texto continua decidindo: 02 "CTR não localizada" é erro de negócio e não desloga ninguém', async () => {
    const { client } = makeClient(() => xmlResponse(rccCode('EnviaCacambaObra', '02', 'CTR não localizada')));
    expect(await falha(client.enviaCacambaObra(AUTH, envio))).toMatchObject({ kind: 'negocio', code: '02', method: 'EnviaCacambaObra' });
  });

  it('o mesmo código em outro método tem outro significado: 04 em ConsultarCTR é CTR inválida, não endereço', async () => {
    const { client } = makeClient(() => xmlResponse(fixture('ConsultarCTR-erro-04-numero-invalido.xml')));
    const erro = await falha(client.consultarCtr(AUTH, 'ZZ-0'));
    expect(erro).toMatchObject({ kind: 'negocio', code: '04', method: 'ConsultarCTR', officialMessage: 'Número da CTR inválido' });
  });

  it('ConsultarCTR com sucesso devolve o texto de <link>', async () => {
    const { client } = makeClient(() => xmlResponse(fixture('ConsultarCTR-sucesso.xml')));
    const { link } = await client.consultarCtr(AUTH, 'TS-00000001');
    expect(link).toContain('ImprimeCTR.aspx');
  });

  it('código 99 em leitura é indisponibilidade, e não é "incerto"', async () => {
    const { client } = makeClient(() => xmlResponse(fixture('erro-99-conexao.xml')));
    const erro = await falha(client.listaClassificacao(AUTH));
    expect(erro).toMatchObject({ kind: 'indisponivel', code: '99', uncertain: false });
  });

  it('consultaCtrs: devolve o grupo do filtro e exige situação válida (o RCC aceita qualquer texto em silêncio)', async () => {
    const { client, calls } = makeClient(() => xmlResponse(fixture('ConsultaCTRs-situacao-01.xml')));
    const ctrs = await client.consultaCtrs(AUTH, { situacao: '01' });
    expect(ctrs.every((c) => c.status === '01')).toBe(true);
    expect(calls[0]?.body).toContain('<stStatus>01</stStatus>');

    await expect(client.consultaCtrs(AUTH, {})).rejects.toBeInstanceOf(RccArgumentError);
    await expect(client.consultaCtrs(AUTH, { situacao: '09' as never })).rejects.toBeInstanceOf(RccArgumentError);
    expect(calls).toHaveLength(1); // as chamadas inválidas nem saem da máquina
  });

  it('consultaCtrs por número: status vazio no pedido (o RCC ignora o filtro de situação com número)', async () => {
    const { client, calls } = makeClient(() => xmlResponse(fixture('ConsultaCTRs-situacao-03.xml')));
    const ctrs = await client.consultaCtrs(AUTH, { situacao: '01', numero: ' TS-00000001 ' });
    expect(calls[0]?.body).toContain('<stStatus></stStatus>');
    expect(calls[0]?.body).toContain('<stNumeroCTR>TS-00000001</stNumeroCTR>');
    expect(ctrs.every((c) => c.status === '03')).toBe(true); // deduzido do texto "Recebida Sem Divergência"
  });

  it('listaMtrs', async () => {
    const { client } = makeClient(() => xmlResponse(fixture('ListaMTRs.xml')));
    expect((await client.listaMtrs(AUTH)).filter((m) => m.tipo === 'ctr')).toHaveLength(3);
  });
});

describe('RccClient: falhas de transporte em leitura', () => {
  it('queda de conexão (ECONNRESET) tem UMA nova tentativa', async () => {
    let n = 0;
    const { client, calls } = makeClient(() => {
      n += 1;
      if (n === 1) throw networkError('ECONNRESET');
      return xmlResponse(fixture('ListaClassificacao.xml'));
    });
    expect(await client.listaClassificacao(AUTH)).toHaveLength(1);
    expect(calls).toHaveLength(2);
  });

  it('se a segunda tentativa também falha, o erro é de indisponibilidade (sem mais tentativas)', async () => {
    const { client, calls } = makeClient(() => {
      throw networkError('ECONNRESET');
    });
    const erro = await falha(client.listaClassificacao(AUTH));
    expect(erro).toMatchObject({ kind: 'indisponivel', uncertain: false });
    expect(calls).toHaveLength(2);
  });

  it('HTTP 503 em leitura: segunda tentativa; 500 com SOAP Fault: sem nova tentativa', async () => {
    const a = makeClient(() => xmlResponse('<html>503</html>', 503, 'text/html'));
    expect((await falha(a.client.listaClassificacao(AUTH))).kind).toBe('indisponivel');
    expect(a.calls).toHaveLength(2);

    const b = makeClient(() => xmlResponse(fixture('soap-fault-metodo-inexistente.xml'), 500));
    const erro = await falha(b.client.listaClassificacao(AUTH));
    expect(erro).toMatchObject({ kind: 'indisponivel', uncertain: false });
    expect(erro.detail).toContain('SOAP Fault');
    expect(b.calls).toHaveLength(1);
  });

  it('tempo esgotado em leitura: erro de timeout, sem repetir (40 s × 2 seria tempo demais para o usuário)', async () => {
    const { client, calls } = makeClient(hang, { transport: { readTimeoutMs: 30 } });
    const erro = await falha(client.listaClassificacao(AUTH));
    expect(erro).toMatchObject({ kind: 'timeout', uncertain: false });
    expect(calls).toHaveLength(1);
  });

  it('resposta que não é XML vira erro de protocolo', async () => {
    const { client } = makeClient(() => xmlResponse('<html>captive portal</html>', 200, 'text/html'));
    expect((await falha(client.listaClassificacao(AUTH))).kind).toBe('protocolo');
  });

  it('resposta maior que o limite é recusada, com ou sem content-length', async () => {
    const grande = 'x'.repeat(5_000);
    const a = makeClient(() => xmlResponse(grande), { transport: { maxResponseBytes: 1_000 } });
    expect((await falha(a.client.listaClassificacao(AUTH))).kind).toBe('protocolo');

    const semLength = () =>
      new Response(new ReadableStream({ start: (c) => { c.enqueue(new TextEncoder().encode(grande)); c.close(); } }), {
        status: 200,
        headers: { 'content-type': 'text/xml' },
      });
    const b = makeClient(semLength, { transport: { maxResponseBytes: 1_000 } });
    expect((await falha(b.client.listaClassificacao(AUTH))).kind).toBe('protocolo');
  });
});

const emissao: EmitirCtrInput = emitirCtrSchema.parse({
  modo: 'simples',
  tipoVeiculo: 66,
  classificacao: 1,
  residuos: [{ classe: 1, volume: 4 }],
  ggTipo: 1,
  gerador: { documento: '529.982.247-25', nome: 'Gerador Exemplo', email: '', endereco: { cep: '01001-000', rua: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'São Paulo' } },
  obra: { cep: '01001-000', rua: 'Rua B', numero: '20', bairro: 'Centro', cidade: 'São Paulo' },
});

const envio = { numeroCtr: 'TS-00000001', dataEnvio: '01/12/2026', placa: 'abc1d23', identificacaoCacamba: '10' };

describe('RccClient: escritas', () => {
  it('emissão com sucesso devolve número e id lidos da resposta oficial', async () => {
    const { client, calls } = makeClient(() =>
      xmlResponse(`<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><SolicitaCTRResponse xmlns="http://tempuri.org/"><SolicitaCTRResult><resultado xmlns=""><codigo>00</codigo><mensagem>Processamento ocorreu com sucesso</mensagem><numero_CTR>TS-00000042</numero_CTR><ID_CTR>9042</ID_CTR></resultado></SolicitaCTRResult></SolicitaCTRResponse></soap:Body></soap:Envelope>`),
    );
    const r = await client.solicitaCtr(AUTH, emissao);
    expect(r).toMatchObject({ codigo: '00', numeroCtr: 'TS-00000042', idCtr: '9042' });
    expect(calls[0]?.method).toBe('SolicitaCTR');
  });

  it('código de negócio na emissão: erro com o código DESTE método (13 = CPF/CNPJ do gerador)', async () => {
    const { client } = makeClient(() => xmlResponse(rccCode('SolicitaCTR', '13', 'CPF ou CNPJ do Gerador Inválido')));
    const erro = await falha(client.solicitaCtr(AUTH, emissao));
    expect(erro).toMatchObject({ kind: 'negocio', code: '13', uncertain: false });
  });

  it('EnviaCacambaObra normaliza a placa Mercosul com hífen e usa o método com local quando há local', async () => {
    const { client, calls } = makeClient((c) => xmlResponse(rccCode(c.method, '00', 'Processamento ocorreu com sucesso')));
    await client.enviaCacambaObra(AUTH, envio);
    expect(calls[0]?.method).toBe('EnviaCacambaObra');
    expect(calls[0]?.body).toContain('<stPlacaVeiculo>ABC-1D23</stPlacaVeiculo>');

    await client.enviaCacambaObra(AUTH, { ...envio, localEstacionamento: 'Via Pública' });
    expect(calls[1]?.method).toBe('EnviaCacambaObra_Local');
    expect(calls[1]?.body).toContain('<stLocalEstacionamento>Via Pública</stLocalEstacionamento>');
  });

  it('escrita que estoura o tempo é INCERTA e não é repetida', async () => {
    const { client, calls } = makeClient(hang, { transport: { writeTimeoutMs: 30 } });
    const erro = await falha(client.enviaCacambaObra(AUTH, envio));
    expect(erro).toMatchObject({ kind: 'timeout', uncertain: true });
    expect(calls).toHaveLength(1);
  });

  it('queda de conexão depois do envio é incerta; falha antes do envio (conexão recusada) não é', async () => {
    const reset = makeClient(() => { throw networkError('ECONNRESET'); });
    expect(await falha(reset.client.enviaCacambaObra(AUTH, envio))).toMatchObject({ kind: 'indisponivel', uncertain: true });
    expect(reset.calls).toHaveLength(1);

    const recusada = makeClient(() => { throw networkError('ECONNREFUSED'); });
    expect(await falha(recusada.client.enviaCacambaObra(AUTH, envio))).toMatchObject({ kind: 'indisponivel', uncertain: false });
  });

  it('SOAP Fault e HTTP 5xx em escrita: incerto (o servidor pode ter gravado antes de falhar)', async () => {
    const fault = makeClient(() => xmlResponse(fixture('soap-fault-metodo-inexistente.xml'), 500));
    expect((await falha(fault.client.enviaCacambaObra(AUTH, envio))).uncertain).toBe(true);
    const http = makeClient(() => xmlResponse('erro', 502, 'text/html'));
    const erro = await falha(http.client.enviaCacambaObra(AUTH, envio));
    expect(erro.uncertain).toBe(true);
    expect(http.calls).toHaveLength(1);
  });

  it('código 99 em escrita também é incerto', async () => {
    const { client } = makeClient(() => xmlResponse(rccCode('EnviaCacambaObra', '99', 'Erro na conexao ou sistema indisponivel')));
    expect(await falha(client.enviaCacambaObra(AUTH, envio))).toMatchObject({ kind: 'indisponivel', code: '99', uncertain: true });
  });

  it('respostas REAIS do RCC a escritas: 02 "CTR não localizada" e 03 "caçamba não numérica" são negócio, não login', async () => {
    const ctr = makeClient(() => xmlResponse(fixture('EnviaCacambaObra-erro-02-ctr-nao-localizada.xml')));
    expect(await falha(ctr.client.enviaCacambaObra(AUTH, envio))).toMatchObject({ kind: 'negocio', code: '02', officialMessage: 'CTR não localizada', uncertain: false });

    const cacamba = makeClient(() => xmlResponse(fixture('EnviaCacambaObra-erro-03-cacamba-nao-numerica.xml')));
    expect(await falha(cacamba.client.enviaCacambaObra(AUTH, envio))).toMatchObject({ kind: 'negocio', code: '03' });

    const placa = makeClient(() => xmlResponse(fixture('EnviaCacambaObra-erro-07-placa.xml')));
    expect(await falha(placa.client.enviaCacambaObra(AUTH, envio))).toMatchObject({ kind: 'negocio', code: '07' });

    const retirar = makeClient(() => xmlResponse(fixture('RetirarCacambaObra-erro-04-ctr-nao-localizada.xml')));
    expect(await falha(retirar.client.retirarCacambaObra(AUTH, { numeroCtr: 'ZZ-0', dataRetirada: '02/12/2026', placa: 'TST-0000', destino: 1, confirmado: true }))).toMatchObject({
      kind: 'negocio',
      code: '04',
    });
  });

  it('EnviaBasculante com CTR inexistente: o RCC devolve SOAP Fault (defeito do serviço); fica incerto e sem stack trace', async () => {
    const { client } = makeClient(() => xmlResponse(fixture('EnviaBasculante-fault-ctr-inexistente.xml'), 500));
    const erro = await falha(client.enviaBasculante(AUTH, { numeroCtr: 'ZZ-0', dataEnvio: '02/12/2026', placa: 'TST-0000', destino: 1 }));
    expect(erro).toMatchObject({ kind: 'indisponivel', uncertain: true });
    expect(erro.detail).toContain('SOAP Fault');
    expect(erro.detail).not.toContain('stack trace');
    expect(erro.officialMessage).toBeNull();
  });

  it('um código de negócio é uma recusa clara: não é incerto', async () => {
    const { client } = makeClient(() => xmlResponse(rccCode('EnviaCacambaObra', '09', 'CTR já consta como em obra')));
    expect(await falha(client.enviaCacambaObra(AUTH, envio))).toMatchObject({ kind: 'negocio', code: '09', uncertain: false });
  });
});

describe('RccClient: exclusão (método não documentado, desativado por padrão)', () => {
  it('com a trava desligada não faz nenhuma chamada de rede', async () => {
    const { client, calls } = makeClient(() => xmlResponse(rccCode('ExcluiCTR', '00', 'ok')));
    const erro = await falha(client.excluiCtr(AUTH, { numeroCtr: 'TS-1', motivo: 'teste' }));
    expect(erro.kind).toBe('negocio');
    expect(calls).toHaveLength(0);
  });

  it('com a trava ligada envia número e motivo na ordem do WSDL', async () => {
    const { client, calls } = makeClient(() => xmlResponse(rccCode('ExcluiCTR', '00', 'ok')), { allowDelete: true });
    await client.excluiCtr(AUTH, { numeroCtr: 'TS-1', motivo: ' digitado errado ' });
    const body = calls[0]?.body ?? '';
    expect(body.indexOf('<stNumeroCTR>')).toBeLessThan(body.indexOf('<stMotivoAlteracao>'));
    expect(body).toContain('<stMotivoAlteracao>digitado errado</stMotivoAlteracao>');
  });
});

describe('RccClient: segredos e concorrência', () => {
  it('nenhum log contém usuário, senha ou parâmetros, nem em caso de erro', async () => {
    const logs: unknown[] = [];
    const logger = { info: (f: object, m: string) => logs.push([f, m]), warn: (f: object, m: string) => logs.push([f, m]) };
    const ok = makeClient(() => xmlResponse(fixture('ListaClassificacao.xml')), { logger });
    await ok.client.listaClassificacao(AUTH);
    const ruim = makeClient(() => xmlResponse(rccCode('ListaClassificacao', '03', 'Senha informada é inválida')), { logger });
    await falha(ruim.client.listaClassificacao(AUTH));
    const queda = makeClient(() => { throw networkError('ECONNRESET'); }, { logger });
    await falha(queda.client.enviaCacambaObra(AUTH, envio));

    const texto = JSON.stringify(logs);
    expect(logs.length).toBeGreaterThanOrEqual(3);
    expect(texto).not.toContain('senha-teste');
    expect(texto).not.toContain('usuario-teste');
    expect(texto).not.toContain('TS-00000001');
    expect(texto).toContain('ListaClassificacao');
  });

  it('mensagens de erro nunca carregam a senha', async () => {
    const { client } = makeClient(() => { throw networkError('ECONNRESET'); });
    const erro = await falha(client.enviaCacambaObra(AUTH, envio));
    expect(`${erro.message} ${erro.detail ?? ''} ${erro.stack ?? ''}`).not.toContain('senha-teste');
  });

  it('limita as chamadas simultâneas ao RCC', async () => {
    let ativas = 0;
    let pico = 0;
    const { client } = makeClient(
      async () => {
        ativas += 1;
        pico = Math.max(pico, ativas);
        await new Promise((r) => setTimeout(r, 15));
        ativas -= 1;
        return xmlResponse(fixture('ListaClassificacao.xml'));
      },
      { maxConcurrent: 2 },
    );
    await Promise.all(Array.from({ length: 8 }, () => client.listaClassificacao(AUTH)));
    expect(pico).toBe(2);
  });

  it('fila cheia vira erro "limite", não trava', async () => {
    const { Semaphore } = await import('../../src/lib/semaphore');
    const s = new Semaphore({ max: 1, maxQueue: 1, waitTimeoutMs: 1000 });
    const gate = new Promise<void>((r) => setTimeout(r, 40));
    const a = s.run(() => gate);
    const b = s.run(() => gate);
    await expect(s.run(() => gate)).rejects.toThrow(/Fila/);
    await Promise.all([a, b]);
  });
});
