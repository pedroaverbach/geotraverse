// Seleção de perguntas: ~20% revisões vencidas, depois inéditas perto do nível, depois novo ciclo (PRD §3, §6).
import { isPlayable } from './questions';
import { isDue, type ConceptState } from './srs';
import type { Level, Question, QuestionMode } from './types';

export interface SelectContext {
  questions: Question[];
  mode: QuestionMode | 'review';
  region: string; // 'region:mundo' = sem filtro
  level: Level;
  exposures: Map<string, { count: number; lastAt: string }>;
  concepts: Map<string, ConceptState>;
  now: Date;
  excludeIds: Set<string>; // já vistas nesta rodada
  rng: () => number;
}

export interface QuestionPick {
  question: Question | null;
  kind: 'review' | 'new' | 'cycle' | 'none';
  poolSize: number;
}

export function playablePool(ctx: { questions: Question[]; mode: QuestionMode | 'review'; region: string; now: Date }): Question[] {
  return ctx.questions.filter(
    (q) =>
      isPlayable(q, ctx.now) &&
      (ctx.mode === 'review' || q.mode === ctx.mode) &&
      (ctx.region === 'region:mundo' || q.region_ids.includes(ctx.region) || q.region_ids.includes('region:mundo')),
  );
}

export function pickQuestion(ctx: SelectContext): QuestionPick {
  const pool = playablePool(ctx).filter((q) => !ctx.excludeIds.has(q.id));
  if (!pool.length) return { question: null, kind: 'none', poolSize: 0 };
  const due = pool.filter((q) => {
    const c = ctx.concepts.get(q.primary_concept_id);
    return c && isDue(c, ctx.now);
  });
  const wrongBefore = pool.filter((q) => {
    const c = ctx.concepts.get(q.primary_concept_id);
    return c && (c.lastOutcome === 'wrong' || c.lastOutcome === 'skipped' || c.lastOutcome === 'partial');
  });
  if (ctx.mode === 'review') {
    const list = [...due, ...wrongBefore.filter((q) => !due.includes(q))];
    if (list.length) return { question: list[Math.floor(ctx.rng() * list.length)], kind: 'review', poolSize: pool.length };
    return { question: null, kind: 'none', poolSize: pool.length };
  }
  if (due.length && ctx.rng() < 0.2) {
    // preferir outra formulação do mesmo conceito quando houver
    return { question: due[Math.floor(ctx.rng() * due.length)], kind: 'review', poolSize: pool.length };
  }
  const unseen = pool.filter((q) => !ctx.exposures.has(q.id));
  if (unseen.length) {
    const byLevel = [...unseen].sort((a, b) => Math.abs(a.difficulty - ctx.level) - Math.abs(b.difficulty - ctx.level) || ctx.rng() - 0.5);
    const best = Math.abs(byLevel[0].difficulty - ctx.level);
    const tier = byLevel.filter((q) => Math.abs(q.difficulty - ctx.level) === best);
    return { question: tier[Math.floor(ctx.rng() * tier.length)], kind: 'new', poolSize: pool.length };
  }
  // banco esgotado: novo ciclo de revisão (menos vistas e mais antigas primeiro)
  const cycle = [...pool].sort(
    (a, b) => (ctx.exposures.get(a.id)!.count - ctx.exposures.get(b.id)!.count) || ctx.exposures.get(a.id)!.lastAt.localeCompare(ctx.exposures.get(b.id)!.lastAt),
  );
  return { question: cycle[0], kind: 'cycle', poolSize: pool.length };
}
