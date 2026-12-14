import { CTR_STATUS, CTR_STATUS_CODES, type CtrStatusCode } from '@shared/status';
import { useQueries } from '@tanstack/react-query';
import { ArrowRight, Building2, MapPinned, FilePlus2, ListChecks, PackageMinus, PackagePlus, UsersRound } from 'lucide-react';
import { Link } from 'react-router';
import { atualizarAgora, resumoOptions, useObras } from '../api/hooks';
import { StatusIcon } from '../components/status';
import { Button, EmptyState, ErrorNotice, LinkButton, PageHead, SkeletonRows, Stamp } from '../components/ui';
import { daysSince, describeDays, formatLocal, oneLineAddress, plural } from '../lib/format';
import { useTitle } from '../lib/title';
import { useSession } from '../state/session';

/** Cada situação é lida e pode falhar sozinha: um número nunca aparece como 0 quando a consulta, na verdade, falhou. */
function Step({
  code,
  quantidade,
  carregando,
  falhou,
  onRetry,
}: {
  code: CtrStatusCode;
  quantidade: number | undefined;
  carregando: boolean;
  falhou: boolean;
  onRetry: () => void;
}) {
  const info = CTR_STATUS[code];
  const classe = `step step--${info.tone}`;
  const icone = (
    <span className="step__icon">
      <StatusIcon code={code} size={22} />
    </span>
  );

  if (falhou) {
    return (
      <div className={classe}>
        {icone}
        <span className="step__name">{info.label}</span>
        <span className="step__retry">
          Não carregou.{' '}
          <button type="button" className="btn btn--quiet btn--sm" onClick={onRetry}>
            Tentar de novo
          </button>
        </span>
      </div>
    );
  }
  return (
    // O nome do link é o que está escrito nele (WCAG 2.5.3): situação, explicação e número. A unidade ("CTRs") é só para leitor de tela.
    // No HTML a explicação vem antes do número; na tela o número aparece antes (ordem visual definida no CSS).
    <Link to={`/ctrs?situacao=${code}`} className={classe}>
      {icone}
      <span className="step__name">{info.label}</span>
      <span className="step__hint">{info.hint}</span>
      <span className="step__count">
        {carregando || quantidade === undefined ? (
          <>
            <span className="skeleton step__skeleton" />
            <span className="sr-only">carregando</span>
          </>
        ) : (
          <>
            {quantidade}
            <span className="sr-only"> {plural(quantidade, 'CTR', 'CTRs')}</span>
          </>
        )}
      </span>
    </Link>
  );
}

const EM_ANDAMENTO: CtrStatusCode[] = ['00', '01', '02'];
const NO_DESTINO: CtrStatusCode[] = ['03', '04', '05', '06'];

