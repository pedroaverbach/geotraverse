// Travessia marítima: geração de desafios com restrição efetiva e validação do percurso do jogador (PRD §3.3, A11).
import { hashString, mulberry32, pick, randInt, shuffle } from './rng';
import { minSeaKm, optimalSeaPaths, plausible, seaChokepoints, shortestSea, type SeaConstraint, type SeaGraph, type SeaProblem } from './seaGraph';
import type { Level } from './types';

export interface SeaChallenge extends SeaProblem {
  id: string;
  kind: 'sea';
  seed: number;
  graphVersion: string;
  level: Level;
  region: string;
  d0: number;
  d1: number;
  optimalPath: string[];
  signature: string;
  createdAt: string;
}

interface SeaLevelConfig {
  d0: [number, number];
  constraints: [number, number];
  maxD1: number;
  types: SeaConstraint['type'][];
  ordered: boolean;
}

export const SEA_LEVELS: Record<Level, SeaLevelConfig> = {
  1: { d0: [2, 5], constraints: [1, 1], maxD1: 7, types: ['forbid'], ordered: false },
  2: { d0: [3, 7], constraints: [1, 1], maxD1: 10, types: ['forbid', 'require'], ordered: false },
  3: { d0: [3, 9], constraints: [1, 2], maxD1: 12, types: ['forbid', 'require'], ordered: false },
  4: { d0: [4, 11], constraints: [2, 2], maxD1: 14, types: ['forbid', 'require'], ordered: true },
};

export function seaSignature(p: SeaProblem): string {
  const cs = p.constraints
    .map((c) => (c.type === 'forbid' ? `F:${[...c.nodes].sort().join(',')}` : `R${c.ordered ? 'o' : ''}:${(c.ordered ? c.nodes : [...c.nodes].sort()).join(',')}`))
    .sort()
    .join(';');
  return `${p.origin}>${p.destination}|${cs}`;
}

const cost = (g: SeaGraph, p: SeaProblem) => shortestSea(g, p)?.cost ?? Infinity;

function merge(list: SeaConstraint[], c: SeaConstraint): SeaConstraint[] {
  const ex = list.find((x) => x.type === c.type);
  if (!ex) return [...list, c];
  return list.map((x) => (x === ex ? (x.type === 'forbid' ? { ...x, nodes: [...x.nodes, ...c.nodes] } : { ...x, nodes: [...x.nodes, ...c.nodes], ordered: (x as { ordered: boolean }).ordered && (c as { ordered: boolean }).ordered }) : x)) as SeaConstraint[];
}

/** Remove itens e restrições que não alteram o custo mínimo. */
function prune(g: SeaGraph, p: SeaProblem, d1: number): SeaProblem {
  let cur: SeaProblem = { ...p, constraints: p.constraints.map((c) => ({ ...c, nodes: [...c.nodes] })) as SeaConstraint[] };
  for (const c of cur.constraints) {
    if (c.type !== 'forbid' || c.nodes.length < 2) continue;
    for (const n of [...c.nodes]) {
      const without: SeaProblem = { ...cur, constraints: cur.constraints.map((x) => (x === c ? { ...c, nodes: c.nodes.filter((y) => y !== n) } : x)) };
      if (cost(g, without) >= d1) c.nodes = c.nodes.filter((y) => y !== n);
    }
  }
  for (const c of [...cur.constraints]) {
    const without = { ...cur, constraints: cur.constraints.filter((x) => x !== c) };
    if (cost(g, without) >= d1) cur = without;
  }
  return cur;
}

export type SeaGenResult = { ok: true; challenge: SeaChallenge; attempts: number } | { ok: false; reason: 'region_too_restrictive' | 'attempts_exhausted'; attempts: number };

