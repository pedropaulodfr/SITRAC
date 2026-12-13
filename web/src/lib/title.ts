import { useEffect } from 'react';

/** Título da aba/janela: "Painel — SITRAC". Leitores de tela e o histórico do navegador dependem disso. */
export function useTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} — SITRAC`;
  }, [title]);
}
