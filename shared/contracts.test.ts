import { describe, expect, it } from 'vitest';
import {
  emitirCtrSchema,
  enviarBasculanteSchema,
  enviarCacambaSchema,
  excluirCtrSchema,
  loginSchema,
  retirarCacambaSchema,
} from './contracts';

const endereco = { cep: '01001-000', rua: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'São Paulo' };
const emissao = {
  modo: 'simples',
  tipoVeiculo: 66,
  classificacao: 1,
  residuos: [{ classe: 1, volume: 4 }],
  ggTipo: 1,
  gerador: { documento: '529.982.247-25', endereco },
  obra: endereco,
};

const mensagens = (input: unknown): string[] => {
  const r = emitirCtrSchema.safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};

describe('login', () => {
  it('exige prefeitura, usuário e senha', () => {
    expect(loginSchema.safeParse({ cityCode: '03', username: 'u', password: 'p' }).success).toBe(true);
    expect(loginSchema.safeParse({ cityCode: '', username: 'u', password: 'p' }).success).toBe(false);
    expect(loginSchema.safeParse({ cityCode: '03', username: ' ', password: 'p' }).success).toBe(false);
    expect(loginSchema.safeParse({ cityCode: '03', username: 'u', password: '' }).success).toBe(false);
  });
});

describe('emissão de CTR: regras por modelo', () => {
  it('aceita a emissão simples válida e preenche os opcionais', () => {
    const r = emitirCtrSchema.parse(emissao);
    expect(r.gerador.nome).toBe('');
    expect(r.obra.complemento).toBe('');
  });

  it('simples: um resíduo, volume inteiro, sem local nem PGRCC', () => {
    expect(mensagens({ ...emissao, residuos: [{ classe: 1, volume: 2.5 }] })).toContain('residuos.0.volume: A CTR convencional só aceita volume inteiro. Para usar vírgula, volte e escolha "CTR com vários resíduos" ou "CTR informando o local".');
    expect(mensagens({ ...emissao, residuos: [{ classe: 1, volume: 1 }, { classe: 2, volume: 1 }] }).join()).toMatch(/único tipo/);
    expect(mensagens({ ...emissao, localEstacionamento: 'Via Pública' }).join()).toMatch(/localEstacionamento/);
  });

  it('múltiplos: volume decimal e classes diferentes, sem repetir classe', () => {
    expect(mensagens({ ...emissao, modo: 'multiplos', residuos: [{ classe: 1, volume: 2.5 }, { classe: 2, volume: 1 }] })).toEqual([]);
    expect(mensagens({ ...emissao, modo: 'multiplos', residuos: [{ classe: 1, volume: 1 }, { classe: 1, volume: 2 }] }).join()).toMatch(/só pode aparecer uma vez/);
  });

  it('PGRCC exige o número', () => {
    expect(mensagens({ ...emissao, modo: 'pgrcc' }).join()).toMatch(/numeroPgrcc/);
    expect(mensagens({ ...emissao, modo: 'pgrcc', numeroPgrcc: 123 })).toEqual([]);
  });

  it('local exige o local, e só os dois textos aceitos pelo RCC', () => {
    expect(mensagens({ ...emissao, modo: 'local' }).join()).toMatch(/localEstacionamento/);
    expect(mensagens({ ...emissao, modo: 'local', localEstacionamento: 'Calçada' }).length).toBeGreaterThan(0);
    expect(mensagens({ ...emissao, modo: 'local', localEstacionamento: 'Canteiro de Obra' })).toEqual([]);
  });

  it('valida documento, CEP, campos obrigatórios e limites', () => {
    expect(mensagens({ ...emissao, gerador: { documento: '111.111.111-11', endereco } }).join()).toMatch(/CPF ou CNPJ inválido/);
    expect(mensagens({ ...emissao, obra: { ...endereco, cep: '123' } }).join()).toMatch(/CEP/);
    expect(mensagens({ ...emissao, obra: { ...endereco, rua: '' } }).join()).toMatch(/Informe a rua/);
    expect(mensagens({ ...emissao, residuos: [] }).join()).toMatch(/ao menos um resíduo/);
    expect(mensagens({ ...emissao, residuos: [{ classe: 1, volume: -1 }] }).join()).toMatch(/maior que zero/);
    expect(mensagens({ ...emissao, ggTipo: 2 }).length).toBeGreaterThan(0);
  });
});

