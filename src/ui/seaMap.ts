// Desenho da travessia marítima: cada nó do grafo vira as feições do Natural Earth (zona + detalhes) e, se for
// estreito ou canal, também um ponto (estreitos são finos demais para enxergar no globo inteiro).
import type { Feature, Geometry } from 'geojson';
import { loadPhysical } from '../data/loader';
import type { SeaGraph } from '../engine/seaGraph';
import type { PhysState } from '../map/GameMap';

export type BBox = [number, number, number, number];

let byIdPromise: Promise<Map<string, Feature<Geometry>[]>> | null = null;
function featuresById(): Promise<Map<string, Feature<Geometry>[]>> {
  if (!byIdPromise) {
    byIdPromise = loadPhysical().then((p) => {
      const m = new Map<string, Feature<Geometry>[]>();
      for (const fc of [p.marine, p.rivers]) for (const f of fc.features) {
        const id = String(f.properties?.id);
        if (!m.has(id)) m.set(id, []);
        m.get(id)!.push(f as Feature<Geometry>);
      }
      return m;
    });
  }
  return byIdPromise;
}

/** Feições para um conjunto de nós com estado; a prioridade segue a ordem de inserção no Map (o último vence). */
export async function seaFeatures(g: SeaGraph, states: Map<string, PhysState>, markAnchors: string[] = []): Promise<Feature<Geometry>[]> {
  const byId = await featuresById();
  const polys: Feature<Geometry>[] = [];
  const points: Feature<Geometry>[] = [];
  for (const [id, s] of states) {
    if (!g.has(id)) continue;
    const n = g.node(id);
    for (const fid of [id, ...(n.details ?? [])]) {
      for (const f of byId.get(fid) ?? []) polys.push({ ...f, properties: { ...f.properties, s } });
    }
    if (n.kind === 'connector' && n.point) points.push({ type: 'Feature', properties: { id, s }, geometry: { type: 'Point', coordinates: n.point } });
    else if (markAnchors.includes(id) && n.anchor) points.push({ type: 'Feature', properties: { id, s }, geometry: { type: 'Point', coordinates: n.anchor } });
  }
  // zonas grandes por baixo, pontos por cima
  return [...polys, ...points];
}

/** Enquadra os nós: retângulo quando cabe; senão olha para o meio com o globo inteiro. */
export function frameSea(m: { fit: (b: BBox[], p?: number) => void; lookAt: (c: [number, number], z?: number) => void }, g: SeaGraph, ids: string[], pad = 6) {
  const b = seaBox(g, ids, pad);
  if (!b) return;
  if (b[2] - b[0] > 150) m.lookAt([(b[0] + b[2]) / 2, Math.max(-50, Math.min(50, (b[1] + b[3]) / 2))], 0.6);
  else m.fit([b], 30);
}

/** Retângulo que envolve os pontos representativos dos nós, tratando o antimeridiano (Bering, Pacífico). */
export function seaBox(g: SeaGraph, ids: string[], pad = 6): BBox | null {
  const pts = ids.filter((id) => g.has(id)).map((id) => g.pos(g.idx(id)));
  if (!pts.length) return null;
  let lons = pts.map((p) => p[0]);
  if (Math.max(...lons) - Math.min(...lons) > 180) lons = lons.map((x) => (x < 0 ? x + 360 : x));
  const lats = pts.map((p) => p[1]);
  return [Math.min(...lons) - pad, Math.max(-80, Math.min(...lats) - pad), Math.max(...lons) + pad, Math.min(84, Math.max(...lats) + pad)];
}
