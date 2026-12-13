import { describe, expect, it } from 'vitest';
import { daysSince, describeDays, formatCtrInput, formatLocal, formatPlateInput, formatVolume, oneLineAddress, plural, sentenceCase } from './format';

describe('formatLocal', () => {
  it('converte a data de Brasília do RCC sem mexer no fuso', () => {
    expect(formatLocal('2026-12-01T11:00:00')).toBe('01/12/2026 11:00');
    expect(formatLocal('2026-12-01')).toBe('01/12/2026');
  });
  it('valor ausente ou estranho vira travessão', () => {
    expect(formatLocal(null)).toBe('—');
    expect(formatLocal('ontem')).toBe('—');
  });
});

describe('daysSince', () => {
  // 15h de Brasília do dia 12/12/2026 = 18h UTC
  const agora = new Date('2026-12-12T18:00:00Z');
  it('conta dias de calendário em Brasília', () => {
    expect(daysSince('2026-12-12T08:00:00', agora)).toBe(0);
    expect(daysSince('2026-12-11T23:59:00', agora)).toBe(1);
    expect(daysSince('2023-11-15T10:00:00', agora)).toBe(1123);
  });
  it('perto da meia-noite UTC ainda é "hoje" em Brasília', () => {
    expect(daysSince('2026-12-12T20:00:00', new Date('2026-12-13T01:30:00Z'))).toBe(0);
  });
  it('data futura vira 0 e data inválida vira null', () => {
    expect(daysSince('2027-01-01T00:00:00', agora)).toBe(0);
    expect(daysSince(null, agora)).toBeNull();
  });
  it('descreve em português simples', () => {
    expect(describeDays(0)).toBe('hoje');
    expect(describeDays(1)).toBe('1 dia');
    expect(describeDays(45)).toBe('45 dias');
    expect(describeDays(null)).toBe('sem data');
  });
});

describe('formatVolume / plural / endereço', () => {
  it('usa vírgula decimal e a unidade', () => {
    expect(formatVolume(4, 'm³')).toBe('4 m³');
    expect(formatVolume(2.5, 'm³')).toBe('2,5 m³');
    expect(formatVolume(null, 'm³')).toBe('—');
    expect(formatVolume(4, 'M3')).toBe('4 m³');
    expect(formatVolume(4, null)).toBe('4');
  });
  it('plural', () => {
    expect(plural(1, 'CTR', 'CTRs')).toBe('CTR');
    expect(plural(3, 'CTR', 'CTRs')).toBe('CTRs');
  });
  it('endereço em uma linha ignora pedaços vazios', () => {
    expect(oneLineAddress({ rua: 'Rua A', numero: '10', complemento: '', bairro: 'Centro', cidade: 'Cidade', cep: '01001-000' })).toBe('Rua A, 10 — Centro · Cidade — 01001-000');
    expect(oneLineAddress({ rua: '', numero: '', complemento: '', bairro: '', cidade: '', cep: '' })).toBe('—');
  });
});

describe('entradas digitadas', () => {
  it('placa ganha o hífen e as letras ficam maiúsculas', () => {
    expect(formatPlateInput('abc')).toBe('ABC');
    expect(formatPlateInput('abc1')).toBe('ABC-1');
    expect(formatPlateInput('abc1d23')).toBe('ABC-1D23');
    expect(formatPlateInput('ab c-1234 99')).toBe('ABC-1234');
  });
  it('número de CTR em maiúsculas, sem espaços', () => {
    expect(formatCtrInput(' ab-12345678 ')).toBe('AB-12345678');
    expect(formatCtrInput('ab_12!')).toBe('AB12');
  });
});

describe('sentenceCase', () => {
  it('põe a situação do RCC em frase normal e mantém siglas', () => {
    expect(sentenceCase('Recebida Com Divergência')).toBe('Recebida com divergência');
    // texto todo em maiúsculas não dá para distinguir de sigla: fica como veio
    expect(sentenceCase('RECUSADA NO DESTINO FINAL')).toBe('RECUSADA NO DESTINO FINAL');
    expect(sentenceCase('Pendente de Retirada da Obra')).toBe('Pendente de retirada da obra');
    expect(sentenceCase('Aguardando CTR do Destino')).toBe('Aguardando CTR do destino');
  });
});
