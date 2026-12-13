import { describe, expect, it } from 'vitest';
import {
  brDateToIso,
  cepForRcc,
  cleanText,
  documentForRcc,
  formatCep,
  formatDocument,
  isoDateToBr,
  isValidBrDate,
  isValidCep,
  isValidCnpj,
  isValidCpf,
  isValidCpfOrCnpj,
  isValidCtrNumber,
  isValidCityCode,
  isValidEmail,
  isValidPlate,
  normalizePlate,
  parseVolume,
  todayBr,
} from './validators';

describe('CPF e CNPJ', () => {
  it('CPF válido e inválido', () => {
    expect(isValidCpf('529.982.247-25')).toBe(true);
    expect(isValidCpf('52998224725')).toBe(true);
    expect(isValidCpf('529.982.247-24')).toBe(false);
    expect(isValidCpf('111.111.111-11')).toBe(false);
    expect(isValidCpf('123')).toBe(false);
  });

  it('CNPJ numérico', () => {
    expect(isValidCnpj('11.222.333/0001-81')).toBe(true);
    expect(isValidCnpj('11222333000182')).toBe(false);
    expect(isValidCnpj('00000000000000')).toBe(false);
  });

  it('CNPJ alfanumérico (padrão da Receita Federal, 2026)', () => {
    expect(isValidCnpj('12.ABC.345/01DE-35')).toBe(true);
    expect(isValidCnpj('12abc34501de35')).toBe(true);
    expect(isValidCnpj('12.ABC.345/01DE-36')).toBe(false);
  });

  it('documentForRcc e formatDocument', () => {
    expect(documentForRcc('529.982.247-25')).toBe('52998224725');
    expect(documentForRcc('12.abc.345/01de-35')).toBe('12ABC34501DE35');
    expect(formatDocument('52998224725')).toBe('529.982.247-25');
    expect(formatDocument('11222333000181')).toBe('11.222.333/0001-81');
    expect(isValidCpfOrCnpj('abc')).toBe(false);
  });
});

describe('CEP, placa, datas e números', () => {
  it('CEP', () => {
    expect(isValidCep('01001-000')).toBe(true);
    expect(isValidCep('0100100')).toBe(false);
    expect(formatCep('01001000')).toBe('01001-000');
    expect(cepForRcc('01001000')).toBe('01001-000');
    expect(cepForRcc('01001-000')).toBe('01001-000');
  });

  it('placa antiga e Mercosul, sempre com hífen (como os dados reais do RCC)', () => {
    expect(normalizePlate('abc1234')).toBe('ABC-1234');
    expect(normalizePlate('abc-1234')).toBe('ABC-1234');
    expect(normalizePlate('ABC1D23')).toBe('ABC-1D23');
    expect(normalizePlate(' abc 1d23 ')).toBe('ABC-1D23');
    expect(isValidPlate('ABC1D23')).toBe(true);
    expect(isValidPlate('ABC-1D23')).toBe(true);
    expect(isValidPlate('ABC-1234')).toBe(true);
    expect(isValidPlate('AB-12345')).toBe(false);
    expect(isValidPlate('ABCD123')).toBe(false);
    expect(isValidPlate('')).toBe(false);
  });

  it('datas dd/mm/aaaa', () => {
    expect(isValidBrDate('29/02/2028')).toBe(true);
    expect(isValidBrDate('29/02/2027')).toBe(false);
    expect(isValidBrDate('31/04/2026')).toBe(false);
    expect(isValidBrDate('2026-12-01')).toBe(false);
    expect(isoDateToBr('2026-12-25')).toBe('25/12/2026');
    expect(brDateToIso('25/12/2026')).toBe('2026-12-25');
    expect(isoDateToBr('lixo')).toBe('');
  });

  it('todayBr usa o fuso de Brasília, não o do servidor', () => {
    // 02:30 UTC de 13/12 ainda é 23:30 de 12/12 em Brasília (UTC-3).
    expect(todayBr(new Date('2026-12-13T02:30:00Z'))).toBe('12/12/2026');
    expect(todayBr(new Date('2026-12-13T03:30:00Z'))).toBe('13/12/2026');
  });

  it('número de CTR, código de prefeitura e volume', () => {
    expect(isValidCtrNumber('SP-00012345')).toBe(true);
    expect(isValidCtrNumber('<script>')).toBe(false);
    expect(isValidCityCode('03')).toBe(true);
    expect(isValidCityCode('abc')).toBe(false);
    expect(parseVolume('4,5')).toBe(4.5);
    expect(parseVolume('0')).toBeNull();
    expect(parseVolume('x')).toBeNull();
    expect(parseVolume(3)).toBe(3);
  });

  it('cleanText tira controles e espaços repetidos', () => {
    expect(cleanText('  Rua   A\u0001\n B ')).toBe('Rua A B');
  });
});

describe('isValidEmail', () => {
  it('aceita endereços comuns', () => {
    for (const ok of ['a@b.co', 'gerador@example.com', 'nome.sobrenome+filtro@empresa.com.br', 'x@sub.dominio.org']) {
      expect(isValidEmail(ok)).toBe(true);
    }
  });

  it('recusa o que não tem forma de e-mail', () => {
    for (const ruim of ['', 'semarroba', '@dominio.com', 'nome@', 'nome@dominio', 'nome@.com', 'nome@dominio.', 'dois@@dominio.com', 'a@b@c.com', 'com espaço@dominio.com', 'nome@dom inio.com', 'nome@dominio.com\n', 'nome@dominio.com.']) {
      expect(isValidEmail(ruim)).toBe(false);
    }
  });

  it('respeita o tamanho máximo (120 por padrão)', () => {
    const local = 'a'.repeat(110);
    expect(isValidEmail(`${local}@x.com`.slice(0, 120))).toBe(true);
    expect(isValidEmail(`${local}@exemplo.com`)).toBe(false); // 122 caracteres
    expect(isValidEmail('a@b.co', 5)).toBe(false);
  });

  it('texto hostil e enorme é recusado em tempo linear (a regex antiga levava segundos em 40 mil caracteres)', () => {
    const hostis = [`a@${'.'.repeat(40_000)}@`, 'a@'.repeat(50_000), `${'@'.repeat(100_000)}.`, `a@${'.'.repeat(100_000)}`, `${'a'.repeat(100_000)}@${'b'.repeat(100_000)}`, 'a@b'.repeat(50_000) + ' '];
    const inicio = performance.now();
    for (const texto of hostis) expect(isValidEmail(texto)).toBe(false);
    expect(performance.now() - inicio).toBeLessThan(500);
  });
});
