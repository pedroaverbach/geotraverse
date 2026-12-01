// Correção determinística de perguntas por ID (PRD §4.2).
import { scoreOrdered, scoreSet, scoreSingle, withDiscarded } from './scoring';
import type { Question } from './types';

export type Outcome = 'correct' | 'partial' | 'wrong' | 'skipped';

export interface Grade {
  outcome: Outcome;
  score: number;
  /** Respostas que o jogador acertou/errou/omitiu (para a tela de correção). */
  hits: string[];
  extras: string[];
  missing: string[];
  /** Palpites tentados e tirados antes de confirmar (cada um desconta pontos). */
  discarded?: number;
}

export function gradeQuestion(q: Question, answer: { ids?: string[]; number?: number; skipped?: boolean }, hints: number, discarded = 0): Grade {
  const g = gradeRaw(q, answer, hints);
  if (!discarded || answer.skipped || q.answer_type === 'year') return g;
  return { ...g, score: withDiscarded(g.score, discarded), discarded };
}

function gradeRaw(q: Question, answer: { ids?: string[]; number?: number; skipped?: boolean }, hints: number): Grade {
  if (answer.skipped) return { outcome: 'skipped', score: 0, hits: [], extras: [], missing: q.correct_entity_ids ?? [] };
  if (q.answer_type === 'year') {
    const ok = typeof answer.number === 'number' && Math.abs(answer.number - (q.correct_number ?? NaN)) <= (q.number_tolerance ?? 0);
    return { outcome: ok ? 'correct' : 'wrong', score: scoreSingle(ok, hints), hits: [], extras: [], missing: [] };
  }
  const ids = answer.ids ?? [];
  const options = [q.correct_entity_ids ?? [], ...(q.accepted_alternatives ?? [])];
  let best: Grade | null = null;
  for (const correct of options) {
    let g: Grade;
    if (q.answer_type === 'single_entity') {
      const ok = ids.length === 1 && ids[0] === correct[0];
      g = { outcome: ok ? 'correct' : 'wrong', score: scoreSingle(ok, hints), hits: ok ? ids : [], extras: ok ? [] : ids, missing: ok ? [] : correct };
    } else if (q.answer_type === 'entity_set') {
      const c = new Set(correct);
      const a = new Set(ids);
      const hits = [...a].filter((x) => c.has(x));
      const extras = [...a].filter((x) => !c.has(x));
      const missing = [...c].filter((x) => !a.has(x));
      const exact = !extras.length && !missing.length;
      g = { outcome: exact ? 'correct' : hits.length ? 'partial' : 'wrong', score: scoreSet(ids, correct, hints), hits, extras, missing };
    } else {
      const exact = ids.length === correct.length && ids.every((x, i) => x === correct[i]);
      const hits = ids.filter((x, i) => correct[i] === x);
      g = {
        outcome: exact ? 'correct' : hits.length ? 'partial' : 'wrong',
        score: scoreOrdered(ids, correct, hints),
        hits,
        extras: ids.filter((x) => !correct.includes(x)),
        missing: correct.filter((x) => !ids.includes(x)),
      };
    }
    if (!best || g.score > best.score) best = g;
  }
  return best!;
}

/** Questões fora da seleção regular: rascunhos, arquivadas e voláteis/periódicas com revisão vencida (PRD §7.4). */
export const REVIEW_DAYS = { volatile: 30, periodic: 365 } as const;

export function isExpired(q: Question, today: Date): boolean {
  if (q.volatility === 'stable') return false;
  const base = new Date(q.review_date ?? q.reference_date ?? '1970-01-01');
  const days = (today.getTime() - base.getTime()) / 86400000;
  return days > REVIEW_DAYS[q.volatility];
}

export function isPlayable(q: Question, today: Date): boolean {
  return q.editorial_status === 'published' && q.sources?.length > 0 && !isExpired(q, today);
}
