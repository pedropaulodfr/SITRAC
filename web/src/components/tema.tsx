import { Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { Button } from './ui';

type Tema = 'claro' | 'escuro';
const CHAVE = 'sitrac.tema';

const temaAtual = (): Tema => (document.documentElement.getAttribute('data-tema') === 'escuro' ? 'escuro' : 'claro');

export function aplicarTema(tema: Tema): void {
  document.documentElement.setAttribute('data-tema', tema);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', tema === 'escuro' ? '#0d1a19' : '#ffffff');
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', tema === 'escuro' ? 'dark' : 'light');
  try {
    window.localStorage.setItem(CHAVE, tema);
  } catch {
    /* sem armazenamento: vale só nesta visita */
  }
}

/** Alterna entre modo claro (padrão) e escuro. A escolha fica neste navegador. */
export function TemaToggle() {
  const [tema, setTema] = useState<Tema>(temaAtual);
  const proximo: Tema = tema === 'claro' ? 'escuro' : 'claro';
  return (
    <Button
      variant="quiet"
      size="sm"
      aria-label={tema === 'claro' ? 'Mudar para o modo escuro' : 'Mudar para o modo claro'}
      onClick={() => {
        aplicarTema(proximo);
        setTema(proximo);
      }}
    >
      {tema === 'claro' ? <Moon size={18} aria-hidden="true" /> : <Sun size={18} aria-hidden="true" />}
      <span className="only-wide">{tema === 'claro' ? 'Modo escuro' : 'Modo claro'}</span>
    </Button>
  );
}
