// Grafo marítimo curado (PRD §3.3): zonas (oceanos por bacia, mares, golfos) e conectores (estreitos, canais).
// Separado do grafo terrestre. Custo = número de transições entre nós do grafo, nunca distância náutica.
// Corpos d'água menores ("details") são aceitos como detalhamento opcional e contam como a zona-mãe.

export type LonLat = [number, number];

export interface SeaNodeData {
  id: string;
  kind: 'zone' | 'connector';
  anchor?: LonLat;
  point?: LonLat;
  endpoint?: boolean;
  regions?: string[];
  details?: string[];
  coast?: string[];
}

export interface SeaEdgeData {
  a: string;
  b: string;
  gates?: LonLat[];
}

export interface SeaGraphData {
  version: string;
  sources: { title: string; organization?: string; url: string; accessed?: string; supports?: string }[];
  nodes: SeaNodeData[];
  edges: SeaEdgeData[];
}

export type SeaConstraint =
  | { type: 'forbid'; nodes: string[] }
  | { type: 'require'; nodes: string[]; ordered: boolean };

export interface SeaProblem {
  origin: string;
  destination: string;
  constraints: SeaConstraint[];
}

const R = 6371;
export function haversine(a: LonLat, b: LonLat): number {
  const toRad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * toRad;
  const dLon = (b[0] - a[0]) * toRad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * toRad) * Math.cos(b[1] * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export class SeaGraph {
  readonly version: string;
  readonly data: SeaGraphData;
  readonly nodes: SeaNodeData[];
  readonly index = new Map<string, number>();
  readonly adj: number[][];
  /** id de qualquer entidade aceita (zona, conector ou detalhe) → id do nó do grafo */
  readonly parent = new Map<string, string>();
  private gatesByPair = new Map<string, LonLat[]>();

  constructor(data: SeaGraphData) {
    this.data = data;
    this.version = data.version;
    this.nodes = data.nodes;
    data.nodes.forEach((n, i) => {
      if (this.index.has(n.id)) throw new Error(`nó marítimo duplicado: ${n.id}`);
      this.index.set(n.id, i);
      this.parent.set(n.id, n.id);
    });
    for (const n of data.nodes) {
      for (const d of n.details ?? []) {
        if (this.parent.has(d)) throw new Error(`detalhe marítimo duplicado: ${d}`);
        this.parent.set(d, n.id);
      }
    }
    this.adj = data.nodes.map(() => []);
    for (const e of data.edges) {
      const a = this.index.get(e.a);
      const b = this.index.get(e.b);
      if (a === undefined || b === undefined) throw new Error(`aresta marítima com nó inexistente: ${e.a}–${e.b}`);
      if (this.adj[a].includes(b)) throw new Error(`aresta marítima repetida: ${e.a}–${e.b}`);
      this.adj[a].push(b);
      this.adj[b].push(a);
      const na = this.nodes[a];
      const nb = this.nodes[b];
      const gates = na.kind === 'connector' ? [na.point!] : nb.kind === 'connector' ? [nb.point!] : e.gates ?? [];
      if (!gates.length) throw new Error(`aresta marítima sem ponto de divisa: ${e.a}–${e.b}`);
      this.gatesByPair.set(this.key(a, b), gates);
    }
  }

  private key(a: number, b: number) {
    return a < b ? `${a}|${b}` : `${b}|${a}`;
  }

  idx(id: string): number {
    const i = this.index.get(id);
    if (i === undefined) throw new Error(`nó marítimo inexistente: ${id}`);
    return i;
  }

  node(id: string): SeaNodeData {
    return this.nodes[this.idx(id)];
  }

  has(id: string) {
    return this.index.has(id);
  }

  adjacent(a: string, b: string): boolean {
    const ia = this.index.get(a);
    const ib = this.index.get(b);
    return ia !== undefined && ib !== undefined && this.adj[ia].includes(ib);
  }

  gates(a: number, b: number): LonLat[] {
    return this.gatesByPair.get(this.key(a, b)) ?? [];
  }

  /** Ponto representativo do nó (âncora da zona ou ponto do conector). */
  pos(i: number): LonLat {
    const n = this.nodes[i];
    return (n.kind === 'connector' ? n.point : n.anchor) ?? n.point ?? n.anchor ?? [0, 0];
  }

  /** Todas as entidades aceitas no combobox: nós e detalhes. */
  allEntityIds(): string[] {
    return [...this.parent.keys()];
  }

  endpoints(region?: string): string[] {
    return this.nodes
      .filter((n) => n.endpoint && (!region || region === 'region:mundo' || (n.regions ?? []).some((r) => `region:${r}` === region)))
      .map((n) => n.id);
  }

  isOcean(id: string) {
    return id.startsWith('ocean:');
  }
}

// ---------- busca com restrições ----------
// Estado = (nó, progresso nas passagens obrigatórias). Obrigatórias sem ordem: máscara de bits; com ordem: contador.

interface Compiled {
  o: number;
  d: number;
  forbidden: Set<number>;
  req: number[];
  ordered: boolean;
  full: number;
}

function compile(g: SeaGraph, p: SeaProblem): Compiled | null {
  const forbidden = new Set<number>();
  let req: string[] = [];
  let ordered = false;
  for (const c of p.constraints) {
    if (c.type === 'forbid') c.nodes.forEach((n) => forbidden.add(g.idx(n)));
    else {
      req = req.concat(c.nodes);
      ordered = ordered || c.ordered;
    }
  }
  const o = g.idx(p.origin);
  const d = g.idx(p.destination);
  if (forbidden.has(o) || forbidden.has(d)) return null;
  const reqIdx = req.map((n) => g.idx(n));
  if (reqIdx.some((r) => forbidden.has(r))) return null;
  return { o, d, forbidden, req: reqIdx, ordered, full: ordered ? reqIdx.length : (1 << reqIdx.length) - 1 };
}

function advance(c: Compiled, state: number, node: number): number {
  if (!c.req.length) return 0;
  if (c.ordered) return state < c.req.length && c.req[state] === node ? state + 1 : state;
  let s = state;
  c.req.forEach((r, k) => {
    if (r === node) s |= 1 << k;
  });
  return s;
}

const MASKS = (c: Compiled) => (c.ordered ? c.req.length + 1 : 1 << c.req.length);

/** BFS em camadas: distância (em transições) de cada estado a partir da origem. */
function bfs(g: SeaGraph, c: Compiled): Int32Array {
  const M = MASKS(c);
  const dist = new Int32Array(g.nodes.length * M).fill(-1);
  const s0 = advance(c, 0, c.o);
  const start = c.o * M + s0;
  dist[start] = 0;
  const q = [start];
  for (let h = 0; h < q.length; h++) {
    const cur = q[h];
    const u = Math.floor(cur / M);
    const st = cur % M;
    for (const v of g.adj[u]) {
      if (c.forbidden.has(v)) continue;
      const ns = advance(c, st, v);
      const k = v * M + ns;
      if (dist[k] >= 0) continue;
      dist[k] = dist[cur] + 1;
      q.push(k);
    }
  }
  return dist;
}

export interface SeaPath {
  cost: number;
  path: string[];
}

export function shortestSea(g: SeaGraph, p: SeaProblem): SeaPath | null {
  const all = optimalSeaPaths(g, p, 1);
  return all.paths.length ? { cost: all.cost, path: all.paths[0] } : null;
}

/** Todos os caminhos de custo mínimo (até `cap`). `complete` = false se o limite foi atingido. */
export function optimalSeaPaths(g: SeaGraph, p: SeaProblem, cap = 300): { cost: number; paths: string[][]; complete: boolean } {
  const c = compile(g, p);
  if (!c) return { cost: Infinity, paths: [], complete: true };
  const M = MASKS(c);
  const dist = bfs(g, c);
  const goal = c.d * M + c.full;
  if (dist[goal] < 0) return { cost: Infinity, paths: [], complete: true };
  const cost = dist[goal];
  const paths: string[][] = [];
  let complete = true;
  // reconstrução de trás para a frente: predecessores com distância exatamente uma camada menor
  const walk = (state: number, acc: number[]) => {
    if (paths.length >= cap) { complete = false; return; }
    const u = Math.floor(state / M);
    const st = state % M;
    if (dist[state] === 0) {
      paths.push([u, ...acc].map((i) => g.nodes[i].id));
      return;
    }
    for (const w of g.adj[u]) {
      if (c.forbidden.has(w)) continue;
      for (let ps = 0; ps < M; ps++) {
        const k = w * M + ps;
        if (dist[k] !== dist[state] - 1) continue;
        if (advance(c, ps, u) !== st) continue;
        walk(k, [u, ...acc]);
        if (paths.length >= cap) { complete = false; return; }
      }
    }
  };
  walk(goal, []);
  return { cost, paths, complete };
}

/** Nós presentes em todos os caminhos ótimos (gargalos), sem origem e destino. */
export function seaChokepoints(g: SeaGraph, p: SeaProblem): string[] {
  const all = optimalSeaPaths(g, p, 300);
  if (!all.paths.length || !all.complete) return [];
  const [first, ...rest] = all.paths;
  return first.slice(1, -1).filter((n) => rest.every((r) => r.includes(n)));
}

// ---------- plausibilidade geográfica (não é distância náutica) ----------
// Para não publicar desafios em que o caminho com menos transições seja um contorno absurdo (ex.: dar a volta na
// África para ir do Mar do Norte ao Mar da China), estimamos um comprimento grosseiro pelos pontos de divisa.

/** Comprimento aproximado de um caminho: âncora da origem → divisas → âncora do destino (melhor escolha de divisas). */
export function pathKm(g: SeaGraph, path: string[]): number {
  const idx = path.map((id) => g.idx(id));
  if (idx.length < 2) return 0;
  let prev: { p: LonLat; km: number }[] = [{ p: g.pos(idx[0]), km: 0 }];
  for (let k = 0; k + 1 < idx.length; k++) {
    const gates = g.gates(idx[k], idx[k + 1]);
    prev = gates.map((gp) => ({ p: gp, km: Math.min(...prev.map((x) => x.km + haversine(x.p, gp))) }));
  }
  const end = g.pos(idx[idx.length - 1]);
  return Math.min(...prev.map((x) => x.km + haversine(x.p, end)));
}

/** Menor comprimento aproximado entre todos os percursos válidos (Dijkstra sobre nó × divisa × progresso). */
export function minSeaKm(g: SeaGraph, p: SeaProblem): number {
  const c = compile(g, p);
  if (!c) return Infinity;
  type St = { node: number; st: number; pos: LonLat; km: number };
  const best = new Map<string, number>();
  const heap: St[] = [{ node: c.o, st: advance(c, 0, c.o), pos: g.pos(c.o), km: 0 }];
  const keyOf = (s: St) => `${s.node}|${s.st}|${s.pos[0]},${s.pos[1]}`;
  let answer = Infinity;
  while (heap.length) {
    // fila de prioridade simples (grafo pequeno)
    let bi = 0;
    for (let i = 1; i < heap.length; i++) if (heap[i].km < heap[bi].km) bi = i;
    const s = heap.splice(bi, 1)[0];
    if (s.km >= answer) break;
    const k = keyOf(s);
    if ((best.get(k) ?? Infinity) < s.km) continue;
    if (s.node === c.d && s.st === c.full) {
      answer = Math.min(answer, s.km + haversine(s.pos, g.pos(c.d)));
      continue;
    }
    for (const v of g.adj[s.node]) {
      if (c.forbidden.has(v)) continue;
      const ns = advance(c, s.st, v);
      for (const gp of g.gates(s.node, v)) {
        const n: St = { node: v, st: ns, pos: gp, km: s.km + haversine(s.pos, gp) };
        const nk = keyOf(n);
        if ((best.get(nk) ?? Infinity) <= n.km) continue;
        best.set(nk, n.km);
        heap.push(n);
      }
    }
  }
  return answer;
}

/** Todos os caminhos ótimos são geograficamente razoáveis (no máximo `tol` acima do menor comprimento possível)? */
export function plausible(g: SeaGraph, p: SeaProblem, tol = 0.3): boolean {
  const all = optimalSeaPaths(g, p, 300);
  if (!all.paths.length || !all.complete) return false;
  const kmin = minSeaKm(g, p);
  if (!Number.isFinite(kmin)) return false;
  return all.paths.every((path) => pathKm(g, path) <= kmin * (1 + tol) + 300);
}
