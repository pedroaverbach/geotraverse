// Rota linear costeira: validação por etapa e faixa geográfica progressiva (PRD §3.8, §8.4).
import { useEffect, useMemo, useRef, useState } from 'react';
import { initLinear, linearStats, revealRest, tryStep, undoStep, type LinearState } from '../engine/linear';
import { scoreLinear } from '../engine/scoring';
import type { Entity, LinearRoute } from '../engine/types';
import type { GameMap, StripSeg } from '../map/GameMap';
import { exposures, kvDel, kvGet, kvSet, type Assistance } from '../store/db';
import { recordCrossing } from '../store/progress';
import { Combobox } from './Combobox';
import { TopBar, fmtScore, useMedia } from './common';
import { useApp } from './context';
import { MapPanel } from './MapPanel';

const TYPES = ['country', 'territory', 'territorial_component', 'dependency'];
const ASSIST_ORDER: Record<Assistance, number> = { hard: 0, semi: 1, assisted: 2 };

interface Saved {
  routeId: string;
  state: LinearState;
  showTotal: boolean;
  assistMax: Assistance;
  startedAt: number;
}

export function LinearGame({ routeId, resume }: { routeId?: string; resume?: boolean }) {
  const { data, settings, update, go, theme } = useApp();
  const g = data.graph;
  const routes = data.routes.filter((r) => r.editorialStatus === 'validated-geometry');
  const [route, setRoute] = useState<LinearRoute | null>(null);
  const [st, setSt] = useState<LinearState | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const [lastSolvedKey, setLastSolvedKey] = useState<string | undefined>();
  const [showTotal, setShowTotal] = useState(false);
  const [assistMax, setAssistMax] = useState<Assistance>(settings.assistance);
  const [startedAt, setStartedAt] = useState(Date.now());
  const [recorded, setRecorded] = useState(false);
  const [picking, setPicking] = useState(false);
  const compact = useMedia('(max-width: 599px), (max-height: 560px)');
  const mapRef = useRef<GameMap | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const begin = (r: LinearRoute) => {
    setRoute(r);
    setSt(initLinear(r));
    setWrong(null);
    setLastSolvedKey(undefined);
    setShowTotal(false);
    setAssistMax(settings.assistance);
    setStartedAt(Date.now());
    setRecorded(false);
    setPicking(false);
  };

  useEffect(() => {
    (async () => {
      if (resume) {
        const s = await kvGet<Saved>('game:linear');
        const r = s && routes.find((x) => x.id === s.routeId);
        if (s && r) {
          setRoute(r);
          setSt(s.state);
          setShowTotal(s.showTotal);
          setAssistMax(s.assistMax);
          setStartedAt(s.startedAt);
          return;
        }
      }
      const chosen = routeId ? routes.find((r) => r.id === routeId) : undefined;
      if (chosen) return begin(chosen);
      const ex = await exposures();
      const sorted = [...routes].sort((a, b) => (ex.get(a.id)?.count ?? 0) - (ex.get(b.id)?.count ?? 0) || (ex.get(a.id)?.lastAt ?? '').localeCompare(ex.get(b.id)?.lastAt ?? ''));
      if (sorted[0]) begin(sorted[0]);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (route && st && !st.finished) void kvSet('game:linear', { routeId: route.id, state: st, showTotal, assistMax, startedAt } satisfies Saved);
  }, [route, st, showTotal, assistMax, startedAt]);

  useEffect(() => {
    if (st && !st.finished && ASSIST_ORDER[settings.assistance] > ASSIST_ORDER[assistMax]) setAssistMax(settings.assistance);
  }, [settings.assistance, st, assistMax]);

  // faixa e destaques derivados do estado
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !route || !st || !mapReady) return;
    const segs: StripSeg[] = [];
    route.steps.forEach((s, i) => {
      const by = st.resolvedBy[i];
      if (by) segs.push({ key: `${route.id}:${i}`, coords: s.coords, state: by === 'revealed' ? 'revealed' : by === 'given' ? 'given' : 'player' });
    });
    m.setStrip(segs, lastSolvedKey);
    const solvedJurs = route.steps.filter((_, i) => st.resolvedBy[i] === 'player' || st.resolvedBy[i] === 'given').map((s) => s.jurisdiction);
    const lastIdx = st.next - 1;
    const cur = lastIdx >= 0 && st.resolvedBy[lastIdx] === 'player' ? route.steps[lastIdx] : null;
    m.setHighlights({
      selected: { jurs: solvedJurs },
      current: cur ? { clusters: cur.clusters } : null,
      origin: null,
      dest: null,
      forbidden: null,
      optimal: st.finished ? { jurs: route.steps.filter((_, i) => st.resolvedBy[i] === 'revealed').map((s) => s.jurisdiction) } : null,
      invalid: null,
    });
  }, [route, st, mapReady, lastSolvedKey]);

  useEffect(() => {
    const m = mapRef.current;
    if (!m || !route || !mapReady) return;
    const a = route.steps[0].coords[0];
    const last = route.steps[route.steps.length - 1].coords;
    const b = last[last.length - 1];
    m.fit([[Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]], 70);
  }, [route, mapReady]);

  const stats = useMemo(() => (route && st ? linearStats(route, st) : null), [route, st]);
  const score = route && st && stats ? scoreLinear(stats.solved, stats.required, stats.wrong, st.hints) : 0;

  // registrar ao terminar
  useEffect(() => {
    if (!route || !st || !st.finished || recorded || !stats) return;
    setRecorded(true);
    void kvDel('game:linear');
    const firstTryRate = stats.required ? stats.firstTryCount / stats.required : 0;
    void recordCrossing({
      mode: 'linear',
      itemId: route.id,
      itemVersion: data.manifest.graphVersion,
      outcome: st.gaveUp ? 'abandoned' : stats.wrong === 0 && st.hints === 0 ? 'correct' : 'partial',
      score,
      hints: st.hints,
      assistVisual: assistMax,
      feedbackAssist: showTotal,
      level: route.difficulty,
      region: route.regions[0] ? `region:${route.regions[0] === 'middle-east' ? 'oriente-medio' : route.regions[0]}` : 'region:mundo',
      review: false,
      durationMs: Date.now() - startedAt,
      details: { attempts: st.attempts, resolvedBy: st.resolvedBy, firstTryRate },
      optimalish: firstTryRate >= 0.8,
    });
  }, [route, st, recorded, stats, score, assistMax, showTotal, startedAt, data.manifest.graphVersion]);

  if (!route || !st || !stats) {
    return (
      <div className="app">
        <TopBar title="Rota costeira" />
        <p className="page muted">{routes.length ? 'Carregando rota…' : 'Nenhuma rota linear validada disponível.'}</p>
      </div>
    );
  }

  const nextStep = route.steps[st.next];
  const onPick = (e: Entity) => {
    if (st.finished) return;
    const jur = e.jurisdiction ?? e.id.split(':')[1];
    const r = tryStep(route, st, jur);
    setSt(r.state);
    if (r.correct) {
      setWrong(null);
      setLastSolvedKey(`${route.id}:${st.next}`);
    } else {
      setWrong(`${e.name} não é a próxima jurisdição deste litoral.`);
    }
  };
  const hint = (k: number) => {
    if (!nextStep) return '';
    const j = g.jurisdictions.get(nextStep.jurisdiction);
    if (k === 0) return `A próxima costa pertence à sub-região ${data.regions.subregionLabel(j?.subregion ?? '')} (M49/ONU).`;
    const nm = g.jurName(nextStep.jurisdiction);
    return `O nome começa com “${nm[0]}” e tem ${nm.replace(/[^\p{L}]/gu, '').length} letras.`;
  };
  const solvedList = route.steps.map((s, i) => ({ s, by: st.resolvedBy[i] })).filter((x) => x.by);

  return (
    <div className="app app-game">
      <TopBar title={<>Rota costeira · nível {route.difficulty}</>} right={<button type="button" className="btn btn-small btn-ghost" aria-expanded={picking} onClick={() => setPicking(!picking)}>Outras rotas</button>} />
      <div className="game">
        <div className="side">
          <section className="brief">
            {picking && (
              <div className="card stack" style={{ padding: '0.8rem', marginBottom: '0.6rem' }}>
                {routes.map((r) => (
                  <button key={r.id} type="button" className="btn" style={{ justifyContent: 'flex-start', whiteSpace: 'normal', textAlign: 'left' }} onClick={() => begin(r)}>
                    {r.title} <span className="muted small">· nível {r.difficulty}</span>
                  </button>
                ))}
                <p className="small muted" style={{ margin: 0 }}>Rotas costeiras extraídas do litoral real (Natural Earth 1:10m). Novas rotas entram depois de validação de ordem, continuidade e ambiguidades.</p>
              </div>
            )}
            <h1 className="route-title"><span className="place">{route.title}</span></h1>
            <p className="small" style={{ margin: '0.3rem 0' }}>{route.prompt}</p>
            {/* em telas pequenas as regras ficam recolhidas para sobrar espaço ao mapa */}
            <details className="brief-more" open={!compact}>
              <summary className="small muted">Regras da rota ({route.rules.length})</summary>
              <ul className="rules">{route.rules.map((r, i) => <li key={i}>{r}</li>)}</ul>
            </details>
          </section>
          <section className="panel">
            <div className="itinerary" aria-label="Etapas resolvidas" style={st.finished ? { flexWrap: 'wrap', rowGap: '0.6rem' } : undefined}>
              {solvedList.map(({ s, by }, i) => (
                <div className="leg" key={s.index}>
                  {i > 0 && <span className={`leg-line${by === 'revealed' ? ' unknown' : ''}`} />}
                  <div className={`node${s.index === 0 ? ' origin' : ''}${by === 'revealed' ? '' : ''}`}>
                    <span className="dot" style={by === 'revealed' ? { borderStyle: 'dashed', borderColor: 'var(--chart-blue)' } : undefined} aria-hidden="true" />
                    <span className="nm place">{g.jurName(s.jurisdiction)}</span>
                    <span className="nm muted">{by === 'given' ? 'partida' : by === 'revealed' ? 'revelado' : ''}</span>
                  </div>
                </div>
              ))}
              {!st.finished && (
                <div className="leg">
                  <span className="leg-line unknown" />
                  <div className="node"><span className="dot" style={{ borderStyle: 'dashed' }} aria-hidden="true" /><span className="nm muted">?</span></div>
                </div>
              )}
            </div>
            <div className="counters" aria-live="polite">
              <span>Etapas resolvidas: <b className="num">{stats.solved}</b>{showTotal ? <> de <b className="num">{stats.required}</b></> : null}</span>
              <span>Tentativas erradas: <b className="num">{stats.wrong}</b></span>
            </div>
            {!st.finished ? (
              <>
                <Combobox index={data.index} types={TYPES} onSelect={onPick} label="Próxima jurisdição do litoral" placeholder="Próxima jurisdição…" invalid={!!wrong} />
                {wrong && <p className="small" role="alert" style={{ color: 'var(--warn)', margin: 0 }}>{wrong} Tente de novo.</p>}
                {st.hints > 0 && <div className="banner small">{[0, 1].slice(0, st.hints).map((k) => <div key={k}>Dica {k + 1}: {hint(k)}</div>)}</div>}
                <div className="row">
                  <button type="button" className="btn btn-small" disabled={st.hints >= 2} onClick={() => setSt({ ...st, hints: st.hints + 1 })}>
                    Dica {st.hints < 2 ? `(${st.hints + 1}/2, −15)` : '(esgotadas)'}
                  </button>
                  <button type="button" className="btn btn-small" disabled={stats.solved === 0} onClick={() => { setSt(undoStep(route, st)); setLastSolvedKey(undefined); setWrong(null); }}>Desfazer etapa</button>
                  <label className="row small muted" style={{ gap: '0.3rem' }}>
                    <input type="checkbox" checked={showTotal} onChange={(e) => setShowTotal(e.target.checked || showTotal)} disabled={showTotal} />
                    Mostrar total (ajuda)
                  </label>
                  <span className="spacer" />
                  <button type="button" className="btn btn-small btn-ghost" onClick={() => setSt(revealRest(route, st))}>Desistir e revelar</button>
                </div>
              </>
            ) : (
              <div className="stack">
                <div className={`verdict ${st.gaveUp ? 'mid' : stats.wrong === 0 ? 'good' : 'mid'}`}>
                  <div className="eyebrow">{st.gaveUp ? 'Rota revelada' : 'Rota concluída'}</div>
                  <div className="row" style={{ alignItems: 'baseline' }}>
                    <span className="score num">{fmtScore(score)}</span>
                    <span className="muted small">pontos · {stats.solved}/{stats.required} etapas suas · {stats.firstTryCount} na primeira tentativa</span>
                  </div>
                  <p className="small" style={{ margin: 0 }}>
                    Sequência completa: {route.steps.map((s) => g.jurName(s.jurisdiction)).join(' → ')}.
                  </p>
                  <p className="small muted" style={{ margin: 0 }}>
                    Extensão aproximada do litoral percorrido no dataset: {route.totalKm.toLocaleString('pt-BR')} km (linha de costa 1:10m, com fozes estreitas fechadas). Fonte: {route.source}.
                  </p>
                </div>
                <div className="row">
                  <button type="button" className="btn btn-primary" onClick={() => setPicking(true)}>Outra rota</button>
                  <button type="button" className="btn" onClick={() => begin(route)}>Jogar de novo</button>
                  <button type="button" className="btn btn-ghost" onClick={() => go({ name: 'home' })}>Menu</button>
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
          note={st.finished ? 'Magenta: resolvido por você · azul tracejado: revelado' : 'A faixa avança só pelo trecho real de cada etapa correta'}
        />
      </div>
    </div>
  );
}
