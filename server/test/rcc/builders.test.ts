import { describe, expect, it } from 'vitest';
import { emitirCtrSchema, type EmitirCtrInput } from '@shared/contracts';
import {
  buildEnviaBasculanteCall,
  buildEnviaCacambaCall,
  buildRetirarCacambaCall,
  buildSolicitaCall,
} from '../../src/rcc/builders';
import { buildEnvelope } from '../../src/rcc/soap/envelope';

const AUTH = { iCodCidade: 3, stLoginUser: 'u', stSenhaUser: 's' };

const base = {
  tipoVeiculo: 66,
  classificacao: 1,
  ggTipo: 1 as const,
  gerador: {
    documento: '529.982.247-25',
    nome: '  Gerador   Exemplo ',
    email: ' g@example.com ',
    endereco: { cep: '01001000', rua: 'Rua A', numero: '10', complemento: '', bairro: 'Centro', cidade: 'São Paulo' },
  },
  obra: { cep: '01001-000', rua: 'Rua B', numero: 'S/N', complemento: 'Lote 2', bairro: 'Sé', cidade: 'São Paulo' },
};

const parse = (extra: Record<string, unknown>): EmitirCtrInput => emitirCtrSchema.parse({ ...base, ...extra });

describe('escolha do método de emissão', () => {
  it('simples → SolicitaCTR, com classe e volume inteiros', () => {
    const call = buildSolicitaCall(parse({ modo: 'simples', residuos: [{ classe: 1, volume: 4 }] }));
    expect(call.spec.name).toBe('SolicitaCTR');
    expect(call.args).toMatchObject({ iClasse: 1, ivolume: 4, iTipoVeiculo: 66, iClassificacao: 1, iGGTipo: 1 });
  });

  it('multiplos → SolicitaCTR_MultiplosResiduos, com listas pareadas', () => {
    const call = buildSolicitaCall(parse({ modo: 'multiplos', residuos: [{ classe: 1, volume: 3 }, { classe: 2, volume: 2.5 }] }));
    expect(call.spec.name).toBe('SolicitaCTR_MultiplosResiduos');
    expect(call.args).toMatchObject({ iClasse: [1, 2], ivolume: [3, 2.5] });
  });

  it('pgrcc → SolicitaCTR_PGRCC, com número do PGRCC e local vazio quando não informado', () => {
    const call = buildSolicitaCall(parse({ modo: 'pgrcc', numeroPgrcc: 12345, residuos: [{ classe: 1, volume: 4 }] }));
    expect(call.spec.name).toBe('SolicitaCTR_PGRCC');
    expect(call.args).toMatchObject({ NumeroPGRCC: 12345, CTR_LocalEstacionamento: '', iClasse: [1], ivolume: [4] });
  });

  it('local com um resíduo → SolicitaCTR_Local (volume pode ser decimal)', () => {
    const call = buildSolicitaCall(parse({ modo: 'local', localEstacionamento: 'Via Pública', residuos: [{ classe: 3, volume: 4.5 }] }));
    expect(call.spec.name).toBe('SolicitaCTR_Local');
    expect(call.args).toMatchObject({ iClasse: 3, ivolume: 4.5, CTR_LocalEstacionamento: 'Via Pública' });
  });

  it('local com vários resíduos → SolicitaCTR_LocalMultiplosResiduos', () => {
    const call = buildSolicitaCall(parse({ modo: 'local', localEstacionamento: 'Canteiro de Obra', residuos: [{ classe: 1, volume: 1 }, { classe: 2, volume: 2 }] }));
    expect(call.spec.name).toBe('SolicitaCTR_LocalMultiplosResiduos');
  });
});

describe('formato dos campos enviados', () => {
  const call = buildSolicitaCall(parse({ modo: 'simples', residuos: [{ classe: 1, volume: 4 }] }));

  it('CPF/CNPJ só com dígitos; CEP no formato 99999-999; textos sem espaços sobrando', () => {
    expect(call.args['GG_CPF']).toBe('52998224725');
    expect(call.args['GG_Endereco_CEP']).toBe('01001-000');
    expect(call.args['CTR_CEP']).toBe('01001-000');
    expect(call.args['GG_Nome']).toBe('Gerador Exemplo');
    expect(call.args['GG_Email']).toBe('g@example.com');
    expect(call.args['CTR_Num']).toBe('S/N');
  });

  it('CNPJ alfanumérico mantém as letras em maiúsculas', () => {
    const c = buildSolicitaCall(parse({ modo: 'simples', residuos: [{ classe: 1, volume: 4 }], gerador: { ...base.gerador, documento: '12.abc.345/01de-35' } }));
    expect(c.args['GG_CPF']).toBe('12ABC34501DE35');
  });

  it('todo método de emissão gera um envelope válido (nenhum parâmetro obrigatório fica de fora)', () => {
    const modos: Array<Record<string, unknown>> = [
      { modo: 'simples', residuos: [{ classe: 1, volume: 4 }] },
      { modo: 'multiplos', residuos: [{ classe: 1, volume: 4 }, { classe: 2, volume: 1.5 }] },
      { modo: 'pgrcc', numeroPgrcc: 7, residuos: [{ classe: 1, volume: 4 }] },
      { modo: 'local', localEstacionamento: 'Via Pública', residuos: [{ classe: 1, volume: 4 }] },
      { modo: 'local', localEstacionamento: 'Via Pública', residuos: [{ classe: 1, volume: 4 }, { classe: 2, volume: 2 }] },
    ];
    for (const m of modos) {
      const c = buildSolicitaCall(parse(m));
      expect(() => buildEnvelope(c.spec, { ...AUTH, ...c.args })).not.toThrow();
    }
  });
});

describe('envio, retirada e basculante', () => {
  it('enviar caçamba: sem local → EnviaCacambaObra; com local → EnviaCacambaObra_Local', () => {
    const input = { numeroCtr: ' TS-1 ', dataEnvio: '01/12/2026', placa: 'abc1234', identificacaoCacamba: ' 12  ' };
    const sem = buildEnviaCacambaCall(input);
    expect(sem.spec.name).toBe('EnviaCacambaObra');
    expect(sem.args).toEqual({ stNumeroCTR: 'TS-1', stDataEnvio: '01/12/2026', stPlacaVeiculo: 'ABC-1234', stIDentificacaoCacamba: '12' });
    const com = buildEnviaCacambaCall({ ...input, localEstacionamento: 'Canteiro de Obra' });
    expect(com.spec.name).toBe('EnviaCacambaObra_Local');
    expect(com.args['stLocalEstacionamento']).toBe('Canteiro de Obra');
    for (const c of [sem, com]) expect(() => buildEnvelope(c.spec, { ...AUTH, ...c.args })).not.toThrow();
  });

  it('retirar caçamba e basculante usam idDestino inteiro', () => {
    const retirar = buildRetirarCacambaCall({ numeroCtr: 'TS-1', dataRetirada: '02/12/2026', placa: 'ABC1D23', destino: 1071, confirmado: true });
    expect(retirar.spec.name).toBe('RetirarCacambaObra');
    expect(retirar.args).toMatchObject({ stDataRetirada: '02/12/2026', stPlacaVeiculo: 'ABC-1D23', idDestino: 1071 });
    const basculante = buildEnviaBasculanteCall({ numeroCtr: 'TS-1', dataEnvio: '02/12/2026', placa: 'ABC-1234', destino: 10 });
    expect(basculante.spec.name).toBe('EnviaBasculante');
    for (const c of [retirar, basculante]) expect(() => buildEnvelope(c.spec, { ...AUTH, ...c.args })).not.toThrow();
  });
});
