import { useEffect, useRef } from 'react';

/**
 * Quando a tela troca de etapa sem trocar de endereço (formulário → conferência → resultado), o foco vai para
 * o título novo. Quem usa leitor de tela ouve a mudança; quem usa teclado continua de onde faz sentido.
 */
export function useFocusHeadingOnChange(dependency: unknown): void {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [dependency]);
}
