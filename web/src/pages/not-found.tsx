import { Compass } from 'lucide-react';
import { EmptyState, LinkButton } from '../components/ui';
import { useTitle } from '../lib/title';

export function NotFoundPage() {
  useTitle('Página não encontrada');
  return (
    <div className="page">
      <EmptyState level={1} icon={<Compass size={40} />} title="Página não encontrada" action={<LinkButton to="/painel">Ir para o painel</LinkButton>}>
        O endereço que você abriu não existe no SITRAC. Use o menu para chegar onde precisa.
      </EmptyState>
    </div>
  );
}
