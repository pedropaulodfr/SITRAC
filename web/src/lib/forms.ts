import type { FieldErrors, FieldValues, Resolver } from 'react-hook-form';
import type { ZodType } from 'zod';

/**
 * Resolver do react-hook-form que usa os MESMOS schemas do servidor (shared/contracts.ts).
 * O formulário guarda texto (o que a pessoa digitou); `toPayload` converte para o formato do contrato.
 * Os caminhos dos erros do zod (`residuos.0.volume`) coincidem com os nomes dos campos do formulário.
 */
export function zodFormResolver<TForm extends FieldValues>(schema: ZodType, toPayload: (form: TForm) => unknown): Resolver<TForm> {
  return async (values) => {
    const parsed = schema.safeParse(toPayload(values));
    if (parsed.success) return { values, errors: {} };

    const errors: Record<string, unknown> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path.join('.') || 'root';
      setDeep(errors, path, { type: issue.code, message: issue.message });
    }
    return { values: {}, errors: errors as FieldErrors<TForm> };
  };
}

/** Grava `a.b.0.c` como objeto aninhado, mantendo só o primeiro erro de cada campo. */
function setDeep(target: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split('.');
  let node = target;
  parts.forEach((part, index) => {
    if (index === parts.length - 1) {
      const existing = node[part];
      if (existing === undefined) node[part] = value;
      // erro da lista inteira (ex.: "tipo repetido") convive com erros de itens da mesma lista
      else if (typeof existing === 'object' && existing !== null && (existing as { message?: string }).message === undefined) Object.assign(existing, value);
      return;
    }
    const next = node[part];
    node = (typeof next === 'object' && next !== null ? next : (node[part] = {})) as Record<string, unknown>;
  });
}

/** Texto digitado → número, aceitando vírgula decimal. Texto vazio ou inválido vira NaN (o schema recusa com mensagem clara). */
export function toNumber(text: string): number {
  const t = text.trim().replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
  if (t === '') return Number.NaN;
  return Number(t);
}

export const emptyToUndefined = (text: string): string | undefined => (text.trim() === '' ? undefined : text.trim());
