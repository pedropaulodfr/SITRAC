import type { AdminClienteDTO, AdminSessaoDTO, AssinaturaEfetiva, AssinaturaSituacao, PrefeiturasResposta } from '@shared/contracts';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, LogOut, Plus, ShieldCheck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { keepPreviousData } from '@tanstack/react-query';
import { admin, aoPerderSessaoAdmin } from '../../api/admin';
import { Brand } from '../../components/shell';
import { Button, ErrorNotice, Field, Notice } from '../../components/ui';
import { useTitle } from '../../lib/title';
import './admin.css';

const ROTULO: Record<AssinaturaEfetiva, string> = { ativa: 'Ativa', aviso: 'Em aviso', suspensa: 'Suspensa', vencida: 'Vencida (bloqueada)' };
const dataBr = (iso?: string): string => (iso ? iso.split('-').reverse().join('/') : '—');

/** /admin: login do administrador e gestão das assinaturas. Não usa o login do RCC. */
export function AdminPage() {
  useTitle('Administração');
  const client = useQueryClient();
  const sessao = useQuery({ queryKey: ['admin', 'sessao'], queryFn: admin.sessao, retry: false, staleTime: 30_000, refetchOnWindowFocus: 'always' });

  // Qualquer chamada que volte "sua sessão terminou" derruba o painel para a tela de login, sem deixar dados nem botões na tela.
  useEffect(() => {
    aoPerderSessaoAdmin(() => {
      client.removeQueries({ predicate: (q) => q.queryKey[0] === 'admin' && q.queryKey[1] !== 'sessao' });
      client.setQueryData<AdminSessaoDTO>(['admin', 'sessao'], { autenticado: false });
    });
    return () => aoPerderSessaoAdmin(null);
  }, [client]);

  if (sessao.isPending) return <div className="adm adm--centro" role="status" aria-label="Carregando"><span className="sr-only">Carregando…</span></div>;
  if (sessao.isError) {
    return (
      <div className="adm adm--centro">
        <Brand />
        <ErrorNotice error={sessao.error} onRetry={() => void sessao.refetch()} retrying={sessao.isFetching} />
      </div>
    );
  }
  if (!sessao.data.autenticado) return <Login onEntrou={() => void client.invalidateQueries({ queryKey: ['admin'] })} />;
  return <Painel usuario={sessao.data.usuario ?? ''} />;
}

function Login({ onEntrou }: { onEntrou: () => void }) {
  const [usuario, setUsuario] = useState('');
  const [senha, setSenha] = useState('');
  const [codigo, setCodigo] = useState('');
  const entrar = useMutation({
    mutationFn: () => admin.entrar(usuario.trim(), senha, codigo.trim()),
    onSuccess: () => {
      setSenha('');
      setCodigo('');
      onEntrou();
    },
    onError: () => {
      setSenha('');
      setCodigo('');
    },
  });
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (usuario.trim() && senha) entrar.mutate();
  };
  return (
    <div className="adm adm--centro">
      <Brand />
      <form className="adm__card stack" onSubmit={enviar} autoComplete="off">
        <h1 className="adm__titulo" tabIndex={-1}>
          <ShieldCheck size={24} aria-hidden="true" /> Administração
        </h1>
        <p className="page-sub">Área restrita. Não é o login do RCC.</p>
        {entrar.isError ? <ErrorNotice error={entrar.error} /> : null}
        <Field label="Usuário">{(c) => <input {...c} className="input" value={usuario} onChange={(e) => setUsuario(e.target.value)} autoCapitalize="none" autoComplete="username" />}</Field>
        <Field label="Senha">{(c) => <input {...c} className="input" type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" />}</Field>
        <Field label="Código do autenticador" hint="6 dígitos do app. Deixe em branco se você não usa o segundo fator.">
          {(c) => <input {...c} className="input" inputMode="numeric" value={codigo} onChange={(e) => setCodigo(e.target.value)} autoComplete="one-time-code" maxLength={10} />}
        </Field>
        <Button type="submit" size="lg" block loading={entrar.isPending} loadingText="Entrando…">
          Entrar
        </Button>
      </form>
    </div>
  );
}

