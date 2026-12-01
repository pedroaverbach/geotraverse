// Travessia marítima livre: o jogador monta a sequência de mares, estreitos e canais; validação só ao confirmar (PRD §3.3).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { generateSeaChallenge, validateSeaRoute, type SeaChallenge, type SeaIssue, type SeaValidation } from '../engine/seaGame';
import { optimalSeaPaths, seaChokepoints, shortestSea, type SeaConstraint } from '../engine/seaGraph';
import { newSeed } from '../engine/rng';
import { WRONG_GUESS_PENALTY, discardedGuesses, scoreCrossing } from '../engine/scoring';
import type { Entity } from '../engine/types';
import type { GameMap, PhysState } from '../map/GameMap';
import { allAttempts, kvDel, kvGet, kvSet, type Assistance } from '../store/db';
import { levelFor, recordCrossing } from '../store/progress';
import { WORLD } from '../engine/regions';
import { Combobox } from './Combobox';
import { TopBar, fmtScore } from './common';
import { useApp } from './context';
import { Itinerary } from './Itinerary';
import { MapPanel } from './MapPanel';
import { frameSea, seaBox, seaFeatures } from './seaMap';

const ASSIST_ORDER: Record<Assistance, number> = { hard: 0, semi: 1, assisted: 2 };

interface Saved {
  challenge: SeaChallenge;
  steps: string[];
  tried: string[];
  hints: number;
  assistMax: Assistance;
  feedbackAssist: boolean;
  startedAt: number;
}

type Phase = 'loading' | 'play' | 'result' | 'error';

export interface CrossingDone {
  score: number;
  outcome: 'correct' | 'partial' | 'wrong' | 'abandoned';
  route: string[];
}

