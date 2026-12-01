// Monta o grafo terrestre (componentes territoriais + fronteiras), a geometria de
// renderização e as linhas de costa usadas pelas rotas lineares.
// Entrada: Natural Earth 1:10m, ponto de vista do Brasil (data-raw/), política em data/policy/.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { topology } from 'topojson-server';
import {
  haversine, lineLength, polygonArea, pointInPolygon, bboxOf, ringCentroid, round,
} from './lib/geo.mjs';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const RAW = path.join(ROOT, 'data-raw');
export const BUILD = path.join(RAW, 'build');
export const OUT = path.join(ROOT, 'public', 'data');
const MS = path.join(ROOT, 'node_modules', '.bin', 'mapshaper');

export function ms(args) {
  execFileSync(MS, args, { stdio: ['ignore', 'ignore', 'inherit'] });
}

export function readJSON(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

export function shpToGeoJSON(name, extra = []) {
  fs.mkdirSync(BUILD, { recursive: true });
  const out = path.join(BUILD, `${name}.geojson`);
  if (!fs.existsSync(out)) ms([path.join(RAW, name, `${name}.shp`), ...extra, '-o', out, 'format=geojson']);
  return readJSON(out);
}

class UnionFind {
  constructor(n) { this.p = Array.from({ length: n }, (_, i) => i); }
  find(i) { while (this.p[i] !== i) { this.p[i] = this.p[this.p[i]]; i = this.p[i]; } return i; }
  union(a, b) { a = this.find(a); b = this.find(b); if (a !== b) this.p[b] = a; return a !== b; }
}

const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function buildLand() {
  const policy = readJSON(path.join(ROOT, 'data/policy/land-policy.json'));
  const names = readJSON(path.join(ROOT, 'data/policy/names-ptbr.json'));
  const fc = shpToGeoJSON('ne_10m_admin_0_countries_bra');
  const log = [];

  // 1. Jurisdição de cada unidade do dataset.
  const remap = policy.jurisdictionIdRemap || {};
  const jurOf = (p) => {
    const u = p.ADM0_A3;
    if (policy.excludedUnits[u]) return null;
    if (policy.unitJurisdictionOverrides[u]) return policy.unitJurisdictionOverrides[u].jurisdiction;
    const j = policy.sovereignCodeMap[p.SOV_A3] || p.SOV_A3;
    return remap[j] || j;
  };

  // 1b. Vazios do dataset BRA (áreas que a visão do Brasil não atribui) — preenchidos conforme a política.
  const gapFills = policy.gapFills || [];
  if (gapFills.length) {
    const defOut = path.join(BUILD, 'ne_10m_admin_0_countries.geojson');
    if (!fs.existsSync(defOut)) ms([path.join(RAW, 'ne_10m_admin_0_countries', 'ne_10m_admin_0_countries.shp'), '-o', defOut, 'format=geojson']);
    const holesOut = path.join(BUILD, 'pov_gaps.geojson');
    const srcUnits = [...new Set(gapFills.map((g) => g.sourceUnit))].map((u) => `ADM0_A3=="${u}"`).join(' || ');
    ms(['-i', defOut, path.join(BUILD, 'ne_10m_admin_0_countries_bra.geojson'), 'combine-files', '-rename-layers', 'def,bra',
      '-filter', srcUnits, 'target=def', '-erase', 'source=bra', 'target=def', '-explode', '-o', holesOut, 'format=geojson', 'target=def']);
    const holes = readJSON(holesOut).features;
    for (const gf of gapFills) {
      const h = holes.find((f) => f.geometry && pointInPolygon(gf.point, f.geometry.coordinates));
      if (!h) { log.push(`AVISO vazio ${gf.id}: não encontrado`); continue; }
      const unit = `GAP-${gf.id.toUpperCase()}`;
      if (gf.assignTo) policy.unitJurisdictionOverrides[unit] = { jurisdiction: gf.assignTo, reason: gf.reason };
      else policy.excludedUnits[unit] = gf.reason;
      fc.features.push({ type: 'Feature', properties: { ADM0_A3: unit, SOV_A3: gf.assignTo || unit, ADMIN: gf.label, NAME_PT: gf.label, HOMEPART: -99 }, geometry: h.geometry });
      log.push(`vazio ${gf.id}: ${Math.round(polygonArea(h.geometry.coordinates))} km² → ${gf.assignTo || 'sem jurisdição'}`);
    }
  }

  // 2. Explodir multipolígonos em polígonos (componentes físicos).
  const polys = [];
  const units = new Map(); // ADM0_A3 -> props
  for (const f of fc.features) {
    const p = f.properties;
    units.set(p.ADM0_A3, p);
    const jur = jurOf(p);
    const g = f.geometry;
    if (!g) continue;
    const parts = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    const list = parts.map((rings) => ({ rings, area: polygonArea(rings) }))
      .sort((a, b) => b.area - a.area);
    list.forEach((pp, i) => polys.push({
      idx: polys.length, pid: `${p.ADM0_A3}-${i}`, unit: p.ADM0_A3, jur,
      excluded: jur === null, rings: pp.rings, area: pp.area,
    }));
  }
  log.push(`polígonos: ${polys.length}`);

  // 3. Topologia exata (sem quantização): bordas compartilhadas viram arcos comuns.
  const topo = topology({
    p: { type: 'FeatureCollection', features: polys.map((pp) => ({ type: 'Feature', properties: { i: pp.idx }, geometry: { type: 'Polygon', coordinates: pp.rings } })) },
  });
  const geoms = topo.objects.p.geometries;
  const arcUsers = topo.arcs.map(() => new Set());
  geoms.forEach((g) => {
    const i = g.properties.i;
    if (!g.arcs) return;
    for (const ring of g.arcs) for (const a of ring) arcUsers[a < 0 ? ~a : a].add(i);
  });
  const arcLen = topo.arcs.map((a) => lineLength(a));

  // 4. Classificar arcos: costa (1 usuário), fronteira internacional, ligação interna.
  const uf = new UnionFind(polys.length);
  const polyBorder = new Map(); // "i|j" -> km
  const coastArcs = []; // {arc, poly}
  const excludedContacts = new Set();
  topo.arcs.forEach((_, ai) => {
    const us = [...arcUsers[ai]];
    if (us.length === 1) { coastArcs.push({ arc: ai, poly: us[0] }); return; }
    for (let x = 0; x < us.length; x++) for (let y = x + 1; y < us.length; y++) {
      const A = polys[us[x]], B = polys[us[y]];
      if (A.excluded || B.excluded) {
        excludedContacts.add([A.unit, B.unit].sort().join('|'));
        continue;
      }
      if (A.jur === B.jur) { uf.union(A.idx, B.idx); continue; }
      const k = A.idx < B.idx ? `${A.idx}|${B.idx}` : `${B.idx}|${A.idx}`;
      polyBorder.set(k, (polyBorder.get(k) || 0) + arcLen[ai]);
    }
  });

  // 5. Ligações internas da política (Turquia, Egito).
  const findPoly = (jur, pt) => polys.find((pp) => pp.jur === jur && pointInPolygon(pt, pp.rings));
  const appliedLinks = [];
  for (const link of policy.internalLinks) {
    const [a, b] = link.points.map((pt) => findPoly(link.jurisdiction, pt));
    if (!a || !b) { log.push(`AVISO ligação ${link.id}: ponto fora de polígono`); continue; }
    const already = uf.find(a.idx) === uf.find(b.idx);
    if (!already) uf.union(a.idx, b.idx);
    appliedLinks.push({ id: link.id, jurisdiction: link.jurisdiction, label: link.label, neededByDataset: !already, polygons: [a.pid, b.pid] });
    log.push(`ligação ${link.id}: ${already ? 'já contínuo no dataset (sem efeito)' : 'aplicada'}`);
  }

  // 6. Agrupar polígonos em componentes (clusters) por jurisdição.
  const byRoot = new Map();
  for (const pp of polys) {
    if (pp.excluded) continue;
    const r = uf.find(pp.idx);
    if (!byRoot.has(r)) byRoot.set(r, []);
    byRoot.get(r).push(pp);
  }
  const clustersByJur = new Map();
  for (const members of byRoot.values()) {
    const jur = members[0].jur;
    const area = members.reduce((s, m) => s + m.area, 0);
    if (!clustersByJur.has(jur)) clustersByJur.set(jur, []);
    clustersByJur.get(jur).push({ jur, members, area });
  }
  const polyCluster = new Map();
  const clusters = [];
  for (const [jur, list] of clustersByJur) {
    list.sort((a, b) => b.area - a.area);
    // componente principal = maior componente que contém a unidade "metropolitana" (HOMEPART = 1)
    const homeIdx = list.findIndex((c) => c.members.some((m) => units.get(m.unit)?.HOMEPART === 1));
    if (homeIdx > 0) list.unshift(...list.splice(homeIdx, 1));
    list.forEach((c, i) => {
      c.id = `${jur}#${i}`;
      c.main = i === 0;
      for (const m of c.members) polyCluster.set(m.idx, c);
      clusters.push(c);
    });
  }

  // 7. Arestas entre componentes.
  const clusterEdges = new Map();
  for (const [k, km] of polyBorder) {
    const [i, j] = k.split('|').map(Number);
    const a = polyCluster.get(i), b = polyCluster.get(j);
    const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
    clusterEdges.set(key, (clusterEdges.get(key) || 0) + km);
  }
  const manualEdgeInfo = new Map();
  for (const me of policy.manualEdges || []) {
    const key = [`${me.a}#0`, `${me.b}#0`].sort().join('|');
    clusterEdges.set(key, me.km);
    manualEdgeInfo.set(key, { label: me.label, reason: me.reason });
    log.push(`aresta manual: ${me.a}–${me.b} (${me.label})`);
  }
  const neighborCount = new Map();
  for (const key of clusterEdges.keys()) for (const c of key.split('|')) neighborCount.set(c, (neighborCount.get(c) || 0) + 1);

  // 8. Nomes.
  const jurName = (j) => names.jurisdictions[j]?.name
    || units.get(j)?.NAME_PT || units.get(j)?.ADMIN || j;
  for (const c of clusters) {
    c.bbox = bboxOf(c.members.map((m) => m.rings[0]));
    const big = c.members.reduce((a, b) => (a.area > b.area ? a : b));
    c.centroid = ringCentroid(big.rings[0]).map((v) => round(v, 3));
  }
  // Cada nome cadastrado vai para o componente que contém o ponto; se nenhum contiver
  // (formas finas), para o menor componente cujo retângulo envolvente contém o ponto.
  const namedBy = new Map();
  for (const nc of names.components) {
    const same = clusters.filter((c) => c.jur === nc.jurisdiction);
    let hit = same.find((c) => c.members.some((m) => pointInPolygon(nc.point, m.rings)));
    if (!hit) {
      const [x, y] = nc.point;
      hit = same.filter((c) => x >= c.bbox[0] - 0.05 && x <= c.bbox[2] + 0.05 && y >= c.bbox[1] - 0.05 && y <= c.bbox[3] + 0.05)
        .sort((a, b) => a.area - b.area)[0];
    }
    if (hit && !namedBy.has(hit)) namedBy.set(hit, nc);
    else if (!hit) log.push(`AVISO nome sem componente: ${nc.name}`);
  }
  for (const c of clusters) {
    const named = namedBy.get(c);
    const mainUnit = c.members.reduce((a, b) => (a.area > b.area ? a : b)).unit;
    if (named) { c.name = named.name; c.aliases = named.aliases; }
    else if (c.main) c.name = jurName(c.jur);
    else if (mainUnit !== c.jur && names.subunits[mainUnit]) c.name = names.subunits[mainUnit].name;
    else c.name = `${jurName(c.jur)} (fragmento ${c.id.split('#')[1]})`;
    c.named = Boolean(named);
  }

  // 9. Jurisdições.
  const jurisdictions = [];
  for (const [jur, list] of clustersByJur) {
    const mainUnitProps = units.get(jur) || units.get(list[0].members[0].unit);
    const st = policy.jurisdictionStatus[jur];
    const subunits = [...new Set(list.flatMap((c) => c.members.map((m) => m.unit)))].sort();
    jurisdictions.push({
      id: jur,
      name: jurName(jur),
      status: st?.status || 'sovereign',
      statusLabel: st?.label,
      regionUN: mainUnitProps?.REGION_UN,
      subregion: mainUnitProps?.SUBREGION,
      continent: mainUnitProps?.CONTINENT,
      wikidata: mainUnitProps?.WIKIDATAID,
      subunits,
      clusters: list.filter((c) => c.main || neighborCount.get(c.id)).map((c) => c.id),
      landNeighbors: 0,
    });
  }
  const graphClusters = clusters.filter((c) => c.main || neighborCount.get(c.id));
  const edges = [...clusterEdges].map(([k, km]) => {
    const [a, b] = k.split('|');
    const m = manualEdgeInfo.get(k);
    return m ? { a, b, km: round(km, 3), manual: m.label } : { a, b, km: round(km, 3) };
  }).sort((x, y) => (x.a + x.b).localeCompare(y.a + y.b));
  const jurNeighbors = new Map();
  for (const e of edges) {
    const ja = e.a.split('#')[0], jb = e.b.split('#')[0];
    if (!jurNeighbors.has(ja)) jurNeighbors.set(ja, new Set());
    if (!jurNeighbors.has(jb)) jurNeighbors.set(jb, new Set());
    jurNeighbors.get(ja).add(jb); jurNeighbors.get(jb).add(ja);
  }
  for (const j of jurisdictions) j.landNeighbors = jurNeighbors.get(j.id)?.size || 0;
  jurisdictions.sort((a, b) => a.id.localeCompare(b.id));

  const shortBorders = edges.filter((e) => e.km < 2).map((e) => `${e.a}–${e.b}: ${e.km} km`);
  log.push(`componentes no grafo: ${graphClusters.length}; arestas: ${edges.length}`);
  log.push(`fronteiras < 2 km (revisar): ${shortBorders.join('; ') || 'nenhuma'}`);
  log.push(`contatos com unidades excluídas: ${[...excludedContacts].join(', ')}`);

  const version = `land-ne511-bra-p${policy.policyVersion}`;
  const graph = {
    version,
    generatedAt: new Date().toISOString().slice(0, 10),
    policyVersion: policy.policyVersion,
    dataset: policy.dataset,
    jurisdictions,
    clusters: graphClusters.map((c) => ({
      id: c.id, jur: c.jur, name: c.name, aliases: c.aliases || [], named: c.named, main: c.main,
      area_km2: Math.round(c.area), bbox: c.bbox, centroid: c.centroid,
    })),
    edges,
    internalLinks: appliedLinks,
    excludedUnits: Object.keys(policy.excludedUnits),
  };

  // 10. Geometria de renderização: um feature por componente do grafo; ilhas isoladas agrupadas.
  const renderFeatures = [];
  const group = new Map();
  for (const pp of polys) {
    let key, props;
    if (pp.excluded) { key = `X:${pp.unit}`; props = { j: pp.unit, c: key, u: pp.unit, x: 1 }; }
    else {
      const c = polyCluster.get(pp.idx);
      const inGraph = c.main || neighborCount.get(c.id);
      const ck = inGraph ? c.id : `${c.jur}#iso`;
      key = `${ck}|${pp.unit}`;
      props = { j: c.jur, c: ck, u: pp.unit };
    }
    if (!group.has(key)) group.set(key, { props, polys: [] });
    group.get(key).polys.push(pp.rings);
  }
  for (const { props, polys: ps } of group.values()) {
    renderFeatures.push({ type: 'Feature', properties: props, geometry: { type: 'MultiPolygon', coordinates: ps } });
  }
  const renderIn = path.join(BUILD, 'render_in.geojson');
  fs.writeFileSync(renderIn, JSON.stringify({ type: 'FeatureCollection', features: renderFeatures }));

  return { graph, log, topo, coastArcs, arcUsers, polys, polyCluster, renderIn, jurName };
}

// Junta os arcos de costa em cadeias contínuas (contorno das massas de terra).
export function buildCoastWalker({ topo, coastArcs, polys }) {
  const key = (pt) => `${pt[0]},${pt[1]}`;
  const nodeArcs = new Map();
  for (const ca of coastArcs) {
    const a = topo.arcs[ca.arc];
    for (const end of [key(a[0]), key(a[a.length - 1])]) {
      if (!nodeArcs.has(end)) nodeArcs.set(end, []);
      nodeArcs.get(end).push(ca);
    }
  }
  const nearestVertex = (pt) => {
    let best = null, bd = Infinity;
    for (const ca of coastArcs) {
      if (polys[ca.poly].excluded) continue;
      const a = topo.arcs[ca.arc];
      for (let i = 0; i < a.length; i++) {
        const d = haversine(pt, a[i]);
        if (d < bd) { bd = d; best = { ca, i, dist: d }; }
      }
    }
    return best;
  };
  // Caminha a partir de um vértice em uma direção (+1 ao longo do arco, -1 contrário).
  function walk(startPt, endPt, dir, maxKm = 40000) {
    const s = nearestVertex(startPt), e = nearestVertex(endPt);
    const out = []; // {pt, poly}
    let ca = s.ca, i = s.i, d = dir, km = 0;
    const visited = new Set();
    for (let guard = 0; guard < 5_000_000; guard++) {
      const a = topo.arcs[ca.arc];
      const pt = a[i];
      if (out.length) km += haversine(out[out.length - 1].pt, pt);
      out.push({ pt, poly: ca.poly });
      if (ca === e.ca && i === e.i) return { points: out, km, reached: true, startDist: s.dist, endDist: e.dist };
      if (km > maxKm) return { points: out, km, reached: false };
      const ni = i + d;
      if (ni >= 0 && ni < a.length) { i = ni; continue; }
      // fim do arco: passar ao próximo arco de costa que toca este nó
      const node = key(pt);
      const vkey = `${ca.arc}:${d}`;
      if (visited.has(vkey)) return { points: out, km, reached: false };
      visited.add(vkey);
      const cands = (nodeArcs.get(node) || []).filter((x) => x !== ca && !polys[x.poly].excluded);
      if (!cands.length) return { points: out, km, reached: false, deadEnd: node };
      // preferir arco do mesmo polígono ou de polígono vizinho; escolher o primeiro
      const next = cands[0];
      const na = topo.arcs[next.arc];
      ca = next;
      if (key(na[0]) === node) { i = 1; d = 1; } else { i = na.length - 2; d = -1; }
      if (na.length < 2) return { points: out, km, reached: false };
    }
    return { points: out, km, reached: false };
  }
  return { walk, nearestVertex };
}
