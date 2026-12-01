import { useEffect, useState, type ReactNode } from 'react';
import type { Source } from '../engine/types';
import { useApp } from './context';

export function TopBar({ title, right, onBack }: { title: ReactNode; right?: ReactNode; onBack?: () => void }) {
  const { go } = useApp();
  return (
    <header className="topbar">
      <button type="button" className="icon-btn" aria-label="Voltar ao menu" onClick={onBack ?? (() => go({ name: 'home' }))}>
        ←
      </button>
      <div className="title eyebrow" style={{ fontSize: '0.78rem' }}>{title}</div>
      {right}
    </header>
  );
}

export function Sources({ sources, label = 'Fontes' }: { sources?: Source[]; label?: string }) {
  if (!sources?.length) return null;
  return (
    <details className="sources">
      <summary>{label} ({sources.length})</summary>
      <ul>
        {sources.map((s, i) => (
          <li key={i}>
            <a href={s.url} target="_blank" rel="noreferrer noopener">{s.title}</a>
            {s.organization ? ` — ${s.organization}` : ''}
            {s.accessed ? <span className="muted"> · consultado em {s.accessed}</span> : null}
            {s.supports ? <div className="muted small">{s.supports}</div> : null}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function Glyph({ kind }: { kind: 'land' | 'sea' | 'mountain' | 'flag' | 'clock' | 'compass' | 'coast' }) {
  const common = { width: 28, height: 28, viewBox: '0 0 28 28', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  switch (kind) {
    case 'land':
      return <svg {...common}><circle cx="5" cy="20" r="2.5" /><circle cx="23" cy="8" r="2.5" /><path d="M7.5 19 C12 18, 11 12, 15 11 S 19 9, 20.5 8.5" /></svg>;
    case 'sea':
      return <svg {...common}><path d="M3 10c2.5-2 5-2 7.5 0s5 2 7.5 0 5-2 7 0" /><path d="M3 16c2.5-2 5-2 7.5 0s5 2 7.5 0 5-2 7 0" /><path d="M3 22c2.5-2 5-2 7.5 0s5 2 7.5 0 5-2 7 0" /></svg>;
    case 'mountain':
      return <svg {...common}><path d="M2 23 L10 9 L15 17 L18 13 L26 23 Z" /><path d="M8.2 12.2 L10 9 L11.8 12" /></svg>;
    case 'flag':
      return <svg {...common}><path d="M6 25 V4" /><path d="M6 5 H21 L18 9.5 L21 14 H6" /></svg>;
    case 'clock':
      return <svg {...common}><circle cx="14" cy="14" r="10" /><path d="M14 8 V14 L18 17" /></svg>;
    case 'compass':
      return <svg {...common}><circle cx="14" cy="14" r="10" /><path d="M17.5 10.5 L12.5 12.5 L10.5 17.5 L15.5 15.5 Z" /></svg>;
    case 'coast':
      return <svg {...common}><path d="M4 6 C8 8, 6 13, 10 15 S 14 22, 22 23" /><path d="M4 6 C8 8, 6 13, 10 15" stroke="var(--route)" strokeWidth="3" /></svg>;
  }
}

/** Nota para exibição: inteira, no formato brasileiro. */
export const fmtScore = (x: number) => Math.round(x).toLocaleString('pt-BR');

/** Acompanha uma media query (ex.: tela estreita) e atualiza quando o aparelho dobra, desdobra ou gira. */
export function useMedia(query: string): boolean {
  const [match, setMatch] = useState(() => window.matchMedia?.(query).matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const fn = () => setMatch(mq.matches);
    fn();
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, [query]);
  return match;
}
