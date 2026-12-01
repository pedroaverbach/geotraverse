// Expedição integrada (PRD §3.7): travessia (terrestre ou marítima) + 4–8 perguntas do mesmo corredor,
// com pesos por categoria exibidos antes do início (PRD §5.1).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { landCorridor, pickExpeditionQuestions, seaCorridor, type Corridor } from '../engine/expedition';
import { describeConstraint as describeLand, generateLandChallenge } from '../engine/landGenerator';
import { mulberry32, newSeed } from '../engine/rng';
import { generateSeaChallenge, type SeaChallenge } from '../engine/seaGame';
import { EXPEDITION_WEIGHTS, expeditionWeights, scoreExpedition, type ExpeditionPart } from '../engine/scoring';
import type { LandChallenge, Level, Question } from '../engine/types';
import { WORLD } from '../engine/regions';
import { addAttempt, allAttempts, exposures } from '../store/db';
import { levelFor } from '../store/progress';
import { TopBar, fmtScore } from './common';
import { MODE_LABEL, useApp } from './context';
import { LandGame } from './LandGame';
import { QuizGame, type QueueResult } from './QuizGame';
import { SeaGame, type CrossingDone } from './SeaGame';

type Crossing = { kind: 'land'; challenge: LandChallenge } | { kind: 'sea'; challenge: SeaChallenge };
interface Plan {
  crossing: Crossing;
  corridor: Corridor;
  questions: Question[];
  level: Level;
  region: string;
}
type Phase = 'building' | 'intro' | 'crossing' | 'questions' | 'summary' | 'error';

const CAT_LABEL: Record<ExpeditionPart['category'], string> = {
  crossing: 'Travessia',
  physical_geography: MODE_LABEL.physical_geography,
  geopolitics: MODE_LABEL.geopolitics,
  history: MODE_LABEL.history,
};

