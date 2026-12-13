import type { MtrDTO } from '@shared/contracts';
import { HardHat, Search, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { atualizarAgora, useObras } from '../api/hooks';
import { EmptyState, ErrorNotice, Field, PageHead, SkeletonRows, Stamp } from '../components/ui';
import { daysSince, describeDays, formatLocal, formatVolume, oneLineAddress, orDash } from '../lib/format';
import { useTitle } from '../lib/title';

const normalize = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

function Origem({ obra }: { obra: MtrDTO }) {
  if (obra.tipo === 'fiscalizacao') {
    return (
      <span className="chip chip--warn" title="Caçamba registrada pela fiscalização">
        <TriangleAlert size={14} aria-hidden="true" /> Fiscalização
      </span>
    );
  }
  return null;
}

const Numero = ({ obra }: { obra: MtrDTO }) =>
  obra.tipo === 'ctr' ? (
    <Link className="ctr-number" to={`/ctrs/${encodeURIComponent(obra.numero)}`}>
      {obra.numero}
    </Link>
  ) : (
    <span className="ctr-number">{obra.numero}</span>
  );

/** Caçambas em obra (ListaMTRs). Da mais antiga para a mais recente: quem está parada há mais tempo aparece primeiro. */
export function ObrasPage() {
  useTitle('Caçambas em obra');
  const query = useObras();
  const [busca, setBusca] = useState('');

  const itens = useMemo(() => {
    const todas = [...(query.data?.itens ?? [])].sort((a, b) => (a.entregueEm ?? '9999').localeCompare(b.entregueEm ?? '9999'));
    const palavras = normalize(busca).split(/\s+/).filter(Boolean);
    if (palavras.length === 0) return todas;
    return todas.filter((o) => {
      const texto = normalize([o.numero, o.identificacaoCacamba, oneLineAddress(o.endereco), o.gerador.nome, o.classe].filter(Boolean).join(' '));
      return palavras.every((w) => texto.includes(w));
    });
  }, [query.data, busca]);

  return (
    <div className="page stack stack--lg">
      <PageHead
        title="Caçambas em obra"
        sub="As caçambas que estão em obra agora, da que está parada há mais tempo para a mais recente."
        actions={<Stamp at={query.data?.obtidoEm} refreshing={query.isFetching && !query.isPending} onRefresh={() => void atualizarAgora(['obras'])} />}
      />

      <Field label="Buscar" hint="Procure pelo número da CTR, número da caçamba, rua ou gerador.">
        {(control) => (
          <div style={{ position: 'relative' }}>
            <Search size={18} aria-hidden="true" style={{ position: 'absolute', left: 14, top: 14, color: 'var(--ink-3)' }} />
            <input {...control} className="input" style={{ paddingLeft: '2.5rem' }} type="search" autoComplete="off" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
        )}
      </Field>

      <section className="surface surface--flush" aria-live="polite">
        {query.isPending ? (
          <div style={{ padding: 'var(--s-5)' }}>
            <SkeletonRows rows={5} />
          </div>
        ) : query.isError ? (
          <div style={{ padding: 'var(--s-5)' }}>
            <ErrorNotice error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
          </div>
        ) : itens.length === 0 ? (
          <EmptyState icon={<HardHat size={36} />} title={busca ? 'Nada encontrado' : 'Nenhuma caçamba em obra'}>
            {busca ? 'Confira a escrita ou apague parte do que digitou.' : 'Quando você enviar uma caçamba para a obra, ela aparece aqui.'}
          </EmptyState>
        ) : (
          <>
            <div className="table-wrap only-wide">
              <table className="table">
                <caption className="sr-only">Caçambas em obra</caption>
                <thead>
                  <tr>
                    <th scope="col">CTR</th>
                    <th scope="col">Entregue</th>
                    <th scope="col">Caçamba</th>
                    <th scope="col">Endereço</th>
                    <th scope="col">Resíduo</th>
                  </tr>
                </thead>
                <tbody>
                  {itens.map((o) => (
                    <tr key={`${o.processo}-${o.numero}`}>
                      <td>
                        <Numero obra={o} /> <Origem obra={o} />
                      </td>
                      <td className="nowrap">
                        <span className="cell-main">{describeDays(daysSince(o.entregueEm))}</span>
                        <span className="cell-sub">{formatLocal(o.entregueEm)}</span>
                      </td>
                      <td className="mono">{orDash(o.identificacaoCacamba)}</td>
                      <td>
                        <span className="cell-main">{oneLineAddress(o.endereco)}</span>
                        <span className="cell-sub">{orDash(o.gerador.nome)}</span>
                      </td>
                      <td className="nowrap">
                        <span className="cell-main">{orDash(o.classe)}</span>
                        <span className="cell-sub">{formatVolume(o.quantidade, 'm³')}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="cards only-narrow">
              {itens.map((o) => (
                <div className="card-row" key={`${o.processo}-${o.numero}`}>
                  <span className="card-row__top">
                    <Numero obra={o} />
                    <Origem obra={o} />
                  </span>
                  <span className="cell-main">
                    {describeDays(daysSince(o.entregueEm))} em obra{o.identificacaoCacamba ? ` · caçamba ${o.identificacaoCacamba}` : ''}
                  </span>
                  <span className="cell-sub">{oneLineAddress(o.endereco)}</span>
                  <span className="cell-sub">
                    {orDash(o.classe)} · {formatVolume(o.quantidade, 'm³')} · entregue em {formatLocal(o.entregueEm)}
                  </span>
                </div>
              ))}
            </div>
            <div className="pager">
              <span className="pager__info">
                {itens.length} {itens.length === 1 ? 'caçamba' : 'caçambas'}
              </span>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
