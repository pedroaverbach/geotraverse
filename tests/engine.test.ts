// Testes de busca, pontuação, correção, revisão espaçada, dificuldade e rotas lineares (PRD §11).
import { describe, expect, it } from 'vitest';
import { recordEvidence, newTrack } from '../src/engine/difficulty';
import { initLinear, linearStats, revealRest, tryStep, undoStep } from '../src/engine/linear';
import { gradeQuestion, isExpired, isPlayable } from '../src/engine/questions';
import { pickQuestion } from '../src/engine/quizSelect';
import { EntityIndex, normalize } from '../src/engine/search';
import { discardedGuesses, scoreCrossing, scoreLinear, scoreSet, expeditionWeights } from '../src/engine/scoring';
import { applyOutcome, emptyConcept, mastery } from '../src/engine/srs';
import type { Entity, LinearRoute, Question } from '../src/engine/types';
import { readJSON } from './helpers';

const catalog = readJSON<{ entities: Entity[] }>('public/data/catalog.json').entities;
const index = new EntityIndex(catalog);

describe('combobox (A02–A04)', () => {
  it('A02: Irã, Irão e Iran recuperam a mesma entidade', () => {
    for (const q of ['Irã', 'Irão', 'Iran', 'IRA']) {
      const hits = index.search(q, ['country'], 10);
      expect(hits.map((h) => h.entity.id), q).toContain('country:IRN');
    }
  });
  it('normaliza acentos, maiúsculas, hífens e pontuação', () => {
    expect(normalize('Guiné-Bissau')).toBe(normalize('guine bissau'));
    expect(index.search('cote divoire', ['country'])[0].entity.id).toBe('country:CIV');
  });
  it('A03: tolera erro de digitação sem selecionar nada sozinho', () => {
    const hits = index.search('Azerbaijao', ['country']);
    expect(hits[0].entity.id).toBe('country:AZE');
    const typo = index.search('Uzbequistao', ['country']);
    expect(typo.map((h) => h.entity.id)).toContain('country:UZB');
    const typo2 = index.search('Mongolai', ['country']);
    expect(typo2.map((h) => h.entity.id)).toContain('country:MNG');
  });
  it('exige ao menos 2 caracteres e limita os resultados', () => {
    expect(index.search('a', null)).toEqual([]);
    expect(index.search('ma', null, 10).length).toBeLessThanOrEqual(10);
  });
  it('A04: busca no catálogo completo da categoria (não uma lista curta de alternativas)', () => {
    const straits = catalog.filter((e) => e.type === 'strait');
    expect(straits.length).toBeGreaterThan(20);
    expect(catalog.filter((e) => e.type === 'country').length).toBeGreaterThan(190);
  });
  it('nomes históricos com escopo são aliases', () => {
    const hit = index.search('Pérsia', ['country'])[0];
    expect(hit.entity.id).toBe('country:IRN');
    expect(hit.scope).toBeTruthy();
  });
});

describe('pontuação (PRD §5.1)', () => {
  it('travessia: 100 × d1/custo, dica −15, inválida 0', () => {
    expect(scoreCrossing(true, 6, 6, 0)).toBe(100);
    expect(scoreCrossing(true, 6, 8, 0)).toBe(75);
    expect(scoreCrossing(true, 6, 6, 1)).toBe(85);
    expect(scoreCrossing(false, 6, 6, 0)).toBe(0);
  });
  it('travessia: país tentado e descartado custa 5 (Portugal → Alemanha com Polônia descartada)', () => {
    // PRT → ESP → FRA → DEU: 3 fronteiras, ótimo. O jogador tentou Polônia, tirou, e pôs Espanha e França.
    const tried = ['POL', 'ESP', 'FRA'];
    const final = ['ESP', 'FRA'];
    const discarded = discardedGuesses(tried, final);
    expect(discarded).toEqual(['POL']);
    expect(scoreCrossing(true, 3, 3, 0, discarded.length)).toBe(95);
    // tirar e recolocar o mesmo país não é palpite descartado
    expect(discardedGuesses(['ESP', 'FRA', 'ESP'], ['FRA', 'ESP'])).toEqual([]);
    // inválida continua 0
    expect(scoreCrossing(false, 3, 3, 0, 4)).toBe(0);
  });
  it('conjunto: interseção/união', () => {
    expect(scoreSet(['a', 'b'], ['a', 'b', 'c'], 0)).toBeCloseTo(66.7, 1);
  });
  it('rota linear: etapas, −5 por erro distinto, −15 por dica, piso zero', () => {
    expect(scoreLinear(10, 10, 2, 1)).toBe(75);
    expect(scoreLinear(1, 10, 9, 2)).toBe(0);
  });
  it('expedição redistribui pesos se faltar categoria', () => {
    const w = expeditionWeights(['crossing', 'geopolitics']);
    expect(w.crossing + w.geopolitics).toBeCloseTo(100, 0);
  });
});

