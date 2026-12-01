// Componente React que hospeda o GameMap e os controles de projeção e assistência visual.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { BaseGeo } from '../data/loader';
import { GameMap, webglAvailable } from '../map/GameMap';
import type { Assistance } from '../store/db';
import { prefersReducedMotion } from '../store/settings';

interface Props {
  base: BaseGeo;
  projection: 'globe' | 'flat';
  assistance: Assistance;
  onProjection: (p: 'globe' | 'flat') => void;
  onAssistance: (a: Assistance) => void;
  onReady: (m: GameMap) => void;
  note?: ReactNode;
  showAssistance?: boolean;
  theme: string;
}

const ASSIST_LABEL: Record<Assistance, string> = { assisted: 'Contornos', semi: 'Discreto', hard: 'Sem fronteiras' };

export function MapPanel({ base, projection, assistance, onProjection, onAssistance, onReady, note, showAssistance = true, theme }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<GameMap | null>(null);
  const [failed, setFailed] = useState(!webglAvailable());
  const [menuOpen, setMenuOpen] = useState(false);
  const optionsId = useId();

  useEffect(() => {
    if (!ref.current || failed) return;
    let m: GameMap;
    try {
      m = new GameMap(ref.current, base, { projection, assistance, reducedMotion: prefersReducedMotion() });
    } catch {
      setFailed(true);
      return;
    }
    mapRef.current = m;
    m.map.on('error', (e) => console.warn('mapa:', e.error?.message));
    void m.ready.then(() => onReady(m));
    return () => {
      m.destroy();
      mapRef.current = null;
    };
    // o mapa é criado uma vez por tela
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failed]);

  useEffect(() => mapRef.current?.setProjection(projection), [projection]);
  useEffect(() => mapRef.current?.applyAssistance(assistance), [assistance]);
  useEffect(() => {
    const t = setTimeout(() => mapRef.current?.refreshTheme(), 30);
    return () => clearTimeout(t);
  }, [theme]);

  if (failed) {
    return (
      <div className="map-wrap" style={{ display: 'grid', placeItems: 'center', padding: '1rem' }}>
        <p className="banner warn small" role="status">
          O globo não está disponível neste dispositivo (WebGL indisponível). O jogo continua em modo textual: a correção e as regras são as mesmas.
        </p>
      </div>
    );
  }
  return (
    <div className="map-wrap">
      <div
        ref={ref}
        className="map"
        role="img"
        aria-label="Globo do desafio: mostra origem, destino e as entidades que você selecionou."
        onPointerDown={() => setMenuOpen(false)}
      />
      <div className={`map-controls${menuOpen ? ' open' : ''}`}>
        {/* em mapas estreitos (celular) só este botão aparece; ele abre as opções abaixo */}
        <button
          type="button"
          className="map-menu-btn"
          aria-expanded={menuOpen}
          aria-controls={optionsId}
          aria-label="Opções do mapa: projeção e fronteiras"
          title="Opções do mapa"
          onClick={() => setMenuOpen(!menuOpen)}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3 L21 8 L12 13 L3 8 Z" />
            <path d="M3 12.5 L12 17.5 L21 12.5" />
            <path d="M3 17 L12 22 L21 17" />
          </svg>
        </button>
        <div className="map-options" id={optionsId}>
        <div className="segmented" role="group" aria-label="Projeção">
          <button type="button" aria-pressed={projection === 'globe'} onClick={() => onProjection('globe')}>Globo</button>
          <button type="button" aria-pressed={projection === 'flat'} onClick={() => onProjection('flat')}>Plano</button>
        </div>
        {showAssistance && (
          <div className="segmented" role="group" aria-label="Assistência visual">
            {(['assisted', 'semi', 'hard'] as Assistance[]).map((a) => (
              <button key={a} type="button" aria-pressed={assistance === a} onClick={() => onAssistance(a)} title={`Assistência visual: ${ASSIST_LABEL[a]}`}>
                {ASSIST_LABEL[a]}
              </button>
            ))}
          </div>
        )}
        </div>
      </div>
      {note && <div className="map-note">{note}</div>}
    </div>
  );
}