/** Tela 3: painel. Só números lidos do RCC; nada inventado. */
export function DashboardPage() {
  useTitle('Painel');
  const { sessao } = useSession();
  const resumos = useQueries({ queries: CTR_STATUS_CODES.map(resumoOptions) });
  const obras = useObras();

  const porCodigo = new Map(CTR_STATUS_CODES.map((code, i) => [code, resumos[i]] as const));
  const horarios = resumos.map((r) => r.data?.obtidoEm).filter((v): v is string => Boolean(v));
  // O dado mais antigo manda: se um número veio de 14:30 e outro de 14:35, a tela diz 14:30.
  const maisAntigo = horarios.length > 0 ? [...horarios].sort()[0] : undefined;
  const atualizando = resumos.some((r) => r.isFetching) || obras.isFetching;

  const maisTempoEmObra = (obras.data?.itens ?? [])
    .filter((o) => o.tipo === 'ctr' && o.entregueEm)
    .sort((a, b) => (a.entregueEm ?? '').localeCompare(b.entregueEm ?? ''))
    .slice(0, 5);

  const renderStep = (code: CtrStatusCode) => {
    const q = porCodigo.get(code);
    return <Step key={code} code={code} quantidade={q?.data?.quantidade} carregando={!q || q.isPending} falhou={Boolean(q?.isError)} onRetry={() => void q?.refetch()} />;
  };

  return (
    <div className="page stack stack--lg">
      <PageHead
        title="Painel"
        sub={sessao?.prefeitura ? `CTRs da sua empresa na ${sessao.prefeitura.nome}, lidas direto do RCC.` : 'CTRs da sua empresa, lidas direto do RCC.'}
        actions={<Stamp at={maisAntigo} refreshing={atualizando} onRefresh={() => void atualizarAgora(['resumo', 'obras'])} />}
      />

      <section className="stack" aria-label="Ações rápidas">
        <div className="quick">
          <LinkButton to="/emitir" size="lg" block>
            <FilePlus2 size={22} aria-hidden="true" /> Emitir CTR
          </LinkButton>
          <LinkButton to="/cacambas/enviar" variant="secondary" size="lg" block>
            <PackagePlus size={22} aria-hidden="true" /> Enviar caçamba
          </LinkButton>
          <LinkButton to="/cacambas/retirar" variant="secondary" size="lg" block>
            <PackageMinus size={22} aria-hidden="true" /> Retirar caçamba
          </LinkButton>
          <LinkButton to="/ctrs" variant="secondary" size="lg" block>
            <ListChecks size={22} aria-hidden="true" /> Ver as CTRs
          </LinkButton>
        </div>
      </section>

      <section className="stack" aria-labelledby="trilha-titulo">
        <h2 id="trilha-titulo" className="sr-only">
          CTRs por situação
        </h2>
        <div className="track">
          <div className="track__group">
            <h3 className="track__label">Em andamento</h3>
            <div className="track__steps track__steps--3">{EM_ANDAMENTO.map(renderStep)}</div>
          </div>
          <div className="track__group">
            <h3 className="track__label">No destino final</h3>
            <div className="track__steps track__steps--4">{NO_DESTINO.map(renderStep)}</div>
          </div>
        </div>
      </section>

      <section className="surface" aria-labelledby="locais-titulo">
        <div className="surface__head">
          <h2 id="locais-titulo">Obras e geradores</h2>
        </div>
        <div className="stack">
          <p className="section-note">Veja as CTRs agrupadas por obra e por gerador, com os totais de cada uma.</p>
          <div className="quick quick--trio">
            <LinkButton to="/locais/obras" variant="secondary" size="lg" block>
              <Building2 size={22} aria-hidden="true" /> Ver obras
            </LinkButton>
            <LinkButton to="/locais/geradores" variant="secondary" size="lg" block>
              <UsersRound size={22} aria-hidden="true" /> Ver geradores
            </LinkButton>
            <LinkButton to="/mapa" variant="secondary" size="lg" block>
              <MapPinned size={22} aria-hidden="true" /> Ver caçambas no mapa
            </LinkButton>
          </div>
        </div>
      </section>

      <section className="surface" aria-labelledby="obra-titulo">
        <div className="surface__head">
          <h2 id="obra-titulo">Caçambas há mais tempo em obra</h2>
          <Link to="/obras" className="link-more">
            Ver todas <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <div>
          {obras.isPending ? (
            <SkeletonRows rows={3} />
          ) : obras.isError ? (
            <ErrorNotice error={obras.error} onRetry={() => void obras.refetch()} retrying={obras.isFetching} />
          ) : maisTempoEmObra.length === 0 ? (
            <EmptyState level={3} icon={<PackageMinus size={32} />} title="Nenhuma caçamba em obra agora">
              Quando você enviar uma caçamba para a obra, ela aparece aqui com o tempo que está parada.
            </EmptyState>
          ) : (
            <div className="long-site">
              {maisTempoEmObra.map((o) => {
                const dias = daysSince(o.entregueEm);
                return (
                  <Link key={o.numero} to={`/ctrs/${encodeURIComponent(o.numero)}`} className="long-site__item">
                    <span>
                      <span className="ctr-number">{o.numero}</span>
                      <span className="cell-sub">
                        {oneLineAddress(o.endereco)} · entregue em {formatLocal(o.entregueEm)}
                      </span>
                    </span>
                    <span className="long-site__days">{describeDays(dias)}</span>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {resumos.some((r) => r.isError) ? (
        <Button variant="secondary" onClick={() => void resumos.forEach((r) => r.isError && void r.refetch())}>
          Tentar carregar de novo o que falhou
        </Button>
      ) : null}
    </div>
  );
}
