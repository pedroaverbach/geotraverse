// Mapa de resposta das perguntas: decide quais perguntas ganham mapa, o que destacar e como enquadrar.
// A pergunta ganha mapa quando todas as respostas aceitas têm desenho (país, território, exclave, dependência,
// feição física ou ponto). Antes da confirmação o mapa mostra só o contexto citado no enunciado e as escolhas
// do jogador; depois, acertos (magenta), o que faltou (azul tracejado) e o que estava errado (laranja).
import type { Feature, Geometry } from 'geojson';
import type { LandGraph } from '../engine/landGraph';
import { normalize } from '../engine/search';
import type { Entity, Question } from '../engine/types';
import type { Highlight } from '../map/GameMap';

export type BBox = [number, number, number, number];

export type MapRef =
  | { kind: 'jur'; jur: string }
  | { kind: 'cluster'; cluster: string }
  | { kind: 'unit'; unit: string }
  | { kind: 'phys'; id: string }
  | { kind: 'point'; id: string; coords: [number, number] };

export function mapRefOf(e: Entity | undefined): MapRef | null {
  if (!e) return null;
  if (e.type === 'country' || e.type === 'territory') return { kind: 'jur', jur: e.jurisdiction ?? e.id.split(':')[1] };
  if (e.type === 'territorial_component' && e.cluster) return { kind: 'cluster', cluster: e.cluster };
  if (e.type === 'dependency' && e.geometry_ref?.unit) return { kind: 'unit', unit: e.geometry_ref.unit };
  if (e.geometry_ref?.layer === 'point' && e.geometry_ref.coordinates) return { kind: 'point', id: e.id, coords: e.geometry_ref.coordinates };
  if (e.geometry_ref?.layer === 'physical') return { kind: 'phys', id: e.id };
  return null;
}

/** A pergunta (de texto, com respostas desenháveis) ganha mapa de resposta? */
export function hasAnswerMap(q: Question, byId: Map<string, Entity>): boolean {
  if (q.format !== 'text' || q.answer_type === 'year') return false;
  const all = [q.correct_entity_ids ?? [], ...(q.accepted_alternatives ?? [])].flat();
  return all.length > 0 && all.every((id) => mapRefOf(byId.get(id)) !== null);
}

/** Entidades de contexto citadas pelo nome no enunciado (nunca as respostas). */
export function mentionedContext(q: Question, byId: Map<string, Entity>): string[] {
  const answers = new Set([q.correct_entity_ids ?? [], ...(q.accepted_alternatives ?? [])].flat());
  const text = ` ${normalize(q.prompt)} `;
  const out: string[] = [];
  for (const id of q.entity_ids ?? []) {
    if (answers.has(id)) continue;
    const e = byId.get(id);
    if (!mapRefOf(e)) continue;
    const names = [e!.name, ...(e!.aliases ?? []).map((a) => (typeof a === 'string' ? a : a.alias))].filter((n) => n && n.length >= 4);
    if (names.some((n) => text.includes(` ${normalize(n)} `) || text.includes(` ${normalize(n)},`) || text.includes(` ${normalize(n)}.`) || text.includes(` ${normalize(n)}?`))) out.push(id);
  }
  return out;
}

export interface AnswerLayers {
  countries: Highlight;
  /** ids de feições físicas e o estado de cada uma (cor) */
  phys: Map<string, PhysState>;
  points: Feature<Geometry>[];
}
export type PhysState = 'sel' | 'ctx' | 'miss' | 'bad';

export function emptyLayers(): AnswerLayers {
  return { countries: { jurs: [], clusters: [], units: [] }, phys: new Map(), points: [] };
}

/** Distribui ids entre as camadas do mapa (países por jurisdição/componente/unidade; físicas; pontos). */
export function addToLayers(l: AnswerLayers, ids: string[], byId: Map<string, Entity>, state: PhysState) {
  for (const id of ids) {
    const r = mapRefOf(byId.get(id));
    if (!r) continue;
    if (r.kind === 'jur') l.countries.jurs!.push(r.jur);
    else if (r.kind === 'cluster') l.countries.clusters!.push(r.cluster);
    else if (r.kind === 'unit') l.countries.units!.push(r.unit);
    else if (r.kind === 'phys') l.phys.set(r.id, state);
    else l.points.push({ type: 'Feature', properties: { id: r.id, s: state }, geometry: { type: 'Point', coordinates: r.coords } });
  }
}

// ---------- enquadramento ----------
const span = (b: BBox) => b[2] - b[0];

function clusterBox(g: LandGraph, cid: string): BBox | null {
  const c = g.clusters.get(cid);
  if (!c) return null;
  // componentes que cruzam o antimeridiano (Rússia, Fiji...) viram uma janela em torno do centro
  if (span(c.bbox) > 180) return [c.centroid[0] - 30, c.bbox[1], c.centroid[0] + 30, c.bbox[3]];
  return c.bbox;
}

export function geometryBox(geom: Geometry): BBox | null {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const walk = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === 'number') {
      const [x, y] = c as number[];
      if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y;
    } else if (Array.isArray(c)) c.forEach(walk);
  };
  if (geom.type === 'GeometryCollection') geom.geometries.forEach((g2) => walk((g2 as { coordinates?: unknown }).coordinates));
  else walk((geom as { coordinates: unknown }).coordinates);
  return Number.isFinite(w) ? [w, s, e, n] : null;
}

/** Retângulo de cada id; feições enormes (oceanos) ficam de fora do enquadramento para não afastar demais a câmera. */
export function boxesOf(ids: string[], g: LandGraph, byId: Map<string, Entity>, physBoxes: Map<string, BBox>): BBox[] {
  const out: BBox[] = [];
  for (const id of ids) {
    const r = mapRefOf(byId.get(id));
    if (!r) continue;
    let b: BBox | null = null;
    if (r.kind === 'jur') {
      const j = g.jurisdictions.get(r.jur);
      const main = j?.clusters.find((c) => g.clusters.get(c)?.main) ?? j?.clusters[0];
      b = main ? clusterBox(g, main) : null;
    } else if (r.kind === 'cluster') b = clusterBox(g, r.cluster);
    else if (r.kind === 'point') b = [r.coords[0] - 1.5, r.coords[1] - 1.5, r.coords[0] + 1.5, r.coords[1] + 1.5];
    else if (r.kind === 'phys') b = physBoxes.get(r.id) ?? null;
    if (b && span(b) <= 70 && b[3] - b[1] <= 50) out.push(b);
  }
  return out;
}

/** União dos retângulos com folga, para o enquadramento não denunciar a resposta pelo recorte exato. */
export function looseUnion(boxes: BBox[], margin = 0.25, minW = 16, minH = 10): BBox | null {
  if (!boxes.length) return null;
  let [w, s, e, n] = boxes[0];
  for (const b of boxes) { w = Math.min(w, b[0]); s = Math.min(s, b[1]); e = Math.max(e, b[2]); n = Math.max(n, b[3]); }
  const cx = (w + e) / 2, cy = (s + n) / 2;
  const hw = Math.max((e - w) * (1 + 2 * margin), minW) / 2;
  const hh = Math.max((n - s) * (1 + 2 * margin), minH) / 2;
  return [cx - hw, Math.max(-85, cy - hh), cx + hw, Math.min(85, cy + hh)];
}

export type { LandGraph };
