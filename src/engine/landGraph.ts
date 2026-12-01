// Grafo de componentes territoriais: nós = componentes conectados (clusters), arestas = fronteiras.
import type { ClusterData, JurisdictionData, LandGraphData } from './types';

export class LandGraph {
  readonly version: string;
  readonly data: LandGraphData;
  readonly jurisdictions = new Map<string, JurisdictionData>();
  readonly clusters = new Map<string, ClusterData>();
  readonly clusterIds: string[];
  readonly index = new Map<string, number>();
  readonly adj: number[][];
  readonly jurOfIdx: string[];
  readonly clustersOfJur = new Map<string, number[]>();
  readonly edgeKm = new Map<string, number>();

  constructor(data: LandGraphData) {
    this.data = data;
    this.version = data.version;
    for (const j of data.jurisdictions) this.jurisdictions.set(j.id, j);
    this.clusterIds = data.clusters.map((c) => c.id);
    data.clusters.forEach((c, i) => {
      this.clusters.set(c.id, c);
      this.index.set(c.id, i);
      if (!this.clustersOfJur.has(c.jur)) this.clustersOfJur.set(c.jur, []);
      this.clustersOfJur.get(c.jur)!.push(i);
    });
    this.jurOfIdx = data.clusters.map((c) => c.jur);
    this.adj = data.clusters.map(() => []);
    for (const e of data.edges) {
      const a = this.index.get(e.a);
      const b = this.index.get(e.b);
      if (a === undefined || b === undefined) throw new Error(`aresta com componente desconhecido: ${e.a}–${e.b}`);
      this.adj[a].push(b);
      this.adj[b].push(a);
      this.edgeKm.set(`${e.a}|${e.b}`, e.km);
      this.edgeKm.set(`${e.b}|${e.a}`, e.km);
    }
  }

  jurName(id: string): string {
    return this.jurisdictions.get(id)?.name ?? id;
  }

  clusterName(id: string): string {
    return this.clusters.get(id)?.name ?? id;
  }

  /** Índices dos componentes de uma jurisdição (ou de um componente específico). */
  allowedClusters(jur: string, cluster?: string): number[] {
    if (cluster) {
      const i = this.index.get(cluster);
      return i === undefined ? [] : [i];
    }
    return this.clustersOfJur.get(jur) ?? [];
  }

  areClustersAdjacent(a: number, b: number): boolean {
    return this.adj[a].includes(b);
  }

  /** Jurisdições vizinhas (por qualquer componente). */
  jurNeighbors(jur: string): string[] {
    const out = new Set<string>();
    for (const i of this.clustersOfJur.get(jur) ?? []) for (const n of this.adj[i]) out.add(this.jurOfIdx[n]);
    return [...out];
  }

  jurAdjacent(a: string, b: string): boolean {
    return this.jurNeighbors(a).includes(b);
  }

  /** Jurisdições com pelo menos uma fronteira terrestre. */
  landJurisdictions(): string[] {
    return [...this.jurisdictions.values()].filter((j) => j.landNeighbors > 0).map((j) => j.id);
  }

  /** BFS simples (sem restrições) a partir de um conjunto de componentes; retorna distância por componente. */
  bfsFrom(sources: number[], blocked?: Set<string>): Int32Array {
    const dist = new Int32Array(this.clusterIds.length).fill(-1);
    const q: number[] = [];
    for (const s of sources) {
      if (dist[s] === -1) {
        dist[s] = 0;
        q.push(s);
      }
    }
    for (let h = 0; h < q.length; h++) {
      const u = q[h];
      for (const v of this.adj[u]) {
        if (dist[v] !== -1) continue;
        if (blocked?.has(this.jurOfIdx[v])) continue;
        dist[v] = dist[u] + 1;
        q.push(v);
      }
    }
    return dist;
  }

  /** Distância mínima (em fronteiras) entre duas jurisdições, sem restrições. -1 se desconectadas. */
  jurDistance(a: string, b: string): number {
    const d = this.bfsFrom(this.allowedClusters(a));
    let best = -1;
    for (const i of this.allowedClusters(b)) if (d[i] >= 0 && (best < 0 || d[i] < best)) best = d[i];
    return best;
  }
}