export function SeaGame({ resume, replay, expedition }: { resume?: boolean; replay?: SeaChallenge; expedition?: { challenge: SeaChallenge; onDone: (r: CrossingDone) => void } }) {
  const { data, settings, update, go, theme } = useApp();
  const g = data.sea;
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<{ reason: string; region: string } | null>(null);
  const [ch, setCh] = useState<SeaChallenge | null>(null);
  const [steps, setSteps] = useState<string[]>([]);
  const [tried, setTried] = useState<string[]>([]);
  const [insertAt, setInsertAt] = useState<number | null>(null);
  const [current, setCurrent] = useState<number | null>(null);
  const [hints, setHints] = useState(0);
  const [assistMax, setAssistMax] = useState<Assistance>(settings.assistance);
  const [feedbackAssist, setFeedbackAssist] = useState(false);
  const [adjacencyOn, setAdjacencyOn] = useState(false);
  const [startedAt, setStartedAt] = useState(Date.now());
  const [result, setResult] = useState<{ v: SeaValidation; score: number; abandoned: boolean; discarded: number } | null>(null);
  const [view, setView] = useState<'player' | 'optimal'>('player');
  const mapRef = useRef<GameMap | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const name = useCallback((id: string) => data.entityById.get(id)?.name ?? id, [data.entityById]);

  // ---------- geração / retomada ----------
  const start = useCallback(
    async (regionOverride?: string) => {
      setPhase('loading');
      setResult(null);
      setSteps([]);
      setTried([]);
      setHints(0);
      setInsertAt(null);
      setCurrent(null);
      setFeedbackAssist(false);
      setAdjacencyOn(false);
      setAssistMax(settings.assistance);
      setView('player');
      const region = regionOverride ?? settings.region;
      const level = await levelFor('sea', region, settings);
      const recent = (await allAttempts()).filter((a) => a.mode === 'sea').slice(-40);
      const recentNodes = recent.slice(-6).flatMap((a) => ((a.details?.challenge as SeaChallenge | undefined)?.constraints ?? []).flatMap((c: SeaConstraint) => c.nodes));
      const r = generateSeaChallenge(g, { level, region, seed: newSeed(), recentSignatures: recent.map((a) => a.itemId), avoidNodes: recentNodes });
      if (!r.ok) {
        setError({ reason: r.reason, region });
        setPhase('error');
        return;
      }
      setCh(r.challenge);
      setStartedAt(Date.now());
      setPhase('play');
    },
    [g, settings],
  );

  useEffect(() => {
    (async () => {
      if (expedition || replay) {
        setCh(expedition ? expedition.challenge : { ...replay!, createdAt: new Date().toISOString() });
        setStartedAt(Date.now());
        setPhase('play');
        return;
      }
      if (resume) {
        const s = await kvGet<Saved>('game:sea');
        if (s && s.challenge.graphVersion === g.version) {
          setCh(s.challenge);
          setSteps(s.steps);
          setTried(s.tried);
          setHints(s.hints);
          setAssistMax(s.assistMax);
          setFeedbackAssist(s.feedbackAssist);
          setStartedAt(s.startedAt);
          setPhase('play');
          return;
        }
      }
      await start();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (phase === 'play' && ch && !expedition) void kvSet('game:sea', { challenge: ch, steps, tried, hints, assistMax, feedbackAssist, startedAt } satisfies Saved);
  }, [phase, ch, steps, tried, hints, assistMax, feedbackAssist, startedAt, expedition]);

  useEffect(() => {
    if (phase === 'play' && ASSIST_ORDER[settings.assistance] > ASSIST_ORDER[assistMax]) setAssistMax(settings.assistance);
  }, [settings.assistance, phase, assistMax]);

  const fullSeq = useMemo(() => (ch ? [ch.origin, ...steps, ch.destination] : []), [ch, steps]);
  const nodeOf = (id: string) => g.parent.get(id) ?? id;
  const forbiddenNodes = useMemo(() => (ch ? ch.constraints.flatMap((c) => (c.type === 'forbid' ? c.nodes : [])) : []), [ch]);

  // ---------- mapa ----------
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ch || !mapReady) return;
    const st = new Map<string, PhysState>();
    if (settings.assistance === 'assisted') for (const n of forbiddenNodes) st.set(n, 'forb');
    if (phase === 'result' && result) {
      if (view === 'optimal') for (const n of ch.optimalPath.slice(1, -1)) st.set(n, 'opt');
      else {
        for (const s of steps) st.set(nodeOf(s), 'sel');
        const bad = new Set<string>();
        for (const i of result.v.issues) if ('index' in i && i.index > 0 && i.index < fullSeq.length - 1) bad.add(nodeOf(fullSeq[i.index]));
        for (const n of bad) st.set(n, 'bad');
      }
    } else {
      const cur = current !== null ? steps[current] : null;
      for (const s of steps) if (s !== cur) st.set(nodeOf(s), 'sel');
      if (cur) st.set(nodeOf(cur), 'cur');
    }
    st.set(ch.origin, 'org');
    st.set(ch.destination, 'dst');
    let alive = true;
    void seaFeatures(g, st, [ch.origin, ch.destination]).then((f) => { if (alive) m.setPhysical(f); });
    m.setHighlights({ origin: null, dest: null, forbidden: null, selected: null, current: null, optimal: null, invalid: null });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ch, steps, current, phase, result, view, mapReady, settings.assistance]);

  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ch || !mapReady) return;
    frameSea(m, g, [ch.origin, ch.destination], 10);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ch?.id, mapReady]);

  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ch || !mapReady || phase !== 'result') return;
    frameSea(m, g, view === 'optimal' ? ch.optimalPath : fullSeq.map(nodeOf), 6);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, view, mapReady]);

  // ---------- edição ----------
  const addEntity = (e: Entity) => {
    if (!ch) return;
    const pos = insertAt ?? steps.length;
    setSteps([...steps.slice(0, pos), e.id, ...steps.slice(pos)]);
    const node = nodeOf(e.id);
    if (!tried.includes(node)) setTried([...tried, node]);
    setCurrent(pos);
    if (insertAt !== null) setInsertAt(pos + 1);
    const b = seaBox(g, [node], 4);
    if (b) mapRef.current?.ensureVisible(b);
  };
  const remove = (i: number) => {
    setSteps(steps.filter((_, k) => k !== i));
    setCurrent(null);
    if (insertAt !== null && insertAt > i) setInsertAt(insertAt - 1);
  };
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= steps.length) return;
    const next = steps.slice();
    [next[i], next[j]] = [next[j], next[i]];
    setSteps(next);
    setCurrent(j);
  };

  const legStatus = useMemo(() => {
    if (!adjacencyOn) return undefined;
    return fullSeq.slice(1).map((s, i) => {
      const a = nodeOf(fullSeq[i]);
      const b = nodeOf(s);
      return a === b || g.adjacent(a, b) ? 'ok' : 'bad';
    }) as ('ok' | 'bad')[];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adjacencyOn, fullSeq, g]);

  // ---------- dicas ----------
  const hintTexts = useMemo(() => {
    if (!ch) return [];
    const chokes = seaChokepoints(g, ch);
    const mid = ch.optimalPath[Math.floor(ch.optimalPath.length / 2)];
    return [
      `O menor percurso válido tem ${ch.d1} transições, ou seja, ${ch.d1 - 1} ${ch.d1 - 1 === 1 ? 'etapa intermediária' : 'etapas intermediárias'}.`,
      chokes.length ? `Toda solução ótima passa por ${name(chokes[0])}.` : `Uma solução ótima passa por ${name(mid)}.`,
    ];
  }, [ch, g, name]);

  // ---------- confirmação ----------
  const finish = async (abandoned: boolean) => {
    if (!ch) return;
    const v: SeaValidation = abandoned ? { valid: false, cost: fullSeq.length - 1, issues: [], collapsed: [], map: [] } : validateSeaRoute(g, ch, fullSeq);
    const discarded = discardedGuesses(tried, steps.map(nodeOf));
    const score = abandoned ? 0 : scoreCrossing(v.valid, ch.d1, v.cost, hints, discarded.length);
    const outcome = abandoned ? 'abandoned' : v.valid ? (v.cost === ch.d1 ? 'correct' : 'partial') : 'wrong';
    setResult({ v, score, abandoned, discarded: discarded.length });
    setPhase('result');
    setView(abandoned || !v.valid ? 'optimal' : 'player');
    if (!expedition) await kvDel('game:sea');
    await recordCrossing({
      mode: 'sea',
      itemId: ch.signature,
      itemVersion: ch.graphVersion,
      outcome,
      score,
      hints,
      assistVisual: assistMax,
      feedbackAssist,
      level: ch.level,
      region: ch.region,
      review: !!replay,
      durationMs: Date.now() - startedAt,
      details: { challenge: ch, route: fullSeq, cost: v.cost, issues: v.issues, tried, discarded, expedition: !!expedition },
      optimalish: v.valid && v.cost <= ch.d1 + 1,
    });
  };

  const describeConstraint = (c: SeaConstraint) => {
    const list = (ns: string[]) => (ns.length <= 1 ? ns.map(name).join('') : `${ns.slice(0, -1).map(name).join(', ')} e ${name(ns[ns.length - 1])}`);
    if (c.type === 'forbid') return `Sem passar por ${list(c.nodes)}.`;
    return c.nodes.length === 1 ? `Passando obrigatoriamente por ${list(c.nodes)}.` : `Passando obrigatoriamente por ${list(c.nodes)}${c.ordered ? ', nesta ordem' : ', em qualquer ordem'}.`;
  };
  const describeIssue = (i: SeaIssue) => {
    switch (i.kind) {
      case 'unknown': return `${name(i.id)} não faz parte do mapa marítimo do jogo.`;
      case 'not_adjacent': return `${name(i.a)} e ${name(i.b)} não se ligam diretamente: falta pelo menos um mar, estreito ou canal entre eles.`;
      case 'forbidden': return `O percurso usa ${name(i.id)}, que estava proibido.`;
      case 'missing_required': return `Faltou passar por ${name(i.id)}.`;
      case 'wrong_order': return `As passagens obrigatórias deviam vir nesta ordem: ${i.expected.map(name).join(' → ')}.`;
    }
  };

  // ---------- renderização ----------
  if (phase === 'error' && error) {
    return (
      <div className="app">
        <TopBar title="Travessia marítima" />
        <div className="page stack">
          <div className="banner warn">
            <strong>Não há desafio marítimo válido com esse filtro.</strong>
            <p className="small">A região “{data.regions.label(error.region)}” não oferece travessias que satisfaçam as regras do nível atual. As regras não foram relaxadas.</p>
          </div>
          <div className="row">
            <button type="button" className="btn btn-primary" onClick={() => { update({ region: WORLD }); void start(WORLD); }}>Ampliar para o mundo</button>
            <button type="button" className="btn" onClick={() => go({ name: 'home' })}>Voltar</button>
          </div>
        </div>
      </div>
    );
  }
  if (!ch) {
    return (
      <div className="app">
        <TopBar title="Travessia marítima" />
        <p className="page muted" role="status">Gerando e validando um desafio…</p>
      </div>
    );
  }

  const discardedNow = discardedGuesses(tried, steps.map(nodeOf)).length;
  const unconstrained = phase === 'result' ? shortestSea(g, { origin: ch.origin, destination: ch.destination, constraints: [] }) : null;
  const nOptimal = phase === 'result' ? optimalSeaPaths(g, ch, 50).paths.length : 0;
  const stepLabel = (id: string) => {
    const p = nodeOf(id);
    return p !== id ? `${name(id)} (no ${name(p)})` : name(id);
  };

  return (
    <div className="app app-game">
      <TopBar
        title={<>{expedition ? 'Expedição · travessia marítima' : 'Travessia marítima'} · nível {ch.level}{replay ? ' · revisão' : ''}</>}
        right={<span className="chip">{data.regions.label(ch.region)}</span>}
      />
      <div className="game">
        <div className="side">
          <section className="brief" aria-label="Enunciado">
            <h1 className="route-title">
              <span className="place">{name(ch.origin)}</span>
              <span className="arrow" aria-label="até">⟶</span>
              <span className="place">{name(ch.destination)}</span>
            </h1>
            <ul className="rules">
              {ch.constraints.map((c, i) => <li key={i}>{describeConstraint(c)}</li>)}
              <li className="muted">Menor número de transições entre corpos d’água. Estreitos e canais atravessados contam como etapa.</li>
            </ul>
            <details className="brief-more">
              <summary>Como o mapa marítimo funciona</summary>
              <ul className="rules small">
                <li>Oceanos contam por bacia: Atlântico Norte e Sul, Pacífico Norte e Sul (divisa no equador), Índico e Ártico.</li>
                <li>Um mar dentro de outro (ex.: Mar Jônico no Mediterrâneo) é aceito como detalhe e não muda a contagem.</li>
                <li>Mares e golfos só se ligam onde se tocam de fato: um golfo não “sai” direto no oceano se houver outro mar no meio.</li>
                <li>É geografia, não navegação: não conta gelo, calado, bloqueios nem a distância em milhas.</li>
              </ul>
            </details>
          </section>
          <section className="panel" aria-label="Resposta">
            {phase === 'play' && (
              <>
                <Itinerary
                  origin={{ key: 'o', label: name(ch.origin) }}
                  destination={{ key: 'd', label: name(ch.destination) }}
                  steps={steps.map((s, i) => ({ key: `${s}-${i}`, label: stepLabel(s) }))}
                  currentIndex={current}
                  insertAt={insertAt}
                  onInsertAt={setInsertAt}
                  onRemove={remove}
                  onMove={move}
                  legStatus={legStatus}
                />
                <div className="counters" aria-live="polite">
                  <span>Transições: <b className="num">{steps.length + 1}</b></span>
                  <span title={`Cada corpo d'água colocado e depois tirado custa ${WRONG_GUESS_PENALTY} pontos`}>
                    Palpites: <b className="num">{tried.length}</b>
                    {discardedNow > 0 && <> · descartados: <b className="num" style={{ color: 'var(--warn)' }}>{discardedNow}</b></>}
                  </span>
                  {hints > 0 && <span>Dicas: <b className="num">{hints}</b></span>}
                </div>
                <Combobox
                  index={data.seaIndex}
                  types={null}
                  onSelect={addEntity}
                  label={insertAt !== null ? `Inserir mar, estreito ou canal na posição ${insertAt + 1}` : 'Adicionar mar, estreito ou canal ao percurso'}
                  placeholder={insertAt !== null ? `Inserir na posição ${insertAt + 1}…` : 'Adicionar mar, estreito ou canal…'}
                />
                {hints > 0 && (
                  <div className="banner small" role="note">
                    {hintTexts.slice(0, hints).map((h, i) => <div key={i}>Dica {i + 1}: {h}</div>)}
                  </div>
                )}
                <div className="row">
                  <button type="button" className="btn btn-small" disabled={hints >= 2} onClick={() => setHints(hints + 1)}>
                    Dica {hints < 2 ? `(${hints + 1}/2, −15)` : '(esgotadas)'}
                  </button>
                  <label className="row small muted" style={{ gap: '0.3rem' }}>
                    <input type="checkbox" checked={adjacencyOn} onChange={(e) => { setAdjacencyOn(e.target.checked); if (e.target.checked) setFeedbackAssist(true); }} />
                    Mostrar ligações inexistentes (ajuda)
                  </label>
                  <span className="spacer" />
                  <button type="button" className="btn btn-small btn-ghost" onClick={() => void finish(true)}>Desistir</button>
                  <button type="button" className="btn btn-primary" onClick={() => void finish(false)}>Confirmar percurso</button>
                </div>
              </>
            )}
            {phase === 'result' && result && (
              <div className="stack" aria-live="polite">
                <div className={`verdict ${result.abandoned ? 'mid' : !result.v.valid ? 'bad' : result.v.cost === ch.d1 ? 'good' : 'mid'}`}>
                  <div className="eyebrow">
                    {result.abandoned ? 'Partida abandonada' : !result.v.valid ? 'Percurso inválido' : result.v.cost === ch.d1 ? 'Percurso ótimo' : 'Percurso válido, não mínimo'}
                  </div>
                  <div className="row" style={{ alignItems: 'baseline' }}>
                    <span className="score num">{fmtScore(result.score)}</span>
                    <span className="muted small">
                      pontos{hints ? ` · ${hints} dica(s) −${hints * 15}` : ''}
                      {result.discarded && result.v.valid && !result.abandoned ? ` · ${result.discarded} palpite${result.discarded > 1 ? 's' : ''} descartado${result.discarded > 1 ? 's' : ''} −${result.discarded * WRONG_GUESS_PENALTY}` : ''}
                      {feedbackAssist ? ' · ajuda de ligações usada' : ''}
                    </span>
                  </div>
                  {!result.abandoned && (
                    <div className="small">
                      Seu percurso: <b className="num">{result.v.cost}</b> transições · mínimo com as restrições: <b className="num">{ch.d1}</b> · sem restrições: <span className="num">{ch.d0}</span>
                    </div>
                  )}
                  {result.v.issues.length > 0 && (
                    <ul className="issues small">
                      {result.v.issues.map((i, k) => <li key={k}>{describeIssue(i)}</li>)}
                    </ul>
                  )}
                </div>
                <div className="segmented" role="group" aria-label="Mostrar no mapa">
                  <button type="button" aria-pressed={view === 'player'} onClick={() => setView('player')}>Meu percurso</button>
                  <button type="button" aria-pressed={view === 'optimal'} onClick={() => setView('optimal')}>Solução ótima</button>
                </div>
                <div className="small">
                  <div className="eyebrow">Uma solução ótima ({ch.d1} transições)</div>
                  <p style={{ margin: '0.2rem 0' }}>{ch.optimalPath.map(name).join(' → ')}</p>
                  {unconstrained && (
                    <>
                      <div className="eyebrow" style={{ marginTop: '0.5rem' }}>Sem as restrições ({unconstrained.cost} transições)</div>
                      <p style={{ margin: '0.2rem 0' }} className="muted">{unconstrained.path.map(name).join(' → ')}</p>
                    </>
                  )}
                  <p className="muted">
                    {nOptimal > 1 ? `Há ${nOptimal >= 50 ? 'várias' : nOptimal} soluções ótimas; ` : ''}qualquer percurso com {ch.d1} transições que respeite as regras teria a mesma pontuação.
                  </p>
                </div>
                <div className="row">
                  {expedition ? (
                    <button type="button" className="btn btn-primary" onClick={() => expedition.onDone({ score: result.score, outcome: result.abandoned ? 'abandoned' : result.v.valid ? (result.v.cost === ch.d1 ? 'correct' : 'partial') : 'wrong', route: fullSeq })}>
                      Seguir para as perguntas
                    </button>
                  ) : (
                    <>
                      <button type="button" className="btn btn-primary" onClick={() => void start()}>Novo desafio</button>
                      <button type="button" className="btn btn-ghost" onClick={() => go({ name: 'home' })}>Menu</button>
                    </>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
        <MapPanel
          base={data.base}
          projection={settings.projection}
          assistance={settings.assistance}
          onProjection={(p) => update({ projection: p })}
          onAssistance={(a) => update({ assistance: a })}
          onReady={(m) => { mapRef.current = m; setMapReady(true); }}
          theme={theme}
          note={phase === 'play' ? 'Azul: origem e destino · magenta: sua seleção, não confirmação de acerto' : view === 'optimal' ? 'Azul tracejado: uma solução ótima' : 'Magenta: seu percurso · laranja: etapa com problema'}
        />
      </div>
    </div>
  );
}
