// Repetição espaçada por conceito e estados de domínio (PRD §6). Funções puras.
import type { Outcome } from './questions';

export const INTERVALS_DAYS = [1, 3, 7, 15, 30];

export type Mastery = 'unseen' | 'learning' | 'consolidating' | 'consolidated';

export interface ConceptEvent {
  at: string; // ISO
  outcome: Outcome;
  assisted: boolean; // dica ou ajuda explícita
  questionId: string;
  review: boolean; // veio da fila de revisão
}

export interface ConceptState {
  conceptId: string;
  stage: number; // índice em INTERVALS_DAYS (−1 = sem acerto independente)
  due: string | null; // próxima revisão (ISO)
  independentCorrectDays: string[]; // AAAA-MM-DD distintos
  formulations: string[]; // IDs de perguntas com acerto independente
  lastSeen: string | null;
  lastOutcome: Outcome | null;
  history: ConceptEvent[];
}

export function emptyConcept(conceptId: string): ConceptState {
  return { conceptId, stage: -1, due: null, independentCorrectDays: [], formulations: [], lastSeen: null, lastOutcome: null, history: [] };
}

const addDays = (iso: string, d: number) => new Date(new Date(iso).getTime() + d * 86400000).toISOString();

/**
 * Regras documentadas:
 * - acerto integral sem ajuda → avança uma etapa (1, 3, 7, 15, 30 dias);
 * - acerto com ajuda → mantém a etapa; acerto parcial → recua uma etapa;
 * - erro → reinicia (revisão em 1 dia);
 * - pulo → reinicia, como erro, mas registrado separadamente.
 */
export function applyOutcome(s: ConceptState, ev: ConceptEvent): ConceptState {
  const next: ConceptState = { ...s, history: [...s.history, ev], lastSeen: ev.at, lastOutcome: ev.outcome };
  if (ev.outcome === 'correct' && !ev.assisted) {
    next.stage = Math.min(s.stage + 1, INTERVALS_DAYS.length - 1);
    const day = ev.at.slice(0, 10);
    if (!next.independentCorrectDays.includes(day)) next.independentCorrectDays = [...next.independentCorrectDays, day];
    if (!next.formulations.includes(ev.questionId)) next.formulations = [...next.formulations, ev.questionId];
  } else if (ev.outcome === 'correct') {
    next.stage = s.stage; // acerto com ajuda: mantém a etapa
  } else if (ev.outcome === 'partial') {
    next.stage = Math.max(s.stage - 1, -1); // parcial: recua uma etapa
  } else {
    next.stage = -1;
  }
  next.due = addDays(ev.at, INTERVALS_DAYS[Math.max(next.stage, 0)]);
  return next;
}

/** Consolidado: ≥ 3 acertos independentes em dias distintos, incluindo um intervalo ≥ 7 dias e > 1 formulação quando disponível. */
export function mastery(s: ConceptState | undefined, formulationsAvailable = 1): Mastery {
  if (!s || !s.history.length) return 'unseen';
  const days = [...s.independentCorrectDays].sort();
  if (days.length >= 3 && s.lastOutcome !== 'wrong') {
    const span = (new Date(days[days.length - 1]).getTime() - new Date(days[0]).getTime()) / 86400000;
    const formulationsOk = formulationsAvailable <= 1 || s.formulations.length >= 2;
    if (span >= 7 && formulationsOk) return 'consolidated';
  }
  if (days.length >= 1 && s.stage >= 1) return 'consolidating';
  return 'learning';
}

export function isDue(s: ConceptState, now: Date): boolean {
  return !!s.due && new Date(s.due).getTime() <= now.getTime();
}
