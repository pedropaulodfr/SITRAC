import type { OpcaoDTO } from '@shared/contracts';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { ControlProps } from './ui';

const normalize = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

interface Props {
  options: OpcaoDTO[];
  value: string;
  onChange: (value: string) => void;
  control: ControlProps;
  placeholder?: string;
  disabled?: boolean;
  /** Quantas opções mostrar de uma vez (a lista de destinos tem centenas). */
  limit?: number;
}

/**
 * Seleção com busca (padrão ARIA "combobox com lista"). Usada onde a lista é grande, como os destinos finais.
 * Teclado: setas, Enter para escolher, Esc para fechar.
 */
export function Combobox({ options, value, onChange, control, placeholder = 'Digite para procurar', disabled, limit = 50 }: Props) {
  const listId = useId();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.codigo === value);

  const found = useMemo(() => {
    const words = normalize(text).split(/\s+/).filter(Boolean);
    const all = words.length === 0 ? options : options.filter((o) => words.every((w) => normalize(o.descricao).includes(w)));
    return all;
  }, [options, text]);
  const shown = found.slice(0, limit);

  useEffect(() => setActive(0), [text]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const choose = (option: OpcaoDTO) => {
    onChange(option.codigo);
    setText('');
    setOpen(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, shown.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      const option = shown[active];
      if (option) choose(option);
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div className="combo" ref={root}>
      <input
        {...control}
        className="input"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        disabled={disabled}
        placeholder={selected ? selected.descricao : placeholder}
        value={open ? text : (selected?.descricao ?? text)}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setText(event.target.value);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      {open ? (
        <ul id={listId} role="listbox" className="combo__list">
          {shown.length === 0 ? (
            <li className="combo__empty" role="presentation">
              Nenhum resultado para “{text}”.
            </li>
          ) : (
            shown.map((option, index) => (
              <li
                key={option.codigo}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                className="combo__option"
                onMouseDown={(event) => {
                  event.preventDefault();
                  choose(option);
                }}
                onMouseEnter={() => setActive(index)}
              >
                {option.descricao}
              </li>
            ))
          )}
          {found.length > shown.length ? (
            <li className="combo__count" role="presentation">
              Mostrando {shown.length} de {found.length}. Digite mais letras para filtrar.
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
