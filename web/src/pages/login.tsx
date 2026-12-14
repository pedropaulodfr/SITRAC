import type { PrefeituraDTO } from '@shared/contracts';
import { ChevronRight, Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { isApiError } from '../api/client';
import { usePrefeituras } from '../api/hooks';
import { Brand, SimulatedBanner } from '../components/shell';
import { TemaToggle } from '../components/tema';
import { BackLink, Button, ErrorNotice, Field, Notice } from '../components/ui';
import { useTitle } from '../lib/title';
import { useSession } from '../state/session';
import { AvisosDeSessao, rememberCity, type EstadoDeEntrada } from './prefeitura';

/**
 * Login com o usuário e a senha do próprio RCC. O SITRAC não tem cadastro de usuários.
 * Sem prefeitura na rota (`/`), o servidor descobre a prefeitura pelo usuário; só se o mesmo login valer em mais de uma
 * é que a pessoa escolhe aqui mesmo. Com `/entrar/:codigo` (servidor sem lista de assinaturas) a prefeitura já veio escolhida.
 */
export function LoginPage() {
  const { codigo } = useParams();
  useTitle('Entrar');
  const navigate = useNavigate();
  const location = useLocation();
  const { entrar, status } = useSession();
  const prefeituras = usePrefeituras(codigo !== undefined);
  const prefeitura = prefeituras.data?.itens.find((p) => p.codigo === codigo);
  const estado = location.state as EstadoDeEntrada | null;
  /** Quando o mesmo login vale em várias prefeituras: as opções (já provadas com a senha). */
  const [opcoes, setOpcoes] = useState<PrefeituraDTO[] | null>(null);

  const [usuario, setUsuario] = useState('');
  const [senha, setSenha] = useState('');
  const [mostrar, setMostrar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<unknown>(null);
  const [faltando, setFaltando] = useState<{ usuario?: string; senha?: string }>({});
  const usuarioRef = useRef<HTMLInputElement>(null);

  // Para onde ir depois de entrar: a tela em que a pessoa estava quando a sessão acabou (só caminhos internos), senão o painel.
  const from = (location.state as { from?: string } | null)?.from;
  const destino = from && from.startsWith('/') && !from.startsWith('//') ? from : '/painel';

  // Um único ponto decide a navegação: quando a sessão passa a valer (entrou agora, ou já estava entrada).
  useEffect(() => {
    if (status === 'autenticado') void navigate(destino, { replace: true });
  }, [status, navigate, destino]);

  const enviar = async (event: FormEvent) => {
    event.preventDefault();
    const falta = { ...(usuario.trim() ? {} : { usuario: 'Informe o usuário' }), ...(senha ? {} : { senha: 'Informe a senha' }) };
    setFaltando(falta);
    if (Object.keys(falta).length > 0) return;

    setErro(null);
    setEnviando(true);
    try {
      const sessao = await entrar({ ...(codigo ? { cityCode: codigo } : {}), username: usuario.trim(), password: senha });
      if (!sessao.autenticado && sessao.escolherPrefeitura?.length) {
        setOpcoes(sessao.escolherPrefeitura); // a senha fica na memória só até a escolha
        return;
      }
      if (codigo) rememberCity(codigo);
      setSenha('');
    } catch (e) {
      setErro(e);
      setSenha('');
      if (isApiError(e) && e.erro.tipo === 'credenciais') usuarioRef.current?.focus();
    } finally {
      setEnviando(false);
    }
  };

  const escolher = async (escolhida: PrefeituraDTO) => {
    setErro(null);
    setEnviando(true);
    try {
      await entrar({ cityCode: escolhida.codigo, username: usuario.trim(), password: senha });
      rememberCity(escolhida.codigo);
      setSenha('');
    } catch (e) {
      setErro(e);
      setOpcoes(null);
      setSenha('');
    } finally {
      setEnviando(false);
    }
  };

  const voltarDaEscolha = () => {
    setOpcoes(null);
    setSenha('');
    setErro(null);
  };

  return (
    <div className="entry">
      <div>
        <SimulatedBanner />
        <div className="entry__top">
          <Brand />
          <TemaToggle />
        </div>
      </div>
      <main className="entry__main" id="conteudo" tabIndex={-1}>
        {codigo !== undefined ? <BackLink to="/">Trocar de prefeitura</BackLink> : <AvisosDeSessao estado={estado} />}
        <div className="stack">
          <h1 className="entry__title" tabIndex={-1}>
            Entrar no SITRAC
          </h1>
          {codigo === undefined ? null : prefeitura ? (
            <p className="page-sub">
              Prefeitura: <strong>{prefeitura.nome}</strong> <span className="city__code">{prefeitura.codigo}</span>
            </p>
          ) : prefeituras.isPending ? (
            <p className="page-sub">Carregando a prefeitura…</p>
          ) : prefeituras.isError ? (
            <p className="page-sub">
              Prefeitura de código <span className="city__code">{codigo}</span>
            </p>
          ) : (
            <Notice kind="warn" title="Prefeitura não encontrada">
              O código <code>{codigo}</code> não está na lista do RCC. <Link to="/">Escolha a prefeitura de novo</Link>.
            </Notice>
          )}
        </div>

        {opcoes ? (
          <div className="stack stack--lg">
            {erro ? <ErrorNotice error={erro} /> : null}
            <Notice kind="info" title="Seu login vale em mais de uma prefeitura">
              Escolha em qual delas você quer trabalhar agora. Para trocar depois, saia e entre de novo.
            </Notice>
            <ul className="city-list" role="list">
              {opcoes.map((p) => (
                <li key={p.codigo}>
                  <button type="button" className="city" style={{ width: '100%', cursor: 'pointer' }} disabled={enviando} onClick={() => void escolher(p)}>
                    <span>{p.nome}</span>
                    <span className="city__code" aria-label={`código ${p.codigo}`}>{p.codigo}</span>
                    <ChevronRight size={20} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <Button type="button" variant="quiet" onClick={voltarDaEscolha} disabled={enviando}>
              Voltar
            </Button>
          </div>
        ) : (
        <form className="stack stack--lg" onSubmit={enviar} noValidate>
          {erro ? <ErrorNotice error={erro} /> : null}

          <Field label="Usuário" hint="O mesmo usuário que você usa no RCC." error={faltando.usuario}>
            {(control) => (
              <input
                {...control}
                ref={usuarioRef}
                className="input"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={usuario}
                onChange={(e) => setUsuario(e.target.value)}
                autoFocus
              />
            )}
          </Field>

          <Field label="Senha" error={faltando.senha}>
            {(control) => (
              <div className="input-group">
                <input
                  {...control}
                  className="input"
                  name="password"
                  type={mostrar ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                />
                <button
                  type="button"
                  className="input-group__suffix"
                  style={{ cursor: 'pointer' }}
                  onClick={() => setMostrar((v) => !v)}
                  aria-label={mostrar ? 'Esconder a senha' : 'Mostrar a senha'}
                  aria-pressed={mostrar}
                >
                  {mostrar ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
                </button>
              </div>
            )}
          </Field>

          <Button type="submit" size="lg" block loading={enviando} loadingText="Conferindo no RCC…" disabled={codigo !== undefined && !prefeitura && !prefeituras.isError}>
            Entrar
          </Button>

          <p className="field__hint" style={{ display: 'flex', gap: 8 }}>
            <LockKeyhole size={18} aria-hidden="true" style={{ flex: 'none', marginTop: 2 }} />
            <span>Sua senha é conferida direto no RCC e fica protegida só durante esta sessão. O SITRAC não tem cadastro próprio.</span>
          </p>
          <p className="field__hint">Usamos só o cookie de sessão, sem rastreamento nem anúncios.</p>
          <Link to="/privacidade" className="link-bloco">
            Veja como tratamos seus dados: Política de Privacidade
          </Link>
        </form>
        )}
      </main>
      <footer className="entry__foot">
        SITRAC — Sua operação sob controle. · <Link to="/privacidade">Privacidade</Link>
      </footer>
    </div>
  );
}
