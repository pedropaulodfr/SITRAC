import type { ErroApi } from '@shared/contracts';
import {
  ArrowLeft,
  CircleAlert,
  CircleCheck,
  Info,
  LoaderCircle,
  RefreshCw,
  TriangleAlert,
  WifiOff,
} from 'lucide-react';
import { useId, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import { isApiError } from '../api/client';
import { formatTime } from '../lib/format';

/* ------------------------------------------------------------------ botões */

type Variant = 'primary' | 'secondary' | 'quiet' | 'danger';
type Size = 'md' | 'lg' | 'sm';

const buttonClass = (variant: Variant, size: Size, block?: boolean, icon?: boolean): string =>
  ['btn', `btn--${variant}`, size !== 'md' ? `btn--${size}` : '', block ? 'btn--block' : '', icon ? 'btn--icon' : ''].filter(Boolean).join(' ');

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  block?: boolean;
  loading?: boolean;
  loadingText?: string;
}

export function Button({ variant = 'primary', size = 'md', block, loading, loadingText, children, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} className={buttonClass(variant, size, block)} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading ? <LoaderCircle size={20} className="spin" aria-hidden="true" /> : null}
      {loading && loadingText ? loadingText : children}
    </button>
  );
}

export function LinkButton({ variant = 'primary', size = 'md', block, children, ...rest }: LinkProps & { variant?: Variant; size?: Size; block?: boolean }) {
  return (
    <Link className={buttonClass(variant, size, block)} {...rest}>
      {children}
    </Link>
  );
}

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="back-link">
      <ArrowLeft size={18} aria-hidden="true" />
      {children}
    </Link>
  );
}

/* ------------------------------------------------------------------ campos */

export interface ControlProps {
  id: string;
  'aria-describedby': string | undefined;
  'aria-invalid': true | undefined;
}

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
  optional?: boolean;
  children: (control: ControlProps) => ReactNode;
}

/** Rótulo sempre visível (nunca só placeholder), dica e erro ligados ao campo para leitores de tela. */
export function Field({ label, hint, error, optional, children }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-erro`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
        {optional ? <span className="field__opt"> (opcional)</span> : null}
      </label>
      {hint ? (
        <div className="field__hint" id={hintId}>
          {hint}
        </div>
      ) : null}
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
      {error ? (
        <div className="field__error" id={errorId} role="alert">
          <CircleAlert size={16} aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ avisos */

type NoticeKind = 'info' | 'warn' | 'error' | 'success' | 'uncertain';

const NOTICE_ICON = {
  info: Info,
  warn: TriangleAlert,
  error: CircleAlert,
  success: CircleCheck,
  uncertain: TriangleAlert,
} as const;

export function Notice({
  kind = 'info',
  title,
  children,
  actions,
  live,
}: {
  kind?: NoticeKind;
  title?: string;
  children?: ReactNode;
  actions?: ReactNode;
  live?: 'polite' | 'assertive';
}) {
  const Icon = NOTICE_ICON[kind];
  return (
    <div className={`notice notice--${kind}`} role={live === 'assertive' || kind === 'error' || kind === 'uncertain' ? 'alert' : 'status'}>
      <Icon className="notice__icon" size={22} aria-hidden="true" />
      <div className="notice__body">
        {title ? <div className="notice__title">{title}</div> : null}
        {children ? <div className="notice__text">{children}</div> : null}
        {actions ? <div className="notice__actions">{actions}</div> : null}
      </div>
    </div>
  );
}

/** Converte qualquer erro da API em um aviso claro: o que houve, o que fazer, e o texto oficial do RCC. */
export function ErrorNotice({ error, onRetry, retrying }: { error: unknown; onRetry?: () => void; retrying?: boolean }) {
  const erro: ErroApi = isApiError(error)
    ? error.erro
    : { tipo: 'interno', titulo: 'Algo deu errado', mensagem: 'Não foi possível concluir agora.', orientacao: 'Tente de novo.' };
  const incerto = erro.incerto === true || erro.tipo === 'incerto';
  const kind: NoticeKind = incerto ? 'uncertain' : erro.tipo === 'indisponivel' || erro.tipo === 'timeout' || erro.tipo === 'limite' ? 'warn' : 'error';
  return (
    <Notice
      kind={kind}
      title={erro.titulo}
      live="assertive"
      actions={
        onRetry ? (
          <Button variant="secondary" size="sm" onClick={onRetry} loading={retrying} loadingText="Tentando…">
            <RefreshCw size={16} aria-hidden="true" />
            Tentar de novo
          </Button>
        ) : undefined
      }
    >
      <p>{erro.mensagem}</p>
      {erro.orientacao ? <p>{erro.orientacao}</p> : null}
      {erro.rcc ? (
        <p className="notice__rcc">
          Resposta oficial do RCC: código <code>{erro.rcc.codigo}</code> — “{erro.rcc.mensagem}”
        </p>
      ) : null}
      {erro.referencia ? (
        <p className="notice__rcc">
          Código para o suporte: <code>{erro.referencia}</code>
        </p>
      ) : null}
    </Notice>
  );
}

export function OfflineHint() {
  return (
    <Notice kind="warn" title="Sem conexão">
      <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
        <WifiOff size={16} aria-hidden="true" /> Confira a internet. Os dados na tela podem estar desatualizados.
      </span>
    </Notice>
  );
}

/* ------------------------------------------------------------------ carregando, vazio, data da consulta */

export function Skeleton({ height = '1rem', width = '100%' }: { height?: string; width?: string }) {
  return <span className="skeleton" style={{ height, width }} aria-hidden="true" />;
}

export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="stack" role="status" aria-label="Carregando">
      <span className="sr-only">Carregando…</span>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} height="3.25rem" />
      ))}
    </div>
  );
}

/** `level`: 1 quando o estado vazio é a tela toda (rota inexistente), 2 numa tela que já tem h1, 3 dentro de uma seção com h2. */
export function EmptyState({ icon, title, children, action, level = 2 }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode; level?: 1 | 2 | 3 }) {
  const Heading = `h${level}` as 'h1' | 'h2' | 'h3';
  return (
    <div className="empty">
      <div className="empty__icon" aria-hidden="true">
        {icon}
      </div>
      <Heading className="empty__title" tabIndex={level === 1 ? -1 : undefined}>
        {title}
      </Heading>
      {children ? <p className="empty__text">{children}</p> : null}
      {action}
    </div>
  );
}

/** "Consultado no RCC às 14:32" + botão de atualizar. Dado operacional nunca aparece sem dizer de quando é. */
export function Stamp({ at, onRefresh, refreshing, label = 'Consultado no RCC às' }: { at: string | undefined; onRefresh?: () => void; refreshing?: boolean; label?: string }) {
  return (
    <span className="stamp">
      {at ? (
        <span>
          {label} <time dateTime={at}>{formatTime(at)}</time>
        </span>
      ) : null}
      {onRefresh ? (
        <Button variant="quiet" size="sm" onClick={onRefresh} loading={refreshing} loadingText="Atualizando…" aria-label="Atualizar agora">
          <RefreshCw size={16} aria-hidden="true" />
          Atualizar
        </Button>
      ) : null}
    </span>
  );
}

export function PageHead({ title, sub, actions, titleId }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; titleId?: string }) {
  return (
    <header className="page-head">
      <div className="page-head__text">
        <h1 id={titleId} tabIndex={-1}>
          {title}
        </h1>
        {sub ? <p className="page-sub">{sub}</p> : null}
      </div>
      {actions ? <div className="row">{actions}</div> : null}
    </header>
  );
}
