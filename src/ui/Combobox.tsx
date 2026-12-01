// Combobox acessível (padrão ARIA 1.2). Busca no catálogo completo das categorias pedidas,
// exige ≥ 2 caracteres, nunca seleciona automaticamente e nunca favorece a resposta (PRD §4.1).
import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { EntityIndex, SearchHit } from '../engine/search';
import { typeLabel } from '../engine/search';
import type { Entity } from '../engine/types';

interface Props {
  index: EntityIndex;
  types: string[] | null;
  onSelect: (e: Entity) => void;
  placeholder?: string;
  label: string;
  disabledIds?: Set<string>;
  disabledReason?: string;
  showType?: boolean;
  below?: boolean;
  autoFocus?: boolean;
  invalid?: boolean;
}

export function Combobox({ index, types, onSelect, placeholder, label, disabledIds, disabledReason, showType = true, below, autoFocus, invalid }: Props) {
  const id = useId();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const hits: SearchHit[] = useMemo(() => (q.trim().length >= 2 ? index.search(q, types, 10) : []), [q, index, types]);
  const sameName = useMemo(() => {
    const c = new Map<string, number>();
    for (const h of hits) c.set(h.entity.name.toLowerCase(), (c.get(h.entity.name.toLowerCase()) ?? 0) + 1);
    return c;
  }, [hits]);

  const choose = (h: SearchHit) => {
    if (disabledIds?.has(h.entity.id)) return;
    onSelect(h.entity);
    setQ('');
    setActive(-1);
    setOpen(false);
    inputRef.current?.focus();
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(hits.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(-1, a - 1));
    } else if (e.key === 'Enter') {
      // Só confirma uma opção explicitamente destacada — nunca escolhe sozinho.
      if (open && active >= 0 && hits[active]) {
        e.preventDefault();
        choose(hits[active]);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
      setActive(-1);
    }
  };

  const listId = `${id}-list`;
  const showList = open && q.trim().length >= 2;
  return (
    <div className={`combo${below ? ' below' : ''}`}>
      <label className="sr-only" htmlFor={`${id}-input`}>{label}</label>
      <span className="glass" aria-hidden="true">⌕</span>
      <input
        ref={inputRef}
        id={`${id}-input`}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={active >= 0 ? `${id}-opt-${active}` : undefined}
        aria-invalid={invalid || undefined}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        autoFocus={autoFocus}
        placeholder={placeholder}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKey}
        className={invalid ? 'nudge' : undefined}
      />
      <div className="sr-only" aria-live="polite">
        {showList ? (hits.length ? `${hits.length} sugestões. Use as setas para escolher.` : 'Nenhuma sugestão.') : ''}
      </div>
      {showList && (
        <ul className="combo-list" role="listbox" id={listId} aria-label={label}>
          {hits.length === 0 && <li className="combo-empty" role="presentation">Nada encontrado. Tente outra grafia ou um nome alternativo.</li>}
          {hits.map((h, i) => {
            const dis = disabledIds?.has(h.entity.id);
            const dup = (sameName.get(h.entity.name.toLowerCase()) ?? 0) > 1;
            return (
              <li
                key={h.entity.id}
                id={`${id}-opt-${i}`}
                role="option"
                aria-selected={i === active}
                aria-disabled={dis || undefined}
                title={dis ? disabledReason : undefined}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(h)}
                onMouseEnter={() => setActive(i)}
              >
                <span>
                  {h.entity.name}
                  {h.viaAlias && h.matched.toLowerCase() !== h.entity.name.toLowerCase() && (
                    <span className="via"> · {h.matched}{h.scope ? ` (${h.scope})` : ''}</span>
                  )}
                  {dup && h.entity.disambig && <span className="via"> — {h.entity.disambig}</span>}
                </span>
                {showType && <span className="t">{typeLabel(h.entity.type)}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
