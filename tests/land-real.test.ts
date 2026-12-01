// Regressão com fronteiras reais (Natural Earth 1:10m, visão do Brasil) e geração em massa (PRD §11: A05, A06, A09).
import { describe, expect, it } from 'vitest';
import { generateLandChallenge } from '../src/engine/landGenerator';
import { shortestPath } from '../src/engine/landSearch';
import { validateLandRoute } from '../src/engine/landValidate';
import type { Level, MembershipSet } from '../src/engine/types';
import { challenge, readJSON, realGraph, sel } from './helpers';
import fs from 'node:fs';

const { g, regions } = realGraph();
const nb = (j: string) => g.jurNeighbors(j).sort();

// Vizinhos terrestres esperados segundo a política documentada (data/policy/land-policy.json).
const EXPECTED: Record<string, string[]> = {
  BRA: ['ARG', 'BOL', 'COL', 'FRA', 'GUY', 'PER', 'PRY', 'SUR', 'URY', 'VEN'],
  CHN: ['AFG', 'BTN', 'IND', 'KAZ', 'KGZ', 'LAO', 'MMR', 'MNG', 'NPL', 'PAK', 'PRK', 'RUS', 'TJK', 'VNM'],
  RUS: ['AZE', 'BLR', 'CHN', 'EST', 'FIN', 'GEO', 'KAZ', 'LTU', 'LVA', 'MNG', 'NOR', 'POL', 'PRK', 'UKR'],
  DEU: ['AUT', 'BEL', 'CHE', 'CZE', 'DNK', 'FRA', 'LUX', 'NLD', 'POL'],
  FRA: ['AND', 'BEL', 'BRA', 'CHE', 'DEU', 'ESP', 'ITA', 'LUX', 'MCO', 'NLD', 'SUR'],
  ESP: ['AND', 'FRA', 'GBR', 'MAR', 'PRT'],
  SRB: ['ALB', 'BGR', 'BIH', 'HRV', 'HUN', 'MKD', 'MNE', 'ROU'], // Kosovo conta como Sérvia
  SOM: ['DJI', 'ETH', 'KEN'], // Somalilândia conta como Somália
  ISR: ['EGY', 'JOR', 'LBN', 'PSE', 'SYR'],
  PSE: ['EGY', 'ISR', 'JOR'],
  MAR: ['DZA', 'ESH', 'ESP'],
  ESH: ['DZA', 'MAR', 'MRT'],
  AZE: ['ARM', 'GEO', 'IRN', 'RUS', 'TUR'],
  TUR: ['ARM', 'AZE', 'BGR', 'GEO', 'GRC', 'IRN', 'IRQ', 'SYR'],
  EGY: ['ISR', 'LBY', 'PSE', 'SDN'],
  ZMB: ['AGO', 'BWA', 'COD', 'MOZ', 'MWI', 'NAM', 'TZA', 'ZWE'],
  GBR: ['CYP', 'ESP', 'IRL'],
  SSD: ['CAF', 'COD', 'ETH', 'KEN', 'SDN', 'UGA'],
  AFG: ['CHN', 'IRN', 'PAK', 'TJK', 'TKM', 'UZB'],
  MNG: ['CHN', 'RUS'],
  KAZ: ['CHN', 'KGZ', 'RUS', 'TKM', 'UZB'],
  AUT: ['CHE', 'CZE', 'DEU', 'HUN', 'ITA', 'LIE', 'SVK', 'SVN'],
  USA: ['CAN', 'MEX'],
  IDN: ['MYS', 'PNG', 'TLS'],
};

describe('auditoria de fronteiras reais', () => {
  for (const [j, exp] of Object.entries(EXPECTED)) {
    it(`${j} tem os vizinhos esperados`, () => expect(nb(j)).toEqual(exp));
  }
  it('países insulares não têm vizinhos terrestres', () => {
    for (const j of ['JPN', 'AUS', 'ISL', 'MDG', 'LKA', 'NZL', 'CUB', 'PHL', 'TWN', 'SGP', 'BHR']) expect(nb(j)).toEqual([]);
  });
  it('não há fronteira Europa–África por Gibraltar nem ligação marítima Malásia–Singapura', () => {
    expect(g.jurAdjacent('MYS', 'SGP')).toBe(false);
    expect(g.jurAdjacent('DNK', 'SWE')).toBe(false);
    expect(g.jurAdjacent('GBR', 'FRA')).toBe(false);
  });
});

