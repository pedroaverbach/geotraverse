// Gerador procedural de travessias terrestres com restrições efetivas (PRD §3.2).
import type { LandGraph } from './landGraph';
import { chokepoints, shortestPath, type Problem } from './landSearch';
import type { Regions } from './regions';
import { WORLD } from './regions';
import { hashString, mulberry32, pick, randInt, shuffle, type Rng } from './rng';
import type { LandChallenge, LandConstraint, Level, MembershipSet } from './types';

export interface LevelConfig {
  d0: [number, number];
  constraints: [number, number];
  minIncrease: number; // aumento mínimo preferido de d1 sobre d0
  hardMinIncrease: number; // aumento mínimo absoluto
  maxD1: number;
  types: LandConstraint['type'][];
  orderedRequire: boolean;
}

export const LEVELS: Record<Level, LevelConfig> = {
  1: { d0: [2, 4], constraints: [1, 1], minIncrease: 1, hardMinIncrease: 1, maxD1: 8, types: ['forbid'], orderedRequire: false },
  2: { d0: [3, 6], constraints: [1, 2], minIncrease: 1, hardMinIncrease: 1, maxD1: 10, types: ['forbid', 'require'], orderedRequire: false },
  3: { d0: [4, 8], constraints: [2, 3], minIncrease: 2, hardMinIncrease: 1, maxD1: 13, types: ['forbid', 'require', 'forbidSet', 'requireRegion'], orderedRequire: false },
  4: { d0: [5, 11], constraints: [2, 4], minIncrease: 2, hardMinIncrease: 1, maxD1: 16, types: ['forbid', 'require', 'forbidSet', 'requireRegion'], orderedRequire: true },
};

export interface GenerateOptions {
  level: Level;
  region: string;
  seed: number;
  recentSignatures?: string[];
  recentPairs?: string[];
  maxAttempts?: number;
}

export type GenerateResult =
  | { ok: true; challenge: LandChallenge; attempts: number }
  | { ok: false; reason: 'region_too_restrictive' | 'attempts_exhausted'; attempts: number };

export function signatureOf(p: Problem): string {
  const cs = p.constraints
    .map((c) => {
      switch (c.type) {
        case 'forbid': return `F:${[...c.jurisdictions].sort().join(',')}`;
        case 'forbidSet': return `FS:${c.setId}`;
        case 'require': return `R${c.ordered ? 'o' : ''}:${(c.ordered ? c.jurisdictions : [...c.jurisdictions].sort()).join(',')}`;
        case 'requireRegion': return `RR:${c.regionId}`;
      }
    })
    .sort()
    .join(';');
  return `${p.origin.jur}>${p.destination.jur}|${cs}`;
}

function cost(g: LandGraph, p: Problem): number {
  return shortestPath(g, p)?.cost ?? Infinity;
}

/** Remove restrições (ou itens de proibição) que não alteram d1. */
function pruneIrrelevant(g: LandGraph, p: Problem, d1: number): Problem {
  let cur = { ...p, constraints: p.constraints.map((c) => ({ ...c })) as LandConstraint[] };
  // itens individuais das proibições explícitas
  for (const c of cur.constraints) {
    if (c.type !== 'forbid' || c.jurisdictions.length < 2) continue;
    for (const j of [...c.jurisdictions]) {
      const without = { ...cur, constraints: cur.constraints.map((x) => (x === c ? { ...c, jurisdictions: c.jurisdictions.filter((y) => y !== j) } : x)) };
      if (cost(g, without) >= d1) c.jurisdictions = c.jurisdictions.filter((y) => y !== j);
    }
  }
  // restrições inteiras
  for (const c of [...cur.constraints]) {
    const without = { ...cur, constraints: cur.constraints.filter((x) => x !== c) };
    if (cost(g, without) >= d1) cur = without;
  }
  return cur;
}

