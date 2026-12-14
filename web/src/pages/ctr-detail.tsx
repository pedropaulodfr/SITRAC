import { CTR_STATUS } from '@shared/status';
import { formatDocument } from '@shared/validators';
import { ExternalLink, FileSearch, Printer } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { ApiError, isApiError } from '../api/client';
import { atualizarAgora, useCtr } from '../api/hooks';
import { KvList, Section } from '../components/data';
import { MapaDaObra } from '../components/mapa';
import { StatusChip } from '../components/status';
import { BackLink, EmptyState, ErrorNotice, LinkButton, Notice, Skeleton, SkeletonRows, Stamp } from '../components/ui';
import { formatVolume, oneLineAddress, orDash } from '../lib/format';
import { useTitle } from '../lib/title';

const enc = encodeURIComponent;

/** Tela 5: detalhes de uma CTR. Tudo vem da consulta ao RCC feita agora; a ficha de impressão é opcional. */
export function CtrDetailPage() {
  const { numero = '' } = useParams();
  useTitle(`CTR ${numero}`);
  const query = useCtr(numero);
  const dados = query.data;
  const ctr = dados?.ctr ?? null;

  return (
    <div className="page stack stack--lg">
      <BackLink to="/ctrs">Voltar para as CTRs</BackLink>

      {query.isPending ? (
        <div className="stack" role="status" aria-label="Carregando a CTR">
          <Skeleton height="3.5rem" width="min(22rem, 100%)" />
          <SkeletonRows rows={4} />
        </div>
      ) : query.isError ? (
        isApiError(query.error) && query.error.status === 404 ? (
          <EmptyState level={1} icon={<FileSearch size={36} />} title="CTR não encontrada" action={<LinkButton to="/ctrs" variant="secondary">Ver a lista de CTRs</LinkButton>}>
            {query.error.erro.mensagem} {query.error.erro.orientacao}
          </EmptyState>
        ) : (
          <ErrorNotice error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
        )
      ) : !ctr ? (
        <EmptyState level={1} icon={<FileSearch size={36} />} title="CTR não encontrada" />
      ) : (
        <>
          <header className="stack">
            <div className="detail-head">
              <h1 className="plate" tabIndex={-1} aria-label={`CTR ${ctr.numero}`}>
                {ctr.numero}
              </h1>
              <StatusChip code={ctr.status} rccText={ctr.statusRcc} />
            </div>
            <p className="page-sub">
              {ctr.status ? CTR_STATUS[ctr.status].hint : ctr.statusRcc ? `Situação informada pelo RCC: ${ctr.statusRcc}.` : 'O RCC não informou a situação desta CTR.'}
            </p>
            <Stamp at={dados?.obtidoEm} refreshing={query.isFetching} onRefresh={() => void atualizarAgora(['ctr'])} />
          </header>

          <Section title="Ficha para impressão">
            {dados?.ficha?.url && dados.ficha.confiavel ? (
              <div className="stack">
                <p className="section-note">A ficha abre no site do RCC, em outra aba.</p>
                <div>
                  <a className="btn btn--primary" href={dados.ficha.url} target="_blank" rel="noopener noreferrer">
                    <Printer size={20} aria-hidden="true" /> Abrir a ficha da CTR
                    <ExternalLink size={16} aria-hidden="true" />
                  </a>
                </div>
              </div>
            ) : dados?.ficha && !dados.ficha.confiavel ? (
              <Notice kind="warn" title="Link da ficha não aberto">
                O RCC devolveu um endereço fora do padrão esperado. Por segurança, o SITRAC não cria um botão para ele. Abra a ficha pelo próprio RCC.
              </Notice>
            ) : dados?.fichaErro ? (
              <ErrorNotice error={new ApiError(200, dados.fichaErro)} onRetry={() => void query.refetch()} retrying={query.isFetching} />
            ) : (
              <p className="section-note">O RCC não devolveu o link da ficha desta CTR agora.</p>
            )}
          </Section>

          {ctr.status === '00' || ctr.status === '01' ? (
            <Section title="O que fazer agora">
              <div className="action-list">
                {ctr.status === '00' ? (
                  <>
                    <LinkButton to={`/cacambas/enviar?ctr=${enc(ctr.numero)}`} size="lg" block>
                      Enviar a caçamba para a obra
                    </LinkButton>
                    <LinkButton to={`/cacambas/enviar-com-local?ctr=${enc(ctr.numero)}`} variant="secondary" size="lg" block>
                      Enviar informando o local
                    </LinkButton>
                    <LinkButton to={`/cacambas/basculante?ctr=${enc(ctr.numero)}`} variant="secondary" size="lg" block>
                      Enviar em basculante
                    </LinkButton>
                  </>
                ) : (
                  <LinkButton to={`/cacambas/retirar?ctr=${enc(ctr.numero)}`} size="lg" block>
                    Retirar a caçamba da obra
                  </LinkButton>
                )}
              </div>
            </Section>
          ) : (
            <p className="section-note">
              Para enviar ou retirar uma caçamba, use o menu <Link to="/cacambas">Caçambas</Link>.
            </p>
          )}

          <Section title="Resíduo">
            {ctr.residuos.length === 0 ? (
              <p className="section-note">O RCC não informou resíduos para esta CTR.</p>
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
                    {ctr.residuos.map((r) => (
                      <tr key={r.classe}>
                        <td>{r.classeDescricao ?? `Classe ${r.classe} (fora da lista atual do RCC)`}</td>
                        <td className="num">{formatVolume(r.quantidade, r.unidade)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <KvList
              items={[
                { label: 'Classificação', value: orDash(ctr.classificacao.descricao) },
                { label: 'Tipo de equipamento', value: orDash(ctr.tipoVeiculo.descricao) },
                { label: 'Placa', value: ctr.placa ? ctr.placa : 'Ainda não informada (a caçamba não foi enviada)', mono: Boolean(ctr.placa) },
                { label: 'Quem pediu a CTR', value: orDash(ctr.ggTipo) },
              ]}
            />
          </Section>

          <Section title="Obra">
            <KvList
              items={[
                { label: 'Endereço', value: oneLineAddress(ctr.obra) },
                { label: 'Cidade', value: orDash(ctr.obra.cidade) },
              ]}
            />
            <MapaDaObra numero={ctr.numero} />
          </Section>

          <Section title="Gerador">
            <KvList
              items={[
                { label: 'Nome', value: orDash(ctr.gerador.nome) },
                { label: 'CPF ou CNPJ', value: ctr.gerador.documento ? formatDocument(ctr.gerador.documento) : '—', mono: true },
                { label: 'E-mail', value: orDash(ctr.gerador.email) },
                { label: 'Endereço', value: oneLineAddress(ctr.gerador.endereco) },
              ]}
            />
          </Section>

          {Object.keys(ctr.extras).length > 0 ? (
            <details className="details-raw">
              <summary>Outros dados que o RCC devolveu</summary>
              <KvList items={Object.entries(ctr.extras).map(([label, value]) => ({ label, value, mono: true }))} />
            </details>
          ) : null}
        </>
      )}
    </div>
  );
}