const baseQ: Question = {
  id: 'q', version: 1, mode: 'history', format: 'text', prompt: '?', answer_type: 'entity_set', answer_categories: ['country'],
  correct_entity_ids: ['country:SRB', 'country:HRV', 'country:SVN'], explanation: '', hints: ['a', 'b'], primary_concept_id: 'c',
  difficulty: 3, region_ids: ['region:europa'], sources: [{ title: 't', url: 'u', accessed: '2026-11-30' }], review_date: '2026-11-30',
  editorial_status: 'published', volatility: 'stable',
};

describe('correção de perguntas', () => {
  it('A12: conjunto em outra ordem é acerto integral', () => {
    const g = gradeQuestion(baseQ, { ids: ['country:SVN', 'country:SRB', 'country:HRV'] }, 0);
    expect(g.outcome).toBe('correct');
    expect(g.score).toBe(100);
  });
  it('item extra impede acerto integral', () => {
    const g = gradeQuestion(baseQ, { ids: ['country:SVN', 'country:SRB', 'country:HRV', 'country:BIH'] }, 0);
    expect(g.outcome).toBe('partial');
  });
  it('sequência ordenada exige ordem', () => {
    const q = { ...baseQ, answer_type: 'ordered_sequence' as const };
    expect(gradeQuestion(q, { ids: ['country:SRB', 'country:HRV', 'country:SVN'] }, 0).outcome).toBe('correct');
    expect(gradeQuestion(q, { ids: ['country:HRV', 'country:SRB', 'country:SVN'] }, 0).outcome).toBe('partial');
  });
  it('palpites descartados descontam 5 cada, sem mudar o resultado (acerto continua acerto)', () => {
    const g = gradeQuestion(baseQ, { ids: ['country:SVN', 'country:SRB', 'country:HRV'] }, 0, 2);
    expect(g.outcome).toBe('correct');
    expect(g.score).toBe(90);
    expect(g.discarded).toBe(2);
    expect(gradeQuestion(baseQ, { skipped: true }, 0, 3).score).toBe(0);
  });
  it('alternativas aceitas cadastradas contam como acerto', () => {
    const q = { ...baseQ, answer_type: 'single_entity' as const, correct_entity_ids: ['river:parana'], accepted_alternatives: [['river:parana-river']] };
    expect(gradeQuestion(q, { ids: ['river:parana-river'] }, 0).outcome).toBe('correct');
  });
  it('A15: pergunta volátil com revisão vencida sai da seleção', () => {
    const q = { ...baseQ, volatility: 'volatile' as const, review_date: '2026-09-01', reference_date: '2026-09-01' };
    expect(isExpired(q, new Date('2026-11-30'))).toBe(true);
    expect(isPlayable(q, new Date('2026-11-30'))).toBe(false);
    expect(isPlayable({ ...q, review_date: '2026-11-20' }, new Date('2026-11-30'))).toBe(true);
  });
  it('A14: rascunho ou sem fonte não é jogável', () => {
    expect(isPlayable({ ...baseQ, editorial_status: 'draft' }, new Date())).toBe(false);
    expect(isPlayable({ ...baseQ, sources: [] }, new Date())).toBe(false);
  });
});

