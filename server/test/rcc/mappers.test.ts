import { describe, expect, it } from 'vitest';
import { formatUnit, mapCtrs, mapEmissao, mapMtrs, mapOpcoes, mapPrefeituras, parseRccDateTime, toNumber } from '../../src/rcc/mappers';
import { parseSoapResponse, type XmlNode } from '../../src/rcc/soap/parse';
import { fixture } from '../helpers/fixtures';

function corpoDe(method: string, xml: string): XmlNode {
  const parsed = parseSoapResponse(method, xml);
  if (parsed.kind !== 'result') throw new Error('SOAP Fault inesperado');
  return parsed.resultado.corpo;
}

const wrap = (method: string, inner: string): string =>
  `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><${method}Response xmlns="http://tempuri.org/"><${method}Result><resultado xmlns=""><codigo>00</codigo>${inner}</resultado></${method}Result></${method}Response></soap:Body></soap:Envelope>`;

describe('prefeituras e listas de referência', () => {
  it('prefeituras: código como texto e nome; os códigos 01 e 03 têm a mesma descrição no RCC', () => {
    const lista = mapPrefeituras(corpoDe('ListaPrefeituras', fixture('ListaPrefeituras.xml')));
    expect(lista.length).toBeGreaterThan(5);
    const teste = lista.find((p) => p.codigo === '03');
    expect(teste?.nome).toBe('Prefeitura Coletas Teste');
    expect(lista.filter((p) => p.nome === 'Prefeitura Coletas Teste').length).toBeGreaterThan(1);
  });

  it('classes de resíduo: id, descrição e unidade em m³', () => {
    const classes = mapOpcoes(corpoDe('ListaClassesResiduos', fixture('ListaClassesResiduos.xml')));
    expect(classes).toHaveLength(12);
    expect(classes[0]).toMatchObject({ codigo: '1', unidade: 'm³' });
    expect(classes.every((c) => c.descricao.length > 0)).toBe(true);
  });

  it('tipos de veículo, classificação e destinos (sem unidade)', () => {
    const veiculos = mapOpcoes(corpoDe('ListaTipoVeiculos', fixture('ListaTipoVeiculos.xml')));
    expect(veiculos).toHaveLength(40);
    expect(veiculos[0]).not.toHaveProperty('unidade');
    expect(mapOpcoes(corpoDe('ListaClassificacao', fixture('ListaClassificacao.xml')))).toHaveLength(1);
    expect(mapOpcoes(corpoDe('ListaDestinacao', fixture('ListaDestinacao.xml')))).toHaveLength(8);
  });

  it('formatUnit', () => {
    expect(formatUnit('M3')).toBe('m³');
    expect(formatUnit('kg')).toBe('kg');
    expect(formatUnit(null)).toBeNull();
  });
});

