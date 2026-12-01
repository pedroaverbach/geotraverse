// Caminho mínimo condicionado: BFS em estados (componente, progresso das passagens obrigatórias).
// Não concatena caminhos mínimos: as exigências fazem parte do estado (PRD §3.2).
import type { LandGraph } from './landGraph';
import type { Endpoint, LandConstraint } from './types';

export interface Problem {
  origin: Endpoint;
  destination: Endpoint;
  constraints: LandConstraint[];
}

export interface Requirement {
  label: string;
  members: Set<string>;
  /** Se definido, só estes componentes satisfazem a exigência (ex.: território principal de uma sub-região). */
  clusters?: Set<string>;
}

export interface CompiledProblem {
  forbidden: Set<string>;
  ordered: Requirement[]; // devem ser satisfeitas nesta ordem
  unordered: Requirement[]; // em qualquer ordem (máscara de bits)
  originIdx: number[];
  destIdx: number[];
  contradictions: string[];
}

export function compileProblem(g: LandGraph, p: Problem): CompiledProblem {
  const forbidden = new Set<string>();
  const ordered: Requirement[] = [];
  const unordered: Requirement[] = [];
  const contradictions: string[] = [];
  const endpoints = new Set([p.origin.jur, p.destination.jur]);
  for (const c of p.constraints) {
    if (c.type === 'forbid') {
      for (const j of c.jurisdictions) {
        if (endpoints.has(j)) contradictions.push(`origem/destino proibido: ${j}`);
        forbidden.add(j);
      }
    } else if (c.type === 'forbidSet') {
      for (const j of c.members) {
        if (endpoints.has(j)) {
          if (c.exemptEndpoints) continue;
          contradictions.push(`origem/destino pertence ao conjunto proibido: ${j}`);
        }
        forbidden.add(j);
      }
    } else if (c.type === 'require') {
      for (const j of c.jurisdictions) {
        const r = { label: g.jurName(j), members: new Set([j]) };
        if (c.ordered) ordered.push(r);
        else unordered.push(r);
      }
    } else if (c.type === 'requireRegion') {
      unordered.push({ label: c.label, members: new Set(c.members), clusters: c.clusters ? new Set(c.clusters) : undefined });
    }
  }
  for (const r of [...ordered, ...unordered]) {
    const allowed = [...r.members].filter((m) => !forbidden.has(m));
    if (!allowed.length) contradictions.push(`exigência impossível (todos proibidos): ${r.label}`);
  }
  return {
    forbidden,
    ordered,
    unordered,
    originIdx: g.allowedClusters(p.origin.jur, p.origin.cluster),
    destIdx: g.allowedClusters(p.destination.jur, p.destination.cluster),
    contradictions,
  };
}

const satisfies = (r: Requirement, jur: string, cluster?: string) =>
  r.members.has(jur) && (!r.clusters || (cluster !== undefined && r.clusters.has(cluster)));

/** Atualiza o progresso ao visitar um componente (jurisdição + componente). */
export function advance(cp: CompiledProblem, k: number, mask: number, jur: string, cluster?: string): [number, number] {
  while (k < cp.ordered.length && satisfies(cp.ordered[k], jur, cluster)) k++;
  cp.unordered.forEach((r, bit) => {
    if (satisfies(r, jur, cluster)) mask |= 1 << bit;
  });
  return [k, mask];
}

export interface PathResult {
  cost: number;
  path: number[]; // índices de componentes
}

export function shortestPath(g: LandGraph, p: Problem): PathResult | null {
  const cp = compileProblem(g, p);
  if (cp.contradictions.length) return null;
  return shortestCompiled(g, cp);
}

export function shortestCompiled(g: LandGraph, cp: CompiledProblem): PathResult | null {
  const K = cp.ordered.length + 1;
  const M = 1 << cp.unordered.length;
  const S = K * M;
  const n = g.clusterIds.length;
  const full = M - 1;
  const dist = new Int32Array(n * S).fill(-1);
  const parent = new Int32Array(n * S).fill(-1);
  const q: number[] = [];
  const dest = new Set(cp.destIdx);
  const enc = (c: number, k: number, m: number) => c * S + k * M + m;
  for (const o of cp.originIdx) {
    const [k, m] = advance(cp, 0, 0, g.jurOfIdx[o], g.clusterIds[o]);
    const s = enc(o, k, m);
    if (dist[s] === -1) {
      dist[s] = 0;
      q.push(s);
    }
  }
  for (let h = 0; h < q.length; h++) {
    const s = q[h];
    const c = Math.floor(s / S);
    const rem = s % S;
    const k = Math.floor(rem / M);
    const m = rem % M;
    if (dest.has(c) && k === K - 1 && m === full) {
      const path: number[] = [];
      for (let x = s; x !== -1; x = parent[x]) path.push(Math.floor(x / S));
      path.reverse();
      return { cost: dist[s], path };
    }
    for (const v of g.adj[c]) {
      const jv = g.jurOfIdx[v];
      if (cp.forbidden.has(jv)) continue;
      const [k2, m2] = advance(cp, k, m, jv, g.clusterIds[v]);
      const s2 = enc(v, k2, m2);
      if (dist[s2] !== -1) continue;
      dist[s2] = dist[s] + 1;
      parent[s2] = s;
      q.push(s2);
    }
  }
  return null;
}

/** Jurisdições intermediárias que aparecem em TODOS os caminhos ótimos (gargalos), via remoção uma a uma. */
export function chokepoints(g: LandGraph, p: Problem, optimal: PathResult): string[] {
  const inner = [...new Set(optimal.path.slice(1, -1).map((i) => g.jurOfIdx[i]))].filter(
    (j) => j !== p.origin.jur && j !== p.destination.jur,
  );
  const out: string[] = [];
  for (const j of inner) {
    const r = shortestPath(g, { ...p, constraints: [...p.constraints, { type: 'forbid', jurisdictions: [j] }] });
    if (!r || r.cost > optimal.cost) out.push(j);
  }
  return out;
}
