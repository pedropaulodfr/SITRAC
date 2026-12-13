import { describe, expect, it } from 'vitest';
import { CTR_STATUS, CTR_STATUS_CODES, isCtrStatusCode, statusFromDescription } from './status';

describe('situações da CTR', () => {
  it('são sete, de 00 a 06, com nomes oficiais do briefing', () => {
    expect(CTR_STATUS_CODES).toEqual(['00', '01', '02', '03', '04', '05', '06']);
    expect(CTR_STATUS['00'].label).toBe('Pendente de envio');
    expect(CTR_STATUS['03'].label).toBe('Baixada sem divergência');
    expect(CTR_STATUS['05'].label).toBe('Baixada com inservível');
    expect(CTR_STATUS['06'].label).toBe('Recusada');
  });

  it('isCtrStatusCode', () => {
    expect(isCtrStatusCode('06')).toBe(true);
    expect(isCtrStatusCode('07')).toBe(false);
    expect(isCtrStatusCode('1')).toBe(false);
    expect(isCtrStatusCode(1)).toBe(false);
  });

  it('textos reais do RCC (observados em 2026-12-12) apontam para o grupo certo', () => {
    expect(statusFromDescription('Pendente')).toBe('00');
    expect(statusFromDescription('Pendente de Retirada da Obra')).toBe('01');
    expect(statusFromDescription('Em Obra')).toBe('01');
    expect(statusFromDescription('Em trânsito ao Destino Final')).toBe('02');
    expect(statusFromDescription('Não entregue ao destino final')).toBe('02');
    expect(statusFromDescription('Recebida Sem Divergência')).toBe('03');
    expect(statusFromDescription('Recebida Com Divergência')).toBe('04');
    expect(statusFromDescription('Recusada no Destino Final')).toBe('06');
  });

  it('"Apreendida" aparece nos grupos 01 e 02: sozinho o texto não decide', () => {
    expect(statusFromDescription('Apreendida')).toBeNull();
  });

  it('texto desconhecido ou vazio não é adivinhado', () => {
    expect(statusFromDescription('Situação nova do RCC')).toBeNull();
    expect(statusFromDescription('')).toBeNull();
    expect(statusFromDescription(null)).toBeNull();
    expect(statusFromDescription(undefined)).toBeNull();
  });

  it('aceita o código numérico, com ou sem zero à esquerda', () => {
    expect(statusFromDescription('3')).toBe('03');
    expect(statusFromDescription('06')).toBe('06');
    expect(statusFromDescription('9')).toBeNull();
  });
});
