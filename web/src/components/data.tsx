import { useId, type ReactNode } from 'react';

export interface KvEntry {
  label: string;
  value: ReactNode;
  mono?: boolean;
}

/** Pares "rótulo → valor". Lista de definição de verdade (leitor de tela anuncia rótulo e valor juntos). */
export function KvList({ items }: { items: KvEntry[] }) {
  return (
    <dl className="kv">
      {items.map((item) => (
        <div className="kv__item" key={item.label}>
          <dt>{item.label}</dt>
          <dd className={item.mono ? 'mono' : undefined}>{item.value || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Bloco com título (um `h2`) e conteúdo. */
export function Section({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section className="surface" aria-labelledby={id}>
      <div className="surface__head">
        <h2 id={id}>{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}
