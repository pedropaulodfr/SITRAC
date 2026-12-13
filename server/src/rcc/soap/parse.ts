/**
 * Leitura da resposta SOAP do RCC.
 *
 * Formato verificado no serviço real (docs/rcc/integracao.md, seção 1): todo `<MetodoResult>` é `xs:any`,
 * então o XML do resultado vem EMBUTIDO como nós, não como texto escapado:
 *
 *   <MetodoResponse><MetodoResult><resultado xmlns=""><codigo>00</codigo><mensagem>…</mensagem><Item>…</Item>…
 *
 * Defesas: DOCTYPE/ENTITY são recusados antes do parser (XXE e "billion laughs"); só `Item` e `Residuo`
 * viram lista de forma garantida (um único elemento não pode virar objeto solto).
 */
import { XMLParser } from 'fast-xml-parser';
import { RccError } from '../errors';

export type XmlNode = Record<string, unknown>;

export interface RccResultado {
  /** Código de retorno do método (string com zero à esquerda: "00", "04"...). */
  codigo: string;
  /** Texto de `<mensagem>`. Em `ConsultarCTR` com erro vem vazio e o texto está em `link`. */
  mensagem: string | null;
  /** Texto de `<link>`: URL da ficha (código 00) ou mensagem de erro (outros códigos, em ConsultarCTR). */
  link: string | null;
  /** Elemento `<resultado>` completo, para os mapeadores. */
  corpo: XmlNode;
}

export type ParsedSoap =
  | { kind: 'result'; resultado: RccResultado }
  | { kind: 'fault'; faultCode: string; faultText: string };

const REPEATED = new Set(['Item', 'Residuo']);

const parser = new XMLParser({
  ignoreAttributes: true,
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  processEntities: true,
  isArray: (tagName) => REPEATED.has(tagName),
});

const isNode = (value: unknown): value is XmlNode => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Texto de um nó folha (aceita número e `#text`). `null` para ausente ou vazio. */
export function scalar(value: unknown): string | null {
  if (typeof value === 'string') return value.trim() === '' ? null : value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (isNode(value) && '#text' in value) return scalar(value['#text']);
  return null;
}

const protocolError = (method: string, detail: string): RccError => new RccError({ kind: 'protocolo', method, detail });

export function parseSoapResponse(method: string, xml: string): ParsedSoap {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw protocolError(method, 'resposta com DOCTYPE/ENTITY recusada');

  let doc: unknown;
  try {
    doc = parser.parse(xml);
  } catch (error) {
    throw new RccError({ kind: 'protocolo', method, detail: 'XML inválido', cause: error });
  }

  const envelope = isNode(doc) ? doc['Envelope'] : undefined;
  const body = isNode(envelope) ? envelope['Body'] : undefined;
  if (!isNode(body)) throw protocolError(method, 'resposta sem Envelope/Body');

  const fault = body['Fault'];
  if (isNode(fault)) {
    // O faultstring do serviço traz stack trace: guardamos só a primeira linha, truncada, para log interno.
    const faultText = (scalar(fault['faultstring']) ?? '').split(/\r?\n/)[0]?.slice(0, 160) ?? '';
    return { kind: 'fault', faultCode: scalar(fault['faultcode']) ?? 'desconhecido', faultText };
  }

  const response = body[`${method}Response`];
  if (!isNode(response)) throw protocolError(method, `resposta sem ${method}Response`);
  const result = response[`${method}Result`];
  if (!isNode(result)) throw protocolError(method, 'resultado vazio');

  const corpo = isNode(result['resultado']) ? result['resultado'] : result;
  const codigo = scalar(corpo['codigo']);
  if (!codigo || !/^\d{1,3}$/.test(codigo)) throw protocolError(method, 'resposta sem código de retorno válido');

  return {
    kind: 'result',
    resultado: {
      codigo,
      mensagem: scalar(corpo['mensagem']),
      link: scalar(corpo['link']),
      corpo,
    },
  };
}

/** Itens (`<Item>`) do resultado, ignorando entradas vazias. */
export function itensDo(corpo: XmlNode): XmlNode[] {
  const raw = corpo['Item'];
  const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  return list.filter(isNode);
}

export { isNode };
