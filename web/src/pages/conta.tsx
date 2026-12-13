import { LogOut, ShieldCheck } from 'lucide-react';
import { atualizarAgora, useReferencias, useSaude } from '../api/hooks';
import { KvList, Section } from '../components/data';
import { Button, ErrorNotice, Notice, PageHead, Skeleton } from '../components/ui';
import { formatDateTime } from '../lib/format';
import { useTitle } from '../lib/title';
import { useSession } from '../state/session';

/** Tela 14: dados da sessão, o ambiente em que o SITRAC está ligado e o que ele não faz. */
export function ContaPage() {
  useTitle('Minha conta');
  const { sessao, sair } = useSession();
  const saude = useSaude();
  const refs = useReferencias();

  return (
    <div className="page page--narrow stack stack--lg">
      <PageHead title="Minha conta" sub="Dados da sua sessão e do ambiente em que o SITRAC está ligado." />

      <Section title="Sessão">
        <KvList
          items={[
            { label: 'Prefeitura', value: sessao?.prefeitura ? `${sessao.prefeitura.nome} (código ${sessao.prefeitura.codigo})` : '—' },
            { label: 'Usuário', value: sessao?.usuario ?? '—' },
            { label: 'A sessão termina por volta de', value: sessao?.expiraEm ? formatDateTime(sessao.expiraEm) : '—' },
            { label: 'Tempo parado até sair sozinho', value: sessao?.inatividadeMinutos ? `${sessao.inatividadeMinutos} minutos` : '—' },
          ]}
        />
        <p className="section-note" style={{ marginTop: 'var(--s-4)' }}>
          <ShieldCheck size={16} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-3px', marginRight: 6 }} />
          Sua senha é a do RCC. Ela fica guardada, criptografada, só na memória do servidor enquanto a sessão durar, e é apagada quando você sai.
        </p>
        <div style={{ marginTop: 'var(--s-4)' }}>
          <Button variant="secondary" onClick={() => void sair()}>
            <LogOut size={18} aria-hidden="true" /> Sair do SITRAC
          </Button>
        </div>
      </Section>

      <Section title="Ambiente">
        {saude.isPending ? (
          <Skeleton height="3rem" />
        ) : saude.isError ? (
          <ErrorNotice error={saude.error} onRetry={() => void saude.refetch()} retrying={saude.isFetching} />
        ) : (
          <div className="stack">
            {saude.data.ambiente.tipo === 'simulado' ? (
              <Notice kind="warn" title="RCC simulado">
                {saude.data.ambiente.rotulo}
              </Notice>
            ) : (
              <Notice kind="success" title="RCC oficial">
                {saude.data.ambiente.rotulo}
              </Notice>
            )}
            <KvList items={[{ label: 'Versão do SITRAC', value: saude.data.versao, mono: true }]} />
          </div>
        )}
      </Section>

      <Section title="Listas do RCC">
        {refs.isPending ? (
          <Skeleton height="3rem" />
        ) : refs.isError ? (
          <ErrorNotice error={refs.error} onRetry={() => void refs.refetch()} retrying={refs.isFetching} />
        ) : (
          <div className="stack">
            <KvList
              items={[
                { label: 'Tipos de equipamento', value: String(refs.data.tiposVeiculo.length) },
                { label: 'Tipos de resíduo', value: String(refs.data.classes.length) },
                { label: 'Destinos finais', value: String(refs.data.destinacoes.length) },
                { label: 'Lidas do RCC em', value: formatDateTime(refs.data.obtidoEm) },
              ]}
            />
            {refs.data.desatualizada ? (
              <Notice kind="warn" title="Listas desatualizadas">
                O RCC não respondeu na última tentativa; estas são as listas da leitura anterior.
              </Notice>
            ) : null}
            <div>
              <Button variant="secondary" size="sm" loading={refs.isFetching} loadingText="Atualizando…" onClick={() => void atualizarAgora(['referencias'])}>
                Atualizar as listas agora
              </Button>
            </div>
          </div>
        )}
      </Section>

      <Section title="O que o SITRAC não faz">
        <ul className="stack" style={{ paddingLeft: '1.2em', margin: 0 }}>
          <li>
            <strong>Excluir CTR.</strong> O manual do serviço do RCC não descreve essa operação, por isso o SITRAC não a oferece. Se precisar excluir uma CTR, fale com o suporte do RCC.
          </li>
          <li>
            <strong>Dar baixa no destino final.</strong> O recebimento e a recusa de CTR no destino são feitos no RCC.
          </li>
          <li>
            <strong>Guardar dados do RCC por conta própria.</strong> Tudo o que aparece é lido do RCC na hora, com o horário da consulta. Se o RCC estiver fora do ar, o SITRAC avisa em vez de mostrar números antigos como se fossem de agora.
          </li>
        </ul>
      </Section>
    </div>
  );
}
