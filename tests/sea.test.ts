// Travessia marítima: integridade do grafo curado, geração com seeds fixas e validação (PRD §3.3, A05, A07, A11).
import { describe, expect, it } from 'vitest';
import { collapseSea, generateSeaChallenge, validateSeaRoute } from '../src/engine/seaGame';
import { SeaGraph, minSeaKm, optimalSeaPaths, pathKm, plausible, shortestSea, type SeaGraphData } from '../src/engine/seaGraph';
import type { Entity, Level } from '../src/engine/types';
import { readJSON } from './helpers';

const data = readJSON<SeaGraphData>('data/policy/sea-graph.json');
const g = new SeaGraph(data);
const catalog = readJSON<{ entities: Entity[] }>('public/data/catalog.json').entities;
const byId = new Map(catalog.map((e) => [e.id, e]));
const graphJurs = new Set(catalog.filter((e) => e.type === 'country' || e.type === 'territory').map((e) => e.id.split(':')[1]));

describe('grafo marítimo curado', () => {
  it('todo nó e todo detalhe existe no catálogo', () => {
    for (const id of g.allEntityIds()) expect(byId.has(id), id).toBe(true);
  });
  it('os Estados costeiros existem no grafo terrestre', () => {
    for (const n of data.nodes) for (const c of n.coast ?? []) expect(graphJurs.has(c), `${n.id}: ${c}`).toBe(true);
  });
  it('todo nó tem posição e o grafo é conexo', () => {
    for (const n of data.nodes) expect(n.kind === 'connector' ? n.point : n.anchor, n.id).toBeTruthy();
    const seen = new Set([0]);
    const q = [0];
    while (q.length) for (const v of g.adj[q.shift()!]) if (!seen.has(v)) { seen.add(v); q.push(v); }
    expect(seen.size).toBe(data.nodes.length);
  });
  it('conectores ligam exatamente as zonas que separam (nunca um conector solto)', () => {
    for (const n of data.nodes) if (n.kind === 'connector') expect(g.adj[g.idx(n.id)].length, n.id).toBeGreaterThanOrEqual(2);
  });
});

