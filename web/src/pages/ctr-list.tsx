import { CTR_STATUS, CTR_STATUS_CODES, isCtrStatusCode, type CtrStatusCode } from '@shared/status';
import type { CtrDTO } from '@shared/contracts';
import { isValidCtrNumber } from '@shared/validators';
import { ChevronLeft, ChevronRight, ClipboardList, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { atualizarAgora, useCtrs } from '../api/hooks';
import { StatusChip, StatusIcon } from '../components/status';
import { Button, EmptyState, ErrorNotice, Field, LinkButton, PageHead, SkeletonRows, Stamp } from '../components/ui';
import { formatVolume, oneLineAddress, orDash } from '../lib/format';
import { useTitle } from '../lib/title';

const POR_PAGINA = 25;

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

const residuosTexto = (ctr: CtrDTO): string =>
  ctr.residuos.length === 0
    ? '—'
    : ctr.residuos.map((r) => `${r.classeDescricao ?? `Classe ${r.classe}`} · ${formatVolume(r.quantidade, r.unidade)}`).join('; ');

function Row({ ctr }: { ctr: CtrDTO }) {
  return (
    <tr>
      <td>
        <Link className="ctr-number" to={`/ctrs/${encodeURIComponent(ctr.numero)}`}>
          {ctr.numero}
        </Link>
      </td>
      <td>
        <StatusChip code={ctr.status} rccText={ctr.statusRcc} />
      </td>
      <td>
        <span className="cell-main">{residuosTexto(ctr)}</span>
      </td>
      <td>
        <span className="cell-main">{orDash(ctr.tipoVeiculo.descricao)}</span>
        {ctr.placa ? <span className="cell-sub mono">{ctr.placa}</span> : null}
      </td>
      <td>
        <span className="cell-main">{oneLineAddress(ctr.obra)}</span>
        <span className="cell-sub">{orDash(ctr.gerador.nome)}</span>
      </td>
    </tr>
  );
}

function CardItem({ ctr }: { ctr: CtrDTO }) {
  return (
    <Link className="card-row" to={`/ctrs/${encodeURIComponent(ctr.numero)}`}>
      <span className="card-row__top">
        <span className="ctr-number">{ctr.numero}</span>
        <StatusChip code={ctr.status} rccText={ctr.statusRcc} />
      </span>
      <span className="cell-main">{residuosTexto(ctr)}</span>
      <span className="cell-sub">{oneLineAddress(ctr.obra)}</span>
      {ctr.placa || ctr.gerador.nome ? (
        <span className="cell-sub">{[ctr.placa, ctr.gerador.nome].filter(Boolean).join(' · ')}</span>
      ) : null}
    </Link>
  );
}

/** Tela 4: lista de CTRs. O filtro, a busca e a página ficam no endereço, então o botão "Voltar" do navegador funciona. */
export function CtrListPage() {
  useTitle('CTRs');
  const [params, setParams] = useSearchParams();
  const situacaoParam = params.get('situacao') ?? 'todas';
  const situacao: CtrStatusCode | 'todas' = isCtrStatusCode(situacaoParam) ? situacaoParam : 'todas';
  const buscaUrl = params.get('busca') ?? '';
  const pagina = Math.max(1, Number(params.get('pagina')) || 1);

  const [buscaTexto, setBuscaTexto] = useState(buscaUrl);
  const buscaAtrasada = useDebounced(buscaTexto, 350);

  useEffect(() => {
    if (buscaAtrasada.trim() === buscaUrl.trim()) return;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (buscaAtrasada.trim()) next.set('busca', buscaAtrasada.trim());
        else next.delete('busca');
        next.delete('pagina');
        return next;
      },
      { replace: true },
    );
  }, [buscaAtrasada, buscaUrl, setParams]);

  const query = useCtrs({ situacao, busca: buscaUrl, pagina, porPagina: POR_PAGINA });
  const lista = query.data;

  const escolher = (valor: CtrStatusCode | 'todas') =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (valor === 'todas') next.delete('situacao');
      else next.set('situacao', valor);
      next.delete('pagina');
      return next;
    });

  const irParaPagina = (nova: number) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (nova <= 1) next.delete('pagina');
      else next.set('pagina', String(nova));
      return next;
    });

  const parecenumero = isValidCtrNumber(buscaUrl) && /\d/.test(buscaUrl);

  return (
    <div className="page stack stack--lg">
      <PageHead
        title="CTRs"
        sub="Todas as CTRs da sua empresa, direto do RCC."
        actions={<Stamp at={lista?.obtidoEm} refreshing={query.isFetching && !query.isPending} onRefresh={() => void atualizarAgora(['ctrs'])} />}
      />

      <div className="stack">
        <Field label="Buscar" hint="Procure pelo número da CTR, pela rua, pelo nome do gerador ou pela placa.">
          {(control) => (
            <div style={{ position: 'relative' }}>
              <Search size={18} aria-hidden="true" style={{ position: 'absolute', left: 14, top: 14, color: 'var(--ink-3)' }} />
              <input {...control} className="input" style={{ paddingLeft: '2.5rem' }} type="search" autoComplete="off" value={buscaTexto} onChange={(e) => setBuscaTexto(e.target.value)} placeholder="Ex.: AB-12345678" />
            </div>
          )}
        </Field>

        <div className="filters" role="group" aria-label="Filtrar por situação">
          <button type="button" className="filter" aria-pressed={situacao === 'todas'} onClick={() => escolher('todas')}>
            Todas
          </button>
          {CTR_STATUS_CODES.map((code) => (
            <button key={code} type="button" className="filter" aria-pressed={situacao === code} onClick={() => escolher(code)}>
              <StatusIcon code={code} size={16} />
              {CTR_STATUS[code].label}
            </button>
          ))}
        </div>
      </div>

      <section className="surface surface--flush" aria-live="polite" aria-busy={query.isFetching}>
        {query.isPending ? (
          <div style={{ padding: 'var(--s-5)' }}>
            <SkeletonRows rows={6} />
          </div>
        ) : query.isError && !lista ? (
          <div style={{ padding: 'var(--s-5)' }}>
            <ErrorNotice error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
          </div>
        ) : lista ? (
          <>
            {query.isError ? (
              <div style={{ padding: 'var(--s-4)' }}>
                <ErrorNotice error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
              </div>
            ) : null}
            {lista.itens.length === 0 ? (
              <EmptyState
                icon={<ClipboardList size={36} />}
                title={lista.filtro.busca ? `Nenhuma CTR encontrada para “${lista.filtro.busca}”` : situacao === 'todas' ? 'Nenhuma CTR encontrada' : `Nenhuma CTR em “${CTR_STATUS[situacao].label}”`}
                action={
                  <div className="row">
                    {parecenumero ? (
                      <LinkButton to={`/ctrs/${encodeURIComponent(buscaUrl.trim())}`} variant="secondary">
                        Procurar “{buscaUrl.trim()}” no RCC pelo número
                      </LinkButton>
                    ) : null}
                    {situacao !== 'todas' || lista.filtro.busca ? (
                      <Button
                        variant="quiet"
                        onClick={() => {
                          setBuscaTexto('');
                          setParams({});
                        }}
                      >
                        Limpar filtros
                      </Button>
                    ) : null}
                  </div>
                }
              >
                {lista.filtro.busca ? 'Confira a escrita. A busca procura no que o RCC devolveu para a situação escolhida.' : 'Quando houver CTRs nesta situação, elas aparecem aqui.'}
              </EmptyState>
            ) : (
              <>
                <div className="table-wrap only-wide">
                  <table className="table">
                    <caption className="sr-only">CTRs encontradas</caption>
                    <thead>
                      <tr>
                        <th scope="col">CTR</th>
                        <th scope="col">Situação</th>
                        <th scope="col">Resíduo</th>
                        <th scope="col">Equipamento</th>
                        <th scope="col">Obra e gerador</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lista.itens.map((ctr) => (
                        <Row key={`${ctr.numero}-${ctr.id}`} ctr={ctr} />
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="cards only-narrow">
                  {lista.itens.map((ctr) => (
                    <CardItem key={`${ctr.numero}-${ctr.id}`} ctr={ctr} />
                  ))}
                </div>
                <nav className="pager" aria-label="Páginas">
                  <span className="pager__info">
                    {(lista.pagina - 1) * lista.porPagina + 1}–{(lista.pagina - 1) * lista.porPagina + lista.itens.length} de {lista.total} {plural(lista.total)}
                  </span>
                  <span className="row">
                    <Button variant="secondary" size="sm" disabled={lista.pagina <= 1} onClick={() => irParaPagina(lista.pagina - 1)}>
                      <ChevronLeft size={16} aria-hidden="true" /> Anterior
                    </Button>
                    <span className="pager__info">
                      Página {lista.pagina} de {lista.paginas}
                    </span>
                    <Button variant="secondary" size="sm" disabled={lista.pagina >= lista.paginas} onClick={() => irParaPagina(lista.pagina + 1)}>
                      Próxima <ChevronRight size={16} aria-hidden="true" />
                    </Button>
                  </span>
                </nav>
              </>
            )}
          </>
        ) : null}
      </section>
    </div>
  );
}

const plural = (n: number): string => (n === 1 ? 'CTR' : 'CTRs');
