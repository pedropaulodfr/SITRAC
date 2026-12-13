import { describe, expect, it } from 'vitest';
import { isRccError } from '../../src/rcc/errors';
import { itensDo, parseSoapResponse, type RccResultado } from '../../src/rcc/soap/parse';
import { fixture } from '../helpers/fixtures';

function resultado(method: string, xml: string): RccResultado {
  const parsed = parseSoapResponse(method, xml);
  if (parsed.kind !== 'result') throw new Error('esperava um resultado, veio SOAP Fault');
  return parsed.resultado;
}

const envelope = (method: string, inner: string): string =>
  `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><${method}Response xmlns="http://tempuri.org/"><${method}Result><resultado xmlns="">${inner}</resultado></${method}Result></${method}Response></soap:Body></soap:Envelope>`;

describe('parseSoapResponse com respostas reais do RCC', () => {
  it('ListaPrefeituras: código 00 e todos os <Item>, com ids como texto (zero à esquerda preservado)', () => {
    const xml = fixture('ListaPrefeituras.xml');
    const r = resultado('ListaPrefeituras', xml);
    expect(r.codigo).toBe('00');
    const esperado = (xml.match(/<Item>/g) ?? []).length;
    expect(itensDo(r.corpo)).toHaveLength(esperado);
    expect(esperado).toBeGreaterThan(5);
    const ids = itensDo(r.corpo).map((i) => i['id']);
    expect(ids.every((id) => typeof id === 'string')).toBe(true);
    expect(ids.some((id) => String(id).startsWith('0'))).toBe(true);
  });

  it('um único <Item> continua sendo lista', () => {
    const r = resultado('ListaClassificacao', fixture('ListaClassificacao.xml'));
    expect(itensDo(r.corpo)).toHaveLength(1);
  });

  it('lista vazia (situação sem CTRs) é sucesso com zero itens', () => {
    const r = resultado('ConsultaCTRs', fixture('ConsultaCTRs-situacao-05-vazia.xml'));
    expect(r.codigo).toBe('00');
    expect(itensDo(r.corpo)).toHaveLength(0);
  });

  it('erro de negócio chega com HTTP 200: código e texto oficiais', () => {
    const r = resultado('ListaClassesResiduos', fixture('erro-cidade-nao-localizada.xml'));
    expect(r.codigo).toBe('01');
    expect(r.mensagem).toBe('Cidade Não Localizada');
  });

  it('código 99 (sistema indisponível)', () => {
    const r = resultado('ListaClassificacao', fixture('erro-99-conexao.xml'));
    expect(r.codigo).toBe('99');
    expect(r.mensagem).toMatch(/indispon/i);
  });

  it('ConsultarCTR: o texto do erro vem em <link>, não em <mensagem>', () => {
    const r = resultado('ConsultarCTR', fixture('ConsultarCTR-erro-04-numero-invalido.xml'));
    expect(r.codigo).toBe('04');
    expect(r.mensagem).toBeNull();
    expect(r.link).toBe('Número da CTR inválido');
  });

  it('ConsultarCTR com sucesso traz a URL da ficha em <link>', () => {
    const r = resultado('ConsultarCTR', fixture('ConsultarCTR-sucesso.xml'));
    expect(r.codigo).toBe('00');
    expect(r.link).toMatch(/^http:\/\/treinamento\.coletasonline\.com\.br\/Transportador\/CTR\/ImprimeCTR\.aspx\?id=/);
  });

  it('SOAP Fault: devolve só código e a primeira linha, sem o stack trace', () => {
    const parsed = parseSoapResponse('ConsultaCTR', fixture('soap-fault-metodo-inexistente.xml'));
    expect(parsed.kind).toBe('fault');
    if (parsed.kind === 'fault') {
      expect(parsed.faultText).not.toContain('\n');
      expect(parsed.faultText.length).toBeLessThanOrEqual(160);
      expect(parsed.faultCode).toBeTruthy();
    }
  });
});

describe('parseSoapResponse: defesas', () => {
  const protocolo = (xml: string) => {
    try {
      parseSoapResponse('ListaClassificacao', xml);
    } catch (error) {
      return isRccError(error) ? error.kind : 'outro';
    }
    return 'sem-erro';
  };

  it('recusa DOCTYPE e ENTITY antes de interpretar o XML (XXE e "billion laughs")', () => {
    const xxe = '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]><x>&a;</x>';
    expect(protocolo(xxe)).toBe('protocolo');
    expect(protocolo(`<!doctype html><html></html>`)).toBe('protocolo');
  });

  it('recusa resposta que não é SOAP (ex.: página HTML de um proxy)', () => {
    expect(protocolo('<html><body>Bad Gateway</body></html>')).toBe('protocolo');
    expect(protocolo('')).toBe('protocolo');
    expect(protocolo('texto solto')).toBe('protocolo');
  });

  it('recusa resposta sem código de retorno válido', () => {
    expect(protocolo(envelope('ListaClassificacao', '<mensagem>oi</mensagem>'))).toBe('protocolo');
    expect(protocolo(envelope('ListaClassificacao', '<codigo>abc</codigo>'))).toBe('protocolo');
  });

  it('resposta de outro método não é aceita como a deste', () => {
    expect(protocolo(envelope('ListaMTRs', '<codigo>00</codigo>'))).toBe('protocolo');
  });

  it('decodifica as entidades XML padrão', () => {
    const r = resultado('ListaClassificacao', envelope('ListaClassificacao', '<codigo>00</codigo><mensagem>A &amp; B &lt;ok&gt;</mensagem>'));
    expect(r.mensagem).toBe('A & B <ok>');
  });

  it('vários <Residuo> viram lista e um só também', () => {
    const um = resultado('ConsultaCTRs', envelope('ConsultaCTRs', '<codigo>00</codigo><Item><Residuo><Id>1</Id></Residuo></Item>'));
    expect(Array.isArray(itensDo(um.corpo)[0]?.['Residuo'])).toBe(true);
    const dois = resultado('ConsultaCTRs', envelope('ConsultaCTRs', '<codigo>00</codigo><Item><Residuo><Id>1</Id></Residuo><Residuo><Id>2</Id></Residuo></Item>'));
    expect(itensDo(dois.corpo)[0]?.['Residuo']).toHaveLength(2);
  });
});
