// Catálogo de entidades (países, territórios, componentes e acidentes físicos do Natural Earth).
// Cada entidade tem ID estável, nome em pt-BR, aliases e referência de geometria.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, BUILD, shpToGeoJSON, readJSON } from './build-land.mjs';
import { round } from './lib/geo.mjs';

export const slug = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const NE_SOURCE = { title: 'Natural Earth 1:10m', organization: 'Natural Earth', url: 'https://www.naturalearthdata.com/', license: 'Domínio público' };

const REGION_FEATURECLA = {
  'Range/mtn': 'mountain_range', Desert: 'desert', Plateau: 'plateau', 'Pen/cape': 'peninsula', Peninsula: 'peninsula',
  Island: 'island', 'Island group': 'archipelago', Basin: 'basin', Plain: 'plain', Delta: 'delta', Valley: 'valley',
  Wetlands: 'wetland', Lowland: 'lowland', Isthmus: 'isthmus', Gorge: 'gorge', Tundra: 'tundra', Foothills: 'foothills',
  Depression: 'depression', Geoarea: 'geoarea', Coast: 'coast',
};
const MARINE_FEATURECLA = {
  ocean: 'ocean', sea: 'sea', gulf: 'gulf', bay: 'bay', strait: 'strait', channel: 'channel', sound: 'sound',
  fjord: 'fjord', lagoon: 'lagoon', reef: 'reef', inlet: 'inlet', generic: 'water_body', river: 'estuary',
};

function aliasList(...vals) {
  const out = [];
  for (const v of vals.flat()) {
    if (!v) continue;
    if (typeof v === 'object') { out.push(v); continue; }
    for (const part of String(v).split(/[|;]/)) {
      const t = part.trim();
      if (t && t !== '-99') out.push(t);
    }
  }
  return out;
}

function uniqAliases(name, list) {
  const seen = new Set([name.toLowerCase()]);
  const out = [];
  for (const a of list) {
    const text = typeof a === 'object' ? a.alias : a;
    const k = text.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(typeof a === 'object' ? a : text);
  }
  return out;
}

const titleCase = (s) => (s && s === s.toUpperCase() ? s.toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase()) : s);