describe('componentes territoriais (exclaves, enclaves)', () => {
  it('A09: Polônia → Rússia → Belarus é rejeitado (Kaliningrado não liga ao território principal)', () => {
    const r = validateLandRoute(g, challenge('POL', 'BLR'), sel('POL', 'RUS', 'BLR'));
    expect(r.valid).toBe(false);
    expect(r.issues[0].kind).toBe('disconnected_component');
  });
  it('Polônia → Rússia → Lituânia é aceito (via Kaliningrado)', () => {
    expect(validateLandRoute(g, challenge('POL', 'LTU'), sel('POL', 'RUS', 'LTU')).valid).toBe(true);
  });
  it('Turquia → Azerbaijão → Irã vale por Naquichevão; Turquia → Azerbaijão → Rússia não', () => {
    expect(validateLandRoute(g, challenge('TUR', 'IRN'), sel('TUR', 'AZE', 'IRN')).valid).toBe(true);
    expect(validateLandRoute(g, challenge('TUR', 'RUS'), sel('TUR', 'AZE', 'RUS')).valid).toBe(false);
  });
  it('Portugal → Espanha → Marrocos é rejeitado (Ceuta não liga à Espanha peninsular)', () => {
    expect(validateLandRoute(g, challenge('PRT', 'MAR'), sel('PRT', 'ESP', 'MAR')).valid).toBe(false);
  });
  it('Brasil → França → Bélgica é rejeitado (Guiana Francesa)', () => {
    expect(validateLandRoute(g, challenge('BRA', 'BEL'), sel('BRA', 'FRA', 'BEL')).valid).toBe(false);
  });
  it('Gaza e Cisjordânia são componentes distintos da Palestina', () => {
    expect(validateLandRoute(g, challenge('EGY', 'JOR'), sel('EGY', 'PSE', 'JOR')).valid).toBe(false);
  });
  it('travessia interna da Turquia (Bósforo) é permitida pela regra transcontinental', () => {
    expect(validateLandRoute(g, challenge('BGR', 'IRN'), sel('BGR', 'TUR', 'IRN')).valid).toBe(true);
  });
});

describe('exigência de sub-região conta só o território principal', () => {
  it('Guiana Francesa não satisfaz “passar pela Europa Ocidental”', () => {
    const fra = g.jurisdictions.get('FRA')!;
    const mainClusters = fra.clusters.filter((c) => g.clusters.get(c)!.main);
    const req = { type: 'requireRegion' as const, regionId: 'subregion:Western Europe', label: 'Europa Ocidental', members: ['FRA'], clusters: mainClusters };
    // Suriname → Brasil passando pela França: só via Guiana Francesa, que não conta → impossível sem ir à Europa
    expect(shortestPath(g, challenge('SUR', 'BRA', [req]))).toBeNull();
    const v = validateLandRoute(g, challenge('SUR', 'BRA', [req]), sel('SUR', 'FRA', 'BRA'));
    expect(v.issues.some((i) => i.kind === 'missing_required')).toBe(true);
    // sem o filtro de componente, a Guiana Francesa bastaria
    expect(shortestPath(g, challenge('SUR', 'BRA', [{ ...req, clusters: undefined }]))!.cost).toBe(2);
  });
});

describe('casos de viabilidade', () => {
  it('A06: Mongólia sem China e Rússia é impossível', () => {
    expect(shortestPath(g, challenge('MNG', 'KAZ', [{ type: 'forbid', jurisdictions: ['CHN', 'RUS'] }]))).toBeNull();
  });
  it('Portugal → Vietnã sem Rússia e China existe e custa mais que sem restrição', () => {
    const d0 = shortestPath(g, challenge('PRT', 'VNM'))!.cost;
    const d1 = shortestPath(g, challenge('PRT', 'VNM', [{ type: 'forbid', jurisdictions: ['RUS', 'CHN'] }]))!.cost;
    expect(d1).toBeGreaterThan(d0);
  });
});

describe('A05: geração em massa com seeds fixas', () => {
  const setsFile = 'data/content/sets/organizations.json';
  const sets: MembershipSet[] = fs.existsSync(setsFile) ? readJSON<{ sets: MembershipSet[] }>(setsFile).sets : [];
  it('1.000 travessias: todas solucionáveis, restrições efetivas, ótimo validado', () => {
    let generated = 0;
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0 };
    for (let i = 0; i < 1000; i++) {
      const level = ((i % 4) + 1) as Level;
      const region = i % 5 === 0 ? 'region:europa' : i % 7 === 0 ? 'region:africa' : 'region:mundo';
      const r = generateLandChallenge(g, regions, sets, { level, region, seed: 1000 + i });
      if (!r.ok) continue;
      generated++;
      counts[level]++;
      const ch = r.challenge;
      expect(ch.d1).toBeGreaterThan(ch.d0);
      expect(ch.d1).toBeGreaterThan(0);
      // o caminho ótimo armazenado é válido e tem custo d1
      const seq = ch.optimalPath.map((c) => ({ jur: g.clusters.get(c)!.jur, cluster: c, entityId: c }));
      const v = validateLandRoute(g, ch, seq);
      expect(v.valid, `${ch.signature}: ${JSON.stringify(v.issues)}`).toBe(true);
      expect(v.cost).toBe(ch.d1);
      // cada restrição é efetiva: removê-la reduz o custo mínimo
      for (const c of ch.constraints) {
        const without = shortestPath(g, { ...ch, constraints: ch.constraints.filter((x) => x !== c) });
        expect(without!.cost, `restrição irrelevante em ${ch.signature}`).toBeLessThan(ch.d1);
      }
    }
    expect(generated).toBeGreaterThan(950);
    for (const n of Object.values(counts)) expect(n).toBeGreaterThan(200);
  });
  it('mesma seed → mesmo desafio (reprodutível)', () => {
    const a = generateLandChallenge(g, regions, sets, { level: 3, region: 'region:mundo', seed: 42 });
    const b = generateLandChallenge(g, regions, sets, { level: 3, region: 'region:mundo', seed: 42 });
    expect(a.ok && b.ok && a.challenge.signature === b.challenge.signature).toBe(true);
  });
  it('A22: filtro impossível devolve motivo explícito, sem relaxar regras', () => {
    const r = generateLandChallenge(g, regions, sets, { level: 4, region: 'region:oceania', seed: 7, maxAttempts: 50 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('region_too_restrictive');
  });
});
