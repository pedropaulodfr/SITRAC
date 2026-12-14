import type { CtrDTO, GrupoResumoDTO, TipoAgrupamento, VolumeDTO } from '@shared/contracts';
import { CTR_STATUS, CTR_STATUS_CODES, type CtrStatusCode } from '@shared/status';
import { formatDocument } from '@shared/validators';
import { Building2, Search, UsersRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { isApiError } from '../api/client';
import { atualizarAgora, useGrupo, useGrupos } from '../api/hooks';
import { KvList, Section } from '../components/data';
import { MapaDoGrupo } from '../components/mapa';
import { StatusChip, StatusIcon } from '../components/status';
import { BackLink, Button, EmptyState, ErrorNotice, Field, PageHead, Skeleton, SkeletonRows, Stamp } from '../components/ui';
import { formatVolume, oneLineAddress, orDash, plural } from '../lib/format';
import { useTitle } from '../lib/title';

const POR_VEZ = 30;

const TEXTOS: Record<TipoAgrupamento, { plural: string; um: string; titulo: string; outro: TipoAgrupamento; outroTitulo: string; vazio: string }> = {
  obras: {
    plural: 'obras',
    um: 'obra',
    titulo: 'Obras',
    outro: 'geradores',
    outroTitulo: 'Geradores desta obra',
    vazio: 'Quando houver CTRs, as obras aparecem aqui, agrupadas pelo endereço.',
  },
  geradores: {
    plural: 'geradores',
    um: 'gerador',
    titulo: 'Geradores',
    outro: 'obras',
    outroTitulo: 'Obras deste gerador',
    vazio: 'Quando houver CTRs, os geradores aparecem aqui, agrupados pelo CPF ou CNPJ.',
  },
};

const ehTipo = (v: string | undefined): v is TipoAgrupamento => v === 'obras' || v === 'geradores';

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

const volumeTexto = (volumes: VolumeDTO[]): string => (volumes.length === 0 ? '—' : volumes.map((v) => formatVolume(v.quantidade, v.unidade)).join(' + '));

/** Quantas CTRs em cada situação. Só as situações com CTR aparecem; cada uma com ícone e texto, nunca só a cor. */
export function ContagemSituacoes({ porSituacao }: { porSituacao: GrupoResumoDTO['porSituacao'] }) {
  const itens = CTR_STATUS_CODES.filter((c) => (porSituacao[c] ?? 0) > 0);
  if (itens.length === 0) return null;
  return (
    <span className="chips">
      {itens.map((code) => (
        <span key={code} className={`chip chip--${CTR_STATUS[code].tone}`} title={CTR_STATUS[code].label}>
          <StatusIcon code={code} size={14} />
          {porSituacao[code]} {CTR_STATUS[code].short}
        </span>
      ))}
    </span>
  );
}

/** Todas as situações, inclusive as zeradas, mais o total. É o "totalizador" da obra ou do gerador. */
function Totalizador({ grupo }: { grupo: Pick<GrupoResumoDTO, 'total' | 'porSituacao' | 'volumes'> }) {
  return (
    <div className="stack">
      <ul className="totais">
        {CTR_STATUS_CODES.map((code: CtrStatusCode) => {
          const n = grupo.porSituacao[code] ?? 0;
          return (
            <li key={code} className={n === 0 ? 'totais__item totais__item--zero' : 'totais__item'}>
              <span className="totais__nome">
                <StatusIcon code={code} size={18} />
                {CTR_STATUS[code].label}
              </span>
              <span className="totais__n">{n}</span>
            </li>
          );
        })}
        <li className="totais__item totais__item--geral">
          <span className="totais__nome">Total de CTRs</span>
          <span className="totais__n">{grupo.total}</span>
        </li>
      </ul>
      <p className="section-note">Volume somado de todas as CTRs: <strong>{volumeTexto(grupo.volumes)}</strong></p>
    </div>
  );
}

function GrupoItem({ tipo, g }: { tipo: TipoAgrupamento; g: GrupoResumoDTO }) {
  return (
    <Link className="card-row" to={`/locais/${tipo}/${encodeURIComponent(g.chave)}`}>
      <span className="card-row__top">
        <span className="cell-main grupo__titulo">{g.titulo}</span>
        <span className="grupo__total">
          {g.total} {plural(g.total, 'CTR', 'CTRs')}
        </span>
      </span>
      {g.subtitulo ? <span className="cell-sub">{g.subtitulo}</span> : null}
      <ContagemSituacoes porSituacao={g.porSituacao} />
      <span className="cell-sub">Volume: {volumeTexto(g.volumes)}</span>
    </Link>
  );
}

function Abas({ tipo }: { tipo: TipoAgrupamento }) {
  return (
    <nav className="filters" aria-label="Ver por obras ou por geradores">
      {(['obras', 'geradores'] as const).map((t) => (
        <Link key={t} to={`/locais/${t}`} className="filter" aria-current={t === tipo ? 'page' : undefined}>
          {t === 'obras' ? <Building2 size={16} aria-hidden="true" /> : <UsersRound size={16} aria-hidden="true" />}
          {TEXTOS[t].titulo}
        </Link>
      ))}
    </nav>
  );
}

/** Lista de obras ou de geradores, agrupados a partir das CTRs que o RCC devolveu. */
export function LocaisPage() {
  const { tipo } = useParams();
  if (!ehTipo(tipo)) return <Navigate to="/locais/obras" replace />;
  return <ListaDeGrupos tipo={tipo} />;
}

function ListaDeGrupos({ tipo }: { tipo: TipoAgrupamento }) {
  const t = TEXTOS[tipo];
  useTitle(`${t.titulo} — Obras e geradores`);
  const [texto, setTexto] = useState('');
  const busca = useDebounced(texto, 300);
  const [visiveis, setVisiveis] = useState(POR_VEZ);
  const query = useGrupos(tipo, busca);
  const lista = query.data;

  useEffect(() => {
    setVisiveis(POR_VEZ);
  }, [tipo, busca]);

  return (
    <div className="page stack stack--lg">
      <PageHead
        title="Obras e geradores"
        sub="As CTRs da sua empresa agrupadas por obra (pelo endereço) e por gerador (pelo CPF ou CNPJ). O RCC não tem cadastro de obras nem de geradores: tudo vem das CTRs."
        actions={<Stamp at={lista?.obtidoEm} refreshing={query.isFetching && !query.isPending} onRefresh={() => void atualizarAgora(['grupos'])} />}
      />

      <Abas tipo={tipo} />

      {lista ? (
        <section className="surface" aria-labelledby="geral-titulo">
          <div className="surface__head">
            <h2 id="geral-titulo">Total geral</h2>
          </div>
          <div className="stack">
            <p className="section-note">
              {lista.totais.grupos} {plural(lista.totais.grupos, t.um, t.plural)} · {lista.totais.ctrs} {plural(lista.totais.ctrs, 'CTR', 'CTRs')}
            </p>
            <Totalizador grupo={{ total: lista.totais.ctrs, porSituacao: lista.totais.porSituacao, volumes: lista.totais.volumes }} />
          </div>
        </section>
      ) : null}

      <Field label="Buscar" hint={tipo === 'obras' ? 'Procure pela rua, bairro ou cidade.' : 'Procure pelo nome ou pelo CPF ou CNPJ.'}>
        {(control) => (
          <div style={{ position: 'relative' }}>
            <Search size={18} aria-hidden="true" style={{ position: 'absolute', left: 14, top: 14, color: 'var(--ink-3)' }} />
            <input {...control} className="input" style={{ paddingLeft: '2.5rem' }} type="search" autoComplete="off" value={texto} onChange={(e) => setTexto(e.target.value)} />
          </div>
        )}
      </Field>

      <section className="surface surface--flush" aria-live="polite" aria-busy={query.isFetching}>
        {query.isPending ? (
          <div style={{ padding: 'var(--s-5)' }}>
            <SkeletonRows rows={5} />
          </div>
        ) : query.isError && !lista ? (
          <div style={{ padding: 'var(--s-5)' }}>
            <ErrorNotice error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
          </div>
        ) : lista && lista.itens.length === 0 ? (
          <EmptyState
            icon={tipo === 'obras' ? <Building2 size={36} /> : <UsersRound size={36} />}
            title={busca.trim() ? `Nenhum resultado para “${busca.trim()}”` : `Nenhuma ${t.um} ainda`}
          >
            {busca.trim() ? 'Confira a escrita. A busca procura no que o RCC devolveu.' : t.vazio}
          </EmptyState>
        ) : lista ? (
          <>
            {lista.itens.slice(0, visiveis).map((g) => (
              <GrupoItem key={g.chave} tipo={tipo} g={g} />
            ))}
            {visiveis < lista.itens.length ? (
              <div style={{ padding: 'var(--s-4)' }}>
                <Button variant="secondary" onClick={() => setVisiveis((v) => v + POR_VEZ)}>
                  Mostrar mais ({lista.itens.length - visiveis} {plural(lista.itens.length - visiveis, 'restante', 'restantes')})
                </Button>
              </div>
            ) : null}
          </>
        ) : null}
      </section>
    </div>
  );
}

function CtrItem({ ctr }: { ctr: CtrDTO }) {
  const residuos = ctr.residuos.map((r) => `${r.classeDescricao ?? `Classe ${r.classe}`} · ${formatVolume(r.quantidade, r.unidade)}`).join('; ');
  return (
    <Link className="card-row" to={`/ctrs/${encodeURIComponent(ctr.numero)}`}>
      <span className="card-row__top">
        <span className="ctr-number">{ctr.numero}</span>
        <StatusChip code={ctr.status} rccText={ctr.statusRcc} />
      </span>
      <span className="cell-main">{residuos || '—'}</span>
      <span className="cell-sub">{[ctr.tipoVeiculo.descricao, ctr.placa].filter(Boolean).join(' · ') || '—'}</span>
    </Link>
  );
}

/** Dados de uma obra ou de um gerador: endereço, mapa, totais por situação, resíduos, equipamentos e as CTRs. */
export function LocalDetalhePage() {
  const { tipo, chave = '' } = useParams();
  if (!ehTipo(tipo)) return <Navigate to="/locais/obras" replace />;
  return <Detalhe tipo={tipo} chave={chave} />;
}

function Detalhe({ tipo, chave }: { tipo: TipoAgrupamento; chave: string }) {
  const t = TEXTOS[tipo];
  const query = useGrupo(tipo, chave);
  const d = query.data;
  useTitle(d ? d.grupo.titulo : t.titulo);
  const [visiveis, setVisiveis] = useState(POR_VEZ);

  return (
    <div className="page stack stack--lg">
      <BackLink to={`/locais/${tipo}`}>Voltar para {t.plural}</BackLink>

      {query.isPending ? (
        <div className="stack" role="status" aria-label="Carregando">
          <Skeleton height="3rem" width="min(24rem, 100%)" />
          <SkeletonRows rows={4} />
        </div>
      ) : query.isError ? (
        isApiError(query.error) && query.error.status === 404 ? (
          <EmptyState level={1} icon={<Building2 size={36} />} title={tipo === 'obras' ? 'Obra não encontrada' : 'Gerador não encontrado'}>
            {query.error.erro.mensagem}
          </EmptyState>
        ) : (
          <ErrorNotice error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
        )
      ) : d ? (
        <>
          <PageHead
            title={d.grupo.titulo}
            sub={d.grupo.subtitulo || undefined}
            actions={<Stamp at={d.obtidoEm} refreshing={query.isFetching} onRefresh={() => void atualizarAgora(['grupos'])} />}
          />

          <Section title="Dados">
            <div className="stack">
            {d.gerador ? (
              <KvList
                items={[
                  { label: 'Nome', value: orDash(d.gerador.nome) },
                  { label: 'CPF ou CNPJ', value: d.gerador.documento ? formatDocument(d.gerador.documento) : '—', mono: true },
                  { label: 'E-mail', value: orDash(d.gerador.email) },
                  { label: 'Endereço', value: oneLineAddress(d.endereco) },
                ]}
              />
            ) : (
              <KvList
                items={[
                  { label: 'Endereço', value: oneLineAddress(d.endereco) },
                  { label: 'Cidade', value: orDash(d.endereco.cidade) },
                ]}
              />
            )}
            <MapaDoGrupo tipo={tipo} chave={chave} />
            </div>
          </Section>

          <Section title="Totais de CTRs">
            <Totalizador grupo={d.grupo} />
          </Section>

          <Section title="Resíduos">
            {d.residuos.length === 0 ? (
              <p className="section-note">Nenhum resíduo informado nas CTRs.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Tipo de resíduo</th>
                      <th scope="col" className="num">
                        Volume
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.residuos.map((r) => (
                      <tr key={r.classe}>
                        <td>{r.classeDescricao ?? `Classe ${r.classe}`}</td>
                        <td className="num">{formatVolume(r.quantidade, r.unidade)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          <Section title="Equipamentos usados">
            <ul className="lista-simples">
              {d.equipamentos.map((e) => (
                <li key={e.descricao}>
                  {e.descricao}: <strong>{e.total}</strong> {plural(e.total, 'CTR', 'CTRs')}
                </li>
              ))}
            </ul>
          </Section>

          <section className="surface surface--flush" aria-labelledby="rel-titulo">
            <div className="surface__head" style={{ padding: 'var(--s-4) var(--s-4) 0' }}>
              <h2 id="rel-titulo">{t.outroTitulo}</h2>
            </div>
            {d.relacionados.map((r) => (
              <Link key={r.chave} className="card-row" to={`/locais/${t.outro}/${encodeURIComponent(r.chave)}`}>
                <span className="card-row__top">
                  <span className="cell-main grupo__titulo">{r.titulo}</span>
                  <span className="grupo__total">
                    {r.total} {plural(r.total, 'CTR', 'CTRs')}
                  </span>
                </span>
                {r.subtitulo ? <span className="cell-sub">{r.subtitulo}</span> : null}
              </Link>
            ))}
          </section>

          <section className="surface surface--flush" aria-labelledby="ctrs-titulo">
            <div className="surface__head" style={{ padding: 'var(--s-4) var(--s-4) 0' }}>
              <h2 id="ctrs-titulo">CTRs</h2>
            </div>
            {d.ctrs.slice(0, visiveis).map((c) => (
              <CtrItem key={c.id ?? c.numero} ctr={c} />
            ))}
            {visiveis < d.ctrs.length ? (
              <div style={{ padding: 'var(--s-4)' }}>
                <Button variant="secondary" onClick={() => setVisiveis((v) => v + POR_VEZ)}>
                  Mostrar mais ({d.ctrs.length - visiveis} {plural(d.ctrs.length - visiveis, 'restante', 'restantes')})
                </Button>
              </div>
            ) : null}
          </section>
        </>
      ) : null}
    </div>
  );
}