function Painel({ usuario }: { usuario: string }) {
  const client = useQueryClient();
  const clientes = useQuery({ queryKey: ['admin', 'clientes'], queryFn: admin.clientes, refetchInterval: 60_000 });
  // As prefeituras vêm do RCC (ListaPrefeituras): o cadastro escolhe numa lista, nunca digita o código.
  const prefeituras = useQuery({ queryKey: ['admin', 'prefeituras'], queryFn: admin.prefeituras, staleTime: 10 * 60_000 });
  const nomes = new Map((prefeituras.data?.itens ?? []).map((p) => [p.codigo, p.nome]));
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  const atualizar = () => void client.invalidateQueries({ queryKey: ['admin'] });
  const sair = useMutation({
    mutationFn: admin.sair,
    onSettled: () => {
      client.removeQueries({ queryKey: ['admin'] });
      atualizar();
    },
  });
  const itens = (clientes.data?.itens ?? []).filter((c) => `${c.empresa} ${c.prefeitura} ${c.usuarios.join(' ')}`.toLowerCase().includes(busca.trim().toLowerCase()));
  const ordem: Record<AssinaturaEfetiva, number> = { vencida: 0, suspensa: 1, aviso: 2, ativa: 3 };
  itens.sort((a, b) => ordem[a.efetiva] - ordem[b.efetiva] || a.empresa.localeCompare(b.empresa, 'pt-BR'));
  const contagem = (e: AssinaturaEfetiva) => (clientes.data?.itens ?? []).filter((c) => c.efetiva === e).length;

  return (
    <div className="adm">
      <header className="adm__topo">
        <Brand to="/admin" />
        <div className="adm__quem">
          <span>
            Administrador: <strong>{usuario}</strong>
          </span>
          <Button variant="quiet" size="sm" onClick={() => sair.mutate()} loading={sair.isPending} aria-label="Sair do painel">
            <LogOut size={18} aria-hidden="true" /> Sair
          </Button>
        </div>
      </header>
      <main className="adm__main stack" id="conteudo" tabIndex={-1}>
        <h1 className="adm__titulo" tabIndex={-1}>
          Assinaturas
        </h1>
        {aviso ? <Notice kind="success">{aviso}</Notice> : null}
        {clientes.isError ? <ErrorNotice error={clientes.error} onRetry={() => void clientes.refetch()} retrying={clientes.isFetching} /> : null}

        <div className="adm__resumo" aria-label="Resumo">
          {(['ativa', 'aviso', 'suspensa', 'vencida'] as const).map((e) => (
            <div key={e} className={`adm__num adm__num--${e}`}>
              <strong>{contagem(e)}</strong>
              <span>{ROTULO[e]}</span>
            </div>
          ))}
        </div>

        <div className="adm__barra">
          <Field label="Procurar cliente">{(c) => <input {...c} className="input" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Empresa, prefeitura ou usuário" />}</Field>
          <Button onClick={() => setAberto((v) => !v)} variant={aberto ? 'secondary' : 'primary'}>
            <Plus size={18} aria-hidden="true" /> Novo cliente
          </Button>
        </div>
        {aberto ? <NovoCliente prefeituras={prefeituras} onFeito={(m) => { setAberto(false); setAviso(m); atualizar(); }} /> : null}

        <ul className="adm__lista">
          {itens.map((c) => (
            <Linha key={c.empresa} c={c} nomePrefeitura={nomes.get(c.prefeitura)} carencia={clientes.data?.carenciaDias ?? 5} onFeito={(m) => { setAviso(m); atualizar(); }} />
          ))}
        </ul>
        {clientes.isSuccess && itens.length === 0 ? <p className="page-sub">Nenhum cliente encontrado.</p> : null}

        <Historico />
      </main>
    </div>
  );
}

const POR_PAGINA = 10;

/** Histórico das alterações do painel: um cartão que abre e fecha, com páginas de 10 registros. */
function Historico() {
  const [aberto, setAberto] = useState(false);
  const [pagina, setPagina] = useState(1);
  const q = useQuery({ queryKey: ['admin', 'auditoria', pagina], queryFn: () => admin.auditoria(pagina, POR_PAGINA), enabled: aberto, placeholderData: keepPreviousData });
  const total = q.data?.total ?? 0;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  return (
    <details className="adm__card adm__historico" onToggle={(e) => setAberto(e.currentTarget.open)}>
      <summary>
        <h2 className="adm__sub">Histórico recente</h2>
      </summary>
      {q.isError ? <ErrorNotice error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} /> : null}
      {q.isPending && aberto ? <p className="adm__meta">Carregando…</p> : null}
      {q.data && total === 0 ? <p className="adm__meta">Ainda não há registros.</p> : null}
      <ul className="adm__hist">
        {(q.data?.itens ?? []).map((i, n) => (
          <li key={`${i.em}-${n}`}>
            <time dateTime={i.em}>{new Date(i.em).toLocaleString('pt-BR')}</time> · <strong>{i.admin}</strong> · {i.acao}
            {i.empresa ? ` · ${i.empresa}` : ''}
            {i.detalhe ? ` (${i.detalhe})` : ''}
          </li>
        ))}
      </ul>
      {total > POR_PAGINA ? (
        <nav className="adm__pag" aria-label="Páginas do histórico">
          <Button size="sm" variant="secondary" disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)} aria-label="Página anterior">
            <ChevronLeft size={18} aria-hidden="true" /> Anterior
          </Button>
          <span aria-live="polite">
            Página {pagina} de {paginas}
          </span>
          <Button size="sm" variant="secondary" disabled={pagina >= paginas} onClick={() => setPagina((p) => p + 1)} aria-label="Próxima página">
            Próxima <ChevronRight size={18} aria-hidden="true" />
          </Button>
        </nav>
      ) : null}
    </details>
  );
}