export function buildCatalog(graph) {
  const names = readJSON(path.join(ROOT, 'data/policy/names-ptbr.json'));
  const countriesFC = shpToGeoJSON('ne_10m_admin_0_countries_bra');
  const units = new Map(countriesFC.features.map((f) => [f.properties.ADM0_A3, f.properties]));
  const entities = [];
  const ids = new Set();
  const add = (e) => {
    if (ids.has(e.id)) throw new Error(`ID duplicado: ${e.id}`);
    ids.add(e.id);
    entities.push(e);
  };
  const regionId = (s) => (s ? `region:${slug(s)}` : null);

  // Jurisdições
  for (const j of graph.jurisdictions) {
    const nm = names.jurisdictions[j.id];
    const p = units.get(j.id) || {};
    add({
      id: `country:${j.id}`,
      type: j.status === 'special' ? 'territory' : 'country',
      name: j.name,
      aliases: uniqAliases(j.name, aliasList(nm?.aliases || [], p.NAME_PT, p.NAME_EN, p.NAME_ES, p.NAME_FR, p.NAME_LONG, p.FORMAL_EN, p.ADMIN, p.NAME_ALT, j.id)),
      region_ids: [regionId(j.regionUN), regionId(j.subregion)].filter(Boolean),
      geometry_ref: { layer: 'countries', jurisdiction: j.id },
      external_ids: { iso_a3: j.id, wikidata: j.wikidata || undefined },
      jurisdiction: j.id,
      status: j.status,
      statusLabel: j.statusLabel,
      sources: [NE_SOURCE],
    });
  }
  // Subunidades (dependências e territórios com unidade própria no dataset)
  for (const [code, nm] of Object.entries(names.subunits)) {
    const p = units.get(code);
    if (!p) continue;
    const jur = graph.jurisdictions.find((j) => j.subunits.includes(code));
    if (!jur || jur.id === code) continue;
    add({
      id: `territory:${code}`,
      type: 'dependency',
      name: nm.name,
      aliases: uniqAliases(nm.name, aliasList(nm.aliases, p.NAME_PT, p.NAME_EN, p.ADMIN)),
      region_ids: [regionId(p.REGION_UN), regionId(p.SUBREGION)].filter(Boolean),
      geometry_ref: { layer: 'countries', unit: code },
      jurisdiction: jur.id,
      sources: [NE_SOURCE],
    });
  }
  // Componentes territoriais nomeados (exclaves, enclaves, partes descontínuas)
  for (const c of graph.clusters) {
    if (!c.named) continue;
    add({
      id: `component:${c.id}`,
      type: 'territorial_component',
      name: c.name,
      aliases: uniqAliases(c.name, aliasList(c.aliases)),
      region_ids: [],
      geometry_ref: { layer: 'countries', cluster: c.id },
      jurisdiction: c.jur,
      cluster: c.id,
      sources: [NE_SOURCE],
    });
  }

  // Acidentes físicos
  const physFeatures = { rivers: [], lakes: [], regions: [], marine: [] };
  const physIds = new Map();
  const makeId = (type, nameEn, neId) => {
    let base = `${type}:${slug(nameEn)}`;
    if (!slug(nameEn)) base = `${type}:ne${neId}`;
    const n = (physIds.get(base) || 0) + 1;
    physIds.set(base, n);
    return n === 1 ? base : `${base}-${neId}`;
  };

  // Rios: agrupar segmentos pelo nome e unir os que se tocam (extremidades a < ~30 km).
  const rivers = shpToGeoJSON('ne_10m_rivers_lake_centerlines');
  const byName = new Map();
  for (const f of rivers.features) {
    const p = f.properties;
    if (!p.name) continue;
    const k = (p.name_en || p.name).toLowerCase();
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push(f);
  }
  const ends = (f) => {
    const g = f.geometry;
    const lines = g.type === 'LineString' ? [g.coordinates] : g.coordinates;
    return lines.flatMap((l) => [l[0], l[l.length - 1]]);
  };
  const riverGroups = new Map();
  for (const [k, list] of byName) {
    const parent = list.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const E = list.map(ends);
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
      if (E[a].some((pa) => E[b].some((pb) => Math.abs(pa[0] - pb[0]) < 0.3 && Math.abs(pa[1] - pb[1]) < 0.3))) parent[find(b)] = find(a);
    }
    list.forEach((f, i) => {
      const gk = `${k}|${find(i)}`;
      if (!riverGroups.has(gk)) riverGroups.set(gk, []);
      riverGroups.get(gk).push(f);
    });
  }
  // descartar grupos compostos só por linhas centrais de lago
  for (const [gk, list] of riverGroups) if (list.every((f) => f.properties.featurecla === 'Lake Centerline')) riverGroups.delete(gk);
  const sortedRiverKeys = [...riverGroups.keys()].sort((a, b) => {
    const na = Math.min(...riverGroups.get(a).map((f) => f.properties.ne_id));
    const nb = Math.min(...riverGroups.get(b).map((f) => f.properties.ne_id));
    return na - nb;
  });
  for (const k of sortedRiverKeys) {
    const fs_ = riverGroups.get(k);
    const p = fs_.reduce((a, b) => (a.properties.scalerank <= b.properties.scalerank ? a : b)).properties;
    const neId = Math.min(...fs_.map((f) => f.properties.ne_id));
    const type = p.featurecla === 'Canal' ? 'canal' : 'river';
    const id = makeId(type, p.name_en || p.name, neId);
    const name = p.name_pt || p.name;
    add({
      id, type, name,
      aliases: uniqAliases(name, aliasList(p.name, p.name_en, p.name_es, p.name_fr, p.name_alt)),
      region_ids: [], geometry_ref: { layer: 'physical', object: 'rivers', precision: '1:10m (linha central simplificada)' },
      external_ids: { ne_id: neId, wikidata: p.wikidataid || undefined }, scalerank: p.scalerank,
      sources: [NE_SOURCE],
    });
    for (const f of fs_) physFeatures.rivers.push({ type: 'Feature', properties: { id }, geometry: f.geometry });
  }

  // Lagos
  const lakes = shpToGeoJSON('ne_10m_lakes');
  for (const f of [...lakes.features].sort((a, b) => a.properties.ne_id - b.properties.ne_id)) {
    const p = f.properties;
    if (!p.name) continue;
    const type = p.featurecla === 'Reservoir' ? 'reservoir' : 'lake';
    const id = makeId(type, p.name_en || p.name, p.ne_id);
    const name = p.name_pt || p.name;
    add({
      id, type, name,
      aliases: uniqAliases(name, aliasList(p.name, p.name_en, p.name_es, p.name_fr, p.name_alt, p.name_abb, p.dam_name)),
      region_ids: [], geometry_ref: { layer: 'physical', object: 'lakes', precision: '1:10m' },
      external_ids: { ne_id: p.ne_id, wikidata: p.wikidataid || undefined }, scalerank: p.scalerank,
      sources: [NE_SOURCE],
    });
    physFeatures.lakes.push({ type: 'Feature', properties: { id }, geometry: f.geometry });
  }

  // Regiões físicas (cordilheiras, desertos, penínsulas, ilhas...)
  const regions = shpToGeoJSON('ne_10m_geography_regions_polys');
  for (const f of [...regions.features].sort((a, b) => a.properties.NE_ID - b.properties.NE_ID)) {
    const p = f.properties;
    const type = REGION_FEATURECLA[p.FEATURECLA];
    if (!type || !p.NAME) continue;
    const id = makeId(type, p.NAME_EN || p.NAME, p.NE_ID);
    const name = titleCase(p.NAME_PT || p.NAME);
    add({
      id, type, name,
      aliases: uniqAliases(name, aliasList(titleCase(p.NAME), p.NAME_EN, p.NAME_ES, p.NAME_FR, p.NAMEALT)),
      region_ids: [regionId(p.REGION), regionId(p.SUBREGION)].filter(Boolean),
      geometry_ref: { layer: 'physical', object: 'regions', precision: '1:10m (área aproximada)' },
      external_ids: { ne_id: p.NE_ID, wikidata: p.WIKIDATAID || undefined }, scalerank: p.SCALERANK,
      sources: [NE_SOURCE],
    });
    physFeatures.regions.push({ type: 'Feature', properties: { id }, geometry: f.geometry });
  }

  // Corpos d'água marinhos
  const marine = shpToGeoJSON('ne_10m_geography_marine_polys');
  for (const f of [...marine.features].sort((a, b) => a.properties.ne_id - b.properties.ne_id)) {
    const p = f.properties;
    const type = MARINE_FEATURECLA[p.featurecla];
    if (!type || !p.name) continue;
    const id = makeId(type, p.name_en || p.name, p.ne_id);
    const name = titleCase(p.name_pt || p.name);
    add({
      id, type, name,
      aliases: uniqAliases(name, aliasList(titleCase(p.name), p.name_en, p.name_es, p.name_fr, p.namealt)),
      region_ids: [], geometry_ref: { layer: 'physical', object: 'marine', precision: '1:10m (área aproximada, limites convencionais)' },
      external_ids: { ne_id: p.ne_id, wikidata: p.wikidataid || undefined }, scalerank: p.scalerank,
      sources: [NE_SOURCE],
    });
    physFeatures.marine.push({ type: 'Feature', properties: { id }, geometry: f.geometry });
  }

  // Pontos de elevação (montanhas): geometria pontual com precisão declarada
  const elev = shpToGeoJSON('ne_10m_geography_regions_elevation_points');
  for (const f of [...elev.features].sort((a, b) => a.properties.ne_id - b.properties.ne_id)) {
    const p = f.properties;
    if (!p.name) continue;
    const type = p.featurecla === 'mountain' ? 'peak' : p.featurecla === 'depression' ? 'depression_point' : p.featurecla === 'pass' ? 'pass' : null;
    if (!type) continue;
    const id = makeId(type, p.name_en || p.name, p.ne_id);
    const name = p.name_pt || p.name;
    const [lon, lat] = f.geometry.coordinates;
    add({
      id, type, name,
      aliases: uniqAliases(name, aliasList(p.name, p.name_en, p.name_es, p.name_fr, p.name_alt)),
      region_ids: [regionId(p.region), regionId(p.subregion)].filter(Boolean),
      geometry_ref: { layer: 'point', coordinates: [round(lon, 3), round(lat, 3)], precision: 'ponto aproximado (Natural Earth)' },
      elevation_m: p.elevation > -999 ? p.elevation : undefined,
      external_ids: { ne_id: p.ne_id, wikidata: p.wikidataid || undefined }, scalerank: p.scalerank,
      sources: [NE_SOURCE],
    });
  }

  // Correções de nome/aliases
  const ov = readJSON(path.join(ROOT, 'data/policy/physical-overrides.json')).entities;
  for (const e of entities) {
    const o = ov[e.id];
    if (!o) continue;
    if (o.type) e.type = o.type; // ex.: canais que o Natural Earth classifica como rio (o ID não muda)
    if (o.name) { e.aliases = uniqAliases(o.name, [e.name, ...e.aliases, ...(o.aliases || [])]); e.name = o.name; }
    else e.aliases = uniqAliases(e.name, [...e.aliases, ...(o.aliases || [])]);
  }

  // Homônimos físicos: desambiguação mínima por continente aproximado (ponto representativo → componente mais próximo).
  const CONT = { Africa: 'África', Asia: 'Ásia', Europe: 'Europa', 'North America': 'América do Norte', 'South America': 'América do Sul', Oceania: 'Oceania', Antarctica: 'Antártida', 'Seven seas (open ocean)': 'oceano aberto' };
  const contOf = new Map(graph.jurisdictions.map((j) => [j.id, CONT[j.continent] || j.continent]));
  const repPoint = new Map();
  for (const [k, list] of Object.entries(physFeatures)) for (const f of list) {
    if (repPoint.has(f.properties.id)) continue;
    const g = f.geometry;
    const first = g.type === 'LineString' ? g.coordinates[Math.floor(g.coordinates.length / 2)]
      : g.type === 'MultiLineString' ? g.coordinates[0][Math.floor(g.coordinates[0].length / 2)]
      : g.type === 'Polygon' ? g.coordinates[0][0] : g.coordinates[0][0][0];
    repPoint.set(f.properties.id, first);
  }
  const groups = new Map();
  for (const e of entities) {
    const k = `${e.type}|${e.name.toLowerCase()}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(e);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    for (const e of list) {
      const pt = repPoint.get(e.id) || e.geometry_ref?.coordinates;
      if (!pt) continue;
      let best = null, bd = Infinity;
      for (const c of graph.clusters) {
        const d = (c.centroid[0] - pt[0]) ** 2 + (c.centroid[1] - pt[1]) ** 2;
        if (d < bd) { bd = d; best = c; }
      }
      if (best) e.disambig = contOf.get(best.jur);
    }
    // se ainda iguais, numerar pela ordem do ID
    const base = list.map((e) => e.disambig || '');
    const total = new Map();
    for (const b of base) total.set(b, (total.get(b) || 0) + 1);
    const seen = new Map();
    list.forEach((e, i) => {
      const b = base[i];
      if (total.get(b) < 2) return;
      seen.set(b, (seen.get(b) || 0) + 1);
      e.disambig = `${b ? b + ', ' : ''}registro ${seen.get(b)}`;
    });
  }

  for (const [k, list] of Object.entries(physFeatures)) {
    fs.writeFileSync(path.join(BUILD, `phys_${k}.geojson`), JSON.stringify({ type: 'FeatureCollection', features: list }));
  }
  return entities;
}
