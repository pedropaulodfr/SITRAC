/**
 * Monta o envelope SOAP 1.1 de uma chamada ao RCC.
 *
 * - Os elementos saem NA ORDEM do WSDL (`xs:sequence`), vinda do catálogo `METHODS`.
 * - Tipos são conferidos antes de ir para a rede: `int` precisa ser inteiro, arrays não podem ser vazios.
 * - Textos são limpos de caracteres que o XML 1.0 não aceita e escapados.
 * - O resultado contém a senha do usuário: NUNCA registrar o envelope em log.
 */
import type { MethodSpec, ParamSpec } from './methods';

export const SOAP_NAMESPACE = 'http://tempuri.org/';

/** Erro de programação (argumento ausente ou do tipo errado). A mensagem cita só o nome do parâmetro, nunca o valor. */
export class RccArgumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RccArgumentError';
  }
}

// eslint-disable-next-line no-control-regex
const INVALID_XML_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;
const LONE_SURROGATES = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

export function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Remove o que o XML 1.0 não permite e apara as pontas. Não altera o conteúdo útil. */
export function sanitizeText(value: string): string {
  return value.replace(INVALID_XML_CHARS, '').replace(LONE_SURROGATES, '').trim();
}

function formatInt(spec: MethodSpec, p: ParamSpec, value: unknown): string {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new RccArgumentError(`${spec.name}.${p.name}: esperado número inteiro`);
  }
  return String(value);
}

function formatFloat(spec: MethodSpec, p: ParamSpec, value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) >= 1e9) {
    throw new RccArgumentError(`${spec.name}.${p.name}: esperado número decimal válido`);
  }
  // até 3 casas, ponto como separador, sem notação científica
  return String(Math.round(value * 1000) / 1000);
}

function serializeParam(spec: MethodSpec, p: ParamSpec, value: unknown): string {
  switch (p.type) {
    case 'int':
      return `<${p.name}>${formatInt(spec, p, value)}</${p.name}>`;
    case 'float':
      return `<${p.name}>${formatFloat(spec, p, value)}</${p.name}>`;
    case 'string': {
      if (value !== undefined && value !== null && typeof value !== 'string') {
        throw new RccArgumentError(`${spec.name}.${p.name}: esperado texto`);
      }
      return `<${p.name}>${escapeXml(sanitizeText(value ?? ''))}</${p.name}>`;
    }
    case 'intArray': {
      if (!Array.isArray(value) || value.length === 0) throw new RccArgumentError(`${spec.name}.${p.name}: esperada lista não vazia`);
      return `<${p.name}>${value.map((v) => `<int>${formatInt(spec, p, v)}</int>`).join('')}</${p.name}>`;
    }
    case 'floatArray': {
      if (!Array.isArray(value) || value.length === 0) throw new RccArgumentError(`${spec.name}.${p.name}: esperada lista não vazia`);
      return `<${p.name}>${value.map((v) => `<float>${formatFloat(spec, p, v)}</float>`).join('')}</${p.name}>`;
    }
  }
}

export function buildEnvelope(spec: MethodSpec, args: Readonly<Record<string, unknown>>): string {
  const known = new Set(spec.params.map((p) => p.name));
  for (const key of Object.keys(args)) {
    if (!known.has(key)) throw new RccArgumentError(`${spec.name}: parâmetro desconhecido "${key}"`);
  }
  const body = spec.params.map((p) => serializeParam(spec, p, args[p.name])).join('');
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
    `<soap:Body><${spec.name} xmlns="${SOAP_NAMESPACE}">${body}</${spec.name}></soap:Body>` +
    '</soap:Envelope>'
  );
}

export const soapAction = (spec: MethodSpec): string => `"${SOAP_NAMESPACE}${spec.name}"`;
