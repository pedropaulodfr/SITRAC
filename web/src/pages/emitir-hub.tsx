import { FilePlus2, Layers, MapPin, ScrollText } from 'lucide-react';
import { Hub } from '../components/hub';
import { PageHead } from '../components/ui';
import { useTitle } from '../lib/title';

export function EmitirHubPage() {
  useTitle('Emitir CTR');
  return (
    <div className="page stack stack--lg">
      <PageHead title="Emitir CTR" sub="Escolha o tipo de CTR que você quer emitir." />
      <Hub
        items={[
          { to: '/emitir/convencional', title: 'CTR convencional', text: 'Um tipo de resíduo, com o volume em m³ inteiros. É o caso mais comum.', icon: FilePlus2 },
          { to: '/emitir/multiplos', title: 'CTR com vários resíduos', text: 'Mais de um tipo de resíduo na mesma CTR.', icon: Layers },
          { to: '/emitir/pgrcc', title: 'CTR com PGRCC', text: 'Para obras que têm o Plano de Gerenciamento de Resíduos. Você informa o número do PGRCC.', icon: ScrollText },
          { to: '/emitir/por-local', title: 'CTR informando o local', text: 'A CTR já diz se a caçamba fica na via pública ou no canteiro de obra.', icon: MapPin },
        ]}
      />
    </div>
  );
}
