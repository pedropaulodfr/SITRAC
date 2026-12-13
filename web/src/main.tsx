import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { z } from 'zod';
import { queryClient } from './api/hooks';
import { App } from './app';
import { SessionProvider } from './state/session';
import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/pages.css';

// O zod compila validadores com `new Function` (JIT). A política de segurança do SITRAC não permite eval; sem isso o navegador
// registraria uma violação a cada abertura de formulário. Desligar o JIT não muda nenhum resultado, só o caminho interno.
z.config({ jitless: true });

const root = document.getElementById('root');
if (!root) throw new Error('Elemento #root não encontrado');

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <SessionProvider>
          <App />
        </SessionProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
