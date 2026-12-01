import { useEffect, useState } from 'react';
import { WORLD } from '../engine/regions';
import { isDue } from '../engine/srs';
import { isPlayable } from '../engine/questions';
import type { Level, QuestionMode } from '../engine/types';
import { allAttempts, getConcepts, kvGet, type ModeKey } from '../store/db';
import { Glyph } from './common';
import { useApp } from './context';

interface SavedLand { challenge: { origin: { jur: string }; destination: { jur: string } } }
interface SavedLinear { routeId: string }
interface SavedSea { challenge: { origin: string; destination: string } }

export function Home() {
  const { data, settings, update, go } = useApp();
  const g = data.graph;
  const [stats, setStats] = useState({ games: 0, crossings: 0, due: 0, wrongs: 0 });
  const [savedLand, setSavedLand] = useState<SavedLand | null>(null);
  const [savedLinear, setSavedLinear] = useState<SavedLinear | null>(null);
  const [savedSea, setSavedSea] = useState<SavedSea | null>(null);

  useEffect(() => {
    (async () => {
      const at = await allAttempts();
      const cs = await getConcepts();
      const now = new Date();
      setStats({
        games: at.length,
        crossings: at.filter((a) => a.mode === 'land' || a.mode === 'sea').length,
        due: [...cs.values()].filter((c) => isDue(c, now)).length,
        wrongs: [...cs.values()].filter((c) => c.lastOutcome === 'wrong' || c.lastOutcome === 'skipped').length,
      });
      setSavedLand((await kvGet<SavedLand>('game:land')) ?? null);
      setSavedLinear((await kvGet<SavedLinear>('game:linear')) ?? null);
      setSavedSea((await kvGet<SavedSea>('game:sea')) ?? null);
    })();
  }, []);

  const qCount = (m: QuestionMode) => data.questions.filter((q) => q.mode === m && isPlayable(q, new Date())).length;
  const overrideAll = (() => {
    const vals = new Set(Object.values(settings.levelOverride));
    return vals.size === 1 ? [...vals][0] ?? null : null;
  })();
  const setLevelAll = (v: string) => {
    const lv = v === 'auto' ? null : (Number(v) as Level);
    const modes: ModeKey[] = ['land', 'sea', 'linear', 'physical_geography', 'geopolitics', 'history', 'expedition'];
    update({ levelOverride: Object.fromEntries(modes.map((m) => [m, lv])) });
  };

  const quizCard = (m: QuestionMode, glyph: 'mountain' | 'flag' | 'clock', desc: string) => {
    const n = qCount(m);
    return (
      <button type="button" className="mode" onClick={() => go({ name: 'quiz', mode: m })}>
        <span className="mode-glyph"><Glyph kind={glyph} /></span>
        <h3>{{ physical_geography: 'Geografia física', geopolitics: 'Geopolítica', history: 'História contemporânea' }[m]}</h3>
        <span className="small muted">{desc}</span>
        <span className="chip badge">{n ? `${n} perguntas verificadas` : 'banco em verificação'}</span>
      </button>
    );
  };

  return (
    <div className="app">
      <main className="page">
        <header className="home-head">
          <h1 className="wordmark place" aria-label="GeoTraverse">Geo<span className="tick">·</span><wbr />Traverse</h1>
          <p className="prose muted" style={{ margin: 0 }}>Fronteiras, corredores e litorais: o mundo como ele se conecta de fato.</p>
          <div className="home-meta num">
            <span>{stats.games} partidas</span>
            <span>{stats.crossings} travessias</span>
            <span>{stats.due} revisões vencidas</span>
          </div>
        </header>

        {(savedLand || savedLinear || savedSea) && (
          <div className="card row" style={{ padding: '0.8rem 1rem', marginBottom: '0.75rem' }}>
            <span className="eyebrow">Continuar</span>
            {savedLand && (
              <button type="button" className="btn btn-small btn-wrap" onClick={() => go({ name: 'land', resume: true })}>
                <span className="place" style={{ fontSize: '0.72rem' }}>{g.jurName(savedLand.challenge.origin.jur)} → {g.jurName(savedLand.challenge.destination.jur)}</span>
              </button>
            )}
            {savedSea && (
              <button type="button" className="btn btn-small btn-wrap" onClick={() => go({ name: 'sea', resume: true })}>
                <span className="place" style={{ fontSize: '0.72rem' }}>{data.entityById.get(savedSea.challenge.origin)?.name} → {data.entityById.get(savedSea.challenge.destination)?.name}</span>
              </button>
            )}
            {savedLinear && (
              <button type="button" className="btn btn-small btn-wrap" onClick={() => go({ name: 'linear', resume: true })}>
                {data.routes.find((r) => r.id === savedLinear.routeId)?.title ?? 'Rota costeira'}
              </button>
            )}
          </div>
        )}

        <div className="card filters">
          <label className="field">Região
            <select value={settings.region} onChange={(e) => update({ region: e.target.value })}>
              <option value={WORLD}>Mundo</option>
              {data.regions.macro.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
          </label>
          <label className="field">Nível
            <select value={overrideAll ? String(overrideAll) : 'auto'} onChange={(e) => setLevelAll(e.target.value)}>
              <option value="auto">Automático (começa no 3)</option>
              <option value="1">1 — Básico</option>
              <option value="2">2 — Intermediário</option>
              <option value="3">3 — Avançado</option>
              <option value="4">4 — Especialista</option>
            </select>
            {!overrideAll && <span className="small muted">Sobe ou desce sozinho, por tema e região, conforme seus acertos.</span>}
          </label>
        </div>

        <section className="modes" aria-label="Modos de jogo">
          <button type="button" className="mode" onClick={() => go({ name: 'land' })}>
            <span className="mode-glyph"><Glyph kind="land" /></span>
            <h3>Travessia terrestre</h3>
            <span className="small muted">Caminho mínimo por fronteiras terrestres, sempre sob restrições validadas.</span>
            <span className="chip badge">{g.landJurisdictions().length} jurisdições conectadas</span>
          </button>
          <button type="button" className="mode" onClick={() => go({ name: 'linear' })}>
            <span className="mode-glyph"><Glyph kind="coast" /></span>
            <h3>Rota costeira</h3>
            <span className="small muted">Reconstrua o litoral jurisdição por jurisdição; a faixa avança sobre a costa real.</span>
            <span className="chip badge">{data.routes.filter((r) => r.editorialStatus === 'validated-geometry').length} rotas validadas</span>
          </button>
          {quizCard('physical_geography', 'mountain', 'Rios, cordilheiras, estreitos, desertos e bacias, no mapa ou por descrição.')}
          {quizCard('geopolitics', 'flag', 'Disputas, corredores, alianças e gargalos estratégicos.')}
          {quizCard('history', 'clock', 'Guerras, tratados, independências e dissoluções que desenharam as fronteiras atuais.')}
          <button type="button" className="mode" onClick={() => go({ name: 'sea' })}>
            <span className="mode-glyph"><Glyph kind="sea" /></span>
            <h3>Travessia marítima</h3>
            <span className="small muted">Mares, estreitos e canais entre dois pontos, sem um gargalo ou passando por outro.</span>
            <span className="chip badge">{data.sea.nodes.length} mares e passagens</span>
          </button>
          <button type="button" className="mode" onClick={() => go({ name: 'expedition' })}>
            <span className="mode-glyph"><Glyph kind="compass" /></span>
            <h3>Expedição integrada</h3>
            <span className="small muted">Uma travessia e de 4 a 8 perguntas sobre o mesmo corredor: relevo, história e o conflito de hoje.</span>
            <span className="chip badge">travessia + perguntas</span>
          </button>
          <button type="button" className="mode" onClick={() => go({ name: 'review' })}>
            <h3>Revisão de erros</h3>
            <span className="small muted">Revise agora, sem esperar o prazo: conceitos errados, pulados e revisões vencidas.</span>
            <span className="chip badge">{stats.wrongs + stats.due ? `${stats.wrongs} com erro · ${stats.due} vencidos` : 'nada pendente'}</span>
          </button>
        </section>

        <nav className="row" style={{ marginTop: '1.25rem' }} aria-label="Mais">
          <button type="button" className="btn btn-small" onClick={() => go({ name: 'progress' })}>Progresso</button>
          <button type="button" className="btn btn-small" onClick={() => go({ name: 'settings' })}>Configurações e backup</button>
          <button type="button" className="btn btn-small btn-ghost" onClick={() => go({ name: 'about' })}>Dados e política cartográfica</button>
        </nav>
      </main>
    </div>
  );
}
