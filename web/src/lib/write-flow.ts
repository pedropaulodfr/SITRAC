import type { ErroApi, OperacaoResposta } from '@shared/contracts';
import { useCallback, useRef, useState } from 'react';
import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { isApiError, newIdempotencyKey } from '../api/client';
import { useOperacao } from '../api/hooks';

export type WriteStep = 'form' | 'review' | 'done';

/** O erro diz que NÃO sabemos se o RCC registrou a operação. */
export const isUncertain = (error: unknown): boolean => isApiError(error) && (error.erro.incerto === true || error.erro.tipo === 'incerto');

/**
 * Fluxo de uma operação que escreve no RCC: formulário → conferência → resultado.
 *
 * - Cada tentativa de envio tem uma chave (Idempotency-Key). Duplo clique ou "enviar de novo" com a MESMA chave
 *   não grava duas vezes no RCC (o servidor devolve o mesmo resultado ou o mesmo aviso).
 * - Depois de um resultado INCERTO a chave é mantida de propósito: repetir exige a decisão explícita da pessoa
 *   ("Enviar de novo mesmo assim"), que troca a chave.
 * - Erros por campo vindos do servidor são devolvidos ao formulário.
 */
export function useWriteFlow<TForm extends FieldValues>(path: string, setError?: UseFormSetError<TForm>) {
  const operation = useOperacao(path);
  const key = useRef(newIdempotencyKey());
  const [step, setStep] = useState<WriteStep>('form');
  const [result, setResult] = useState<OperacaoResposta | null>(null);

  const applyFieldErrors = useCallback(
    (erro: ErroApi) => {
      if (!setError || !erro.campos) return false;
      let any = false;
      for (const [campo, message] of Object.entries(erro.campos)) {
        setError(campo as Path<TForm>, { type: 'server', message });
        any = true;
      }
      return any;
    },
    [setError],
  );

  const send = useCallback(
    (body: unknown) => {
      operation.mutate(
        { body, key: key.current },
        {
          onSuccess: (data) => {
            setResult(data);
            setStep('done');
          },
          onError: (error) => {
            if (!isUncertain(error)) key.current = newIdempotencyKey();
            if (isApiError(error) && applyFieldErrors(error.erro)) setStep('form');
          },
        },
      );
    },
    [operation, applyFieldErrors],
  );

  return {
    step,
    setStep,
    result,
    send,
    sendAnyway: (body: unknown) => {
      key.current = newIdempotencyKey();
      send(body);
    },
    pending: operation.isPending,
    error: operation.error,
    uncertain: isUncertain(operation.error),
    /** Volta ao formulário vazio para uma nova operação (chave nova, resultado e erro limpos). */
    restart: () => {
      key.current = newIdempotencyKey();
      operation.reset();
      setResult(null);
      setStep('form');
    },
  };
}
