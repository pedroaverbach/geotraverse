import { useEffect, useState } from 'react';
import { isDue, mastery, type ConceptState } from '../engine/srs';
import { successRate, type DifficultyTrack } from '../engine/difficulty';
import { allAttempts, getConcepts, getTracks, type AttemptRecord, type ModeKey } from '../store/db';
import { TopBar } from './common';
import { MODE_LABEL, useApp } from './context';
import { WORLD } from '../engine/regions';

export function Progress() {
  const { data } = useApp();
  const [at, setAt] = useState<AttemptRecord[]>([]);
  const [cs, setCs] = useState<ConceptState[]>([]);
  const [tracks, setTracks] = useState<DifficultyTrack[]>([]);
  useEffect(() => {
    (async () => {
      setAt(await allAttempts());
      setCs([...(await getConcepts()).values()]);
      setTracks([...(await getTracks()).values()]);
    })();
  }, []);
  const modes: ModeKey[] = ['land', 'sea', 'linear', 'physical_geography', 'geopolitics', 'history', 'expedition'];
  const regions = [WORLD, ...data.regions.macro.map((m) => m.id)];
  const now = new Date();
  const crossings = at.filter((a) => a.mode === 'land' || a.mode === 'sea');
  const optimal = crossings.filter((a) => a.outcome === 'correct').length;
  const qa = at.filter((a) => ['physical_geography', 'geopolitics', 'history'].includes(a.mode));
  const indep = qa.filter((a) => a.outcome === 'correct' && a.hints === 0).length;
  const consolidated = cs.filter((c) => mastery(c) === 'consolidated').length;
  const recurring = cs.filter((c) => c.history.filter((h) => h.outcome === 'wrong').length >= 2);
  const name = (id: string) => data.entityById.get(id)?.name ?? id.replace(/^concept:/, '').replace(/-/g, ' ');

  const cell = (m: ModeKey, r: string) => {
    const list = at.filter((a) => a.mode === m && a.region === r && a.firstExposure && a.outcome !== 'abandoned');
    if (!list.length) return null;
    const ok = list.filter((a) => a.hints === 0 && (a.outcome === 'correct' || ((m === 'land' || m === 'sea') && a.outcome === 'partial' && (a.details?.cost as number) <= ((a.details?.challenge as { d1: number })?.d1 ?? 0) + 1))).length;
    return { n: list.length, rate: ok / list.length };
  };
  const withData = regions.filter((r) => modes.some((m) => cell(m, r)));
  const without = regions.filter((r) => !withData.includes(r));

  return (
    <div className="app">
      <TopBar title="Progresso" />
      <main className="page stack">
        <div className="stat-grid">
          <div className="card stat"><div className="eyebrow">Partidas</div><div className="v num">{at.length}</div><div className="small muted">{at.filter((a) => a.outcome === 'abandoned').length} abandonadas</div></div>
          <div className="card stat"><div className="eyebrow">Travessias</div><div className="v num">{crossings.length}</div><div className="small muted">{optimal} no ótimo · média {crossings.length ? Math.round(crossings.reduce((s, a) => s + a.score, 0) / crossings.length) : 0} pts</div></div>
          <div className="card stat"><div className="eyebrow">Perguntas</div><div className="v num">{qa.length}</div><div className="small muted">{qa.length ? Math.round((100 * indep) / qa.length) : 0}% acertos sem ajuda</div></div>
          <div className="card stat"><div className="eyebrow">Conceitos</div><div className="v num">{cs.length}</div><div className="small muted">{consolidated} consolidados · {cs.filter((c) => isDue(c, now)).length} vencidos</div></div>
        </div>

        <section className="card" style={{ padding: '1rem', overflowX: 'auto' }}>
          <h2 style={{ fontSize: '1.05rem' }}>Acerto independente por tema e região</h2>
          <p className="small muted">Primeiras exposições, sem dicas. Em travessias, conta como sucesso o custo até o mínimo + 1. O número entre parênteses é o tamanho da amostra.</p>
          {withData.length ? (
            <table className="matrix">
              <thead><tr><th>Região</th>{modes.map((m) => <th key={m}>{MODE_LABEL[m]}</th>)}</tr></thead>
              <tbody>
                {withData.map((r) => (
                  <tr key={r}>
                    <td>{data.regions.label(r)}</td>
                    {modes.map((m) => {
                      const c = cell(m, r);
                      return <td key={m} className="small">{c ? <><div className="bar"><span style={{ width: `${Math.round(c.rate * 100)}%` }} /></div><span className="num">{Math.round(c.rate * 100)}% ({c.n})</span></> : <span className="muted">—</span>}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="muted small">Sem partidas registradas ainda.</p>}
          {without.length > 0 && <p className="small muted">Sem dados (não confundir com baixo desempenho): {without.map((r) => data.regions.label(r)).join(', ')}.</p>}
        </section>

        <section className="card" style={{ padding: '1rem' }}>
          <h2 style={{ fontSize: '1.05rem' }}>Nível atual por tema e região</h2>
          {tracks.length ? (
            <table className="matrix"><tbody>
              {tracks.map((t) => {
                const [m, r] = t.key.split('|');
                const s = successRate(t);
                return <tr key={t.key}><td>{MODE_LABEL[m as ModeKey] ?? m}</td><td>{data.regions.label(r)}</td><td className="num">nível {t.level}</td><td className="small muted">{s.n ? `${Math.round((s.rate ?? 0) * 100)}% em ${s.n}` : 'sem amostra'}</td></tr>;
              })}
            </tbody></table>
          ) : <p className="muted small">Todos os temas começam no nível 3 (avançado). O nível muda após pelo menos 8 respostas inéditas: sobe com ≥ 80% de acertos sem ajuda e desce com &lt; 40%.</p>}
        </section>

        <section className="card" style={{ padding: '1rem' }}>
          <h2 style={{ fontSize: '1.05rem' }}>Histórico de travessias</h2>
          {crossings.length ? (
            <table className="matrix"><tbody>
              {crossings.slice(-12).reverse().map((a) => {
                const ch = a.details?.challenge as { origin: { jur: string }; destination: { jur: string }; d1: number } | undefined;
                return (
                  <tr key={a.id}>
                    <td className="place" style={{ fontSize: '0.7rem' }}>{ch ? `${data.graph.jurName(ch.origin.jur)} → ${data.graph.jurName(ch.destination.jur)}` : a.itemId}</td>
                    <td className="small muted">{new Date(a.at).toLocaleDateString('pt-BR')}</td>
                    <td className="small">{a.outcome === 'abandoned' ? 'abandonada' : a.outcome === 'wrong' ? 'inválida' : `${a.details?.cost} / mín. ${ch?.d1}`}</td>
                    <td className="num">{a.score}</td>
                  </tr>
                );
              })}
            </tbody></table>
          ) : <p className="muted small">Nenhuma travessia ainda.</p>}
        </section>

        <section className="card" style={{ padding: '1rem' }}>
          <h2 style={{ fontSize: '1.05rem' }}>Erros recorrentes</h2>
          {recurring.length ? <ul>{recurring.map((c) => <li key={c.conceptId}>{name(c.conceptId)} <span className="muted small">({c.history.filter((h) => h.outcome === 'wrong').length} erros)</span></li>)}</ul> : <p className="muted small">Nenhum conceito com dois ou mais erros.</p>}
          <p className="small muted">Países usados em rotas não contam como domínio sobre esses países.</p>
        </section>
      </main>
    </div>
  );
}
