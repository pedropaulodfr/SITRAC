import { HardHat, MapPin, PackageMinus, PackagePlus, Truck } from 'lucide-react';
import { Hub } from '../components/hub';
import { PageHead } from '../components/ui';
import { useTitle } from '../lib/title';

/** Entrada das telas 9 a 12: tudo o que se faz com a caçamba depois que a CTR está emitida. */
export function CacambasHubPage() {
  useTitle('Caçambas');
  return (
    <div className="page stack stack--lg">
      <PageHead title="Caçambas" sub="O que você quer fazer com a caçamba?" />
      <Hub
        items={[
          { to: '/cacambas/enviar', title: 'Enviar caçamba para a obra', text: 'Informe a CTR, a placa do caminhão e o número da caçamba.', icon: PackagePlus },
          { to: '/cacambas/enviar-com-local', title: 'Enviar informando o local', text: 'O mesmo envio, dizendo se a caçamba fica na via pública ou no canteiro de obra.', icon: MapPin },
          { to: '/cacambas/basculante', title: 'Enviar caminhão basculante', text: 'Para entregas que vão direto ao destino, sem caçamba.', icon: Truck },
          { to: '/cacambas/retirar', title: 'Retirar caçamba da obra', text: 'Registre a retirada e o destino final do resíduo.', icon: PackageMinus },
          { to: '/obras', title: 'Caçambas em obra', text: 'Veja quais caçambas estão paradas em obra e há quanto tempo.', icon: HardHat },
        ]}
      />
    </div>
  );
}
