// Expedição integrada: corredor, escolha das perguntas e pesos (PRD §3.7, §5.1).
import { describe, expect, it } from 'vitest';
import { pickExpeditionQuestions, relevance, seaCorridor } from '../src/engine/expedition';
import { mulberry32 } from '../src/engine/rng';
import { generateSeaChallenge } from '../src/engine/seaGame';
import { SeaGraph, type SeaGraphData } from '../src/engine/seaGraph';
import { expeditionWeights, scoreExpedition } from '../src/engine/scoring';
import type { Question } from '../src/engine/types';
import { readJSON } from './helpers';

const sea = new SeaGraph(readJSON<SeaGraphData>('data/policy/sea-graph.json'));
const questions = readJSON<{ questions: Question[] }>('public/data/content.json').questions;
const now = new Date('2026-12-01T12:00:00Z');

describe('expedição', () => {
  it('o corredor marítimo inclui Estados costeiros e passagens da rota', () => {
    const r = generateSeaChallenge(sea, { level: 2, region: 'region:oriente-medio', seed: 11 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const c = seaCorridor(sea, r.challenge);
    expect(c.waters.has(r.challenge.origin)).toBe(true);
    expect(c.countries.size).toBeGreaterThan(0);
  });

  it('perguntas escolhidas tocam o corredor, não repetem conceito e seguem a ordem terreno → passado → presente', () => {
    const corridor = { countries: new Set(['TUR', 'ARM', 'AZE', 'GEO', 'IRN', 'RUS', 'UKR', 'EGY', 'YEM', 'SAU', 'IRQ', 'SYR']), waters: new Set(['sea:black-sea', 'strait:bosporus', 'sea:red-sea', 'strait:bab-el-mandeb', 'strait:strait-of-hormuz', 'gulf:persian-gulf']), regions: new Set(['region:oriente-medio', 'region:europa']) };
    const qs = pickExpeditionQuestions(questions, corridor, { now, rng: mulberry32(3), min: 4, max: 8, target: 6 });
    expect(qs).not.toBeNull();
    const list = qs!;
    expect(list.length).toBeGreaterThanOrEqual(4);
    expect(list.length).toBeLessThanOrEqual(8);
    for (const q of list) expect(relevance(q, corridor)).toBeGreaterThanOrEqual(2);
    expect(new Set(list.map((q) => q.primary_concept_id)).size).toBe(list.length);
    const order = { physical_geography: 0, history: 1, geopolitics: 2 } as const;
    for (let i = 1; i < list.length; i++) expect(order[list[i].mode]).toBeGreaterThanOrEqual(order[list[i - 1].mode]);
  });

  it('corredor sem conteúdo não gera expedição (as regras não são relaxadas)', () => {
    const empty = { countries: new Set(['XXX']), waters: new Set<string>(), regions: new Set<string>() };
    expect(pickExpeditionQuestions(questions, empty, { now, rng: mulberry32(1) })).toBeNull();
  });

  it('pesos 25/25/30/20, redistribuídos quando falta uma categoria', () => {
    expect(expeditionWeights(['crossing', 'physical_geography', 'geopolitics', 'history'])).toEqual({ crossing: 25, physical_geography: 25, geopolitics: 30, history: 20 });
    const w = expeditionWeights(['crossing', 'geopolitics', 'history']);
    expect(w.crossing + w.geopolitics + w.history).toBeCloseTo(100, 0);
    expect(scoreExpedition([{ category: 'crossing', scores: [100] }, { category: 'geopolitics', scores: [50, 100] }, { category: 'history', scores: [] }, { category: 'physical_geography', scores: [] }])).toBeCloseTo(100 * (25 / 55) + 75 * (30 / 55), 0);
  });
});