function Linha({ c, nomePrefeitura, carencia, onFeito }: { c: AdminClienteDTO; nomePrefeitura: string | undefined; carencia: number; onFeito: (mensagem: string) => void }) {
  const [venc, setVenc] = useState(c.vencimento ?? '');
  const [novoUsuario, setNovoUsuario] = useState('');
  const [mail, setMail] = useState(c.email ?? '');
  const m = useMutation({
    mutationFn: (v: { rota: 'situacao' | 'vencimento' | 'usuarios' | 'email' | 'remover'; corpo: Record<string, unknown>; ok: string }) => admin.acao(v.rota, { empresa: c.empresa, ...v.corpo }),
    onSuccess: (_r, v) => onFeito(`${c.empresa}: ${v.ok}`),
  });
  const situacao = (s: AssinaturaSituacao, ok: string, pergunta?: string) => {
    if (pergunta && !window.confirm(pergunta)) return;
    m.mutate({ rota: 'situacao', corpo: { situacao: s }, ok });
  };
  return (
    <li className={`adm__item adm__item--${c.efetiva}`}>
      <div className="adm__cab">
        <div>
          <strong className="adm__nome">{c.empresa}</strong>
          <div className="adm__meta">{nomePrefeitura ? `${nomePrefeitura} (${c.prefeitura})` : `Prefeitura ${c.prefeitura}`} · vencimento {dataBr(c.vencimento)}</div>
        </div>
        <span className={`adm__tag adm__tag--${c.efetiva}`}>{ROTULO[c.efetiva]}</span>
      </div>
      <div className="adm__meta">Usuários do RCC: {c.usuarios.join(', ')}</div>
      {c.email ? <div className="adm__meta">E-mail: {c.email}</div> : null}
      {c.efetiva === 'vencida' ? <div className="adm__meta">Passou do vencimento e da carência de {carencia} dias: bloqueada automaticamente.</div> : null}
      {m.isError ? <ErrorNotice error={m.error} /> : null}
      <div className="adm__acoes">
        {c.situacao !== 'suspensa' ? (
          <Button size="sm" variant="danger" loading={m.isPending} onClick={() => situacao('suspensa', 'acesso suspenso.', `Suspender ${c.empresa}? Quem estiver usando perde o acesso agora.`)}>
            Suspender
          </Button>
        ) : null}
        {c.situacao !== 'aviso' ? (
          <Button size="sm" variant="secondary" loading={m.isPending} onClick={() => situacao('aviso', 'em aviso de pendência.')}>
            Avisar pendência
          </Button>
        ) : null}
        {c.situacao !== 'ativa' ? (
          <Button size="sm" loading={m.isPending} onClick={() => situacao('ativa', 'reativada.')}>
            Reativar
          </Button>
        ) : null}
      </div>
      <details className="adm__mais">
        <summary>Editar vencimento, usuários ou remover</summary>
        <div className="adm__edit">
          <Field label="Vencimento" hint="Em branco = sem vencimento.">
            {(f) => <input {...f} className="input" type="date" value={venc} onChange={(e) => setVenc(e.target.value)} />}
          </Field>
          <Button size="sm" variant="secondary" loading={m.isPending} onClick={() => m.mutate({ rota: 'vencimento', corpo: { vencimento: venc || null }, ok: 'vencimento atualizado.' })}>
            Salvar vencimento
          </Button>
          <Field label="E-mail do cliente" hint="Em branco = sem e-mail.">
            {(f) => <input {...f} className="input" type="email" inputMode="email" autoCapitalize="none" value={mail} onChange={(e) => setMail(e.target.value)} />}
          </Field>
          <Button size="sm" variant="secondary" loading={m.isPending} onClick={() => m.mutate({ rota: 'email', corpo: { email: mail.trim() || null }, ok: 'e-mail atualizado.' })}>
            Salvar e-mail
          </Button>
          <Field label="Adicionar usuário do RCC">
            {(f) => <input {...f} className="input" value={novoUsuario} onChange={(e) => setNovoUsuario(e.target.value)} autoCapitalize="none" />}
          </Field>
          <Button
            size="sm"
            variant="secondary"
            disabled={!novoUsuario.trim()}
            loading={m.isPending}
            onClick={() => {
              m.mutate({ rota: 'usuarios', corpo: { adicionar: [novoUsuario.trim()] }, ok: 'usuário adicionado.' });
              setNovoUsuario('');
            }}
          >
            Adicionar usuário
          </Button>
          <div className="adm__chips">
            {c.usuarios.map((u) => (
              <button key={u} type="button" className="adm__chip" disabled={c.usuarios.length < 2} onClick={() => window.confirm(`Remover o usuário ${u}?`) && m.mutate({ rota: 'usuarios', corpo: { remover: [u] }, ok: 'usuário removido.' })} title={c.usuarios.length < 2 ? 'A empresa precisa de ao menos um usuário' : 'Remover'}>
                {u} ✕
              </button>
            ))}
          </div>
          <Button size="sm" variant="danger" loading={m.isPending} onClick={() => window.confirm(`Remover ${c.empresa} da lista? Ela passa a ser "sem contrato" e perde o acesso.`) && m.mutate({ rota: 'remover', corpo: {}, ok: 'removida da lista.' })}>
            Remover cliente
          </Button>
        </div>
      </details>
    </li>
  );
}

