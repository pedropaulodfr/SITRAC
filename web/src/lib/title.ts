import { useEffect } from 'react';

let base = '';
let pendentes = 0;

/** O número de avisos do sino vai na frente do título ("(2) Painel — SITRAC"), para quem está em outra aba. */
function aplicar(): void {
  if (!base) return;
  document.title = pendentes > 0 ? `(${pendentes > 99 ? '99+' : pendentes}) ${base}` : base;
}

export function definirPendentesNoTitulo(n: number): void {
  pendentes = n;
  aplicar();
}

/** Título da aba/janela: "Painel — SITRAC". Leitores de tela e o histórico do navegador dependem disso. */
export function useTitle(title: string): void {
  useEffect(() => {
    base = `${title} — SITRAC`;
    aplicar();
  }, [title]);
}
