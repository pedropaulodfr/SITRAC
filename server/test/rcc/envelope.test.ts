import { describe, expect, it } from 'vitest';
import { buildEnvelope, escapeXml, RccArgumentError, sanitizeText } from '../../src/rcc/soap/envelope';
import { METHODS } from '../../src/rcc/soap/methods';

const auth = { iCodCidade: 3, stLoginUser: 'usuario', stSenhaUser: 's3nha' };

describe('buildEnvelope', () => {
  it('envia os parâmetros na ordem do WSDL, mesmo que os argumentos venham embaralhados', () => {
    const xml = buildEnvelope(METHODS.ConsultaCTRs, { stNumeroCTR: '', stStatus: '01', stSenhaUser: 'x', stLoginUser: 'u', iCodCidade: 3 });
    const order = [...xml.matchAll(/<(iCodCidade|stLoginUser|stSenhaUser|stStatus|stNumeroCTR)>/g)].map((m) => m[1]);
    expect(order).toEqual(['iCodCidade', 'stLoginUser', 'stSenhaUser', 'stStatus', 'stNumeroCTR']);
  });

  it('usa SOAP 1.1 e o namespace do serviço', () => {
    const xml = buildEnvelope(METHODS.ListaClassificacao, auth);
    expect(xml).toContain('xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"');
    expect(xml).toContain('<ListaClassificacao xmlns="http://tempuri.org/">');
    expect(xml.startsWith('<?xml version="1.0" encoding="utf-8"?>')).toBe(true);
  });

  it('ListaPrefeituras não leva autenticação', () => {
    expect(buildEnvelope(METHODS.ListaPrefeituras, {})).toContain('<ListaPrefeituras xmlns="http://tempuri.org/"></ListaPrefeituras>');
  });

  it('escapa caracteres especiais e remove os que o XML 1.0 não aceita', () => {
    const xml = buildEnvelope(METHODS.ConsultarCTR, { ...auth, stNumeroCTR: 'A&B<C>"D\'\u0000\u0008' });
    expect(xml).toContain('<stNumeroCTR>A&amp;B&lt;C&gt;&quot;D&apos;</stNumeroCTR>');
  });

  it('texto ausente vira elemento vazio (o RCC trata "" como sem filtro)', () => {
    const xml = buildEnvelope(METHODS.ConsultaCTRs, { ...auth, stStatus: '03' });
    expect(xml).toContain('<stNumeroCTR></stNumeroCTR>');
  });

  it('serializa listas como <int> e <float>, mantendo o pareamento classe × volume', () => {
    const args = {
      ...auth,
      iTipoVeiculo: 66,
      iClassificacao: 1,
      iClasse: [1, 2],
      ivolume: [3, 2.5],
      iGGTipo: 1,
      ...Object.fromEntries(
        METHODS.SolicitaCTR_MultiplosResiduos.params
          .filter((p) => /^(GG_|CTR_)/.test(p.name))
          .map((p) => [p.name, p.name.endsWith('CEP') ? '01001-000' : 'x']),
      ),
    };
    const xml = buildEnvelope(METHODS.SolicitaCTR_MultiplosResiduos, args);
    expect(xml).toContain('<iClasse><int>1</int><int>2</int></iClasse>');
    expect(xml).toContain('<ivolume><float>3</float><float>2.5</float></ivolume>');
  });

  it('formata decimais com ponto e sem notação científica', () => {
    const base = {
      ...auth,
      iTipoVeiculo: 1,
      iClassificacao: 1,
      iClasse: 1,
      iGGTipo: 0,
      ...Object.fromEntries(METHODS.SolicitaCTR_Local.params.filter((p) => /^(GG_|CTR_)/.test(p.name)).map((p) => [p.name, ''])),
    };
    expect(buildEnvelope(METHODS.SolicitaCTR_Local, { ...base, ivolume: 0.1 + 0.2 })).toContain('<ivolume>0.3</ivolume>');
    expect(buildEnvelope(METHODS.SolicitaCTR_Local, { ...base, ivolume: 12.5 })).toContain('<ivolume>12.5</ivolume>');
  });

  it('recusa tipos errados sem vazar o valor na mensagem', () => {
    const run = () => buildEnvelope(METHODS.RetirarCacambaObra, { ...auth, stNumeroCTR: 'X', stDataRetirada: '01/01/2026', stPlacaVeiculo: 'ABC-1234', idDestino: '12abc' });
    expect(run).toThrow(RccArgumentError);
    try {
      run();
    } catch (error) {
      expect(String(error)).toContain('idDestino');
      expect(String(error)).not.toContain('12abc');
    }
  });

  it('recusa inteiro decimal, lista vazia e parâmetro desconhecido', () => {
    expect(() => buildEnvelope(METHODS.RetirarCacambaObra, { ...auth, stNumeroCTR: 'X', stDataRetirada: '', stPlacaVeiculo: '', idDestino: 1.5 })).toThrow(RccArgumentError);
    expect(() => buildEnvelope(METHODS.ConsultarCTR, { ...auth, stNumeroCTR: 'X', extra: 1 })).toThrow(/desconhecido/);
    const vazio = { ...auth, iTipoVeiculo: 1, iClassificacao: 1, iClasse: [], ivolume: [], iGGTipo: 0 };
    expect(() => buildEnvelope(METHODS.SolicitaCTR_MultiplosResiduos, vazio)).toThrow(/lista não vazia/);
  });

  it('a senha só aparece no corpo do envelope, em um único lugar', () => {
    const xml = buildEnvelope(METHODS.ListaClassificacao, auth);
    expect(xml.split('s3nha')).toHaveLength(2);
  });
});

describe('escapeXml / sanitizeText', () => {
  it('escapa os cinco caracteres reservados', () => {
    expect(escapeXml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&apos;');
  });

  it('remove caracteres de controle e surrogates soltos, preservando acentos e emoji válido', () => {
    expect(sanitizeText('  Caçamba\u0001 4m³ \uD83D ')).toBe('Caçamba 4m³');
    expect(sanitizeText('ok 😀')).toBe('ok 😀');
  });
});