function NovoCliente({ prefeituras, onFeito }: { prefeituras: UseQueryResult<PrefeiturasResposta>; onFeito: (mensagem: string) => void }) {
  const [empresa, setEmpresa] = useState('');
  const [prefeitura, setPrefeitura] = useState('');
  const [faltou, setFaltou] = useState(false);
  const [usuarios, setUsuarios] = useState('');
  const [vencimento, setVencimento] = useState('');
  const [email, setEmail] = useState('');
  const m = useMutation({
    mutationFn: () =>
      admin.acao('adicionar', {
        empresa: empresa.trim(),
        prefeitura: prefeitura.trim(),
        usuarios: usuarios.split(/[,\n;]/).map((u) => u.trim()).filter(Boolean),
        ...(vencimento ? { vencimento } : {}),
        ...(email.trim() ? { email: email.trim() } : {}),
      }),
    onSuccess: () => onFeito(`${empresa.trim()}: cliente adicionado.`),
  });
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    setFaltou(!prefeitura);
    if (prefeitura) m.mutate();
  };
  return (
    <form className="adm__card stack" onSubmit={enviar}>
      <h2 className="adm__sub">Novo cliente</h2>
      {m.isError ? <ErrorNotice error={m.error} /> : null}
      <Field label="Nome da empresa">{(c) => <input {...c} className="input" value={empresa} onChange={(e) => setEmpresa(e.target.value)} required />}</Field>
      <Field label="Prefeitura" hint="A lista vem do RCC. O código da prefeitura escolhida fica ligado ao cliente." error={faltou && !prefeitura ? 'Escolha a prefeitura' : undefined}>
        {(c) => (
          <select {...c} className="input" value={prefeitura} onChange={(e) => setPrefeitura(e.target.value)} disabled={!prefeituras.isSuccess}>
            <option value="">{prefeituras.isPending ? 'Carregando prefeituras…' : prefeituras.isError ? 'Não foi possível carregar a lista' : 'Escolha a prefeitura'}</option>
            {(prefeituras.data?.itens ?? []).map((p) => (
              <option key={p.codigo} value={p.codigo}>
                {p.nome} ({p.codigo})
              </option>
            ))}
          </select>
        )}
      </Field>
      {prefeituras.isError ? <ErrorNotice error={prefeituras.error} onRetry={() => void prefeituras.refetch()} retrying={prefeituras.isFetching} /> : null}
      <Field label="Usuários do RCC" hint="Separe por vírgula. É o login do RCC, nunca a senha.">
        {(c) => <input {...c} className="input" value={usuarios} onChange={(e) => setUsuarios(e.target.value)} autoCapitalize="none" required />}
      </Field>
      <Field label="E-mail do cliente" optional>
        {(c) => <input {...c} className="input" type="email" inputMode="email" autoCapitalize="none" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />}
      </Field>
      <Field label="Vencimento" optional>
        {(c) => <input {...c} className="input" type="date" value={vencimento} onChange={(e) => setVencimento(e.target.value)} />}
      </Field>
      <Button type="submit" loading={m.isPending} loadingText="Salvando…">
        Adicionar cliente
      </Button>
    </form>
  );
}