export function generateLandChallenge(
  g: LandGraph,
  regions: Regions,
  sets: MembershipSet[],
  opts: GenerateOptions,
): GenerateResult {
  const cfg = LEVELS[opts.level];
  const rng = mulberry32(opts.seed);
  const recentSig = new Set(opts.recentSignatures ?? []);
  const recentPairs = new Set(opts.recentPairs ?? []);
  const maxAttempts = opts.maxAttempts ?? 300;
  const pool = g.landJurisdictions().filter((j) => regions.inRegion(j, opts.region));
  if (pool.length < 2) return { ok: false, reason: 'region_too_restrictive', attempts: 0 };

  // distâncias sem restrição a partir de cada jurisdição do pool (cache)
  const distCache = new Map<string, Int32Array>();
  const distFrom = (j: string) => {
    if (!distCache.has(j)) distCache.set(j, g.bfsFrom(g.allowedClusters(j)));
    return distCache.get(j)!;
  };
  const jd = (from: string, to: string) => {
    const d = distFrom(from);
    let best = Infinity;
    for (const i of g.allowedClusters(to)) if (d[i] >= 0 && d[i] < best) best = d[i];
    return best;
  };

  let relaxedPass = false;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (attempt > maxAttempts * 0.7) relaxedPass = true;
    const minInc = relaxedPass ? cfg.hardMinIncrease : cfg.minIncrease;
    const o = pick(rng, pool);
    const candidatesD = shuffle(rng, pool).filter((d) => {
      if (d === o) return false;
      const dd = jd(o, d);
      return dd >= cfg.d0[0] && dd <= cfg.d0[1];
    });
    const d = candidatesD.find((x) => !recentPairs.has(`${o}>${x}`) && !recentPairs.has(`${x}>${o}`));
    if (!d) continue;
    const base: Problem = { origin: { jur: o }, destination: { jur: d }, constraints: [] };
    const opt0 = shortestPath(g, base);
    if (!opt0) continue;
    const d0 = opt0.cost;

    const target = randInt(rng, cfg.constraints[0], cfg.constraints[1]);
    let p: Problem = base;
    let curPath = opt0;
    for (let step = 0; step < target * 3 && p.constraints.length < target; step++) {
      const type = pick(rng, cfg.types);
      const c = proposeConstraint(type, g, regions, sets, p, curPath.path, rng, jd, d0, cfg);
      if (!c) continue;
      const next: Problem = { ...p, constraints: mergeConstraint(p.constraints, c) };
      const r = shortestPath(g, next);
      if (!r || r.cost > cfg.maxD1) continue;
      p = next;
      curPath = r;
    }
    if (!p.constraints.length) continue;
    const d1raw = curPath.cost;
    p = pruneIrrelevant(g, p, d1raw);
    const final = shortestPath(g, p);
    if (!final) continue;
    const d1 = final.cost;
    if (!p.constraints.length || d1 - d0 < minInc || d1 > cfg.maxD1) continue;
    const sig = signatureOf(p);
    if (recentSig.has(sig)) continue;
    const challenge: LandChallenge = {
      id: `land-${(hashString(sig) >>> 0).toString(36)}-${opts.seed.toString(36)}`,
      kind: 'land',
      seed: opts.seed,
      graphVersion: g.version,
      level: opts.level,
      region: opts.region,
      origin: p.origin,
      destination: p.destination,
      constraints: p.constraints,
      d0,
      d1,
      optimalPath: final.path.map((i) => g.clusterIds[i]),
      signature: sig,
      createdAt: new Date().toISOString(),
    };
    return { ok: true, challenge, attempts: attempt };
  }
  return { ok: false, reason: opts.region === WORLD ? 'attempts_exhausted' : 'region_too_restrictive', attempts: maxAttempts };
}

function mergeConstraint(list: LandConstraint[], c: LandConstraint): LandConstraint[] {
  if (c.type === 'forbid') {
    const existing = list.find((x) => x.type === 'forbid');
    if (existing && existing.type === 'forbid') {
      return list.map((x) => (x === existing ? { ...existing, jurisdictions: [...existing.jurisdictions, ...c.jurisdictions] } : x));
    }
  }
  if (c.type === 'require') {
    const existing = list.find((x) => x.type === 'require');
    if (existing && existing.type === 'require') {
      return list.map((x) => (x === existing ? { ...existing, jurisdictions: [...existing.jurisdictions, ...c.jurisdictions], ordered: existing.ordered && c.ordered } : x));
    }
  }
  return [...list, c];
}

function forbiddenSoFar(p: Problem): Set<string> {
  const s = new Set<string>();
  for (const c of p.constraints) {
    if (c.type === 'forbid') c.jurisdictions.forEach((j) => s.add(j));
    if (c.type === 'forbidSet') c.members.forEach((j) => s.add(j));
  }
  return s;
}

