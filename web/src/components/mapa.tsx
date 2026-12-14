import type { LocalizacaoDTO, TipoAgrupamento } from '@shared/contracts';
import type { UseQueryResult } from '@tanstack/react-query';
import { ExternalLink, MapPinOff } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { isApiError } from '../api/client';
import { useLocalizacaoCtr, useLocalizacaoGrupo } from '../api/hooks';
import { ErrorNotice, Notice } from './ui';

/** Se o arquivo do mapa não carregar (sem internet, por exemplo), a tela continua inteira e só o mapa some, com aviso. */
const MapaLeaflet = lazy(() =>
  import('./mapa-leaflet').catch(() => ({
    default: () => (
      <Notice kind="warn" title="O mapa não carregou">
        Confira a internet e abra a tela de novo. O endereço acima continua valendo.
      </Notice>
    ),
  })),
);

const AVISO_APROXIMADO: Record<Exclude<LocalizacaoDTO['precisao'], 'endereco'>, string> = {
  rua: 'Achamos a rua, mas não o número. O círculo mostra a região da rua.',
  bairro: 'Achamos só o bairro. O círculo mostra a região aproximada.',
  cidade: 'Achamos só a cidade. Confira o endereço acima.',
};

function Carregando() {
  return (
    <div className="mapa__carregando" role="status">
      <span className="skeleton" aria-hidden="true" />
      <span className="mapa__carregando-texto">Localizando no mapa…</span>
    </div>
  );
}

/** Mostra o resultado de uma consulta de localização. Falha ou demora do mapa nunca atrapalha o resto da tela. */
function MapaDaConsulta({ query }: { query: UseQueryResult<LocalizacaoDTO> }) {
  if (query.isPending) return <Carregando />;

  if (query.isError) {
    if (isApiError(query.error) && query.error.status === 404) {
      return (
        <div className="mapa__vazio">
          <MapPinOff size={28} aria-hidden="true" />
          <p>
            <strong>{query.error.erro.titulo}</strong>
            <br />
            {query.error.erro.mensagem}
          </p>
        </div>
      );
    }
    return <ErrorNotice error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />;
  }

  const { lat, lon, precisao } = query.data;
  const abrir = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`;
  return (
    <div className="mapa stack">
      <Suspense fallback={<Carregando />}>
        <MapaLeaflet lat={lat} lon={lon} precisao={precisao} />
      </Suspense>
      {precisao !== 'endereco' ? <p className="section-note">{AVISO_APROXIMADO[precisao]}</p> : null}
      <p className="section-note mapa__links">
        <a className="link-ext" href={abrir} target="_blank" rel="noopener noreferrer">
          Abrir o mapa em tela cheia <ExternalLink size={14} aria-hidden="true" />
        </a>
        <a className="link-ext" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
          Mapa © colaboradores do OpenStreetMap
        </a>
      </p>
    </div>
  );
}

/** Mapa com a localização da obra de uma CTR. */
export function MapaDaObra({ numero }: { numero: string }) {
  return <MapaDaConsulta query={useLocalizacaoCtr(numero)} />;
}

/** Mapa do endereço de uma obra ou de um gerador (grupo de CTRs). */
export function MapaDoGrupo({ tipo, chave }: { tipo: TipoAgrupamento; chave: string }) {
  return <MapaDaConsulta query={useLocalizacaoGrupo(tipo, chave)} />;
}
