import fs from 'node:fs';
import path from 'node:path';
import { LandGraph } from '../src/engine/landGraph';
import { Regions, type RegionsData } from '../src/engine/regions';
import type { LandChallenge, LandGraphData, Selection } from '../src/engine/types';

const ROOT = path.resolve(__dirname, '..');
export const readJSON = <T>(p: string): T => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8')) as T;

let cached: { g: LandGraph; regions: Regions } | null = null;
export function realGraph() {
  if (!cached) {
    const g = new LandGraph(readJSON<LandGraphData>('public/data/land-graph.json'));
    const regions = new Regions(readJSON<RegionsData>('data/policy/regions.json'), g);
    cached = { g, regions };
  }
  return cached;
}

/** Grafo sintético a partir de uma lista de arestas "A1-B1" (cluster = JUR#n). */
export function syntheticGraph(edges: string[], extraClusters: string[] = []): LandGraph {
  const clusterIds = new Set<string>(extraClusters);
  const es = edges.map((e) => {
    const [a, b] = e.split('-');
    clusterIds.add(a);
    clusterIds.add(b);
    return { a, b, km: 10 };
  });
  const clusters = [...clusterIds].map((id) => ({
    id, jur: id.split('#')[0], name: id, aliases: [], named: false, main: id.endsWith('#0'),
    area_km2: 1, bbox: [0, 0, 1, 1] as [number, number, number, number], centroid: [0, 0] as [number, number],
  }));
  const jurs = [...new Set(clusters.map((c) => c.jur))].map((j) => ({
    id: j, name: j, status: 'sovereign' as const, subunits: [j], clusters: clusters.filter((c) => c.jur === j).map((c) => c.id),
    landNeighbors: 1, regionUN: 'Test', subregion: 'Test',
  }));
  return new LandGraph({
    version: 'test', policyVersion: 't', dataset: { name: 't', version: 't', url: '', license: '' },
    jurisdictions: jurs, clusters, edges: es, internalLinks: [], excludedUnits: [],
  });
}

export function challenge(origin: string, destination: string, constraints: LandChallenge['constraints'] = [], d1 = 0): LandChallenge {
  return {
    id: 't', kind: 'land', seed: 1, graphVersion: 'test', level: 3, region: 'region:mundo',
    origin: { jur: origin }, destination: { jur: destination }, constraints, d0: 0, d1, optimalPath: [],
    signature: '', createdAt: '',
  };
}

export const sel = (...jurs: string[]): Selection[] => jurs.map((j) => ({ jur: j, entityId: `country:${j}` }));
