// Linha de itinerário: origem → etapas editáveis → destino. Espelha a rota magenta do globo.
import { Fragment } from 'react';

export interface ItinNode {
  key: string;
  label: string;
  sub?: string;
}

interface Props {
  origin: ItinNode;
  destination: ItinNode;
  steps: ItinNode[];
  currentIndex: number | null;
  insertAt: number | null;
  onInsertAt?: (i: number | null) => void;
  onRemove?: (i: number) => void;
  onMove?: (i: number, dir: -1 | 1) => void;
  /** Estado de cada trecho (entre o nó i e o nó i+1 da sequência completa) — só com ajuda de adjacência. */
  legStatus?: ('ok' | 'bad' | 'unknown')[];
  readOnly?: boolean;
}

export function Itinerary({ origin, destination, steps, currentIndex, insertAt, onInsertAt, onRemove, onMove, legStatus, readOnly }: Props) {
  const editable = !readOnly && !!onInsertAt;
  const connector = (i: number) => (
    <div className="leg" aria-hidden={!editable}>
      <span className={`leg-line${legStatus?.[i] === 'bad' ? ' bad' : ''}`} />
      {editable && (
        <>
          <button
            type="button"
            className="insert-gap"
            aria-pressed={insertAt === i}
            aria-label={insertAt === i ? 'Inserção marcada aqui; toque de novo para voltar a adicionar no fim' : `Inserir a próxima etapa na posição ${i + 1}`}
            onClick={() => onInsertAt!(insertAt === i ? null : i)}
          >
            +
          </button>
          <span className={`leg-line${legStatus?.[i] === 'bad' ? ' bad' : ''}`} />
        </>
      )}
    </div>
  );
  return (
    <div className="itinerary" role="list" aria-label="Itinerário">
      <div className="leg" role="listitem">
        <div className="node origin">
          <span className="dot" aria-hidden="true" />
          <span className="nm place">{origin.label}</span>
          {origin.sub && <span className="nm muted">{origin.sub}</span>}
        </div>
      </div>
      {steps.map((s, i) => (
        <Fragment key={s.key}>
          {connector(i)}
          <div className="leg" role="listitem">
            <div className={`node${currentIndex === i ? ' current' : ''}`}>
              <span className="dot" aria-hidden="true" />
              <span className="nm place">{s.label}</span>
              {s.sub && <span className="nm muted">{s.sub}</span>}
              {!readOnly && (
                <span className="tools">
                  <button type="button" className="icon-btn" aria-label={`Mover ${s.label} para trás`} disabled={i === 0} onClick={() => onMove?.(i, -1)}>‹</button>
                  <button type="button" className="icon-btn" aria-label={`Remover ${s.label}`} onClick={() => onRemove?.(i)}>×</button>
                  <button type="button" className="icon-btn" aria-label={`Mover ${s.label} para frente`} disabled={i === steps.length - 1} onClick={() => onMove?.(i, 1)}>›</button>
                </span>
              )}
            </div>
          </div>
        </Fragment>
      ))}
      {connector(steps.length)}
      <div className="leg" role="listitem">
        <div className="node dest">
          <span className="dot" aria-hidden="true" />
          <span className="nm place">{destination.label}</span>
          {destination.sub && <span className="nm muted">{destination.sub}</span>}
        </div>
      </div>
    </div>
  );
}
