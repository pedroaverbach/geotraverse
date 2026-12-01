// Expedição integrada (PRD §3.7, §5.1): uma travessia validada + 4–8 perguntas sobre o mesmo corredor.
// O corredor é o conjunto de países e corpos d'água da rota (origem, destino, solução ótima e restrições),
// não só o caminho que o jogador escolher — assim as perguntas ficam garantidas antes de começar.
import type { LandGraph } from './landGraph';
import type { Regions } from './regions';
import { isPlayable } from './questions';
import type { SeaChallenge } from './seaGame';
import type { SeaGraph } from './seaGraph';
import type { LandChallenge, Question, QuestionMode } from './types';

export interface Corridor {
  /** países e territórios (ISO3 do grafo terrestre) */
  countries: Set<string>;
  /** corpos d'água e passagens (IDs de entidade, incluindo detalhes) */
  waters: Set<string>;
  /** macrorregiões do jogo atravessadas (region:europa, region:oriente-medio…) */
  regions: Set<string>;
}

export function landCorridor(g: LandGraph, ch: LandChallenge, regions?: Regions): Corridor {
  const countries = new Set<string>([ch.origin.jur, ch.destination.jur]);
  // só o território principal conta: passar pela Guiana Francesa não traz a França inteira para o corredor
  for (const c of ch.optimalPath) {
    const cl = g.clusters.get(c);
    if (cl?.main) countries.add(cl.jur);
  }
  for (const c of ch.constraints) {
    if (c.type === 'forbid' || c.type === 'require') c.jurisdictions.forEach((j) => countries.add(j));
  }
  // a região da expedição é a da origem e a do destino
  const reg = new Set<string>();
  if (regions) for (const m of regions.macro) if ([ch.origin.jur, ch.destination.jur].some((j) => regions.inRegion(j, m.id))) reg.add(m.id);
  return { countries, waters: new Set(), regions: reg };
}

export function seaCorridor(g: SeaGraph, ch: SeaChallenge): Corridor {
  const nodes = new Set<string>([ch.origin, ch.destination, ...ch.optimalPath, ...ch.constraints.flatMap((c) => c.nodes)]);
  const countries = new Set<string>();
  const waters = new Set<string>();
  const regions = new Set<string>([ch.origin, ch.destination].flatMap((id) => (g.node(id).regions ?? []).map((r) => `region:${r}`)));
  for (const id of nodes) {
    const n = g.node(id);
    waters.add(id);
    (n.details ?? []).forEach((d) => waters.add(d));
    (n.coast ?? []).forEach((c) => countries.add(c));
  }
  return { countries, waters, regions };
}

/**
 * Quanto a pergunta toca o corredor: mares e passagens da rota pesam 3; países, 1 (respostas contam em dobro).
 * Ligação só por país exige que a pergunta seja da mesma macrorregião — evita, por exemplo, que a França
 * (pela Nova Caledônia) traga uma pergunta sobre o Sahel para uma expedição no Mar de Coral.
 */
export function relevance(q: Question, c: Corridor): number {
  const ids = new Set([...(q.entity_ids ?? []), ...(q.map?.highlight_entity_ids ?? []), ...(q.correct_entity_ids ?? [])]);
  const answers = new Set(q.correct_entity_ids ?? []);
  let water = 0;
  let land = 0;
  for (const id of ids) {
    const w = answers.has(id) ? 2 : 1;
    if (id.startsWith('country:')) { if (c.countries.has(id.slice(8))) land += w; }
    else if (c.waters.has(id)) water += 3 * w;
  }
  if (water > 0) return water + land;
  const sameRegion = !c.regions?.size || q.region_ids.some((r) => c.regions.has(r));
  return sameRegion ? land : 0;
}

/** Ligação mínima com a rota: um mar da rota, ou um país como resposta, ou dois países citados. */
export const MIN_RELEVANCE = 2;

const MODE_ORDER: QuestionMode[] = ['physical_geography', 'history', 'geopolitics'];

/**
 * Escolhe de `min` a `max` perguntas do corredor, distribuindo entre os três temas quando houver conteúdo,
 * preferindo as mais ligadas à rota e as ainda não vistas. Ordem narrativa: terreno → passado → presente.
 */
export function pickExpeditionQuestions(
  questions: Question[],
  corridor: Corridor,
  opts: { now: Date; rng: () => number; seen?: Set<string>; min?: number; max?: number; target?: number },
): Question[] | null {
  const min = opts.min ?? 4;
  const max = opts.max ?? 8;
  const target = Math.min(max, opts.target ?? 6);
  const scored = questions
    .filter((q) => isPlayable(q, opts.now))
    .map((q) => ({ q, r: relevance(q, corridor), fresh: opts.seen?.has(q.id) ? 0 : 1, tie: opts.rng() }))
    .filter((x) => x.r >= MIN_RELEVANCE)
    .sort((a, b) => b.fresh - a.fresh || b.r - a.r || a.tie - b.tie);
  if (scored.length < min) return null;
  const chosen: Question[] = [];
  const concepts = new Set<string>();
  const take = (q: Question) => {
    if (chosen.includes(q) || concepts.has(q.primary_concept_id)) return false;
    chosen.push(q);
    concepts.add(q.primary_concept_id);
    return true;
  };
  // 1) pelo menos uma por tema presente (a melhor de cada)
  for (const m of MODE_ORDER) {
    const best = scored.find((x) => x.q.mode === m && !concepts.has(x.q.primary_concept_id));
    if (best) take(best.q);
  }
  // 2) completar até o alvo, alternando temas para equilibrar
  let guard = 0;
  while (chosen.length < target && guard++ < 50) {
    const counts = MODE_ORDER.map((m) => chosen.filter((q) => q.mode === m).length);
    const order = [...MODE_ORDER].sort((a, b) => counts[MODE_ORDER.indexOf(a)] - counts[MODE_ORDER.indexOf(b)]);
    let added = false;
    for (const m of order) {
      const next = scored.find((x) => x.q.mode === m && !chosen.includes(x.q) && !concepts.has(x.q.primary_concept_id));
      if (next && take(next.q)) { added = true; break; }
    }
    if (!added) break;
  }
  if (chosen.length < min) return null;
  return chosen.sort((a, b) => MODE_ORDER.indexOf(a.mode) - MODE_ORDER.indexOf(b.mode));
}
