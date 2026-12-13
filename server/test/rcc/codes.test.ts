import { describe, expect, it } from 'vitest';
import { lookupCode, RCC_CODES, resolveCode } from '../../src/rcc/codes';
import { METHODS } from '../../src/rcc/soap/methods';

describe('resolveCode: o texto oficial manda (o serviço real reaproveita 02 e 03)', () => {
  it('EnviaCacambaObra devolve 02 "CTR não localizada": é negócio, NÃO é erro de login', () => {
    const info = resolveCode('EnviaCacambaObra', '02', 'CTR não localizada');
    expect(info?.kind).toBe('negocio');
    expect(info?.campo).toBe('numeroCtr');
  });

  it('EnviaCacambaObra devolve 03 para caçamba não numérica: é negócio, NÃO é senha inválida', () => {
    const info = resolveCode('EnviaCacambaObra', '03', 'O número da Caçamba deve conter apenas dígitos numéricos.');
    expect(info?.kind).toBe('negocio');
    expect(info?.campo).toBe('identificacaoCacamba');
    expect(resolveCode('EnviaCacambaObra_Local', '03', 'Por favor, informe o número da Caçamba.')?.campo).toBe('identificacaoCacamba');
  });

  it('as mensagens de login continuam sendo credenciais', () => {
    expect(resolveCode('ListaClassificacao', '02', 'Usuário não localizado')?.kind).toBe('credenciais');
    expect(resolveCode('ListaClassificacao', '03', 'Senha informada é inválida')?.kind).toBe('credenciais');
    expect(resolveCode('EnviaCacambaObra', '03', 'Senha informada é inválida')?.kind).toBe('credenciais');
    expect(resolveCode('ListaClassificacao', '01', 'Cidade Não Localizada')?.kind).toBe('credenciais');
  });

  it('sem texto, vale a tabela do método', () => {
    expect(resolveCode('ListaClassificacao', '03', null)?.kind).toBe('credenciais');
  });

  it('texto desconhecido com código de login vira "negócio desconhecido" (undefined), sem inventar explicação', () => {
    expect(resolveCode('SolicitaCTR', '03', 'Qualquer outra coisa que o RCC invente')).toBeUndefined();
  });

  it('placa inválida (texto real do RCC) aponta para o campo da placa e ensina o formato Mercosul com hífen', () => {
    const real = 'Placa de veículo inválida, utilize o formado (AAA-9X99). Sendo X letra ou número. Obs: Utilize hífen mesmo sendo placas MercoSul.';
    const info = resolveCode('EnviaBasculante', '07', real);
    expect(info?.campo).toBe('placa');
    expect(info?.orientacao).toMatch(/ABC-1D23/);
  });

  it('textos reais de EnviaCacambaObra_Local: máximo de 5 dígitos e local inválido (código 16, fora da tabela)', () => {
    const cinco = resolveCode('EnviaCacambaObra_Local', '03', 'Por favor, informe o número da Caçamba com o máximo de 5 dígitos.');
    expect(cinco?.titulo).toBe('Número da caçamba inválido');
    expect(cinco?.orientacao).toMatch(/5 dígitos/);
    const local = resolveCode('EnviaCacambaObra_Local', '16', "Local de Estacionamento inválido. Utilize 'Via Pública' ou 'Canteiro de Obra'.");
    expect(local?.campo).toBe('localEstacionamento');
  });

  it('o 04 de RetirarCacambaObra segue a tabela documentada', () => {
    expect(resolveCode('RetirarCacambaObra', '04', 'CTR não localizada')?.campo).toBe('numeroCtr');
  });
});

describe('códigos de retorno por método', () => {
  it('todo método do catálogo tem a sua tabela', () => {
    for (const name of Object.keys(METHODS)) expect(RCC_CODES[name], name).toBeDefined();
  });

  it('o mesmo código muda de significado entre métodos (nunca generalizado)', () => {
    const textos = [
      lookupCode('SolicitaCTR', '04')?.oficial,
      lookupCode('EnviaCacambaObra', '04')?.oficial,
      lookupCode('ConsultarCTR', '04')?.oficial,
      lookupCode('RetirarCacambaObra', '04')?.oficial,
    ];
    expect(textos[0]).toMatch(/Endereço incompleto/);
    expect(textos[1]).toBe('CTR não localizada');
    expect(textos[2]).toMatch(/não pertence/);
    expect(new Set(textos.slice(0, 3)).size).toBe(3);
  });

  it('consultas simples não conhecem códigos de emissão', () => {
    expect(lookupCode('ListaClassificacao', '13')).toBeUndefined();
    expect(lookupCode('ConsultaCTRs', '04')).toBeUndefined();
  });

  it('ExcluiCTR só tem o que foi observado: 01 e 99; o resto é "negócio desconhecido"', () => {
    expect(lookupCode('ExcluiCTR', '01')?.kind).toBe('credenciais');
    expect(lookupCode('ExcluiCTR', '99')?.kind).toBe('indisponivel');
    expect(lookupCode('ExcluiCTR', '00')).toBeUndefined();
    expect(lookupCode('ExcluiCTR', '04')).toBeUndefined();
  });

  it('só 01, 02 e 03 são erros de credenciais, e só 99 é indisponibilidade', () => {
    for (const [method, table] of Object.entries(RCC_CODES)) {
      for (const [code, info] of Object.entries(table)) {
        if (info.kind === 'credenciais') expect(['01', '02', '03'], `${method} ${code}`).toContain(code);
        if (info.kind === 'indisponivel') expect(code, method).toBe('99');
      }
    }
  });

  it('cada código documentado traz título e orientação em linguagem simples', () => {
    for (const table of Object.values(RCC_CODES)) {
      for (const info of Object.values(table)) {
        expect(info.titulo.length).toBeGreaterThan(3);
        expect(info.orientacao.length).toBeGreaterThan(10);
        expect(info.orientacao).not.toMatch(/exception|stack|null reference/i);
      }
    }
  });

  it('o texto observado para cidade inexistente (01) e a orientação de login não revelam qual campo errou', () => {
    expect(lookupCode('ListaClassificacao', '02')?.titulo).toBe(lookupCode('ListaClassificacao', '03')?.titulo);
  });
});