describe('caminhos e restrições (A07, A11)', () => {
  it('Mar Negro → Mediterrâneo passa pelos estreitos turcos e pelo Egeu', () => {
    const r = shortestSea(g, { origin: 'sea:black-sea', destination: 'sea:mediterranean-sea', constraints: [] })!;
    expect(r.path).toEqual(['sea:black-sea', 'strait:bosporus', 'sea:sea-of-marmara', 'channel:dardanelles', 'sea:aegean-sea', 'sea:mediterranean-sea']);
  });
  it('A11: sem Suez, do Mar Vermelho ao Mediterrâneo só contornando a África (sem atalho hierárquico)', () => {
    const p = { origin: 'sea:red-sea', destination: 'sea:mediterranean-sea', constraints: [{ type: 'forbid' as const, nodes: ['river:suez-canal'] }] };
    const r = shortestSea(g, p)!;
    expect(r.path).not.toContain('river:suez-canal');
    expect(r.path).toContain('strait:bab-el-mandeb');
    expect(r.path).toContain('strait:strait-of-gibraltar');
    expect(r.path).toContain('ocean:indian-ocean');
    // mar dentro de oceano não vira atalho: o Golfo de Áden não toca o Índico diretamente
    expect(g.adjacent('gulf:gulf-of-aden', 'ocean:indian-ocean')).toBe(false);
  });
  it('A07: dois caminhos ótimos diferentes são ambos aceitos', () => {
    const p = { origin: 'sea:kattegat', destination: 'sea:baltic-sea', constraints: [] };
    const all = optimalSeaPaths(g, p);
    expect(all.paths.length).toBe(2);
    for (const path of all.paths) {
      const v = validateSeaRoute(g, p, path);
      expect(v.valid).toBe(true);
      expect(v.cost).toBe(all.cost);
    }
  });
  it('rejeita mar que não é vizinho, conector proibido e passagem obrigatória ausente', () => {
    const p = { origin: 'sea:red-sea', destination: 'sea:mediterranean-sea', constraints: [{ type: 'forbid' as const, nodes: ['river:suez-canal'] }] };
    const shortcut = validateSeaRoute(g, p, ['sea:red-sea', 'gulf:gulf-of-aden', 'ocean:indian-ocean', 'ocean:atlantic-ocean', 'sea:mediterranean-sea']);
    expect(shortcut.valid).toBe(false);
    expect(shortcut.issues.map((i) => i.kind)).toContain('not_adjacent');
    const viaSuez = validateSeaRoute(g, p, ['sea:red-sea', 'river:suez-canal', 'sea:mediterranean-sea']);
    expect(viaSuez.issues.map((i) => i.kind)).toContain('forbidden');
    const req = { origin: 'sea:andaman-sea', destination: 'sea:south-china-sea', constraints: [{ type: 'require' as const, nodes: ['strait:sunda-strait'], ordered: false }] };
    const v = validateSeaRoute(g, req, ['sea:andaman-sea', 'strait:strait-of-malacca', 'sea:south-china-sea']);
    expect(v.issues.map((i) => i.kind)).toContain('missing_required');
  });
  it('mares menores contam como detalhe opcional da zona-mãe, sem custo extra', () => {
    const p = { origin: 'sea:black-sea', destination: 'sea:mediterranean-sea', constraints: [] };
    const plain = validateSeaRoute(g, p, ['sea:black-sea', 'strait:bosporus', 'sea:sea-of-marmara', 'channel:dardanelles', 'sea:aegean-sea', 'sea:mediterranean-sea']);
    const detailed = validateSeaRoute(g, p, ['sea:black-sea', 'strait:bosporus', 'sea:sea-of-marmara', 'channel:dardanelles', 'sea:aegean-sea', 'sea:sea-of-crete', 'sea:ionian-sea', 'sea:mediterranean-sea']);
    expect(plain.valid && detailed.valid).toBe(true);
    expect(detailed.cost).toBe(plain.cost);
    expect(collapseSea(g, ['sea:alboran-sea', 'sea:mediterranean-sea']).collapsed).toEqual(['sea:mediterranean-sea']);
  });
  it('plausibilidade: contornar a África para ir do Mar do Norte ao Mar da China não é publicado', () => {
    const p = { origin: 'sea:north-sea', destination: 'sea:south-china-sea', constraints: [] };
    expect(plausible(g, p)).toBe(false);
    // o caminho de menos transições contorna o Cabo; pelo Canal de Suez é bem mais curto
    const cape = shortestSea(g, p)!.path;
    expect(cape).toContain('ocean:atlantic-ocean-1159115149');
    const viaSuez = ['sea:north-sea', 'channel:english-channel', 'ocean:atlantic-ocean', 'strait:strait-of-gibraltar', 'sea:mediterranean-sea', 'river:suez-canal', 'sea:red-sea', 'strait:bab-el-mandeb', 'gulf:gulf-of-aden', 'sea:arabian-sea', 'ocean:indian-ocean', 'bay:bay-of-bengal', 'sea:andaman-sea', 'strait:strait-of-malacca', 'sea:south-china-sea'];
    expect(pathKm(g, cape)).toBeGreaterThan(1.3 * pathKm(g, viaSuez));
    expect(minSeaKm(g, p)).toBeLessThanOrEqual(pathKm(g, viaSuez));
  });
});

describe('geração com seeds fixas (A05)', () => {
  for (const level of [1, 2, 3, 4] as Level[]) {
    it(`nível ${level}: 150 desafios solucionáveis, com restrição efetiva e plausíveis`, () => {
      let ok = 0;
      const pairs = new Set<string>();
      for (let s = 1; s <= 150; s++) {
        const r = generateSeaChallenge(g, { level, region: 'region:mundo', seed: s * 7919 + level });
        if (!r.ok) continue;
        ok++;
        const c = r.challenge;
        pairs.add(`${c.origin}>${c.destination}`);
        expect(c.d1).toBeGreaterThan(c.d0);
        expect(c.constraints.length).toBeGreaterThan(0);
        const v = validateSeaRoute(g, c, c.optimalPath);
        expect(v.valid, c.signature).toBe(true);
        expect(v.cost).toBe(c.d1);
        // sem a restrição, o custo cai (restrição efetiva)
        expect(shortestSea(g, { ...c, constraints: [] })!.cost).toBe(c.d0);
      }
      expect(ok).toBeGreaterThanOrEqual(145);
      expect(pairs.size).toBeGreaterThan(30);
    });
  }
  it('filtro regional: Oriente Médio gera desafios só entre mares da região', () => {
    for (let s = 1; s <= 30; s++) {
      const r = generateSeaChallenge(g, { level: 2, region: 'region:oriente-medio', seed: s });
      if (!r.ok) continue;
      for (const e of [r.challenge.origin, r.challenge.destination]) expect(g.node(e).regions).toContain('oriente-medio');
    }
  });
});
