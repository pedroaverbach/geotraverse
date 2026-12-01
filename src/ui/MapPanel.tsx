// Componente React que hospeda o GameMap e os controles de projeção e assistência visual.
import { useEffect, useRef, useState, type ReactNode } from 'react';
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
      <div ref={ref} className="map" role="img" aria-label="Globo do desafio: mostra origem, destino e as entidades que você selecionou." />
      <div className="map-controls">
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
      {note && <div className="map-note">{note}</div>}
    </div>
  );
}
