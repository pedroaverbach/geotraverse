// Pontuação (PRD §5.1). Pontuação é feedback pessoal; domínio é tratado à parte (srs.ts).

export const HINT_PENALTY = 15;
/** Cada palpite descartado (tentado e depois tirado, ou recusado na rota costeira) custa o mesmo em todos os modos. */
export const WRONG_GUESS_PENALTY = 5;
export const LINEAR_WRONG_PENALTY = WRONG_GUESS_PENALTY;

const round1 = (x: number) => Math.round(x * 10) / 10;
const clamp = (x: number) => Math.max(0, Math.min(100, x));

/** Travessia: 100 × d1 / custo do jogador (máx. 100); inválida = 0. Cada dica −15; cada país tentado e descartado −5. */
export function scoreCrossing(valid: boolean, d1: number, playerCost: number, hints: number, discarded = 0): number {
  if (!valid || playerCost <= 0 || d1 <= 0) return 0;
  return round1(clamp(Math.min(100, (100 * d1) / playerCost) - HINT_PENALTY * hints - WRONG_GUESS_PENALTY * discarded));
}

/** Desconta palpites descartados de uma nota já calculada (perguntas). */
export function withDiscarded(score: number, discarded: number): number {
  return round1(clamp(score - WRONG_GUESS_PENALTY * discarded));
}

/** Palpites descartados: tentados em algum momento e ausentes da resposta final (cada um conta uma vez). */
export function discardedGuesses(tried: string[], final: string[]): string[] {
  const f = new Set(final);
  return [...new Set(tried)].filter((x) => !f.has(x));
}

export function scoreSingle(correct: boolean, hints: number): number {
  return correct ? clamp(100 - HINT_PENALTY * hints) : 0;
}

/** Conjunto: 100 × |interseção| / |união|. */
export function scoreSet(answer: string[], correct: string[], hints: number): number {
  const a = new Set(answer);
  const c = new Set(correct);
  const inter = [...a].filter((x) => c.has(x)).length;
  const union = new Set([...a, ...c]).size;
  if (!union) return 0;
  return round1(clamp((100 * inter) / union - HINT_PENALTY * hints));
}

/** Sequência ordenada de tamanho fixo e divulgado: proporção de posições corretas. */
export function scoreOrdered(answer: string[], correct: string[], hints: number): number {
  if (!correct.length) return 0;
  let ok = 0;
  for (let i = 0; i < correct.length; i++) if (answer[i] === correct[i]) ok++;
  const base = answer.length === correct.length ? (100 * ok) / correct.length : (100 * ok) / Math.max(answer.length, correct.length);
  return round1(clamp(base - HINT_PENALTY * hints));
}

/** Rota linear: 100 × etapas concluídas / exigidas − 5 por tentativa incorreta distinta − 15 por dica. */
export function scoreLinear(solvedByPlayer: number, required: number, distinctWrong: number, hints: number): number {
  if (required <= 0) return 0;
  return round1(clamp((100 * solvedByPlayer) / required - LINEAR_WRONG_PENALTY * distinctWrong - HINT_PENALTY * hints));
}

export interface ExpeditionPart {
  category: 'crossing' | 'physical_geography' | 'geopolitics' | 'history';
  scores: number[];
}

export const EXPEDITION_WEIGHTS = { crossing: 25, physical_geography: 25, geopolitics: 30, history: 20 } as const;

/** Expedição: pesos por categoria, redistribuídos proporcionalmente se alguma faltar. */
export function expeditionWeights(present: ExpeditionPart['category'][]): Record<string, number> {
  const total = present.reduce((s, c) => s + EXPEDITION_WEIGHTS[c], 0);
  return Object.fromEntries(present.map((c) => [c, round1((100 * EXPEDITION_WEIGHTS[c]) / total)]));
}

export function scoreExpedition(parts: ExpeditionPart[]): number {
  const present = parts.filter((p) => p.scores.length);
  const w = expeditionWeights(present.map((p) => p.category));
  let s = 0;
  for (const p of present) s += (w[p.category] / 100) * (p.scores.reduce((a, b) => a + b, 0) / p.scores.length);
  return round1(s);
}
