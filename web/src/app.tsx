import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { AppShell } from './components/shell';
import { CacambasHubPage } from './pages/cacambas-hub';
import { CtrDetailPage } from './pages/ctr-detail';
import { CtrListPage } from './pages/ctr-list';
import { DashboardPage } from './pages/dashboard';
import { EmitirHubPage } from './pages/emitir-hub';
import { LoginPage } from './pages/login';
import { NotFoundPage } from './pages/not-found';
import { LocaisPage, LocalDetalhePage } from './pages/locais';
import { MapaGeralPage } from './pages/mapa-geral';
import { ObrasPage } from './pages/obras';
import { InicioPage } from './pages/inicio';
import { PrivacidadePage } from './pages/privacidade';

// O painel de administração é um pedaço à parte: quem usa o SITRAC no dia a dia nunca baixa esse código.
const AdminPage = lazy(() => import('./pages/admin/admin').then((m) => ({ default: m.AdminPage })));

// Os formulários (react-hook-form + validações) só são baixados quando alguém abre um deles.
const EmitirPage = lazy(() => import('./pages/emitir').then((m) => ({ default: m.EmitirPage })));
const EnviarCacambaPage = lazy(() => import('./pages/cacamba-ops').then((m) => ({ default: m.EnviarCacambaPage })));
const RetirarCacambaPage = lazy(() => import('./pages/cacamba-ops').then((m) => ({ default: m.RetirarCacambaPage })));
const EnviarBasculantePage = lazy(() => import('./pages/cacamba-ops').then((m) => ({ default: m.EnviarBasculantePage })));
const ContaPage = lazy(() => import('./pages/conta').then((m) => ({ default: m.ContaPage })));

export function App() {
  return (
    <Routes>
      <Route path="/" element={<InicioPage />} />
      <Route path="/entrar/:codigo" element={<LoginPage />} />
      <Route path="/privacidade" element={<PrivacidadePage />} />
      <Route path="/admin" element={<Suspense fallback={null}><AdminPage /></Suspense>} />
      <Route element={<AppShell />}>
        <Route path="/painel" element={<DashboardPage />} />
        <Route path="/ctrs" element={<CtrListPage />} />
        <Route path="/ctrs/:numero" element={<CtrDetailPage />} />
        <Route path="/obras" element={<ObrasPage />} />
        <Route path="/mapa" element={<MapaGeralPage />} />
        <Route path="/locais" element={<Navigate to="/locais/obras" replace />} />
        <Route path="/locais/:tipo" element={<LocaisPage />} />
        <Route path="/locais/:tipo/:chave" element={<LocalDetalhePage />} />
        <Route path="/emitir" element={<EmitirHubPage />} />
        <Route path="/emitir/convencional" element={<EmitirPage modo="simples" />} />
        <Route path="/emitir/multiplos" element={<EmitirPage modo="multiplos" />} />
        <Route path="/emitir/pgrcc" element={<EmitirPage modo="pgrcc" />} />
        <Route path="/emitir/por-local" element={<EmitirPage modo="local" />} />
        <Route path="/cacambas" element={<CacambasHubPage />} />
        <Route path="/cacambas/enviar" element={<EnviarCacambaPage comLocal={false} />} />
        <Route path="/cacambas/enviar-com-local" element={<EnviarCacambaPage comLocal />} />
        <Route path="/cacambas/retirar" element={<RetirarCacambaPage />} />
        <Route path="/cacambas/basculante" element={<EnviarBasculantePage />} />
        <Route path="/conta" element={<ContaPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