describe('repetição espaçada e domínio (PRD §6)', () => {
  const ev = (at: string, outcome: 'correct' | 'wrong' | 'partial', assisted = false, questionId = 'q1') => ({ at, outcome, assisted, questionId, review: false });
  it('acertos independentes avançam 1, 3, 7… dias; erro reinicia', () => {
    let s = emptyConcept('c');
    s = applyOutcome(s, ev('2026-11-01T10:00:00Z', 'correct'));
    expect(s.due!.slice(0, 10)).toBe('2026-11-02');
    s = applyOutcome(s, ev('2026-11-02T10:00:00Z', 'correct'));
    expect(s.due!.slice(0, 10)).toBe('2026-11-05');
    s = applyOutcome(s, ev('2026-11-05T10:00:00Z', 'wrong'));
    expect(s.stage).toBe(-1);
    expect(s.due!.slice(0, 10)).toBe('2026-11-06');
  });
  it('A17: acerto com dica não promove domínio', () => {
    let s = emptyConcept('c');
    s = applyOutcome(s, ev('2026-11-01T10:00:00Z', 'correct', true));
    expect(s.independentCorrectDays).toEqual([]);
    expect(mastery(s)).toBe('learning');
  });
  it('consolidado exige 3 dias distintos, intervalo ≥ 7 dias e 2 formulações quando disponíveis', () => {
    let s = emptyConcept('c');
    s = applyOutcome(s, ev('2026-11-01T10:00:00Z', 'correct', false, 'q1'));
    s = applyOutcome(s, ev('2026-11-02T10:00:00Z', 'correct', false, 'q1'));
    s = applyOutcome(s, ev('2026-11-09T10:00:00Z', 'correct', false, 'q1'));
    expect(mastery(s, 2)).toBe('consolidating');
    s = applyOutcome(s, ev('2026-11-20T10:00:00Z', 'correct', false, 'q2'));
    expect(mastery(s, 2)).toBe('consolidated');
  });
});

describe('dificuldade adaptativa (PRD §5.2)', () => {
  it('sobe com ≥ 80% em ≥ 8 inéditas; revisões não contam', () => {
    let t = newTrack('land|region:mundo');
    for (let i = 0; i < 7; i++) t = recordEvidence(t, { at: '', success: true, firstExposure: true, level: 3 });
    expect(t.level).toBe(3);
    for (let i = 0; i < 5; i++) t = recordEvidence(t, { at: '', success: true, firstExposure: false, level: 3 });
    expect(t.level).toBe(3);
    t = recordEvidence(t, { at: '', success: true, firstExposure: true, level: 3 });
    expect(t.level).toBe(4);
  });
  it('override manual impede ajuste automático', () => {
    let t = { ...newTrack('x'), manual: true };
    for (let i = 0; i < 12; i++) t = recordEvidence(t, { at: '', success: false, firstExposure: true, level: 3 });
    expect(t.level).toBe(3);
  });
});

describe('seleção de perguntas', () => {
  const qs = [1, 2, 3].map((i) => ({ ...baseQ, id: `q${i}`, primary_concept_id: `c${i}` }));
  it('A21: ao esgotar o banco, inicia novo ciclo sem bloquear', () => {
    const exposures = new Map(qs.map((q, i) => [q.id, { count: 1, lastAt: `2026-11-0${i + 1}` }]));
    const p = pickQuestion({ questions: qs, mode: 'history', region: 'region:mundo', level: 3, exposures, concepts: new Map(), now: new Date('2026-11-30'), excludeIds: new Set(), rng: () => 0.9 });
    expect(p.kind).toBe('cycle');
    expect(p.question!.id).toBe('q1');
  });
  it('A16: revisão imediata pega conceitos errados sem esperar o prazo', () => {
    const s = applyOutcome(emptyConcept('c2'), { at: '2026-11-30T10:00:00Z', outcome: 'wrong', assisted: false, questionId: 'q2', review: false });
    const p = pickQuestion({ questions: qs, mode: 'review', region: 'region:mundo', level: 3, exposures: new Map(), concepts: new Map([['c2', s]]), now: new Date('2026-11-30T11:00:00Z'), excludeIds: new Set(), rng: () => 0.1 });
    expect(p.question!.id).toBe('q2');
  });
});