function requiredSoFar(p: Problem): Set<string> {
  const s = new Set<string>();
  for (const c of p.constraints) {
    if (c.type === 'require') c.jurisdictions.forEach((j) => s.add(j));
    if (c.type === 'requireRegion') c.members.forEach((j) => s.add(j));
  }
  return s;
}

function proposeConstraint(
  type: LandConstraint['type'],
  g: LandGraph,
  regions: Regions,
  sets: MembershipSet[],
  p: Problem,
  path: number[],
  rng: Rng,
  jd: (a: string, b: string) => number,
  d0: number,
  cfg: LevelConfig,
): LandConstraint | null {
  const o = p.origin.jur;
  const d = p.destination.jur;
  const forb = forbiddenSoFar(p);
  const req = requiredSoFar(p);
  const inner = [...new Set(path.slice(1, -1).map((i) => g.jurOfIdx[i]))].filter((j) => j !== o && j !== d && !req.has(j));
  switch (type) {
    case 'forbid': {
      if (!inner.length) return null;
      // preferir gargalos (presentes em todos os caminhos ótimos atuais)
      const chokes = chokepoints(g, p, { cost: path.length - 1, path }).filter((j) => !req.has(j));
      const choice = chokes.length && rng() < 0.75 ? pick(rng, chokes) : pick(rng, inner);
      return { type: 'forbid', jurisdictions: [choice] };
    }
    case 'require': {
      // no máximo 2 passagens obrigatórias (3 no nível especialista): é quebra-cabeça, não lista de tarefas
      const existing = p.constraints.find((c) => c.type === 'require');
      if (existing && existing.type === 'require' && existing.jurisdictions.length >= (cfg.orderedRequire ? 3 : 2)) return null;
      // jurisdição fora dos caminhos ótimos, com desvio de 1 a 3 fronteiras
      const cands = g.landJurisdictions().filter((j) => {
        if (j === o || j === d || forb.has(j) || req.has(j)) return false;
        const detour = jd(o, j) + jd(j, d) - d0;
        return detour >= 1 && detour <= 3;
      });
      if (!cands.length) return null;
      return { type: 'require', jurisdictions: [pick(rng, cands)], ordered: cfg.orderedRequire && rng() < 0.5 };
    }
    case 'forbidSet': {
      const innerSet = new Set(inner);
      const usable = sets.filter((s) => s.members.some((m) => innerSet.has(m)) && !s.members.some((m) => req.has(m)));
      if (!usable.length) return null;
      const s = pick(rng, usable);
      const endpointsInSet = s.members.includes(o) || s.members.includes(d);
      return { type: 'forbidSet', setId: s.id, label: s.label, members: s.members, exemptEndpoints: endpointsInSet };
    }
    case 'requireRegion': {
      const options = [...regions.subregions.entries()].filter(([, mem]) => {
        if (mem.has(o) || mem.has(d)) return false;
        const best = Math.min(...[...mem].filter((j) => !forb.has(j)).map((j) => jd(o, j) + jd(j, d)));
        return best - d0 >= 1 && best - d0 <= 3;
      });
      if (!options.length) return null;
      const [name, mem] = pick(rng, options);
      const mainClusters = [...mem].flatMap((j) => (g.jurisdictions.get(j)?.clusters ?? []).filter((c) => g.clusters.get(c)?.main));
      return { type: 'requireRegion', regionId: `subregion:${name}`, label: regions.subregionLabel(name), members: [...mem], clusters: mainClusters };
    }
  }
}

export function describeConstraint(g: LandGraph, c: LandConstraint): string {
  const list = (js: string[]) => {
    const names = js.map((j) => g.jurName(j));
    return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
  };
  switch (c.type) {
    case 'forbid':
      return `Sem passar por ${list(c.jurisdictions)}.`;
    case 'forbidSet':
      return `Sem passar por ${c.label}${c.exemptEndpoints ? ' (origem e destino são exceção)' : ''}.`;
    case 'require':
      return c.jurisdictions.length === 1
        ? `Passando obrigatoriamente por ${list(c.jurisdictions)}.`
        : `Passando obrigatoriamente por ${list(c.jurisdictions)}${c.ordered ? ', nesta ordem' : ', em qualquer ordem'}.`;
    case 'requireRegion':
      return `Passando por algum país da sub-região ${c.label} (classificação M49 da ONU; só o território principal conta).`;
  }
}
