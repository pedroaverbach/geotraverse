// Dificuldade adaptativa independente por categoria × macrorregião (PRD §5.2).
import type { Level } from './types';

export interface DifficultyEvidence {
  at: string;
  success: boolean; // acerto integral sem ajuda (travessias: custo ≤ d1 + 1 sem ajuda)
  firstExposure: boolean; // revisões repetidas não contam como evidência equivalente
  level: Level;
}

export interface DifficultyTrack {
  key: string; // `${categoria}|${região}`
  level: Level;
  manual: boolean; // override do jogador
  evidence: DifficultyEvidence[];
}

export const WINDOW = 12;
export const MIN_SAMPLES = 8;
export const UP_THRESHOLD = 0.8;
export const DOWN_THRESHOLD = 0.4;
export const START_LEVEL: Level = 3;

export function newTrack(key: string): DifficultyTrack {
  return { key, level: START_LEVEL, manual: false, evidence: [] };
}

/** Registra evidência e, se houver amostra suficiente no nível atual, sugere subir/descer um nível. */
export function recordEvidence(t: DifficultyTrack, ev: DifficultyEvidence): DifficultyTrack {
  const evidence = [...t.evidence, ev].slice(-50);
  let level = t.level;
  if (!t.manual) {
    const window = evidence.filter((e) => e.firstExposure && e.level === t.level).slice(-WINDOW);
    if (window.length >= MIN_SAMPLES) {
      const rate = window.filter((e) => e.success).length / window.length;
      if (rate >= UP_THRESHOLD && level < 4) level = (level + 1) as Level;
      else if (rate < DOWN_THRESHOLD && level > 1) level = (level - 1) as Level;
    }
  }
  return { ...t, evidence, level };
}

export function successRate(t: DifficultyTrack): { rate: number | null; n: number } {
  const w = t.evidence.filter((e) => e.firstExposure).slice(-WINDOW);
  return { rate: w.length ? w.filter((e) => e.success).length / w.length : null, n: w.length };
}
