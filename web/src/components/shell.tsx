import { Building2, FilePlus2, MapPinned, FlaskConical, HardHat, LayoutDashboard, ListChecks, LogOut, Settings, TriangleAlert, Truck } from 'lucide-react';
import { Suspense, useEffect, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router';
import { useSaude } from '../api/hooks';
import { useSession } from '../state/session';
import { Sino } from './sino';
import { TemaToggle } from './tema';
import { Button, SkeletonRows } from './ui';

export function Brand({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} className="brand" aria-label="SITRAC — Sua operação sob controle">
      <svg className="brand__mark" viewBox="0 0 64 64" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="#0f766e" />
        <path d="M10 25h44l-5 21a3 3 0 0 1-2.9 2.3H17.9A3 3 0 0 1 15 46z" fill="#fff" />
        <path d="M8 21h48" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
        <path d="M20 31h24M21.5 38h21" stroke="#0f766e" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <span className="brand__name">SITRAC</span>
    </Link>
  );
}

/** Faixa fixa quando o servidor está ligado ao RCC simulado: nada ali pode ser confundido com o RCC oficial. */
export function SimulatedBanner() {
  const saude = useSaude();
  if (saude.data?.ambiente.tipo !== 'simulado') return null;
  return (
    <div className="sim-banner" role="note">
      <FlaskConical size={18} aria-hidden="true" />
      <span>{saude.data.ambiente.rotulo}</span>
    </div>
  );
}

const NAV = [
  { to: '/painel', label: 'Painel', icon: LayoutDashboard, tab: true },
  { to: '/ctrs', label: 'CTRs', icon: ListChecks, tab: true },
  { to: '/mapa', label: 'Caçambas no mapa', icon: MapPinned, tab: false },
  { to: '/locais', label: 'Obras e geradores', icon: Building2, tab: false },
  { to: '/obras', label: 'Caçambas em obra', icon: HardHat, tab: false },
  { to: '/emitir', label: 'Emitir CTR', icon: FilePlus2, tab: true },
  { to: '/cacambas', label: 'Caçambas', icon: Truck, tab: true },
  { to: '/conta', label: 'Minha conta', icon: Settings, tab: true },
] as const;

function Nav({ variant }: { variant: 'side' | 'tabs' }) {
  const items = variant === 'tabs' ? NAV.filter((i) => i.tab) : NAV;
  return (
    <nav className={variant === 'side' ? 'app-nav' : 'tabbar'} aria-label="Principal">
      {items.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to}>
          <Icon size={variant === 'side' ? 20 : 24} aria-hidden="true" />
          <span>{variant === 'tabs' && label === 'Minha conta' ? 'Conta' : label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export function AppShell() {
  const { sessao, sair, status, motivoDoFim, minutosDoFim } = useSession();
  const location = useLocation();

  // Ao trocar de tela, o foco vai para o título (leitor de tela anuncia a nova página; teclado começa dali).
  useEffect(() => {
    const heading = document.querySelector<HTMLElement>('main h1');
    heading?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  if (status === 'loading') return <Splash />;
  if (status === 'anonimo') {
    // "Saiu" e "a sessão terminou" são avisos diferentes; quem nunca teve sessão nesta aba (link direto) não recebe aviso nenhum.
    const motivo = motivoDoFim();
    const minutos = minutosDoFim();
    const state =
      motivo === 'saiu'
        ? { aviso: 'saiu' }
        : motivo === 'saiu-sem-confirmar'
          ? { aviso: 'saiu-sem-confirmar', ...(minutos ? { minutos } : {}) }
          : sessao?.bloqueio
            ? { aviso: 'assinatura' }
            : { ...(motivo === 'expirada' ? { aviso: 'sessao-expirada' } : {}), from: location.pathname + location.search };
    return <Navigate to="/" replace state={state} />;
  }

  return (
    <div className="app">
      <div>
        <SimulatedBanner />
        {sessao?.assinatura ? (
          <div className="billing-banner" role="status">
            <TriangleAlert size={18} aria-hidden="true" />
            <span>{sessao.assinatura.mensagem} Fale com sitracgestao@gmail.com.</span>
          </div>
        ) : null}
        <a className="skip-link" href="#conteudo">
          Ir para o conteúdo
        </a>
        <header className="app-header">
          <Brand to="/painel" />
          <div className="app-header__who">
            <div className="who">
              <span className="who__city">
                <Building2 size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} aria-hidden="true" />
                {sessao?.prefeitura?.nome}
              </span>
              <span className="who__user">{sessao?.usuario}</span>
            </div>
            <Sino />
            <TemaToggle />
            <Button variant="quiet" size="sm" onClick={() => void sair()} aria-label="Sair do SITRAC">
              <LogOut size={18} aria-hidden="true" />
              <span className="only-wide" style={{ display: undefined }}>
                Sair
              </span>
            </Button>
          </div>
        </header>
      </div>
      <div className="app-body">
        <Nav variant="side" />
        <main id="conteudo" tabIndex={-1} className="app-main">
          <Suspense
            fallback={
              <div className="page">
                <SkeletonRows rows={4} />
              </div>
            }
          >
            <Outlet />
          </Suspense>
          <footer className="entry__foot">
            <Link to="/privacidade">Política de Privacidade</Link>
          </footer>
        </main>
      </div>
      <Nav variant="tabs" />
    </div>
  );
}

export function Splash({ children }: { children?: ReactNode }) {
  return (
    <div className="entry" role="status" aria-label="Carregando">
      <div className="entry__top">
        <Brand />
      </div>
      <div className="entry__main">{children ?? <span className="sr-only">Carregando…</span>}</div>
    </div>
  );
}
