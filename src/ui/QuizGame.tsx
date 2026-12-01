// Modos de perguntas (geografia física, geopolítica, história) e revisão (PRD §3.4–3.6, §4, §6).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Feature, Geometry } from 'geojson';
import { gradeQuestion, type Grade } from '../engine/questions';
import { pickQuestion } from '../engine/quizSelect';
import { mulberry32, newSeed } from '../engine/rng';
import type { Entity, Question, QuestionMode } from '../engine/types';
import { loadPhysical } from '../data/loader';
import type { GameMap, Highlight } from '../map/GameMap';
import { exposures, getConcepts } from '../store/db';
import { levelFor, recordQuestion } from '../store/progress';
import { Combobox } from './Combobox';
import { Sources, TopBar, fmtScore } from './common';
import { WRONG_GUESS_PENALTY, discardedGuesses } from '../engine/scoring';
import { addToLayers, boxesOf, emptyLayers, geometryBox, hasAnswerMap, looseUnion, mentionedContext, type BBox } from './answerMap';
import { MODE_LABEL, useApp } from './context';
import { MapPanel } from './MapPanel';

export interface QueueResult {
  q: Question;
  grade: Grade;
  hints: number;
}

/**
 * `queue`: lista fixa de perguntas (expedição). Sem ela, a pergunta seguinte vem da seleção adaptativa.
 */
