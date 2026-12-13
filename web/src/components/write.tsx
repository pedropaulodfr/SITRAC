import type { OperacaoResposta } from '@shared/contracts';
import { CircleCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { KvList, type KvEntry } from './data';
import { Button, ErrorNotice, LinkButton, Notice, PageHead } from './ui';

export interface ReviewGroup {
  title: string;
  items: KvEntry[];
}

/**
 * Conferência antes de gravar no RCC. A pessoa lê o que vai ser enviado, e só então confirma.
 * Se o envio terminar INCERTO (o RCC pode ter recebido), o botão principal some: repetir exige uma decisão explícita.
 */
export function ReviewScreen({
  title = 'Confira antes de enviar',
  groups,
  extra,
  confirmLabel,
  confirmDisabled,
  pending,
  error,
  uncertain,
  onBack,
  onConfirm,
  onSendAnyway,
}: {
  title?: string;
  groups: ReviewGroup[];
  extra?: ReactNode;
  confirmLabel: string;
  confirmDisabled?: boolean;
  pending: boolean;
  error: unknown;
  uncertain: boolean;
  onBack: () => void;
  onConfirm: () => void;
  onSendAnyway: () => void;
}) {
  return (
    <div className="page page--form stack stack--lg">
      <PageHead title={title} sub="Estes dados vão para o RCC. Depois de enviados, só o RCC pode alterá-los." />
      <div className="surface review">
        {groups.map((group) => (
          <section className="review__section" key={group.title}>
            <h2 style={{ fontSize: 'var(--fs-md)', color: 'var(--ink-2)', fontWeight: 600, marginBottom: 'var(--s-3)' }}>{group.title}</h2>
            <KvList items={group.items} />
          </section>
        ))}

        {extra}

        {error ? <ErrorNotice error={error} /> : null}

        {/* A ação principal vem primeiro e fica no fim da conferência (sem barra fixa): quem vai enviar ao RCC leu até aqui. */}
        <div className="review__actions">
          {uncertain ? (
            <>
              <LinkButton to="/ctrs" variant="primary">
                Conferir na lista de CTRs
              </LinkButton>
              <Button variant="secondary" onClick={onBack} disabled={pending}>
                Voltar e corrigir
              </Button>
              <Button variant="danger" onClick={onSendAnyway} loading={pending} loadingText="Enviando ao RCC…">
                Enviar de novo mesmo assim
              </Button>
            </>
          ) : (
            <>
              <Button onClick={onConfirm} loading={pending} loadingText="Enviando ao RCC…" disabled={confirmDisabled}>
                {confirmLabel}
              </Button>
              <Button variant="secondary" onClick={onBack} disabled={pending}>
                Voltar e corrigir
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Resultado de uma operação: só aparece depois que a resposta oficial do RCC foi lida e deu certo. */
export function OperationResult({ title, result, actions }: { title: string; result: OperacaoResposta; actions: ReactNode }) {
  return (
    <div className="page page--form stack stack--lg">
      <div className="result">
        <h1 className="result__title" tabIndex={-1}>
          <CircleCheck size={30} aria-hidden="true" /> {title}
        </h1>
        <Notice kind="success" title={result.resumo}>
          <p>
            Resposta oficial do RCC: código <code>{result.codigo}</code> — “{result.mensagem}”
          </p>
          {result.numeroCtr ? (
            <p>
              Número da CTR: <strong className="ctr-number">{result.numeroCtr}</strong>
            </p>
          ) : null}
        </Notice>
        {result.verificacao ? (
          <Notice kind={result.verificacao.confirmada ? 'success' : 'warn'} title={result.verificacao.confirmada ? 'Conferido no RCC' : 'Ainda não conferido no RCC'}>
            {result.verificacao.detalhe}
          </Notice>
        ) : null}
        <div className="row row--actions">{actions}</div>
      </div>
    </div>
  );
}