describe('mapCtrs com ConsultaCTRs real (anonimizado)', () => {
  it('situação 01: o grupo vem do filtro, o texto do RCC é preservado e há mais de um texto por grupo', () => {
    const ctrs = mapCtrs(corpoDe('ConsultaCTRs', fixture('ConsultaCTRs-situacao-01.xml')), '01');
    expect(ctrs.length).toBeGreaterThanOrEqual(3);
    expect(ctrs.every((c) => c.status === '01')).toBe(true);
    const textos = new Set(ctrs.map((c) => c.statusRcc));
    expect(textos.size).toBeGreaterThan(1);
    expect([...textos].some((t) => t === 'Apreendida')).toBe(true);
  });

  it('mapeia número, veículo, placa, classificação, resíduo, gerador e obra', () => {
    const [ctr] = mapCtrs(corpoDe('ConsultaCTRs', fixture('ConsultaCTRs-situacao-03.xml')), '03');
    expect(ctr).toBeDefined();
    if (!ctr) return;
    expect(ctr.numero).toMatch(/^TS-\d{8}$/);
    expect(ctr.id).toMatch(/^\d{8}$/);
    expect(ctr.statusRcc).toBe('Recebida Sem Divergência');
    expect(ctr.tipoVeiculo.codigo).toBeTruthy();
    expect(ctr.tipoVeiculo.descricao).toBeTruthy();
    expect(ctr.placa).toMatch(/^[A-Z]{3}-\d[A-Z0-9]\d{2}$/);
    expect(ctr.classificacao.codigo).toBeTruthy();
    expect(ctr.residuos).toHaveLength(1);
    expect(ctr.residuos[0]).toMatchObject({ classeDescricao: null, unidade: null });
    expect(typeof ctr.residuos[0]?.quantidade).toBe('number');
    expect(ctr.ggTipo).toBe('Transportador');
    expect(ctr.gerador.nome).toMatch(/^Gerador Exemplo/);
    expect(ctr.obra.rua).toMatch(/^Rua Exemplo/);
    expect(ctr.obra.cidade).toBe('Cidade Exemplo');
  });

  it('placa vazia (caçamba ainda não enviada) vira null; placa em minúscula do RCC vai para maiúscula', () => {
    const pendentes = mapCtrs(corpoDe('ConsultaCTRs', fixture('ConsultaCTRs-situacao-00.xml')), '00');
    expect(pendentes.some((c) => c.placa === null)).toBe(true);
    const emTransito = mapCtrs(corpoDe('ConsultaCTRs', fixture('ConsultaCTRs-situacao-02.xml')), '02');
    expect(emTransito.some((c) => c.placa !== null)).toBe(true);
    expect(emTransito.every((c) => c.placa === null || c.placa === c.placa.toUpperCase())).toBe(true);
  });

  it('ID_Hash (identificador interno do RCC) não é repassado e nada desconhecido se perde', () => {
    const ctrs = mapCtrs(corpoDe('ConsultaCTRs', fixture('ConsultaCTRs-situacao-00.xml')), '00');
    expect(JSON.stringify(ctrs)).not.toMatch(/id_hash/i);
    expect(ctrs.every((c) => Object.keys(c.extras).length === 0)).toBe(true);

    const comNovidade = wrap('ConsultaCTRs', '<Item><Numero_CTR>TS-1</Numero_CTR><CampoNovoDoRcc>valor</CampoNovoDoRcc></Item>');
    expect(mapCtrs(corpoDe('ConsultaCTRs', comNovidade), '00')[0]?.extras).toEqual({ CampoNovoDoRcc: 'valor' });
  });

  it('consulta por número (sem grupo): deduz o grupo só quando o texto é inequívoco', () => {
    const baixadas = mapCtrs(corpoDe('ConsultaCTRs', fixture('ConsultaCTRs-situacao-03.xml')), null);
    expect(baixadas.every((c) => c.status === '03')).toBe(true);

    const emObra = mapCtrs(corpoDe('ConsultaCTRs', fixture('ConsultaCTRs-situacao-01.xml')), null);
    const apreendida = emObra.find((c) => c.statusRcc === 'Apreendida');
    expect(apreendida?.status).toBeNull(); // "Apreendida" existe em 01 e em 02: sozinho não diz o grupo
    expect(emObra.find((c) => c.statusRcc === 'Em Obra')?.status).toBe('01');
  });

  it('aceita CEP com e sem hífen e CPF/CNPJ só com dígitos, como no RCC real', () => {
    const ctrs = mapCtrs(corpoDe('ConsultaCTRs', fixture('ConsultaCTRs-situacao-02.xml')), '02');
    const ceps = new Set(ctrs.map((c) => (c.obra.cep.includes('-') ? 'com-hifen' : 'sem-hifen')));
    expect(ceps.size).toBeGreaterThanOrEqual(1);
    expect(ctrs.every((c) => /^\d{11}$|^\d{14}$/.test(c.gerador.documento ?? ''))).toBe(true);
  });

  it('reúne resíduos quando o RCC devolve a mesma CTR em vários itens (presumido; ver docs)', () => {
    const xml = wrap(
      'ConsultaCTRs',
      '<Item><ID_CTR>9</ID_CTR><Numero_CTR>TS-9</Numero_CTR><Residuo><Id>1</Id><Qtde>2</Qtde></Residuo></Item>' +
        '<Item><ID_CTR>9</ID_CTR><Numero_CTR>TS-9</Numero_CTR><Residuo><Id>2</Id><Qtde>3,5</Qtde></Residuo></Item>',
    );
    const ctrs = mapCtrs(corpoDe('ConsultaCTRs', xml), '00');
    expect(ctrs).toHaveLength(1);
    expect(ctrs[0]?.residuos.map((r) => [r.classe, r.quantidade])).toEqual([
      ['1', 2],
      ['2', 3.5],
    ]);
  });

  it('vários <Residuo> dentro de um item, e nomes de campo em outra caixa', () => {
    const xml = wrap('ConsultaCTRs', '<Item><NUMERO_CTR>TS-5</NUMERO_CTR><Residuo><Id>1</Id><Qtde>1</Qtde></Residuo><Residuo><Id>3</Id><Qtde>2</Qtde></Residuo></Item>');
    const [ctr] = mapCtrs(corpoDe('ConsultaCTRs', xml), '00');
    expect(ctr?.numero).toBe('TS-5');
    expect(ctr?.residuos).toHaveLength(2);
  });

  it('ignora item sem número de CTR', () => {
    expect(mapCtrs(corpoDe('ConsultaCTRs', wrap('ConsultaCTRs', '<Item><Status>Pendente</Status></Item>')), '00')).toEqual([]);
  });
});