export function generateSeaChallenge(
  g: SeaGraph,
  opts: {
    level: Level;
    region: string;
    seed: number;
    recentSignatures?: string[];
    /** estreitos/canais usados em restrições recentes: evitados enquanto houver alternativa (variedade) */
    avoidNodes?: string[];
    maxAttempts?: number;
    originPool?: string[];
  },
): SeaGenResult {
  const cfg = SEA_LEVELS[opts.level];
  const rng = mulberry32(opts.seed);
  const recent = new Set(opts.recentSignatures ?? []);
  const pool = opts.originPool ?? g.endpoints(opts.region);
  if (pool.length < 2) return { ok: false, reason: 'region_too_restrictive', attempts: 0 };
  const maxAttempts = opts.maxAttempts ?? 250;
  const base0 = (o: string, d: string): SeaProblem => ({ origin: o, destination: d, constraints: [] });

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const o = pick(rng, pool);
    const ds = shuffle(rng, pool).filter((d) => {
      if (d === o) return false;
      const c0 = cost(g, base0(o, d));
      return c0 >= cfg.d0[0] && c0 <= cfg.d0[1];
    });
    if (!ds.length) continue;
    const d = ds[0];
    const base = base0(o, d);
    const opt0 = shortestSea(g, base);
    if (!opt0) continue;
    const d0 = opt0.cost;
    // o caminho com menos transições precisa ser geograficamente razoável (sem contornos absurdos)
    if (!plausible(g, base)) continue;
    let p: SeaProblem = base;
    const target = randInt(rng, cfg.constraints[0], cfg.constraints[1]);
    for (let step = 0; step < target * 4 && p.constraints.length < target; step++) {
      const type = pick(rng, cfg.types);
      const c = propose(g, p, type, rng, d0, cfg, attempt < maxAttempts * 0.6 ? new Set(opts.avoidNodes ?? []) : new Set());
      if (!c) continue;
      const next: SeaProblem = { ...p, constraints: merge(p.constraints, c) };
      const r = cost(g, next);
      if (!Number.isFinite(r) || r > cfg.maxD1) continue;
      p = next;
    }
    if (!p.constraints.length) continue;
    p = prune(g, p, cost(g, p));
    if (!p.constraints.length) continue;
    const final = optimalSeaPaths(g, p, 300);
    if (!final.paths.length || final.cost <= d0 || final.cost > cfg.maxD1) continue;
    // sem idas e voltas pelo mesmo nó (confunde mais do que ensina)
    if (final.paths.some((path) => new Set(path).size !== path.length)) continue;
    if (!plausible(g, p)) continue;
    // passagens obrigatórias devem estar "no caminho": no máximo 40% a mais do que o percurso só com as proibições
    if (p.constraints.some((c) => c.type === 'require')) {
      const onlyForbid = { ...p, constraints: p.constraints.filter((c) => c.type === 'forbid') };
      if (minSeaKm(g, p) > 1.4 * minSeaKm(g, onlyForbid)) continue;
    }
    const sig = seaSignature(p);
    if (recent.has(sig)) continue;
    return {
      ok: true,
      attempts: attempt,
      challenge: {
        id: `sea-${(hashString(sig) >>> 0).toString(36)}-${opts.seed.toString(36)}`,
        kind: 'sea',
        seed: opts.seed,
        graphVersion: g.version,
        level: opts.level,
        region: opts.region,
        origin: p.origin,
        destination: p.destination,
        constraints: p.constraints,
        d0,
        d1: final.cost,
        optimalPath: final.paths[0],
        signature: sig,
        createdAt: new Date().toISOString(),
      },
    };
  }
  return { ok: false, reason: opts.region === 'region:mundo' ? 'attempts_exhausted' : 'region_too_restrictive', attempts: maxAttempts };
}

