import { CTR_STATUS, CTR_STATUS_CODES, isCtrStatusCode, type CtrStatusCode } from '@shared/status';
import { ExternalLink, MapPinOff } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { atualizarAgora, useMapa } from '../api/hooks';
import { Notice } from '../components/ui';
import { StatusIcon } from '../components/status';
import { Button, EmptyState, ErrorNotice, PageHead, SkeletonRows, Stamp } from '../components/ui';
import { formatVolume, plural } from '../lib/format';
import { useTitle } from '../lib/title';
import { ContagemSituacoes } from './locais';

/** O mapa só é baixado nesta tela. Se o arquivo falhar, a lista abaixo continua servindo. */
const MapaGeral = lazy(() =>
  import('../components/mapa-geral-leaflet').catch(() => ({
    default: () => (
      <Notice kind="warn" title="O mapa não carregou">
        Confira a internet e abra a tela de novo. A lista abaixo mostra as mesmas obras.
      </Notice>
    ),
  })),
);

const SITUACOES_NO_FILTRO: CtrStatusCode[] = ['01', '00', '02', '03', '04', '05', '06'];

/** Tela "Caçambas no mapa": um ponto por obra, com o número de CTRs. Abre mostrando as caçambas que estão em obra. */
export function MapaGeralPage() {
  useTitle('Caçambas no mapa');
  const [params, setParams] = useSearchParams();
  const pedida = params.get('situacao') ?? '01';
  const situacao: CtrStatusCode | 'todas' = pedida === 'todas' ? 'todas' : isCtrStatusCode(pedida) ? pedida : '01';
  const query = useMapa(situacao);
  const dados = query.data;
  const [escolhida, setEscolhida] = useState<string | null>(null);

  const escolherFiltro = (valor: CtrStatusCode | 'todas') => {
    setEscolhida(null);
    setParams(valor === '01' ? {} : { situacao: valor }, { replace: true });
  };

  const ponto = dados?.pontos.find((p) => p.chave === escolhida) ?? null;
  const total = dados ? dados.pontos.length + dados.semLocal.length + dados.pendentes : 0;
  const prontas = dados ? dados.pontos.length + dados.semLocal.length : 0;

  return (
    <div className="page stack stack--lg">
      <PageHead
        title="Caçambas no mapa"
        sub="Cada ponto é uma obra, com o número de CTRs que tem ali. Toque no ponto para ver os detalhes."
        actions={<Stamp at={dados?.obtidoEm} refreshing={query.isFetching && !query.isPending} onRefresh={() => void atualizarAgora(['mapa'])} />}
      />

      <div className="filters" role="group" aria-label="Mostrar CTRs na situação">
        {SITUACOES_NO_FILTRO.map((code) => (
          <button key={code} type="button" className="filter" aria-pressed={situacao === code} onClick={() => escolherFiltro(code)}>
            <StatusIcon code={code} size={16} />
            {CTR_STATUS[code].label}
          </button>
        ))}
        <button type="button" className="filter" aria-pressed={situacao === 'todas'} onClick={() => escolherFiltro('todas')}>
          Todas
        </button>
      </div>

      {query.isPending ? (
        <section className="surface">
          <SkeletonRows rows={4} />
        </section>
      ) : query.isError && !dados ? (
        <ErrorNotice error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
      ) : dados && dados.totalObras === 0 ? (
        <EmptyState icon={<MapPinOff size={36} />} title={situacao === 'todas' ? 'Nenhuma CTR encontrada' : `Nenhuma CTR em “${CTR_STATUS[situacao].label}”`}>
          Quando houver CTRs nesta situação, as obras aparecem aqui.
        </EmptyState>
      ) : dados ? (
        <>
          {dados.pendentes > 0 ? (
            <p className="section-note" role="status">
              Localizando as obras no mapa: {prontas} de {total}. Os pontos aparecem aos poucos. Na próxima vez será bem mais rápido, porque cada endereço só precisa ser localizado uma vez.
            </p>
          ) : null}
          {dados.truncado ? (
            <p className="section-note">
              Mostrando as {total} obras com mais CTRs, de {dados.totalObras} no total. Escolha uma situação para ver as demais.
            </p>
          ) : null}

          <section className="surface surface--flush mapa mapa--geral" aria-label="Mapa das obras">
            <Suspense fallback={<div className="mapa__carregando" role="status"><span className="skeleton" aria-hidden="true" /><span className="mapa__carregando-texto">Carregando o mapa…</span></div>}>
              <MapaGeral pontos={dados.pontos} selecionada={escolhida} onSelecionar={setEscolhida} ajusteChave={situacao} />
            </Suspense>
          </section>
          <p className="section-note mapa__links">
            <span>Contorno tracejado: só achamos a rua, o bairro ou a cidade, então a posição é aproximada.</span>
            <a className="link-ext" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
              Mapa © colaboradores do OpenStreetMap <ExternalLink size={14} aria-hidden="true" />
            </a>
          </p>

          {ponto ? (
            <section className="surface stack" aria-labelledby="ponto-titulo">
              <div className="surface__head">
                <h2 id="ponto-titulo">{ponto.titulo}</h2>
                <Button variant="quiet" size="sm" onClick={() => setEscolhida(null)}>
                  Fechar
                </Button>
              </div>
              {ponto.subtitulo ? <p className="page-sub">{ponto.subtitulo}</p> : null}
              <ContagemSituacoes porSituacao={ponto.porSituacao} />
              <p className="section-note">
                {ponto.total} {plural(ponto.total, 'CTR', 'CTRs')} · Volume: {ponto.volumes.length === 0 ? '—' : ponto.volumes.map((v) => formatVolume(v.quantidade, v.unidade)).join(' + ')}
              </p>
              <div className="row">
                <Link className="btn btn--secondary" to={`/locais/obras/${encodeURIComponent(ponto.chave)}`}>
                  Ver a obra e as CTRs
                </Link>
              </div>
            </section>
          ) : null}

          {dados.pontos.length > 0 ? (
            <section className="surface surface--flush" aria-labelledby="lista-titulo">
              <div className="surface__head" style={{ padding: 'var(--s-4) var(--s-4) 0' }}>
                <h2 id="lista-titulo">Obras no mapa ({dados.pontos.length})</h2>
              </div>
              {dados.pontos.map((p) => (
                <button key={p.chave} type="button" className="card-row card-row--botao" aria-pressed={p.chave === escolhida} onClick={() => setEscolhida(p.chave)}>
                  <span className="card-row__top">
                    <span className="cell-main grupo__titulo">{p.titulo}</span>
                    <span className="grupo__total">
                      {p.total} {plural(p.total, 'CTR', 'CTRs')}
                    </span>
                  </span>
                  {p.subtitulo ? <span className="cell-sub">{p.subtitulo}</span> : null}
                </button>
              ))}
            </section>
          ) : null}

          {dados.semLocal.length > 0 ? (
            <section className="surface surface--flush" aria-labelledby="sem-titulo">
              <div className="surface__head" style={{ padding: 'var(--s-4) var(--s-4) 0' }}>
                <h2 id="sem-titulo">Não achamos no mapa ({dados.semLocal.length})</h2>
              </div>
              <p className="section-note" style={{ padding: '0 var(--s-4)' }}>Confira o endereço na tela da obra.</p>
              {dados.semLocal.map((s) => (
                <Link key={s.chave} className="card-row" to={`/locais/obras/${encodeURIComponent(s.chave)}`}>
                  <span className="card-row__top">
                    <span className="cell-main grupo__titulo">{s.titulo}</span>
                    <span className="grupo__total">
                      {s.total} {plural(s.total, 'CTR', 'CTRs')}
                    </span>
                  </span>
                  {s.subtitulo ? <span className="cell-sub">{s.subtitulo}</span> : null}
                </Link>
              ))}
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
