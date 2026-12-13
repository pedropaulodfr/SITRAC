/**
 * Garante que o catálogo de métodos (nomes, tipos e ORDEM dos parâmetros) é idêntico ao contrato
 * oficial salvo em docs/referencia/WSColetas.wsdl. Se o serviço mudar ou alguém errar uma ordem,
 * este teste falha antes de qualquer chamada ao RCC.
 */
import { XMLParser } from 'fast-xml-parser';
import { describe, expect, it } from 'vitest';
import { soapAction } from '../../src/rcc/soap/envelope';
import { METHODS, type ParamType } from '../../src/rcc/soap/methods';
import { repoFile } from '../helpers/fixtures';

type Node = Record<string, unknown>;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  isArray: (name) => ['element', 'operation'].includes(name),
});

const wsdl = parser.parse(repoFile('docs/referencia/WSColetas.wsdl')) as { definitions: Node };

const typeOf = (raw: string): ParamType => {
  const t = raw.replace(/^[^:]+:/, '');
  if (t === 'int' || t === 'float' || t === 'string') return t;
  if (t === 'ArrayOfInt') return 'intArray';
  if (t === 'ArrayOfFloat') return 'floatArray';
  throw new Error(`tipo de WSDL não mapeado: ${raw}`);
};

const schema = (wsdl.definitions['types'] as Node)['schema'] as Node;
const elements = schema['element'] as Node[];

function wsdlParams(method: string): Array<{ name: string; type: ParamType }> {
  const element = elements.find((e) => e['@_name'] === method);
  if (!element) throw new Error(`método ${method} não existe no WSDL`);
  const complex = element['complexType'] as Node | undefined;
  const sequence = complex && (complex['sequence'] as Node | undefined);
  const list = (sequence?.['element'] as Node[] | undefined) ?? [];
  return list.map((p) => ({ name: String(p['@_name']), type: typeOf(String(p['@_type'])) }));
}

describe('catálogo de métodos × WSDL oficial', () => {
  for (const [name, spec] of Object.entries(METHODS)) {
    it(`${name}: nomes, tipos e ordem dos parâmetros conferem`, () => {
      expect(spec.name).toBe(name);
      expect(spec.params.map((p) => ({ name: p.name, type: p.type }))).toEqual(wsdlParams(name));
    });
  }

  it('SOAPAction de cada método é o do binding SOAP 1.1', () => {
    const text = repoFile('docs/referencia/WSColetas.wsdl');
    for (const spec of Object.values(METHODS)) {
      expect(text).toContain(`soapAction="http://tempuri.org/${spec.name}"`);
      expect(soapAction(spec)).toBe(`"http://tempuri.org/${spec.name}"`);
    }
  });

  it('só ListaPrefeituras dispensa autenticação', () => {
    const semAuth = Object.values(METHODS).filter((m) => !m.params.some((p) => p.name === 'stLoginUser'));
    expect(semAuth.map((m) => m.name)).toEqual(['ListaPrefeituras']);
  });

  it('métodos que gravam são todos marcados como write', () => {
    const writes = Object.values(METHODS)
      .filter((m) => m.kind === 'write')
      .map((m) => m.name)
      .sort();
    expect(writes).toEqual(
      [
        'EnviaBasculante',
        'EnviaCacambaObra',
        'EnviaCacambaObra_Local',
        'ExcluiCTR',
        'RetirarCacambaObra',
        'SolicitaCTR',
        'SolicitaCTR_Local',
        'SolicitaCTR_LocalMultiplosResiduos',
        'SolicitaCTR_MultiplosResiduos',
        'SolicitaCTR_PGRCC',
      ].sort(),
    );
  });
});
