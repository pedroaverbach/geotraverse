// Estado e validação passo a passo das rotas lineares (PRD §3.8). Funções puras.
import type { LinearRoute } from './types';

export interface LinearAttempt {
  stepIndex: number; // etapa que o jogador tentava resolver
  jur: string;
  correct: boolean;
  at: string;
}

export interface LinearState {
  routeId: string;
  /** Índice da próxima etapa a resolver (as anteriores formam o prefixo confirmado). */
  next: number;
  /** Para cada etapa: quem resolveu. */
  resolvedBy: ('given' | 'player' | 'revealed' | null)[];
  attempts: LinearAttempt[];
  hints: number;
  finished: boolean;
  gaveUp: boolean;
}

export function initLinear(route: LinearRoute): LinearState {
  const resolvedBy = route.steps.map((s) => (s.given ? 'given' : null)) as LinearState['resolvedBy'];
  let next = 0;
  while (next < route.steps.length && route.steps[next].given) next++;
  return { routeId: route.id, next, resolvedBy, attempts: [], hints: 0, finished: next >= route.steps.length, gaveUp: false };
}

/** Tenta a próxima etapa. Errar não avança nem revela nada. */
export function tryStep(route: LinearRoute, st: LinearState, jur: string): { state: LinearState; correct: boolean } {
  if (st.finished) return { state: st, correct: false };
  const step = route.steps[st.next];
  const correct = step.jurisdiction === jur;
  const attempts = [...st.attempts, { stepIndex: st.next, jur, correct, at: new Date().toISOString() }];
  if (!correct) return { state: { ...st, attempts }, correct };
  const resolvedBy = st.resolvedBy.slice();
  resolvedBy[st.next] = 'player';
  const next = st.next + 1;
  return { state: { ...st, attempts, resolvedBy, next, finished: next >= route.steps.length }, correct };
}

/** Desfaz a última etapa resolvida pelo jogador (o histórico de tentativas é mantido). */
export function undoStep(route: LinearRoute, st: LinearState): LinearState {
  if (st.gaveUp) return st;
  let k = st.next - 1;
  while (k >= 0 && route.steps[k].given) k--;
  if (k < 0) return st;
  const resolvedBy = st.resolvedBy.slice();
  for (let i = k; i < resolvedBy.length; i++) if (resolvedBy[i] !== 'given') resolvedBy[i] = null;
  return { ...st, resolvedBy, next: k, finished: false };
}

/** Desistir: revela o restante, distinguindo trechos revelados. */
export function revealRest(route: LinearRoute, st: LinearState): LinearState {
  const resolvedBy = st.resolvedBy.slice();
  for (let i = st.next; i < route.steps.length; i++) resolvedBy[i] = 'revealed';
  return { ...st, resolvedBy, next: route.steps.length, finished: true, gaveUp: true };
}

export function linearStats(route: LinearRoute, st: LinearState) {
  const required = route.steps.filter((s) => !s.given).length;
  const solved = st.resolvedBy.filter((r) => r === 'player').length;
  const wrong = new Set(st.attempts.filter((a) => !a.correct).map((a) => `${a.stepIndex}:${a.jur}`)).size;
  const firstTry = route.steps.map((_, i) => {
    const tries = st.attempts.filter((a) => a.stepIndex === i);
    return tries.length > 0 && tries[0].correct;
  });
  const firstTryCount = route.steps.filter((s, i) => !s.given && firstTry[i]).length;
  return { required, solved, wrong, firstTryCount };
}
