// Travessia terrestre livre: o jogador monta o percurso; validação só ao confirmar (PRD §3.1).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { describeConstraint, generateLandChallenge } from '../engine/landGenerator';
import { chokepoints, shortestPath } from '../engine/landSearch';
import { describeIssue, validateLandRoute } from '../engine/landValidate';
import { newSeed } from '../engine/rng';
import { WRONG_GUESS_PENALTY, discardedGuesses, scoreCrossing } from '../engine/scoring';
import type { Entity, LandChallenge, LandValidation, Selection } from '../engine/types';
import type { GameMap, Highlight } from '../map/GameMap';
import { allAttempts, kvDel, kvGet, kvSet, type Assistance } from '../store/db';
import { levelFor, recordCrossing } from '../store/progress';
import { Combobox } from './Combobox';
import { TopBar, fmtScore } from './common';
import { useApp } from './context';
import { Itinerary } from './Itinerary';
import { MapPanel } from './MapPanel';
import { WORLD } from '../engine/regions';
import type { CrossingDone } from './SeaGame';

const LAND_TYPES = ['country', 'territory', 'territorial_component', 'dependency'];
const ASSIST_ORDER: Record<Assistance, number> = { hard: 0, semi: 1, assisted: 2 };

interface Saved {
  challenge: LandChallenge;
  steps: Selection[];
  hints: number;
  assistMax: Assistance;
  feedbackAssist: boolean;
  startedAt: number;
  /** Jurisdições já colocadas no percurso alguma vez (palpites), inclusive as tiradas depois. */
  tried?: string[];
}

type Phase = 'loading' | 'play' | 'result' | 'error';

