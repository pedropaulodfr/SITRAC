import type { ErroApi, OperacaoResposta } from '@shared/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FieldValues, Path, UseFormReturn } from 'react-hook-form';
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
 * - Erro antigo não fica na tela: assim que a pessoa mexe em qualquer campo, ou volta a avançar para a conferência, o aviso
 *   e os erros por campo que vieram do servidor somem. Senão ela acharia que a correção que acabou de fazer continua errada.
 *   Única exceção: resultado INCERTO, que só sai por decisão explícita (ver acima).
 */
export function useWriteFlow<TForm extends FieldValues>(path: string, form?: Pick<UseFormReturn<TForm>, 'setError' | 'clearErrors' | 'watch'>) {
  const setError = form?.setError;
  const clearErrors = form?.clearErrors;
  const operation = useOperacao(path);
  const serverFields = useRef<Path<TForm>[]>([]);
  const errorRef = useRef<unknown>(null);
  errorRef.current = operation.error;
  const reset = operation.reset;
  const key = useRef(newIdempotencyKey());
  const [step, setStep] = useState<WriteStep>('form');
  const [result, setResult] = useState<OperacaoResposta | null>(null);

  const applyFieldErrors = useCallback(
    (erro: ErroApi) => {
      if (!setError || !erro.campos) return false;
      let any = false;
      for (const [campo, message] of Object.entries(erro.campos)) {
        setError(campo as Path<TForm>, { type: 'server', message });
        serverFields.current.push(campo as Path<TForm>);
        any = true;
      }
      return any;
    },
    [setError],
  );

  /** Tira da tela o erro da última tentativa (aviso e erros por campo do servidor). Não mexe em resultado incerto. */
  const clearError = useCallback(() => {
    if (isUncertain(errorRef.current)) return;
    if (serverFields.current.length > 0) {
      clearErrors?.(serverFields.current);
      serverFields.current = [];
    }
    if (errorRef.current) reset();
  }, [clearErrors, reset]);

  const watch = form?.watch;
  useEffect(() => {
    if (!watch) return;
    const sub = watch(() => clearError());
    return () => sub.unsubscribe();
  }, [watch, clearError]);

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
    setStep: (next: WriteStep) => {
      if (next === 'review') clearError();
      setStep(next);
    },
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