describe('mapMtrs com ListaMTRs real (anonimizado)', () => {
  const mtrs = mapMtrs(corpoDe('ListaMTRs', fixture('ListaMTRs.xml')));

  it('separa CTRs em obra de fiscalizações clandestinas', () => {
    expect(mtrs.filter((m) => m.tipo === 'ctr')).toHaveLength(3);
    expect(mtrs.filter((m) => m.tipo === 'fiscalizacao')).toHaveLength(2);
    expect(mtrs.map((m) => m.processo)).toContain('CLANDESTINA');
  });

  it('converte datas, coordenadas e quantidade', () => {
    const ctr = mtrs.find((m) => m.tipo === 'ctr');
    expect(ctr?.registroEm).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
    expect(ctr?.entregueEm).toMatch(/^2026-12-0\dT/);
    expect(typeof ctr?.latitude).toBe('number');
    expect(typeof ctr?.longitude).toBe('number');
    expect(typeof ctr?.quantidade).toBe('number');
    expect(ctr?.endereco.uf).toBe('SP');
  });

  it('fiscalização não tem gerador nem caçamba identificada', () => {
    const f = mtrs.find((m) => m.tipo === 'fiscalizacao');
    expect(f?.gerador.documento).toBeNull();
    expect(f?.identificacaoCacamba).toBeNull();
  });

  it('não repassa o transportador (é sempre o próprio usuário) e guarda QtdeCacambas nos extras', () => {
    expect(JSON.stringify(mtrs)).not.toContain('TRANSPORTADORA EXEMPLO');
    expect(mtrs.every((m) => !('Transportador' in m.extras) && !('NomeTransportador' in m.extras))).toBe(true);
    expect(mtrs[0]?.extras['QtdeCacambas']).toBeDefined();
  });

  it('coordenada fora do intervalo vira null', () => {
    const xml = wrap('ListaMTRs', '<Item><NumeroMTR>1</NumeroMTR><Latitude>-123.4</Latitude><Longitude>-46.6</Longitude></Item>');
    const [m] = mapMtrs(corpoDe('ListaMTRs', xml));
    expect(m?.latitude).toBeNull();
    expect(m?.longitude).toBe(-46.6);
  });
});

describe('conversões', () => {
  it('parseRccDateTime', () => {
    expect(parseRccDateTime('12/12/2026 14:30:05')).toBe('2026-12-12T14:30:05');
    expect(parseRccDateTime('01/02/2026')).toBe('2026-02-01T00:00:00');
    expect(parseRccDateTime('31/02/2026 10:00:00')).toBeNull();
    expect(parseRccDateTime('12/12/2026 25:00:00')).toBeNull();
    expect(parseRccDateTime('2026-12-12')).toBeNull();
    expect(parseRccDateTime(null)).toBeNull();
  });

  it('toNumber aceita vírgula e rejeita lixo', () => {
    expect(toNumber('4')).toBe(4);
    expect(toNumber('2,5')).toBe(2.5);
    expect(toNumber('')).toBeNull();
    expect(toNumber('abc')).toBeNull();
    expect(toNumber(null)).toBeNull();
  });

  it('mapEmissao lê numero_CTR e ID_CTR (nomes da documentação)', () => {
    const xml = wrap('SolicitaCTR', '<mensagem>Processamento ocorreu com sucesso</mensagem><numero_CTR>TS-00000001</numero_CTR><ID_CTR>77</ID_CTR>');
    expect(mapEmissao(corpoDe('SolicitaCTR', xml))).toEqual({ numeroCtr: 'TS-00000001', idCtr: '77' });
    expect(mapEmissao(corpoDe('SolicitaCTR', wrap('SolicitaCTR', '')))).toEqual({ numeroCtr: null, idCtr: null });
  });
});