export function LandGame({ resume, replay, expedition }: { resume?: boolean; replay?: LandChallenge; expedition?: { challenge: LandChallenge; onDone: (r: CrossingDone) => void } }) {
  const { data, settings, update, go, theme } = useApp();
  const g = data.graph;
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<{ reason: string; region: string } | null>(null);
  const [ch, setCh] = useState<LandChallenge | null>(null);
  const [steps, setSteps] = useState<Selection[]>([]);
  const [tried, setTried] = useState<string[]>([]);
  const [insertAt, setInsertAt] = useState<number | null>(null);
  const [current, setCurrent] = useState<number | null>(null);
  const [hints, setHints] = useState(0);
  const [assistMax, setAssistMax] = useState<Assistance>(settings.assistance);
  const [feedbackAssist, setFeedbackAssist] = useState(false);
  const [adjacencyOn, setAdjacencyOn] = useState(false);
  const [startedAt, setStartedAt] = useState(Date.now());
  const [result, setResult] = useState<{ v: LandValidation; score: number; abandoned: boolean; discarded: number } | null>(null);
  const [view, setView] = useState<'player' | 'optimal'>('player');
  const mapRef = useRef<GameMap | null>(null);
  const [mapReady, setMapReady] = useState(false);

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
      const level = await levelFor('land', region, settings);
      const recent = (await allAttempts()).filter((a) => a.mode === 'land').slice(-60);
      const r = generateLandChallenge(g, data.regions, data.sets, {
        level,
        region,
        seed: newSeed(),
        recentSignatures: recent.map((a) => a.itemId),
        recentPairs: recent.map((a) => a.itemId.split('|')[0]).slice(-20),
      });
      if (!r.ok) {
        setError({ reason: r.reason, region });
        setPhase('error');
        return;
      }
      setCh(r.challenge);
      setStartedAt(Date.now());
      setPhase('play');
    },
    [g, data.regions, data.sets, settings],
  );

  useEffect(() => {
    (async () => {
      if (expedition) {
        setCh(expedition.challenge);
        setStartedAt(Date.now());
        setPhase('play');
        return;
      }
      if (replay) {
        setCh({ ...replay, createdAt: new Date().toISOString() });
        setPhase('play');
        return;
      }
      if (resume) {
        const s = await kvGet<Saved>('game:land');
        if (s && s.challenge.graphVersion === g.version) {
          setCh(s.challenge);
          setSteps(s.steps);
          setTried(s.tried ?? s.steps.map((x) => x.jur));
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

  // salvar partida em andamento (retomada)
  useEffect(() => {
    if (phase === 'play' && ch && !expedition) void kvSet('game:land', { challenge: ch, steps, hints, assistMax, feedbackAssist, startedAt, tried } satisfies Saved);
  }, [phase, ch, steps, hints, assistMax, feedbackAssist, startedAt, tried, expedition]);

  // registrar a assistência visual máxima empregada
  useEffect(() => {
    if (phase === 'play' && ASSIST_ORDER[settings.assistance] > ASSIST_ORDER[assistMax]) setAssistMax(settings.assistance);
  }, [settings.assistance, phase, assistMax]);

  // ---------- nomes ----------
  const endpointLabel = (e: { jur: string; cluster?: string }) => (e.cluster ? g.clusterName(e.cluster) : g.jurName(e.jur));
  const selLabel = (s: Selection) => {
    const ent = data.entityById.get(s.entityId);
    return ent?.name ?? (s.cluster ? g.clusterName(s.cluster) : g.jurName(s.jur));
  };

  const fullSeq: Selection[] = useMemo(
    () => (ch ? [{ jur: ch.origin.jur, cluster: ch.origin.cluster, entityId: `country:${ch.origin.jur}` }, ...steps, { jur: ch.destination.jur, cluster: ch.destination.cluster, entityId: `country:${ch.destination.jur}` }] : []),
    [ch, steps],
  );

  // ---------- mapa ----------
  const hl = (s: { jur: string; cluster?: string }): Highlight => (s.cluster ? { clusters: [s.cluster] } : { jurs: [s.jur] });
  const merge = (list: Highlight[]): Highlight => ({ jurs: list.flatMap((h) => h.jurs ?? []), clusters: list.flatMap((h) => h.clusters ?? []) });
  const bboxOf = (s: { jur: string; cluster?: string }) => {
    const cid = s.cluster ?? g.jurisdictions.get(s.jur)?.clusters[0];
    return cid ? g.clusters.get(cid)?.bbox : undefined;
  };

  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ch || !mapReady) return;
    const forbidden = settings.assistance === 'assisted' ? { jurs: ch.constraints.flatMap((c) => (c.type === 'forbid' ? c.jurisdictions : [])) } : null;
    if (phase === 'result' && result) {
      const invalidIdx = new Set<number>();
      for (const i of result.v.issues) if ('index' in i) invalidIdx.add(i.index);
      const optimalInner = ch.optimalPath.slice(1, -1);
      m.setHighlights({
        origin: hl(ch.origin),
        dest: hl(ch.destination),
        forbidden,
        selected: view === 'player' ? merge(steps.map(hl)) : null,
        current: null,
        optimal: view === 'optimal' ? { clusters: optimalInner } : null,
        invalid: view === 'player' ? merge([...invalidIdx].filter((i) => i > 0 && i < fullSeq.length - 1).map((i) => hl(fullSeq[i]))) : null,
      });
      return;
    }
    const cur = current !== null && steps[current] ? steps[current] : null;
    m.setHighlights({
      origin: hl(ch.origin),
      dest: hl(ch.destination),
      forbidden,
      selected: merge(steps.filter((s) => s !== cur).map(hl)),
      current: cur ? hl(cur) : null,
      optimal: null,
      invalid: null,
    });
  }, [ch, steps, current, phase, result, view, mapReady, settings.assistance, fullSeq]);

  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ch || !mapReady) return;
    const bbs = [bboxOf(ch.origin), bboxOf(ch.destination)].filter(Boolean) as [number, number, number, number][];
    m.fit(bbs, 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ch?.id, mapReady]);

  // Na correção, enquadrar o percurso exibido (do jogador ou a solução ótima).
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ch || !mapReady || phase !== 'result') return;
    const ids = view === 'optimal' ? ch.optimalPath : fullSeq.map((s) => s.cluster ?? g.jurisdictions.get(s.jur)?.clusters[0]).filter(Boolean) as string[];
    const bbs = ids.map((c) => g.clusters.get(c)?.bbox).filter(Boolean) as [number, number, number, number][];
    m.fit(bbs, 40);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, view, mapReady]);

  // ---------- edição ----------
  const addEntity = (e: Entity) => {
    if (!ch) return;
    const sel: Selection =
      e.type === 'territorial_component' ? { jur: e.jurisdiction!, cluster: e.cluster, entityId: e.id } : { jur: e.jurisdiction ?? e.id.split(':')[1], entityId: e.id };
    const pos = insertAt ?? steps.length;
    const next = [...steps.slice(0, pos), sel, ...steps.slice(pos)];
    setSteps(next);
    if (!tried.includes(sel.jur)) setTried([...tried, sel.jur]);
    setCurrent(pos);
    if (insertAt !== null) setInsertAt(pos + 1);
    const bb = bboxOf(sel);
    if (bb) mapRef.current?.ensureVisible(bb);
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
    return fullSeq.slice(1).map((s, i) => (g.jurAdjacent(fullSeq[i].jur, s.jur) ? 'ok' : 'bad')) as ('ok' | 'bad')[];
  }, [adjacencyOn, fullSeq, g]);

  // ---------- dicas ----------
  const hintTexts = useMemo(() => {
    if (!ch) return [];
    const opt = { cost: ch.d1, path: ch.optimalPath.map((c) => g.index.get(c)!) };
    const chokes = chokepoints(g, ch, opt);
    const mid = ch.optimalPath[Math.floor(ch.optimalPath.length / 2)];
    const via = chokes.length ? g.jurName(chokes[0]) : g.clusterName(mid);
    return [
      `O menor percurso válido tem ${ch.d1} fronteiras, ou seja, ${ch.d1 - 1} ${ch.d1 - 1 === 1 ? 'jurisdição intermediária' : 'jurisdições intermediárias'}.`,
      chokes.length ? `Toda solução ótima passa por ${via}.` : `Uma solução ótima passa por ${via}.`,
    ];
  }, [ch, g]);

  // ---------- confirmação ----------
  const finish = async (abandoned: boolean) => {
    if (!ch) return;
    const v = abandoned ? { valid: false, cost: fullSeq.length - 1, issues: [] } : validateLandRoute(g, ch, fullSeq);
    const discarded = discardedGuesses(tried, steps.map((s) => s.jur));
    const score = abandoned ? 0 : scoreCrossing(v.valid, ch.d1, v.cost, hints, discarded.length);
    setResult({ v, score, abandoned, discarded: discarded.length });
    setPhase('result');
    setView(abandoned || !v.valid ? 'optimal' : 'player');
    if (!expedition) await kvDel('game:land');
    await recordCrossing({
      mode: 'land',
      itemId: ch.signature,
      itemVersion: ch.graphVersion,
      outcome: abandoned ? 'abandoned' : v.valid ? (v.cost === ch.d1 ? 'correct' : 'partial') : 'wrong',
      score,
      hints,
      assistVisual: assistMax,
      feedbackAssist,
      level: ch.level,
      region: ch.region,
      review: !!replay,
      durationMs: Date.now() - startedAt,
      details: { challenge: ch, route: fullSeq.map((s) => s.cluster ?? s.jur), cost: v.cost, issues: v.issues, tried, discarded, expedition: !!expedition },
      optimalish: v.valid && v.cost <= ch.d1 + 1,
    });
  };

  // ---------- renderização ----------
  if (phase === 'error' && error) {
    return (
      <div className="app">
        <TopBar title="Travessia terrestre" />
        <div className="page stack">
          <div className="banner warn">
            <strong>Não há desafio válido com esse filtro.</strong>
            <p className="small">
              A região “{data.regions.label(error.region)}” não oferece travessias que satisfaçam as regras do nível atual (restrições efetivas, aumento do custo mínimo).
              As regras não foram relaxadas.
            </p>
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
        <TopBar title="Travessia terrestre" />
        <p className="page muted" role="status">Gerando e validando um desafio…</p>
      </div>
    );
  }

  const cost = steps.length + 1;
  const discardedNow = discardedGuesses(tried, steps.map((s) => s.jur)).length;
  const constraints = ch.constraints.map((c) => describeConstraint(g, c));
  const unconstrained = phase === 'result' ? shortestPath(g, { origin: ch.origin, destination: ch.destination, constraints: [] }) : null;
  const pathNames = (clusters: string[]) =>
    clusters.map((c) => {
      const cl = g.clusters.get(c)!;
      return cl.named && !cl.main ? `${cl.name} (${g.jurName(cl.jur)})` : g.jurName(cl.jur);
    });

  return (
    <div className="app app-game">
      <TopBar
        title={<>{expedition ? 'Expedição · travessia terrestre' : 'Travessia terrestre'} · nível {ch.level}{replay ? ' · revisão' : ''}</>}
        right={<span className="chip">{data.regions.label(ch.region)}</span>}
      />
      <div className="game">
        <div className="side">
          <section className="brief" aria-label="Enunciado">
            <h1 className="route-title">
              <span className="place">{endpointLabel(ch.origin)}</span>
              <span className="arrow" aria-label="até">⟶</span>
              <span className="place">{endpointLabel(ch.destination)}</span>
            </h1>
            <ul className="rules">
              {constraints.map((t, i) => <li key={i}>{t}</li>)}
              <li className="muted">Menor número de mudanças de jurisdição, só por fronteiras terrestres.</li>
            </ul>
          </section>
          <section className="panel" aria-label="Resposta">
            {phase === 'play' && (
              <>
                <Itinerary
                  origin={{ key: 'o', label: endpointLabel(ch.origin) }}
                  destination={{ key: 'd', label: endpointLabel(ch.destination) }}
                  steps={steps.map((s, i) => ({ key: `${s.entityId}-${i}`, label: selLabel(s) }))}
                  currentIndex={current}
                  insertAt={insertAt}
                  onInsertAt={setInsertAt}
                  onRemove={remove}
                  onMove={move}
                  legStatus={legStatus}
                />
                <div className="counters" aria-live="polite">
                  <span>Fronteiras: <b className="num">{cost}</b></span>
                  <span>Intermediários: <b className="num">{steps.length}</b></span>
                  <span title={`Cada país colocado e depois tirado custa ${WRONG_GUESS_PENALTY} pontos`}>
                    Palpites: <b className="num">{tried.length}</b>
                    {discardedNow > 0 && <> · descartados: <b className="num" style={{ color: 'var(--warn)' }}>{discardedNow}</b></>}
                  </span>
                  {hints > 0 && <span>Dicas: <b className="num">{hints}</b></span>}
                </div>
                <Combobox
                  index={data.index}
                  types={LAND_TYPES}
                  onSelect={addEntity}
                  label={insertAt !== null ? `Inserir país ou território na posição ${insertAt + 1}` : 'Adicionar país ou território ao percurso'}
                  placeholder={insertAt !== null ? `Inserir na posição ${insertAt + 1}…` : 'Adicionar país ou território…'}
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
                    <input
                      type="checkbox"
                      checked={adjacencyOn}
                      onChange={(e) => { setAdjacencyOn(e.target.checked); if (e.target.checked) setFeedbackAssist(true); }}
                    />
                    Mostrar fronteiras inexistentes (ajuda)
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
                      {feedbackAssist ? ' · ajuda de adjacência usada' : ''}
                    </span>
                  </div>
                  {!result.abandoned && (
                    <div className="small">
                      Seu percurso: <b className="num">{result.v.cost}</b> fronteiras · mínimo com as restrições: <b className="num">{ch.d1}</b> · sem restrições: <span className="num">{ch.d0}</span>
                    </div>
                  )}
                  {result.v.issues.length > 0 && (
                    <ul className="issues small">
                      {result.v.issues.map((i, k) => <li key={k}>{describeIssue(g, i)}</li>)}
                    </ul>
                  )}
                </div>
                <div className="segmented" role="group" aria-label="Mostrar no mapa">
                  <button type="button" aria-pressed={view === 'player'} onClick={() => setView('player')}>Meu percurso</button>
                  <button type="button" aria-pressed={view === 'optimal'} onClick={() => setView('optimal')}>Solução ótima</button>
                </div>
                <div className="small">
                  <div className="eyebrow">Uma solução ótima ({ch.d1} fronteiras)</div>
                  <p style={{ margin: '0.2rem 0' }}>{pathNames(ch.optimalPath).join(' → ')}</p>
                  {unconstrained && (
                    <>
                      <div className="eyebrow" style={{ marginTop: '0.5rem' }}>Sem as restrições ({unconstrained.cost} fronteiras)</div>
                      <p style={{ margin: '0.2rem 0' }} className="muted">{pathNames(unconstrained.path.map((i) => g.clusterIds[i])).join(' → ')}</p>
                    </>
                  )}
                  <p className="muted">Qualquer outro percurso com {ch.d1} fronteiras que respeite as regras teria a mesma pontuação.</p>
                </div>
                <div className="row">
                  {expedition ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => expedition.onDone({ score: result.score, outcome: result.abandoned ? 'abandoned' : !result.v.valid ? 'wrong' : result.v.cost === ch.d1 ? 'correct' : 'partial', route: fullSeq.map((s) => s.jur) })}
                    >
                      Seguir para as perguntas
                    </button>
                  ) : (
                    <>
                      <button type="button" className="btn btn-primary" onClick={() => void start()}>Novo desafio</button>
                      <button type="button" className="btn" onClick={() => go({ name: 'review' })}>Revisão</button>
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
          note={phase === 'play' ? 'Destaque = sua seleção, não confirmação de acerto' : view === 'optimal' ? 'Azul tracejado: uma solução ótima' : 'Magenta: seu percurso · laranja: etapa com problema'}
        />
      </div>
    </div>
  );
}