export function ExpeditionGame() {
  const { data, settings, update, go } = useApp();
  const [phase, setPhase] = useState<Phase>('building');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [crossingScore, setCrossingScore] = useState<CrossingDone | null>(null);
  const [answers, setAnswers] = useState<QueueResult[]>([]);
  const [errRegion, setErrRegion] = useState<string>(WORLD);
  const name = useCallback((id: string) => data.entityById.get(id)?.name ?? id, [data.entityById]);

  const build = useCallback(
    async (regionOverride?: string) => {
      setPhase('building');
      setCrossingScore(null);
      setAnswers([]);
      const region = regionOverride ?? settings.region;
      const now = new Date();
      const seen = new Set((await exposures()).keys());
      const recent = (await allAttempts()).filter((a) => a.mode === 'land' || a.mode === 'sea').slice(-40).map((a) => a.itemId);
      const rng = mulberry32(newSeed());
      const landLevel = await levelFor('land', region, settings);
      const seaLevel = await levelFor('sea', region, settings);
      // alterna terra e mar; tenta várias rotas até achar um corredor com perguntas suficientes
      const first: 'land' | 'sea' = rng() < 0.5 ? 'land' : 'sea';
      for (let attempt = 0; attempt < 40; attempt++) {
        const kind = attempt % 2 === 0 ? first : first === 'land' ? 'sea' : 'land';
        const seed = newSeed();
        let crossing: Crossing | null = null;
        let corridor: Corridor | null = null;
        let level: Level = 3;
        if (kind === 'land') {
          const r = generateLandChallenge(data.graph, data.regions, data.sets, { level: landLevel, region, seed, recentSignatures: recent, maxAttempts: 120 });
          if (!r.ok) continue;
          crossing = { kind: 'land', challenge: r.challenge };
          corridor = landCorridor(data.graph, r.challenge, data.regions);
          level = landLevel;
        } else {
          const r = generateSeaChallenge(data.sea, { level: seaLevel, region, seed, recentSignatures: recent, maxAttempts: 120 });
          if (!r.ok) continue;
          crossing = { kind: 'sea', challenge: r.challenge };
          corridor = seaCorridor(data.sea, r.challenge);
          level = seaLevel;
        }
        const qs = pickExpeditionQuestions(data.questions, corridor, { now, rng, seen, min: 4, max: 8, target: 6 });
        if (!qs) continue;
        setPlan({ crossing, corridor, questions: qs, level, region });
        setPhase('intro');
        return;
      }
      setErrRegion(region);
      setPhase('error');
    },
    [data, settings],
  );

  useEffect(() => {
    void build();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const parts: ExpeditionPart[] = useMemo(() => {
    if (!plan) return [];
    const byMode = (m: Question['mode']) => answers.filter((a) => a.q.mode === m).map((a) => a.grade.score);
    return [
      { category: 'crossing', scores: crossingScore ? [crossingScore.score] : [] },
      { category: 'physical_geography', scores: byMode('physical_geography') },
      { category: 'geopolitics', scores: byMode('geopolitics') },
      { category: 'history', scores: byMode('history') },
    ];
  }, [plan, answers, crossingScore]);

  const presentCats = useMemo(() => {
    if (!plan) return [] as ExpeditionPart['category'][];
    const modes = new Set(plan.questions.map((q) => q.mode));
    return (['crossing', 'physical_geography', 'geopolitics', 'history'] as const).filter((c) => c === 'crossing' || modes.has(c));
  }, [plan]);
  const weights = useMemo(() => expeditionWeights([...presentCats]), [presentCats]);

  const finishAll = async (res: QueueResult[]) => {
    setAnswers(res);
    setPhase('summary');
    if (!plan) return;
    const byMode = (m: Question['mode']) => res.filter((a) => a.q.mode === m).map((a) => a.grade.score);
    const total = scoreExpedition([
      { category: 'crossing', scores: crossingScore ? [crossingScore.score] : [] },
      { category: 'physical_geography', scores: byMode('physical_geography') },
      { category: 'geopolitics', scores: byMode('geopolitics') },
      { category: 'history', scores: byMode('history') },
    ]);
    const sig = plan.crossing.challenge.signature;
    await addAttempt({
      at: new Date().toISOString(),
      mode: 'expedition',
      itemId: `exp|${sig}|${plan.questions.map((q) => q.id).join(',')}`,
      itemVersion: plan.crossing.challenge.graphVersion,
      outcome: crossingScore?.outcome === 'abandoned' ? 'abandoned' : total >= 80 ? 'correct' : total > 0 ? 'partial' : 'wrong',
      score: total,
      hints: res.reduce((s, a) => s + a.hints, 0),
      assistVisual: settings.assistance,
      feedbackAssist: false,
      level: plan.level,
      region: plan.region,
      review: false,
      firstExposure: true,
      details: { kind: plan.crossing.kind, crossing: crossingScore, questions: res.map((a) => ({ id: a.q.id, score: a.grade.score })) },
    });
  };

  // ---------- telas ----------
  if (phase === 'building') {
    return (
      <div className="app">
        <TopBar title="Expedição integrada" />
        <p className="page muted" role="status">Montando a rota e escolhendo perguntas do mesmo corredor…</p>
      </div>
    );
  }
  if (phase === 'error' || !plan) {
    return (
      <div className="app">
        <TopBar title="Expedição integrada" />
        <div className="page stack">
          <div className="banner warn">
            <strong>Não achei uma expedição com perguntas suficientes neste filtro.</strong>
            <p className="small">A região “{data.regions.label(errRegion)}” ainda não tem pelo menos 4 perguntas ligadas às rotas geradas. As regras não foram relaxadas.</p>
          </div>
          <div className="row">
            {errRegion !== WORLD && <button type="button" className="btn btn-primary" onClick={() => { update({ region: WORLD }); void build(WORLD); }}>Ampliar para o mundo</button>}
            <button type="button" className="btn" onClick={() => void build()}>Tentar de novo</button>
            <button type="button" className="btn btn-ghost" onClick={() => go({ name: 'home' })}>Voltar</button>
          </div>
        </div>
      </div>
    );
  }

  const cr = plan.crossing;
  const originName = cr.kind === 'land' ? data.graph.jurName(cr.challenge.origin.jur) : name(cr.challenge.origin);
  const destName = cr.kind === 'land' ? data.graph.jurName(cr.challenge.destination.jur) : name(cr.challenge.destination);

  if (phase === 'crossing') {
    const onDone = (r: CrossingDone) => { setCrossingScore(r); setPhase('questions'); window.scrollTo(0, 0); };
    return cr.kind === 'land' ? <LandGame expedition={{ challenge: cr.challenge, onDone }} /> : <SeaGame expedition={{ challenge: cr.challenge, onDone }} />;
  }
  if (phase === 'questions') {
    return <QuizGame mode="geopolitics" queue={plan.questions} heading={`Expedição ${originName} → ${destName}`} onQueueDone={(r) => void finishAll(r)} />;
  }

  const countries = [...plan.corridor.countries].filter((j) => data.graph.jurisdictions.has(j)).map((j) => data.graph.jurName(j)).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const counts = (c: ExpeditionPart['category']) => (c === 'crossing' ? 1 : plan.questions.filter((q) => q.mode === c).length);

  if (phase === 'summary') {
    const total = scoreExpedition(parts);
    return (
      <div className="app">
        <TopBar title="Expedição integrada · resultado" />
        <main className="page stack">
          <h1 className="route-title"><span className="place">{originName}</span><span className="arrow" aria-label="até">⟶</span><span className="place">{destName}</span></h1>
          <div className={`verdict ${total >= 80 ? 'good' : total >= 40 ? 'mid' : 'bad'}`}>
            <div className="eyebrow">Nota da expedição</div>
            <div className="row" style={{ alignItems: 'baseline' }}>
              <span className="score num">{fmtScore(total)}</span>
              <span className="muted small">pontos, média ponderada por categoria</span>
            </div>
          </div>
          <table className="matrix">
            <thead><tr><th>Categoria</th><th>Peso</th><th>Itens</th><th>Média</th></tr></thead>
            <tbody>
              {parts.filter((p) => p.scores.length).map((p) => (
                <tr key={p.category}>
                  <td>{CAT_LABEL[p.category]}</td>
                  <td className="num">{weights[p.category]}%</td>
                  <td className="num">{p.scores.length}</td>
                  <td className="num">{fmtScore(p.scores.reduce((a, b) => a + b, 0) / p.scores.length)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="small" style={{ margin: 0, paddingLeft: '1.1rem' }}>
            {answers.map((a) => (
              <li key={a.q.id}>
                <span className="muted">{MODE_LABEL[a.q.mode]}:</span> {a.q.prompt.length > 110 ? `${a.q.prompt.slice(0, 108)}…` : a.q.prompt} — <b className="num">{fmtScore(a.grade.score)}</b>
              </li>
            ))}
          </ul>
          <div className="row">
            <button type="button" className="btn btn-primary" onClick={() => void build()}>Nova expedição</button>
            <button type="button" className="btn btn-ghost" onClick={() => go({ name: 'home' })}>Menu</button>
          </div>
        </main>
      </div>
    );
  }

  // intro: composição antes do início (PRD §5.1)
  const constraints = cr.kind === 'land'
    ? cr.challenge.constraints.map((c) => describeLand(data.graph, c))
    : cr.challenge.constraints.map((c) => `${c.type === 'forbid' ? 'Sem passar por' : 'Passando por'} ${c.nodes.map(name).join(', ')}.`);
  const waters = cr.kind === 'sea' ? cr.challenge.optimalPath.filter((id) => data.sea.node(id).kind === 'connector').map(name) : [];
  return (
    <div className="app">
      <TopBar title="Expedição integrada" right={<span className="chip">{data.regions.label(plan.region)}</span>} />
      <main className="page stack">
        <div className="eyebrow">{cr.kind === 'land' ? 'Travessia terrestre' : 'Travessia marítima'} + {plan.questions.length} perguntas do mesmo corredor</div>
        <h1 className="route-title"><span className="place">{originName}</span><span className="arrow" aria-label="até">⟶</span><span className="place">{destName}</span></h1>
        <ul className="rules">{constraints.map((t, i) => <li key={i}>{t}</li>)}</ul>
        <p className="prose" style={{ margin: 0 }}>
          Primeiro a travessia; depois perguntas sobre os países {cr.kind === 'sea' ? 'costeiros e as passagens ' : ''}desta rota, na ordem terreno → história → presente.
          {cr.kind === 'sea' && waters.length > 0 ? ` Passagens da rota de referência: ${waters.join(', ')}.` : ''}
        </p>
        {countries.length > 0 && <p className="small muted" style={{ margin: 0 }}>Corredor: {countries.join(', ')}.</p>}
        <table className="matrix">
          <thead><tr><th>Categoria</th><th>Peso na nota</th><th>Itens</th></tr></thead>
          <tbody>
            {presentCats.map((c) => (
              <tr key={c}><td>{CAT_LABEL[c]}</td><td className="num">{weights[c]}%</td><td className="num">{counts(c)}</td></tr>
            ))}
          </tbody>
        </table>
        {presentCats.length < 4 && (
          <p className="small muted" style={{ margin: 0 }}>
            Sem perguntas de {(['physical_geography', 'geopolitics', 'history'] as const).filter((c) => !presentCats.includes(c)).map((c) => CAT_LABEL[c].toLowerCase()).join(' nem de ')} neste corredor: o peso delas ({(['physical_geography', 'geopolitics', 'history'] as const).filter((c) => !presentCats.includes(c)).map((c) => `${EXPEDITION_WEIGHTS[c]}%`).join(' + ')}) foi redistribuído entre as outras.
          </p>
        )}
        <div className="row">
          <button type="button" className="btn btn-primary" onClick={() => setPhase('crossing')}>Começar a expedição</button>
          <button type="button" className="btn" onClick={() => void build()}>Outra rota</button>
          <button type="button" className="btn btn-ghost" onClick={() => go({ name: 'home' })}>Menu</button>
        </div>
      </main>
    </div>
  );
}