function propose(g: SeaGraph, p: SeaProblem, type: SeaConstraint['type'], rng: () => number, d0: number, cfg: SeaLevelConfig, avoid: Set<string>): SeaConstraint | null {
  const forb = new Set(p.constraints.flatMap((c) => (c.type === 'forbid' ? c.nodes : [])));
  const req = new Set(p.constraints.flatMap((c) => (c.type === 'require' ? c.nodes : [])));
  const cur = shortestSea(g, p);
  if (!cur) return null;
  if (type === 'forbid') {
    if (forb.size >= 2) return null;
    // proibir um gargalo do percurso atual (de preferência um estreito ou canal); oceanos não são proibidos
    const chokes = seaChokepoints(g, p).filter((n) => !req.has(n) && !g.isOcean(n));
    const inner = cur.path.slice(1, -1).filter((n) => !req.has(n) && !g.isOcean(n));
    const conns = chokes.filter((n) => g.node(n).kind === 'connector');
    const fresh = (l: string[]) => (l.some((n) => !avoid.has(n)) ? l.filter((n) => !avoid.has(n)) : l);
    const pool = fresh(conns.length && rng() < 0.8 ? conns : chokes.length ? chokes : inner);
    if (!pool.length) return null;
    return { type: 'forbid', nodes: [pick(rng, pool)] };
  }
  // no máximo 2 passagens obrigatórias: é quebra-cabeça, não lista de tarefas
  if (req.size >= 2) return null;
  const cands = g.nodes
    .map((n) => n.id)
    .filter((id) => id !== p.origin && id !== p.destination && !forb.has(id) && !req.has(id) && !g.isOcean(id))
    .filter((id) => {
      const via = cost(g, { origin: p.origin, destination: id, constraints: [] }) + cost(g, { origin: id, destination: p.destination, constraints: [] });
      const detour = via - d0;
      return detour >= 1 && detour <= 3;
    });
  if (!cands.length) return null;
  // de preferência um estreito ou canal (os gargalos que o jogo quer ensinar)
  const conns = cands.filter((id) => g.node(id).kind === 'connector');
  const from = (conns.length && rng() < 0.75 ? conns : cands).filter((id) => !avoid.has(id));
  if (!from.length) return null;
  return { type: 'require', nodes: [pick(rng, from)], ordered: cfg.ordered && rng() < 0.5 };
}

// ---------- validação ----------
export type SeaIssue =
  | { kind: 'unknown'; index: number; id: string }
  | { kind: 'not_adjacent'; index: number; a: string; b: string }
  | { kind: 'forbidden'; index: number; id: string }
  | { kind: 'missing_required'; id: string }
  | { kind: 'wrong_order'; expected: string[] };

export interface SeaValidation {
  valid: boolean;
  cost: number;
  issues: SeaIssue[];
  /** percurso já convertido para nós do grafo (detalhes viram a zona-mãe; repetições seguidas se fundem) */
  collapsed: string[];
  /** para cada item do jogador, o índice correspondente em `collapsed` (−1 se desconhecido) */
  map: number[];
}

/** Converte o percurso do jogador (origem, etapas, destino; IDs de entidades) para nós do grafo. */
export function collapseSea(g: SeaGraph, seq: string[]): { collapsed: string[]; map: number[]; unknown: number[] } {
  const collapsed: string[] = [];
  const map: number[] = [];
  const unknown: number[] = [];
  seq.forEach((id, i) => {
    const n = g.parent.get(id);
    if (!n) {
      unknown.push(i);
      map.push(-1);
      return;
    }
    if (collapsed[collapsed.length - 1] !== n) collapsed.push(n);
    map.push(collapsed.length - 1);
  });
  return { collapsed, map, unknown };
}

export function validateSeaRoute(g: SeaGraph, ch: SeaProblem, seq: string[]): SeaValidation {
  const { collapsed, map, unknown } = collapseSea(g, seq);
  const issues: SeaIssue[] = unknown.map((i) => ({ kind: 'unknown', index: i, id: seq[i] }));
  // índice do jogador que corresponde a cada nó do percurso convertido (o primeiro item que o gerou)
  const firstOf = (k: number) => map.indexOf(k);
  for (let k = 0; k + 1 < collapsed.length; k++) {
    if (!g.adjacent(collapsed[k], collapsed[k + 1])) issues.push({ kind: 'not_adjacent', index: firstOf(k + 1), a: collapsed[k], b: collapsed[k + 1] });
  }
  const forbidden = new Set(ch.constraints.flatMap((c) => (c.type === 'forbid' ? c.nodes : [])));
  collapsed.forEach((n, k) => {
    if (forbidden.has(n)) issues.push({ kind: 'forbidden', index: firstOf(k), id: n });
  });
  for (const c of ch.constraints) {
    if (c.type !== 'require') continue;
    for (const n of c.nodes) if (!collapsed.slice(1, -1).includes(n)) issues.push({ kind: 'missing_required', id: n });
    if (c.ordered && c.nodes.every((n) => collapsed.includes(n))) {
      let pos = 0;
      let ok = true;
      for (const n of c.nodes) {
        const at = collapsed.indexOf(n, pos);
        if (at < 0) { ok = false; break; }
        pos = at + 1;
      }
      if (!ok) issues.push({ kind: 'wrong_order', expected: c.nodes });
    }
  }
  return { valid: issues.length === 0, cost: Math.max(0, collapsed.length - 1), issues, collapsed, map };
}
