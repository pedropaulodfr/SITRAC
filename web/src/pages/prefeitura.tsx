import { ChevronRight, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { usePrefeituras } from '../api/hooks';
import { Brand, SimulatedBanner } from '../components/shell';
import { TemaToggle } from '../components/tema';
import { ErrorNotice, Field, Notice, Skeleton } from '../components/ui';
import { useTitle } from '../lib/title';

const LAST_KEY = 'sitrac.ultimaPrefeitura';
export const rememberCity = (codigo: string): void => {
  try {
    localStorage.setItem(LAST_KEY, codigo);
  } catch {
    /* navegação privada: sem problema */
  }
};
const lastCity = (): string | null => {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
};

const normalize = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

export interface EstadoDeEntrada {
  aviso?: string;
  from?: string;
  minutos?: number;
}

/** Avisos que acompanham a volta ao começo: sessão que terminou, acesso suspenso, saída. */
export function AvisosDeSessao({ estado }: { estado: EstadoDeEntrada | null | undefined }) {
  const aviso = estado?.aviso;
  return (
    <>
        {aviso === 'sessao-expirada' ? (
          <Notice kind="info" title="Sua sessão terminou">
            Por segurança, o acesso vale por algumas horas e termina depois de um tempo parado. Entre de novo.
          </Notice>
        ) : null}
        {aviso === 'assinatura' ? (
          <Notice kind="warn" title="Acesso ao SITRAC suspenso">
            A assinatura da sua empresa está suspensa ou não foi encontrada. Fale com o SITRAC pelo e-mail sitracgestao@gmail.com para regularizar. Seus dados no RCC não foram alterados.
          </Notice>
        ) : null}
        {aviso === 'saiu' ? (
          <Notice kind="success" title="Você saiu do SITRAC">
            Sua senha foi apagada da sessão.
          </Notice>
        ) : null}
        {aviso === 'saiu-sem-confirmar' ? (
          <Notice kind="warn" title="Não deu para confirmar a saída">
            O SITRAC não conseguiu avisar o servidor de que você saiu. A sua sessão pode continuar aberta e só termina sozinha depois de{' '}
            {estado?.minutos ? `${estado.minutos} minutos` : 'um tempo'} sem uso. Se este aparelho é de uso compartilhado, entre de novo quando a conexão voltar e saia outra vez.
          </Notice>
        ) : null}

    </>
  );
}

/** Tela 1 (só sem lista de assinaturas): escolha da prefeitura. A lista vem do RCC (ListaPrefeituras): nada é fixo no código. */
export function PrefeituraPage() {
  useTitle('Escolha a prefeitura');
  const query = usePrefeituras();
  const location = useLocation();
  const estado = location.state as EstadoDeEntrada | null;
  // link direto para uma tela interna: depois do login a pessoa volta para ela
  const levar = estado?.from ? { from: estado.from } : undefined;
  const [busca, setBusca] = useState('');
  const ultima = useMemo(lastCity, []);

  const itens = query.data?.itens ?? [];
  const filtradas = useMemo(() => {
    const words = normalize(busca).split(/\s+/).filter(Boolean);
    return words.length === 0 ? itens : itens.filter((p) => words.every((w) => normalize(`${p.nome} ${p.codigo}`).includes(w)));
  }, [itens, busca]);
  const recente = itens.find((p) => p.codigo === ultima);

  return (
    <div className="entry">
      <div>
        <SimulatedBanner />
        <div className="entry__top">
          <Brand />
          <TemaToggle />
        </div>
      </div>
      <main className="entry__main" id="conteudo" tabIndex={-1}>
        <div className="stack">
          <h1 className="entry__title" tabIndex={-1}>
            Escolha a sua prefeitura
          </h1>
          <p className="page-sub">Em qual prefeitura a sua empresa tem cadastro no RCC? Depois você entra com o mesmo usuário e senha que já usa lá.</p>
        </div>

        <AvisosDeSessao estado={estado} />

        {query.isPending ? (
          <div className="stack" role="status" aria-label="Carregando prefeituras">
            <Skeleton height="2.9rem" />
            <Skeleton height="3.5rem" />
            <Skeleton height="3.5rem" />
            <Skeleton height="3.5rem" />
          </div>
        ) : query.isError ? (
          <ErrorNotice error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
        ) : (
          <>
            {query.data.desatualizada ? (
              <Notice kind="warn" title="Lista de prefeituras desatualizada">
                O RCC não respondeu agora; esta é a última lista que o SITRAC conseguiu ler.
              </Notice>
            ) : null}

            <Field label="Procurar prefeitura" hint="Digite parte do nome ou o código.">
              {(control) => (
                <div style={{ position: 'relative' }}>
                  <Search size={18} aria-hidden="true" style={{ position: 'absolute', left: 14, top: 14, color: 'var(--ink-3)' }} />
                  <input {...control} className="input" style={{ paddingLeft: '2.5rem' }} type="search" autoComplete="off" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Ex.: São Paulo" />
                </div>
              )}
            </Field>

            {recente && !busca ? (
              <div className="stack">
                <h2 className="track__label">Última usada neste aparelho</h2>
                <Link to={`/entrar/${recente.codigo}`} state={levar} className="city city--last">
                  <span>{recente.nome}</span>
                  <span className="city__code" aria-label={`código ${recente.codigo}`}>{recente.codigo}</span>
                  <ChevronRight size={20} aria-hidden="true" />
                </Link>
              </div>
            ) : null}

            <div className="stack">
              <h2 className="track__label" aria-live="polite">
                {busca ? `${filtradas.length} ${filtradas.length === 1 ? 'resultado' : 'resultados'}` : `Todas as prefeituras (${itens.length})`}
              </h2>
              {filtradas.length === 0 ? (
                <Notice kind="info" title="Nenhuma prefeitura com esse nome">
                  Confira a escrita ou apague parte do que digitou.
                </Notice>
              ) : (
                <ul className="city-list" role="list">
                  {filtradas.map((p) => (
                    <li key={p.codigo}>
                      <Link to={`/entrar/${p.codigo}`} state={levar} className="city">
                        <span>{p.nome}</span>
                        <span className="city__code" aria-label={`código ${p.codigo}`}>{p.codigo}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </main>
      <footer className="entry__foot">
        SITRAC — Sua operação sob controle. Os dados vêm do RCC / Coletas Online. · <Link to="/privacidade">Privacidade</Link>
      </footer>
    </div>
  );
}
