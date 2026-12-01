// Registro de resultados: tentativas, domínio por conceito e trilhas de dificuldade.
import { newTrack, recordEvidence } from '../engine/difficulty';
import type { Grade } from '../engine/questions';
import { applyOutcome, emptyConcept } from '../engine/srs';
import type { Level, Question } from '../engine/types';
import { addAttempt, exposures, getConcepts, getTracks, putConcept, putTrack, type Assistance, type AttemptRecord, type ModeKey } from './db';
import type { Settings } from './settings';

export const trackKey = (mode: ModeKey, region: string) => `${mode}|${region}`;

export async function levelFor(mode: ModeKey, region: string, settings: Settings): Promise<Level> {
  const o = settings.levelOverride[mode];
  if (o) return o;
  const t = (await getTracks()).get(trackKey(mode, region));
  return t?.level ?? 3;
}

async function bumpTrack(mode: ModeKey, region: string, success: boolean, firstExposure: boolean, level: Level) {
  const key = trackKey(mode, region);
  const t = (await getTracks()).get(key) ?? newTrack(key);
  await putTrack(recordEvidence(t, { at: new Date().toISOString(), success, firstExposure, level }));
}

export async function isFirstExposure(itemId: string): Promise<boolean> {
  return !(await exposures()).has(itemId);
}

export async function recordCrossing(a: Omit<AttemptRecord, 'at' | 'firstExposure'> & { optimalish: boolean }) {
  const firstExposure = await isFirstExposure(a.itemId);
  const { optimalish, ...rest } = a;
  await addAttempt({ ...rest, at: new Date().toISOString(), firstExposure });
  if (a.outcome !== 'abandoned') {
    const success = optimalish && a.hints === 0 && !a.feedbackAssist;
    await bumpTrack(a.mode, a.region, success, firstExposure, a.level as Level);
  }
}

export async function recordQuestion(q: Question, grade: Grade, opts: { hints: number; assistVisual: Assistance; review: boolean; durationMs?: number; answer: unknown }) {
  const firstExposure = await isFirstExposure(q.id);
  const at = new Date().toISOString();
  await addAttempt({
    at,
    mode: q.mode,
    itemId: q.id,
    itemVersion: `${q.id}@${q.version}`,
    outcome: grade.outcome,
    score: grade.score,
    hints: opts.hints,
    assistVisual: opts.assistVisual,
    feedbackAssist: false,
    level: q.difficulty,
    region: q.region_ids[0] ?? 'region:mundo',
    review: opts.review,
    firstExposure,
    durationMs: opts.durationMs,
    details: { answer: opts.answer, hits: grade.hits, extras: grade.extras, missing: grade.missing },
  });
  const concepts = await getConcepts();
  for (const cid of [q.primary_concept_id, ...(q.secondary_concept_ids ?? [])]) {
    const s = concepts.get(cid) ?? emptyConcept(cid);
    await putConcept(applyOutcome(s, { at, outcome: grade.outcome, assisted: opts.hints > 0, questionId: q.id, review: opts.review }));
  }
  const success = grade.outcome === 'correct' && opts.hints === 0;
  for (const r of q.region_ids.length ? q.region_ids : ['region:mundo']) await bumpTrack(q.mode, r, success, firstExposure && !opts.review, q.difficulty);
}
