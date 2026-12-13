import { useSaude } from '../api/hooks';
import { ErrorNotice } from '../components/ui';
import { LoginPage } from './login';
import { PrefeituraPage } from './prefeitura';

/**
 * Tela inicial. Com a lista de assinaturas ligada, cada login já está vinculado a uma prefeitura: a pessoa só digita usuário e senha
 * (e escolhe a prefeitura apenas se o mesmo login valer em mais de uma). Sem a lista (desenvolvimento, simulação) o servidor não
 * sabe a prefeitura de cada login, então a escolha continua sendo o primeiro passo.
 */
export function InicioPage() {
  const saude = useSaude();
  if (saude.isError) {
    return (
      <div className="entry">
        <main className="entry__main" id="conteudo" tabIndex={-1}>
          <ErrorNotice error={saude.error} onRetry={() => void saude.refetch()} retrying={saude.isFetching} />
        </main>
      </div>
    );
  }
  if (saude.isPending) return <div className="entry" role="status" aria-label="Carregando" />;
  return saude.data.escolhePrefeitura ? <PrefeituraPage /> : <LoginPage />;
}
