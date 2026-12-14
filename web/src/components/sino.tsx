import { CTR_STATUS } from '@shared/status';
import { Bell, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useNotificacoes } from '../api/use-notificacoes';
import { definirPendentesNoTitulo } from '../lib/title';
import type { BaixaDaLista } from '../lib/notificacoes';
import { escopoDaSessao } from '../lib/ultimo-gerador';
import { useSession } from '../state/session';
import { StatusChip } from './status';
import { Button } from './ui';

const MAX_NA_LISTA = 30;
/** Divergência, inservível e recusa pedem uma ação do transportador: vêm primeiro e com um aviso escrito. */
const PEDE_ATENCAO = new Set<BaixaDaLista['status']>(['04', '05', '06']);

const frase = (n: number): string => (n === 1 ? '1 CTR nova baixada ou recusada' : `${n} CTRs novas baixadas ou recusadas`);

/** Sino de CTRs baixadas no destino. Funciona com o sistema aberto; a memória do que já foi visto fica só neste navegador. */
export function Sino() {
  const { sessao } = useSession();
  const escopo = escopoDaSessao(sessao?.prefeitura?.codigo, sessao?.usuario);
  const { novas, marcar } = useNotificacoes(escopo);
  const [aberto, setAberto] = useState(false);
  const [balancando, setBalancando] = useState(false);
  const [aviso, setAviso] = useState('');
  const anterior = useRef(0);
  const raiz = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const painelId = useId();
  const total = novas.length;

  const ordenadas = useMemo(
    () =>
      [...novas].sort((a, b) => Number(PEDE_ATENCAO.has(b.status)) - Number(PEDE_ATENCAO.has(a.status)) || b.numero.localeCompare(a.numero, 'pt-BR', { numeric: true })),
    [novas],
  );

  // Só balança quando o número de novas AUMENTA (inclusive ao abrir o sistema e encontrar baixas de quando estava fora).
  useEffect(() => {
    if (total > anterior.current) {
      setBalancando(true);
      setAviso(frase(total - anterior.current));
    }
    anterior.current = total;
  }, [total]);

  useEffect(() => {
    definirPendentesNoTitulo(total);
    return () => definirPendentesNoTitulo(0);
  }, [total]);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => {
      if (raiz.current && !raiz.current.contains(e.target as Node)) setAberto(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAberto(false);
        botao.current?.focus();
      }
    };
    document.addEventListener('pointerdown', fora);
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('pointerdown', fora);
      document.removeEventListener('keydown', tecla);
    };
  }, [aberto]);

  if (escopo === null) return null;

  return (
    <div className="sino" ref={raiz}>
      <button
        ref={botao}
        type="button"
        className={balancando ? 'btn btn--quiet btn--sm sino__botao sino__botao--balanca' : 'btn btn--quiet btn--sm sino__botao'}
        aria-label={total === 0 ? 'Notificações: nenhuma nova' : `Notificações: ${total} ${total === 1 ? 'nova' : 'novas'}`}
        aria-expanded={aberto}
        aria-controls={painelId}
        onClick={() => setAberto((v) => !v)}
        onAnimationEnd={(e) => e.target === e.currentTarget && setBalancando(false)}
      >
        <Bell size={20} aria-hidden="true" className="sino__icone" />
        {total > 0 ? (
          <span className="sino__contador" aria-hidden="true">
            {total > 99 ? '99+' : total}
          </span>
        ) : null}
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {aviso}
      </span>

      {aberto ? (
        <div id={painelId} className="sino__painel" role="region" aria-label="Notificações de CTRs baixadas">
          <div className="sino__topo">
            <h2 className="sino__titulo">CTRs baixadas</h2>
            {total > 0 ? (
              <Button variant="quiet" size="sm" onClick={() => void marcar()}>
                Marcar todas como vistas
              </Button>
            ) : null}
          </div>
          {total === 0 ? (
            <p className="sino__vazio">Nenhuma CTR nova baixada. Quando o destino baixar ou recusar uma CTR sua, ela aparece aqui.</p>
          ) : (
            <ul className="sino__lista">
              {ordenadas.slice(0, MAX_NA_LISTA).map((n) => (
                <li key={n.numero}>
                  <Link
                    className={PEDE_ATENCAO.has(n.status) ? 'sino__item sino__item--atencao' : 'sino__item'}
                    to={`/ctrs/${encodeURIComponent(n.numero)}`}
                    onClick={() => {
                      void marcar([n]);
                      setAberto(false);
                    }}
                  >
                    <span className="ctr-number">{n.numero}</span>
                    <StatusChip code={n.status} rccText={null} compact />
                    {PEDE_ATENCAO.has(n.status) ? (
                      <span className="sino__atencao">
                        <TriangleAlert size={14} aria-hidden="true" /> Pede atenção: {CTR_STATUS[n.status].label.toLowerCase()}
                      </span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {total > MAX_NA_LISTA ? <p className="sino__vazio">E mais {total - MAX_NA_LISTA}. Marque como vistas para ver as demais.</p> : null}
        </div>
      ) : null}
    </div>
  );
}
