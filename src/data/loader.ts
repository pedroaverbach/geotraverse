// Carrega os dados empacotados (public/data). Nada depende de API externa durante o jogo.
import { feature } from 'topojson-client';
import type { FeatureCollection, Geometry } from 'geojson';
import type { Topology, GeometryCollection } from 'topojson-specification';
import { LandGraph } from '../engine/landGraph';
import { Regions, type RegionsData } from '../engine/regions';
import { EntityIndex } from '../engine/search';
import { SeaGraph, type SeaGraphData } from '../engine/seaGraph';
import type { Entity, LandGraphData, LinearRoute, MembershipSet, Question } from '../engine/types';
import regionsData from '../../data/policy/regions.json';
import seaGraphData from '../../data/policy/sea-graph.json';

export type FC = FeatureCollection<Geometry, Record<string, unknown>>;

export interface BaseGeo {
  countries: FC;
  land: FC;
  lakes: FC;
}

export interface GameData {
  graph: LandGraph;
  /** grafo marítimo curado e a busca restrita aos corpos d'água dele (combobox da travessia marítima) */
  sea: SeaGraph;
  seaIndex: EntityIndex;
  regions: Regions;
  entities: Entity[];
  entityById: Map<string, Entity>;
  index: EntityIndex;
  routes: LinearRoute[];
  questions: Question[];
  sets: MembershipSet[];
  base: BaseGeo;
  manifest: { generatedAt: string; graphVersion: string };
  contentVersion: string;
}

const url = (f: string) => `${import.meta.env.BASE_URL}data/${f}`;

async function getJSON<T>(f: string): Promise<T> {
  const r = await fetch(url(f));
  if (!r.ok) throw new Error(`Falha ao carregar ${f} (${r.status})`);
  return (await r.json()) as T;
}

function topoToFC(topo: Topology, name: string): FC {
  return feature(topo, topo.objects[name] as GeometryCollection) as unknown as FC;
}

export async function loadGameData(): Promise<GameData> {
  const [graphData, baseTopo, routes, catalog, content, manifest] = await Promise.all([
    getJSON<LandGraphData>('land-graph.json'),
    getJSON<Topology>('base.topo.json'),
    getJSON<{ routes: LinearRoute[] }>('linear-routes.json'),
    getJSON<{ entities: Entity[] }>('catalog.json'),
    getJSON<{ version: string; questions: Question[]; sets: MembershipSet[] }>('content.json').catch(() => ({ version: 'vazio', questions: [], sets: [] })),
    getJSON<{ generatedAt: string; graphVersion: string }>('manifest.json'),
  ]);
  const graph = new LandGraph(graphData);
  const regions = new Regions(regionsData as RegionsData, graph);
  const entities = catalog.entities;
  const entityById = new Map(entities.map((e) => [e.id, e]));
  addDisambiguation(entities, graph);
  const sea = new SeaGraph(seaGraphData as unknown as SeaGraphData);
  const seaIds = new Set(sea.allEntityIds());
  return {
    graph,
    sea,
    seaIndex: new EntityIndex(entities.filter((e) => seaIds.has(e.id))),
    regions,
    entities,
    entityById,
    index: new EntityIndex(entities),
    routes: routes.routes,
    questions: content.questions,
    sets: content.sets,
    base: { countries: topoToFC(baseTopo, 'countries'), land: topoToFC(baseTopo, 'land'), lakes: topoToFC(baseTopo, 'lakes') },
    manifest,
    contentVersion: content.version,
  };
}

/** Homônimos: acrescenta desambiguação mínima (tipo + continente aproximado quando disponível). */
function addDisambiguation(entities: Entity[], graph: LandGraph) {
  const byKey = new Map<string, Entity[]>();
  for (const e of entities) {
    const k = `${e.type}|${e.name.toLowerCase()}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k)!.push(e);
  }
  for (const list of byKey.values()) {
    if (list.length < 2) continue;
    for (const e of list) {
      if (e.disambig) continue;
      if (e.jurisdiction) e.disambig = graph.jurName(e.jurisdiction);
      else if (e.region_ids?.length) e.disambig = e.region_ids[0].replace('region:', '').replace(/-/g, ' ');
    }
  }
}

let physicalPromise: Promise<Record<string, FC>> | null = null;
/** Geometria física (rios, lagos, regiões, mares) — carregada só quando uma pergunta precisa. */
export function loadPhysical(): Promise<Record<string, FC>> {
  if (!physicalPromise) {
    physicalPromise = getJSON<Topology>('physical.topo.json').then((topo) => ({
      rivers: topoToFC(topo, 'rivers'),
      lakes: topoToFC(topo, 'lakes'),
      regions: topoToFC(topo, 'regions'),
      marine: topoToFC(topo, 'marine'),
    }));
  }
  return physicalPromise;
}