export function QuizGame({ mode, queue, onQueueDone, heading }: { mode: QuestionMode | 'review'; queue?: Question[]; onQueueDone?: (r: QueueResult[]) => void; heading?: string }) {
  const { data, settings, update, go, theme } = useApp();
  const [q, setQ] = useState<Question | null>(null);
  const [kind, setKind] = useState<string>('new');
  const [poolSize, setPoolSize] = useState(0);
  const [empty, setEmpty] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  /** Tudo o que o jogador já escolheu nesta pergunta, inclusive o que tirou depois (palpites). */
  const [tried, setTried] = useState<string[]>([]);
  const physBoxes = useRef(new Map<string, BBox>());
  const [num, setNum] = useState('');
  const [hints, setHints] = useState(0);
  const [grade, setGrade] = useState<Grade | null>(null);
  const [round, setRound] = useState<number[]>([]);
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [cycleNotice, setCycleNotice] = useState(false);
  const [startedAt, setStartedAt] = useState(Date.now());
  const mapRef = useRef<GameMap | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const rng = useMemo(() => mulberry32(newSeed()), []);
  const [results, setResults] = useState<QueueResult[]>([]);
  const title = heading ?? (mode === 'review' ? 'Revisão de erros' : MODE_LABEL[mode]);
  const roundSize = queue ? queue.length : settings.questionsPerRound;

  const show = (question: Question, k: string) => {
    setEmpty(false);
    setQ(question);
    setKind(k);
    setIds([]);
    setTried([]);
    setNum('');
    setHints(0);
    setGrade(null);
    setStartedAt(Date.now());
  };

  const next = async (exclude = seen) => {
    if (queue) {
      const nq = queue.find((x) => !exclude.has(x.id));
      if (nq) show(nq, 'expedition');
      return;
    }
    const region = settings.region;
    const level = await levelFor(mode === 'review' ? 'physical_geography' : mode, region, settings);
    const p = pickQuestion({
      questions: data.questions,
      mode,
      region,
      level,
      exposures: await exposures(),
      concepts: await getConcepts(),
      now: new Date(),
      excludeIds: exclude,
      rng,
    });
    setPoolSize(p.poolSize);
    if (!p.question) {
      setEmpty(true);
      setQ(null);
      return;
    }
    if (p.kind === 'cycle') setCycleNotice(true);
    show(p.question, p.kind);
  };

  useEffect(() => {
    void next(new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // mapa da pergunta (destaque intencional do enunciado; resposta só após confirmação)
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !q?.map || !mapReady) return;
    const showIds = grade ? [...q.map.highlight_entity_ids] : q.map.highlight_entity_ids;
    const countries: Highlight = { jurs: [], clusters: [], units: [] };
    const phys: string[] = [];
    const points: Feature<Geometry>[] = [];
    for (const id of showIds) {
      const e = data.entityById.get(id);
      if (!e) continue;
      if (e.type === 'country' || e.type === 'territory') countries.jurs!.push(e.jurisdiction ?? id.split(':')[1]);
      else if (e.type === 'territorial_component' && e.cluster) countries.clusters!.push(e.cluster);
      else if (e.type === 'dependency' && e.geometry_ref?.unit) countries.units!.push(e.geometry_ref.unit);
      else if (e.geometry_ref?.layer === 'point' && e.geometry_ref.coordinates) points.push({ type: 'Feature', properties: { id }, geometry: { type: 'Point', coordinates: e.geometry_ref.coordinates } });
      else if (e.geometry_ref?.layer === 'physical') phys.push(id);
    }
    m.setHighlights({ selected: countries, current: null, origin: null, dest: null, forbidden: null, optimal: null, invalid: null });
    if (phys.length) {
      void loadPhysical().then((p) => {
        const feats = Object.values(p).flatMap((fc) => fc.features.filter((f) => phys.includes(String(f.properties?.id))));
        m.setPhysical([...feats, ...points] as Feature<Geometry>[]);
      });
    } else m.setPhysical(points);
    if (q.map.focus_bbox) m.fit([q.map.focus_bbox], 30);
  }, [q, mapReady, grade, data.entityById]);

  // mapa de resposta: o que o jogador escolhe vai sendo pintado; na correção, acertos, faltas e erros
  const answerMap = !!q && !q.map && hasAnswerMap(q, data.entityById);
  const context = useMemo(() => (q ? mentionedContext(q, data.entityById) : []), [q, data.entityById]);
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !q || !answerMap || !mapReady) return;
    const l = emptyLayers();
    const origin = emptyLayers();
    const optimal = emptyLayers();
    const invalid = emptyLayers();
    if (!grade) {
      addToLayers(l, ids, data.entityById, 'sel');
      addToLayers(origin, context, data.entityById, 'ctx');
    } else {
      addToLayers(l, grade.hits, data.entityById, 'sel');
      addToLayers(optimal, grade.missing, data.entityById, 'miss');
      addToLayers(invalid, grade.extras, data.entityById, 'bad');
      // contexto físico (mares, rios citados) continua visível para orientar a leitura
      addToLayers(origin, context.filter((id) => data.entityById.get(id)?.geometry_ref?.layer === 'physical'), data.entityById, 'ctx');
      origin.countries = { jurs: [], clusters: [], units: [] };
    }
    m.setHighlights({ selected: l.countries, origin: origin.countries, optimal: optimal.countries, invalid: invalid.countries, current: null, dest: null, forbidden: null });
    const physState = new Map([...origin.phys, ...optimal.phys, ...invalid.phys, ...l.phys]);
    const points = [...origin.points, ...optimal.points, ...invalid.points, ...l.points];
    if (!physState.size) {
      m.setPhysical(points);
      return;
    }
    let alive = true;
    void loadPhysical().then((p) => {
      if (!alive) return;
      const feats = Object.values(p).flatMap((fc) =>
        fc.features
          .filter((f) => physState.has(String(f.properties?.id)))
          .map((f) => ({ ...f, properties: { ...f.properties, s: physState.get(String(f.properties?.id)) } })),
      );
      m.setPhysical([...feats, ...points] as Feature<Geometry>[]);
    });
    return () => { alive = false; };
  }, [q, answerMap, ids, grade, context, mapReady, data.entityById]);

  // enquadramento: antes da resposta, uma janela folgada em torno do contexto e das respostas (sem recorte exato);
  // depois, as respostas certas e as erradas
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !q || !answerMap || !mapReady) return;
    let alive = true;
    void loadPhysical().then((p) => {
      if (!alive) return;
      if (!physBoxes.current.size) {
        for (const fc of Object.values(p)) for (const f of fc.features) {
          const b = f.geometry && geometryBox(f.geometry);
          if (b) physBoxes.current.set(String(f.properties?.id), b);
        }
      }
      const g = data.graph;
      if (!grade) {
        const u = looseUnion(boxesOf([...context, ...(q.correct_entity_ids ?? [])], g, data.entityById, physBoxes.current));
        if (u) m.fit([u], 10);
      } else {
        const bbs = boxesOf([...grade.hits, ...grade.missing, ...grade.extras], g, data.entityById, physBoxes.current);
        if (bbs.length) m.fit(bbs, 40);
      }
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q?.id, answerMap, mapReady, !!grade]);

  const confirm = async (skipped = false) => {
    if (!q) return;
    const discarded = q.answer_type === 'year' ? 0 : discardedGuesses(tried, ids).length;
    const g = gradeQuestion(q, skipped ? { skipped: true } : q.answer_type === 'year' ? { number: Number(num) } : { ids }, hints, discarded);
    setGrade(g);
    setRound((r) => [...r, g.score]);
    setResults((r) => [...r, { q, grade: g, hints }]);
    setSeen((s) => new Set(s).add(q.id));
    await recordQuestion(q, g, { hints, assistVisual: settings.assistance, review: mode === 'review' || kind === 'review', durationMs: Date.now() - startedAt, answer: q.answer_type === 'year' ? Number(num) : ids });
  };

  const name = (id: string) => data.entityById.get(id)?.name ?? id;
  const addId = (e: Entity) => {
    if (!q) return;
    if (q.answer_type === 'single_entity') setIds([e.id]);
    else if (!ids.includes(e.id)) setIds([...ids, e.id]);
    if (!tried.includes(e.id)) setTried([...tried, e.id]);
    // no mapa de resposta, leva a câmera até o item escolhido se ele estiver fora da vista
    if (answerMap && mapRef.current) {
      const [bb] = boxesOf([e.id], data.graph, data.entityById, physBoxes.current);
      if (bb) mapRef.current.ensureVisible(bb);
    }
  };
  const moveId = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    const n = ids.slice();
    [n[i], n[j]] = [n[j], n[i]];
    setIds(n);
  };

  const roundDone = round.length >= roundSize && !!grade;

  if (empty && !q) {
    return (
      <div className="app">
        <TopBar title={title} />
        <div className="page stack">
          <div className="banner">
            {mode === 'review'
              ? 'Nenhum conceito para revisar agora: não há erros recentes nem revisões vencidas.'
              : `Ainda não há perguntas publicadas e verificadas para ${MODE_LABEL[mode].toLowerCase()}${settings.region !== 'region:mundo' ? ` em ${data.regions.label(settings.region)}` : ''}.`}
          </div>
          {settings.region !== 'region:mundo' && mode !== 'review' && (
            <button type="button" className="btn" onClick={() => { update({ region: 'region:mundo' }); setTimeout(() => void next(new Set()), 0); }}>Ampliar para o mundo</button>
          )}
          <button type="button" className="btn btn-primary" onClick={() => go({ name: 'home' })}>Voltar ao menu</button>
        </div>
      </div>
    );
  }
  if (!q) return <div className="app"><TopBar title={title} /><p className="page muted">Escolhendo pergunta…</p></div>;

  const hasMap = (!!q.map || answerMap) && !settings.preferText;
  const discardedNow = q.answer_type === 'year' ? 0 : discardedGuesses(tried, ids).length;
  const cats = q.answer_categories ?? null;
  const correctIds = q.correct_entity_ids ?? [];

  return (
    <div className={hasMap ? 'app app-game' : 'app'}>
      <TopBar
        title={<>{title} · {round.length + (grade ? 0 : 1)}/{roundSize}</>}
        right={<span className="chip">{kind === 'review' ? 'revisão' : kind === 'cycle' ? 'novo ciclo' : `nível ${q.difficulty}`}</span>}
      />
      <div className={hasMap ? 'game quiz' : 'quiz textual'}>
        <div className="side">
          <section className="brief">
            {cycleNotice && kind === 'cycle' && (
              <p className="banner small">Você já respondeu todas as {poolSize} perguntas disponíveis neste filtro. Começando um novo ciclo de revisão; o banco não é infinito.</p>
            )}
            <div className="eyebrow">{MODE_LABEL[q.mode]}</div>
            <p className="question-text" style={{ margin: '0.3rem 0 0' }}>{q.prompt}</p>
            {q.answer_type === 'ordered_sequence' && <p className="small muted" style={{ margin: '0.3rem 0 0' }}>Sequência de {correctIds.length} itens, em ordem.</p>}
            {q.answer_type === 'entity_set' && <p className="small muted" style={{ margin: '0.3rem 0 0' }}>Selecione todos os itens corretos, e só eles. A ordem não importa.</p>}
          </section>
          <section className="panel">
            {!grade ? (
              <>
                {q.answer_type === 'year' ? (
                  <label className="field">Ano
                    <input type="number" inputMode="numeric" value={num} onChange={(e) => setNum(e.target.value)} placeholder="AAAA" />
                  </label>
                ) : (
                  <>
                    {ids.length > 0 && (
                      <div className="answer-list" aria-label="Sua resposta">
                        {ids.map((id, i) => (
                          <span className="tag" key={id}>
                            {q.answer_type === 'ordered_sequence' && <span className="num muted">{i + 1}.</span>}
                            {name(id)}
                            {q.answer_type === 'ordered_sequence' && (
                              <>
                                <button type="button" className="icon-btn" style={{ minWidth: 24, minHeight: 24 }} aria-label={`Mover ${name(id)} para cima`} onClick={() => moveId(i, -1)}>‹</button>
                                <button type="button" className="icon-btn" style={{ minWidth: 24, minHeight: 24 }} aria-label={`Mover ${name(id)} para baixo`} onClick={() => moveId(i, 1)}>›</button>
                              </>
                            )}
                            <button type="button" className="icon-btn" style={{ minWidth: 24, minHeight: 24 }} aria-label={`Remover ${name(id)}`} onClick={() => setIds(ids.filter((x) => x !== id))}>×</button>
                          </span>
                        ))}
                      </div>
                    )}
                    <Combobox
                      index={data.index}
                      types={cats}
                      onSelect={addId}
                      label="Resposta"
                      placeholder={q.answer_type === 'single_entity' ? 'Digite para buscar a resposta…' : 'Adicionar item…'}
                      below={!hasMap}
                    />
                  </>
                )}
                {discardedNow > 0 && (
                  <p className="small muted" style={{ margin: 0 }}>
                    Palpites descartados: <b className="num" style={{ color: 'var(--warn)' }}>{discardedNow}</b> (−{WRONG_GUESS_PENALTY} cada)
                  </p>
                )}
                {hints > 0 && <div className="banner small">{q.hints.slice(0, hints).map((h, i) => <div key={i}>Dica {i + 1}: {h}</div>)}</div>}
                <div className="row">
                  <button type="button" className="btn btn-small" disabled={hints >= 2} onClick={() => setHints(hints + 1)}>
                    Dica {hints < 2 ? `(${hints + 1}/2, −15)` : '(esgotadas)'}
                  </button>
                  <button type="button" className="btn btn-small btn-ghost" onClick={() => void confirm(true)}>Pular</button>
                  <span className="spacer" />
                  <button type="button" className="btn btn-primary" disabled={q.answer_type === 'year' ? !num : !ids.length} onClick={() => void confirm(false)}>Confirmar</button>
                </div>
              </>
            ) : (
              <div className="stack" aria-live="polite">
                <div className={`verdict ${grade.outcome === 'correct' ? 'good' : grade.outcome === 'partial' ? 'mid' : 'bad'}`}>
                  <div className="eyebrow">{{ correct: 'Correto', partial: 'Parcialmente correto', wrong: 'Incorreto', skipped: 'Pulada' }[grade.outcome]}</div>
                  <div className="row" style={{ alignItems: 'baseline' }}>
                    <span className="score num">{fmtScore(grade.score)}</span>
                    <span className="muted small">
                      pontos{hints ? ` · ${hints} dica(s) −${hints * 15}` : ''}
                      {grade.discarded ? ` · ${grade.discarded} palpite${grade.discarded > 1 ? 's' : ''} descartado${grade.discarded > 1 ? 's' : ''} −${grade.discarded * WRONG_GUESS_PENALTY}` : ''}
                    </span>
                  </div>
                  {q.answer_type === 'year' ? (
                    <div className="small">Resposta: <b>{q.correct_number}</b>{q.number_tolerance ? ` (tolerância ±${q.number_tolerance})` : ''}{grade.outcome !== 'skipped' ? ` · você: ${num}` : ''}</div>
                  ) : (
                    <>
                      <div className="small">Resposta{correctIds.length > 1 ? 's' : ''}:</div>
                      <div className="answer-list">
                        {correctIds.map((id, i) => (
                          <span key={id} className={`tag ${grade.hits.includes(id) ? 'hit' : 'miss'}`}>
                            {q.answer_type === 'ordered_sequence' ? `${i + 1}. ` : ''}{name(id)} {grade.hits.includes(id) ? '✓' : ''}
                          </span>
                        ))}
                        {grade.extras.map((id) => <span key={id} className="tag extra" title="Não faz parte da resposta">{name(id)}</span>)}
                      </div>
                    </>
                  )}
                </div>
                <p className="prose" style={{ margin: 0 }}>{q.explanation}</p>
                {q.context && <p className="prose muted" style={{ margin: 0 }}>{q.context}</p>}
                {q.reference_date && q.volatility !== 'stable' && <p className="small muted">Situação de referência: {q.reference_date}.</p>}
                <Sources sources={q.sources} />
                <div className="row">
                  {queue && roundDone ? (
                    <button type="button" className="btn btn-primary" onClick={() => onQueueDone?.(results)}>Ver resultado da expedição</button>
                  ) : !roundDone ? (
                    <button type="button" className="btn btn-primary" onClick={() => void next()}>Próxima pergunta</button>
                  ) : (
                    <>
                      <span className="small">Rodada concluída · média <b className="num">{Math.round(round.reduce((a, b) => a + b, 0) / round.length)}</b></span>
                      <button type="button" className="btn btn-primary" onClick={() => { setRound([]); void next(); }}>Nova rodada</button>
                    </>
                  )}
                  {!queue && <button type="button" className="btn" onClick={() => go({ name: 'review' })}>Revisão</button>}
                  <button type="button" className="btn btn-ghost" onClick={() => go({ name: 'home' })}>Menu</button>
                </div>
              </div>
            )}
          </section>
        </div>
        {hasMap && (
          <MapPanel
            base={data.base}
            projection={settings.projection}
            assistance={settings.assistance}
            onProjection={(p) => update({ projection: p })}
            onAssistance={(a) => update({ assistance: a })}
            onReady={(m) => { mapRef.current = m; setMapReady(true); }}
            theme={theme}
            note={
              q.format === 'map_locate'
                ? 'O destaque faz parte do enunciado'
                : grade
                  ? 'Magenta: acerto · azul tracejado: faltou · laranja: errado'
                  : 'Magenta = sua resposta, não confirmação de acerto'
            }
          />
        )}
      </div>
    </div>
  );
}
