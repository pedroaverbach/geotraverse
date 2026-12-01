// Extrai rotas lineares costeiras a partir dos arcos de costa da topologia exata.
// Cada etapa = trecho contínuo de litoral de uma mesma jurisdição/componente.
import { haversine, lineLength, simplifyLine, round, pointInPolygon } from './lib/geo.mjs';

export const MOUTH_MAX_KM = 6; // largura máxima de foz/laguna fechada por linha reta
export const MOUTH_MIN_EXCURSION_KM = 15; // só fecha se o contorno interno for maior que isso

export function buildCoastalRoutes(land, routeDefs, jurName) {
  const { topo, coastArcs, polys, polyCluster } = land;
  const key = (pt) => `${pt[0]},${pt[1]}`;
  const usable = coastArcs.filter((ca) => !polys[ca.poly].excluded);
  const nodeArcs = new Map();
  for (const ca of usable) {
    const a = topo.arcs[ca.arc];
    for (const end of [key(a[0]), key(a[a.length - 1])]) {
      if (!nodeArcs.has(end)) nodeArcs.set(end, []);
      nodeArcs.get(end).push(ca);
    }
  }
  const jurOfArc = (ca) => polys[ca.poly].jur;

  function junctions(a, b) {
    const out = [];
    for (const [node, list] of nodeArcs) {
      const js = new Set(list.map(jurOfArc));
      if (js.has(a) && js.has(b)) out.push({ node, list });
    }
    return out;
  }

  // Caminha pelos arcos de costa a partir de (arco, índice, direção) até stop(node) ser verdadeiro.
  function walk(ca, i, d, stop, maxKm = 60000) {
    const pts = [];
    let km = 0;
    const seen = new Set();
    for (let guard = 0; guard < 3_000_000; guard++) {
      const a = topo.arcs[ca.arc];
      const pt = a[i];
      if (pts.length) km += haversine(pts[pts.length - 1].pt, pt);
      pts.push({ pt, poly: ca.poly });
      if (km > maxKm) return null;
      const ni = i + d;
      if (ni >= 0 && ni < a.length) { i = ni; continue; }
      const node = key(pt);
      if (stop(node)) return { pts, km };
      const sk = `${ca.arc}:${d}`;
      if (seen.has(sk)) return null;
      seen.add(sk);
      const cands = (nodeArcs.get(node) || []).filter((x) => x !== ca);
      if (cands.length !== 1) {
        // nó ambíguo (3+ arcos de costa): preferir arco cuja jurisdição é a atual ou vizinha imediata
        if (!cands.length) return null;
      }
      const next = cands.find((x) => polys[x.poly].jur === polys[ca.poly].jur) || cands[0];
      const na = topo.arcs[next.arc];
      ca = next;
      if (key(na[0]) === node) { i = 1; d = 1; } else { i = na.length - 2; d = -1; }
      if (na.length === 2 && i === 1 && d === 1) { /* ok */ }
    }
    return null;
  }

  // índice espacial dos polígonos para testar se um ponto está em terra
  const polyBoxes = polys.map((pp) => {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const [x, y] of pp.rings[0]) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; }
    return [a, b, c, d];
  });
  const onLand = (pt) => polys.some((pp, k) => {
    const bb = polyBoxes[k];
    return pt[0] >= bb[0] && pt[0] <= bb[2] && pt[1] >= bb[1] && pt[1] <= bb[3] && pointInPolygon(pt, pp.rings);
  });
  function closeMouths(pts) {
    const n = pts.length;
    const cum = new Float64Array(n);
    for (let k = 1; k < n; k++) cum[k] = cum[k - 1] + haversine(pts[k - 1].pt, pts[k].pt);
    const cell = 0.1;
    const grid = new Map();
    const ck = (x, y) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
    pts.forEach((p, k) => { const kk = ck(p.pt[0], p.pt[1]); if (!grid.has(kk)) grid.set(kk, []); grid.get(kk).push(k); });
    const out = [];
    const cuts = [];
    let i = 0;
    while (i < n) {
      out.push(pts[i]);
      const [x, y] = pts[i].pt;
      const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
      const cands = [];
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        for (const j of grid.get(`${cx + dx},${cy + dy}`) || []) {
          if (j > i + 2 && cum[j] - cum[i] >= MOUTH_MIN_EXCURSION_KM && cum[j] - cum[i] < 3000) cands.push(j);
        }
      }
      cands.sort((a, b) => b - a);
      let jumped = false;
      for (const j of cands) {
        const d = haversine(pts[i].pt, pts[j].pt);
        if (d > MOUTH_MAX_KM) continue;
        const q = (t) => [x + (pts[j].pt[0] - x) * t, y + (pts[j].pt[1] - y) * t];
        if (onLand(q(0.25)) || onLand(q(0.5)) || onLand(q(0.75))) continue;
        cuts.push(cum[j] - cum[i]);
        i = j;
        jumped = true;
        break;
      }
      if (!jumped) i++;
    }
    return { pts: out, cuts };
  }

  const routes = [];
  const report = [];
  for (const def of routeDefs) {
    const endJs = def.end.between;
    const endNodes = new Set(junctions(endJs[0], endJs[1]).map((j) => j.node));
    const stop = (node) => endNodes.has(node);
    let candidates = []; // {ca, i, d}
    if (def.start.between) {
      const [x, y] = def.start.between;
      for (const j of junctions(x, y)) {
        for (const ca of j.list.filter((c) => jurOfArc(c) === y)) {
          const a = topo.arcs[ca.arc];
          if (key(a[0]) === j.node) candidates.push({ ca, i: 0, d: 1 });
          else candidates.push({ ca, i: a.length - 1, d: -1 });
        }
      }
    } else {
      let best = null, bd = Infinity;
      for (const ca of usable) {
        if (jurOfArc(ca) !== def.start.jurisdiction) continue;
        const a = topo.arcs[ca.arc];
        for (let i = 0; i < a.length; i++) {
          const dd = haversine(def.start.near, a[i]);
          if (dd < bd) { bd = dd; best = { ca, i }; }
        }
      }
      candidates = [{ ...best, d: 1 }, { ...best, d: -1 }];
    }
    let bestWalk = null;
    for (const c of candidates) {
      const w = walk(c.ca, c.i, c.d, stop);
      if (w && (!bestWalk || w.km < bestWalk.km)) bestWalk = w;
    }
    if (!bestWalk) { report.push(`ROTA ${def.id}: FALHOU (sem caminho entre início e fim)`); continue; }

    // Fechar fozes e bocas de lagunas estreitas (linha de fecho, como no direito do mar).
    const closed = closeMouths(bestWalk.pts);
    if (closed.cuts.length) report.push(`  ${def.id}: ${closed.cuts.length} fozes/lagunas fechadas (${closed.cuts.map((c) => c.toFixed(1) + ' km').join(', ')})`);
    bestWalk.pts = closed.pts;
    bestWalk.km = closed.pts.reduce((t, p, k) => (k ? t + haversine(closed.pts[k - 1].pt, p.pt) : 0), 0);

    // Agrupar em etapas por componente (cluster) contínuo.
    const steps = [];
    for (const p of bestWalk.pts) {
      const c = polyCluster.get(p.poly);
      const jur = polys[p.poly].jur;
      const last = steps[steps.length - 1];
      if (last && last.cluster === c.id) last.coords.push(p.pt);
      else {
        const coords = last ? [last.coords[last.coords.length - 1], p.pt] : [p.pt];
        steps.push({ jur, cluster: c.id, coords });
      }
    }
    // Etapas consecutivas da mesma jurisdição (ex.: dois componentes separados só por uma foz) viram uma só.
    for (let k = steps.length - 1; k > 0; k--) {
      if (steps[k].jur === steps[k - 1].jur) {
        steps[k - 1].coords.push(...steps[k].coords.slice(1));
        steps[k - 1].clusters = [...(steps[k - 1].clusters || [steps[k - 1].cluster]), steps[k].cluster];
        steps.splice(k, 1);
      }
    }
    const out = steps.map((s, idx) => {
      const km = lineLength(s.coords);
      const simp = simplifyLine(s.coords, 0.008).map(([x, y]) => [round(x, 4), round(y, 4)]);
      return {
        index: idx, jurisdiction: s.jur, clusters: s.clusters || [s.cluster], name: jurName(s.jur),
        km: Math.round(km * 10) / 10, given: idx === 0, coords: simp,
      };
    });
    const tiny = out.filter((s) => s.km < 5);
    report.push(`ROTA ${def.id}: ${out.length} etapas, ${Math.round(bestWalk.km)} km — ${out.map((s) => `${s.jurisdiction}(${s.km})`).join(' → ')}`);
    if (tiny.length) report.push(`  AVISO etapas < 5 km: ${tiny.map((s) => `${s.index}:${s.jurisdiction}`).join(', ')}`);
    routes.push({
      id: def.id, family: def.family, title: def.title, prompt: def.prompt,
      start: def.start.label, end: def.end.label, rules: def.rules,
      difficulty: def.difficulty, regions: def.regions,
      totalKm: Math.round(bestWalk.km),
      steps: out,
      editorialStatus: tiny.length ? 'review' : 'validated-geometry',
      source: 'Natural Earth 1:10m (worldview BRA), linha de costa derivada dos polígonos de países',
    });
  }
  return { routes, report };
}