describe('demais operações', () => {
  const base = { numeroCtr: 'SP-00012345', dataEnvio: '01/12/2026', placa: 'abc1d23', identificacaoCacamba: '15' };

  it('enviar caçamba', () => {
    expect(enviarCacambaSchema.safeParse(base).success).toBe(true);
    expect(enviarCacambaSchema.safeParse({ ...base, dataEnvio: '31/02/2026' }).success).toBe(false);
    expect(enviarCacambaSchema.safeParse({ ...base, placa: '123' }).success).toBe(false);
    expect(enviarCacambaSchema.safeParse({ ...base, identificacaoCacamba: ' ' }).success).toBe(false);
    // o RCC só aceita dígitos no número da caçamba (verificado no serviço real)
    expect(enviarCacambaSchema.safeParse({ ...base, identificacaoCacamba: 'C-15' }).success).toBe(false);
    expect(enviarCacambaSchema.safeParse({ ...base, identificacaoCacamba: '1234567890' }).success).toBe(false);
    expect(enviarCacambaSchema.safeParse({ ...base, identificacaoCacamba: '123456789' }).success).toBe(true);
    expect(enviarCacambaSchema.safeParse({ ...base, localEstacionamento: 'Via Pública' }).success).toBe(true);
    // com o local informado o RCC limita o número da caçamba a 5 dígitos (EnviaCacambaObra_Local)
    expect(enviarCacambaSchema.safeParse({ ...base, identificacaoCacamba: '12345', localEstacionamento: 'Via Pública' }).success).toBe(true);
    expect(enviarCacambaSchema.safeParse({ ...base, identificacaoCacamba: '123456', localEstacionamento: 'Via Pública' }).success).toBe(false);
    expect(enviarCacambaSchema.safeParse({ ...base, identificacaoCacamba: '123456' }).success).toBe(true);
    expect(enviarCacambaSchema.safeParse({ ...base, localEstacionamento: 'Calçada' as never }).success).toBe(false);
  });

  it('retirar caçamba exige confirmação e destino', () => {
    const retirar = { numeroCtr: 'SP-1', dataRetirada: '02/12/2026', placa: 'ABC-1234', destino: 12 };
    expect(retirarCacambaSchema.safeParse({ ...retirar, confirmado: true }).success).toBe(true);
    expect(retirarCacambaSchema.safeParse(retirar).success).toBe(false);
    expect(retirarCacambaSchema.safeParse({ ...retirar, confirmado: false }).success).toBe(false);
    expect(retirarCacambaSchema.safeParse({ ...retirar, destino: 0, confirmado: true }).success).toBe(false);
  });

  it('basculante', () => {
    expect(enviarBasculanteSchema.safeParse({ numeroCtr: 'SP-1', dataEnvio: '02/12/2026', placa: 'ABC-1234', destino: 5 }).success).toBe(true);
  });

  it('exclusão exige motivo e confirmação', () => {
    expect(excluirCtrSchema.safeParse({ motivo: 'digitada errada', confirmado: true }).success).toBe(true);
    expect(excluirCtrSchema.safeParse({ motivo: '', confirmado: true }).success).toBe(false);
    expect(excluirCtrSchema.safeParse({ motivo: 'x', confirmado: false }).success).toBe(false);
  });
});

describe('e-mail do gerador', () => {
  const comEmail = (email: unknown) => emitirCtrSchema.safeParse({ ...emissao, gerador: { ...emissao.gerador, email } });

  it('é opcional, mas se vier precisa ter forma de e-mail', () => {
    expect(comEmail(undefined).success).toBe(true);
    expect(comEmail('').success).toBe(true);
    expect(comEmail('gerador@example.com').success).toBe(true);
    expect(comEmail('isto-nao-e-email').success).toBe(false);
  });

  it('um e-mail gigante é recusado na hora (o limite de tamanho não pode deixar a validação do formato rodar em texto enorme)', () => {
    const inicio = performance.now();
    const r = comEmail(`${'a@'.repeat(60_000)}.`);
    expect(r.success).toBe(false);
    expect(performance.now() - inicio).toBeLessThan(500);
  });
});
