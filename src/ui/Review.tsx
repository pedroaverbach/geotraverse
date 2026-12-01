import { useEffect, useState } from 'react';
import { isDue, mastery, type ConceptState } from '../engine/srs';
import type { LandChallenge } from '../engine/types';
import type { SeaChallenge } from '../engine/seaGame';
import { allAttempts, getConcepts, type AttemptRecord } from '../store/db';
import { TopBar } from './common';
import { MODE_LABEL, useApp } from './context';

export function Review({ onReplay, onReplaySea }: { onReplay: (c: LandChallenge) => void; onReplaySea: (c: SeaChallenge) => void }) {
  const { data, go } = useApp();
  const [concepts, setConcepts] = useState<ConceptState[]>([]);
  const [failed, setFailed] = useState<AttemptRecord[]>([]);
  useEffect(() => {
    (async () => {
      const cs = [...(await getConcepts()).values()];
      const now = new Date();
      setConcepts(cs.filter((c) => isDue(c, now) || c.lastOutcome === 'wrong' || c.lastOutcome === 'skipped' || c.lastOutcome === 'partial').sort((a, b) => (a.due ?? '').localeCompare(b.due ?? '')));
      const at = await allAttempts();
      setFailed(at.filter((a) => (a.mode === 'land' || a.mode === 'sea') && (a.outcome === 'wrong' || a.outcome === 'abandoned' || a.outcome === 'partial')).slice(-12).reverse());
    })();
  }, []);
  const conceptName = (id: string) => data.entityById.get(id)?.name ?? id.replace(/^concept:/, '').replace(/-/g, ' ');
  const now = new Date();
  return (
    <div className="app">
      <TopBar title="Revisão de erros" />
      <main className="page stack">
        <section className="card" style={{ padding: '1rem' }}>
          <div className="row">
            <h2 style={{ fontSize: '1.1rem' }}>Conceitos para revisar</h2>
            <span className="spacer" />
            <button type="button" className="btn btn-primary" disabled={!concepts.length} onClick={() => go({ name: 'quiz', mode: 'review' })}>Revisar agora</button>
          </div>
          {!concepts.length && <p className="muted small">Nada pendente. Erros, pulos e revisões vencidas aparecem aqui; dá para revisar na hora, sem esperar o intervalo.</p>}
          <table className="matrix" style={{ marginTop: '0.5rem' }}>
            <tbody>
              {concepts.map((c) => (
                <tr key={c.conceptId}>
                  <td>{conceptName(c.conceptId)}</td>
                  <td className="muted small">{{ unseen: 'não visto', learning: 'em aprendizado', consolidating: 'consolidando', consolidated: 'consolidado' }[mastery(c)]}</td>
                  <td className="small">{c.lastOutcome === 'wrong' ? 'errado' : c.lastOutcome === 'skipped' ? 'pulado' : c.lastOutcome === 'partial' ? 'parcial' : ''}</td>
                  <td className="small muted">{c.due ? (new Date(c.due) <= now ? 'vencido' : `revisão em ${new Date(c.due).toLocaleDateString('pt-BR')}`) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="card" style={{ padding: '1rem' }}>
          <h2 style={{ fontSize: '1.1rem' }}>Travessias para refazer</h2>
          {!failed.length && <p className="muted small">Nenhuma travessia inválida, abandonada ou acima do mínimo recentemente.</p>}
          <div className="stack" style={{ marginTop: '0.5rem' }}>
            {failed.map((a) => {
              const status = <span className="muted">{a.outcome === 'abandoned' ? 'abandonada' : a.outcome === 'wrong' ? 'inválida' : `${Math.round(a.score)} pts`}</span>;
              if (a.mode === 'sea') {
                const sc = a.details?.challenge as SeaChallenge | undefined;
                if (!sc) return null;
                const stale = sc.graphVersion !== data.sea.version;
                const nm = (id: string) => data.entityById.get(id)?.name ?? id;
                return (
                  <div key={a.id} className="row small">
                    <span className="chip">mar</span>
                    <span className="place" style={{ fontSize: '0.72rem' }}>{nm(sc.origin)} → {nm(sc.destination)}</span>
                    {status}
                    <span className="spacer" />
                    <button type="button" className="btn btn-small" disabled={stale} title={stale ? 'O mapa marítimo mudou desde esta partida' : undefined} onClick={() => onReplaySea(sc)}>Refazer</button>
                  </div>
                );
              }
              const ch = a.details?.challenge as LandChallenge | undefined;
              if (!ch) return null;
              const stale = ch.graphVersion !== data.graph.version;
              return (
                <div key={a.id} className="row small">
                  <span className="chip">terra</span>
                  <span className="place" style={{ fontSize: '0.72rem' }}>{data.graph.jurName(ch.origin.jur)} → {data.graph.jurName(ch.destination.jur)}</span>
                  {status}
                  <span className="spacer" />
                  <button type="button" className="btn btn-small" disabled={stale} title={stale ? 'O grafo de fronteiras mudou desde esta partida' : undefined} onClick={() => onReplay(ch)}>Refazer</button>
                </div>
              );
            })}
          </div>
          <p className="small muted">{MODE_LABEL.land} e {MODE_LABEL.sea.toLowerCase()}: refazer o mesmo desafio conta como revisão, não como primeira exposição.</p>
        </section>
      </main>
    </div>
  );
}