const hav = (a: [number, number], b: [number, number]) => {
  const r = Math.PI / 180;
  const s = Math.sin(((b[1] - a[1]) * r) / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(((b[0] - a[0]) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(s));
};

describe('rotas lineares (A30–A32, A36, A38)', () => {
  const routes = readJSON<{ routes: LinearRoute[] }>('public/data/linear-routes.json').routes;
  const africa = routes.find((r) => r.id === 'coast-africa-atlantic')!;
  it('as rotas costeiras têm a sequência esperada (inclui repetições: Senegal, Angola)', () => {
    expect(africa.steps.map((s) => s.jurisdiction)).toEqual(
      ['SEN', 'GMB', 'SEN', 'GNB', 'GIN', 'SLE', 'LBR', 'CIV', 'GHA', 'TGO', 'BEN', 'NGA', 'CMR', 'GNQ', 'GAB', 'COG', 'AGO', 'COD', 'AGO'],
    );
    const med = routes.find((r) => r.id === 'coast-mediterranean-south')!;
    expect(med.steps.map((s) => s.jurisdiction)).toEqual(['MAR', 'ESP', 'MAR', 'ESP', 'MAR', 'DZA', 'TUN', 'LBY', 'EGY', 'PSE', 'ISR', 'LBN', 'SYR']);
    const arab = routes.find((r) => r.id === 'coast-arabian-peninsula')!;
    expect(arab.steps.map((s) => s.jurisdiction)).toEqual(['KWT', 'SAU', 'QAT', 'SAU', 'ARE', 'OMN', 'ARE', 'OMN', 'YEM', 'SAU', 'JOR']);
  });
  it('geometria contínua: cada trecho começa onde o anterior terminou (sem linha entre centroides)', () => {
    for (const r of routes) {
      for (let i = 1; i < r.steps.length; i++) {
        const prev = r.steps[i - 1].coords;
        expect(r.steps[i].coords[0]).toEqual(prev[prev.length - 1]);
        // a linha simplificada preserva o traçado da costa: comprimento ≥ 75% do litoral medido na geometria densa
        const c = r.steps[i].coords;
        let len = 0;
        for (let k = 1; k < c.length; k++) len += hav(c[k - 1], c[k]);
        if (r.steps[i].km > 20) expect(len / r.steps[i].km, `${r.id} etapa ${i}`).toBeGreaterThan(0.75);
      }
    }
  });
  it('A30/A31: acerto avança uma etapa; erro não avança nem revela', () => {
    let st = initLinear(africa);
    expect(st.next).toBe(1);
    const wrong = tryStep(africa, st, 'MLI');
    expect(wrong.correct).toBe(false);
    expect(wrong.state.next).toBe(1);
    st = tryStep(africa, wrong.state, 'GMB').state;
    expect(st.next).toBe(2);
    expect(st.resolvedBy[1]).toBe('player');
  });
  it('A38: a mesma jurisdição em segmentos descontínuos é validada na ocorrência correta', () => {
    let st = initLinear(africa);
    st = tryStep(africa, st, 'GMB').state;
    st = tryStep(africa, st, 'SEN').state;
    expect(st.next).toBe(3);
    expect(tryStep(africa, st, 'SEN').correct).toBe(false);
  });
  it('A32: desfazer recua o prefixo; tentativas ficam no histórico', () => {
    let st = initLinear(africa);
    st = tryStep(africa, st, 'GMB').state;
    st = tryStep(africa, st, 'XXX').state;
    st = undoStep(africa, st);
    expect(st.next).toBe(1);
    expect(st.resolvedBy[1]).toBeNull();
    expect(st.attempts.length).toBe(2);
  });
  it('A36: revelar distingue trechos do jogador e revelados', () => {
    let st = initLinear(africa);
    st = tryStep(africa, st, 'GMB').state;
    st = revealRest(africa, st);
    expect(st.resolvedBy[1]).toBe('player');
    expect(st.resolvedBy[2]).toBe('revealed');
    const stats = linearStats(africa, st);
    expect(stats.solved).toBe(1);
  });
});
