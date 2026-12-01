// Busca do combobox: normaliza acentos/pontuação, pesquisa aliases e tolera erros de digitação.
// Nunca seleciona automaticamente; nunca favorece a resposta correta (PRD §4.1).
import type { AliasEntry, Entity } from './types';

export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[’'`´]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const aliasText = (a: AliasEntry) => (typeof a === 'string' ? a : a.alias);

/** Distância de Damerau–Levenshtein (transposições adjacentes), limitada por `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const n = a.length;
  const m = b.length;
  let prev2 = new Array(m + 1).fill(0);
  let prev = Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    const cur = new Array(m + 1).fill(0);
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j <= m; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], prev2[j - 2] + 1);
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[m];
}

interface IndexedTerm {
  norm: string;
  words: string[];
  primary: boolean;
  label: string;
  scope?: string;
}

export interface SearchHit {
  entity: Entity;
  matched: string; // texto que casou (nome ou alias)
  viaAlias: boolean;
  scope?: string;
  score: number;
}

const STOP = new Set(['de', 'da', 'do', 'das', 'dos', 'the', 'of', 'e', 'a', 'o', 'la', 'el', 'le', 'des', 'du']);

export class EntityIndex {
  private items: { entity: Entity; terms: IndexedTerm[] }[] = [];

  constructor(entities: Entity[]) {
    for (const e of entities) {
      const terms: IndexedTerm[] = [];
      const seen = new Set<string>();
      const push = (label: string, primary: boolean, scope?: string) => {
        const n = normalize(label);
        if (!n || seen.has(n)) return;
        seen.add(n);
        terms.push({ norm: n, words: n.split(' ').filter((w) => !STOP.has(w)), primary, label, scope });
      };
      push(e.name, true);
      for (const a of e.aliases ?? []) push(aliasText(a), false, typeof a === 'object' ? a.scope : undefined);
      this.items.push({ entity: e, terms });
    }
  }

  get size() {
    return this.items.length;
  }

  /**
   * Busca dentro das categorias pedidas. Exige ≥ 2 caracteres úteis.
   * Ordem: prefixo exato > prefixo de palavra > substring > aproximado; empate → menor scalerank, nome.
   */
  search(query: string, types: string[] | null, limit = 10): SearchHit[] {
    const q = normalize(query);
    if (q.replace(/ /g, '').length < 2) return [];
    const qWords = q.split(' ').filter((w) => w && !STOP.has(w));
    const maxTypos = q.length <= 4 ? 0 : q.length <= 7 ? 1 : 2;
    const typeSet = types ? new Set(types) : null;
    const hits: SearchHit[] = [];
    for (const { entity, terms } of this.items) {
      if (typeSet && !typeSet.has(entity.type)) continue;
      let best: SearchHit | null = null;
      for (const t of terms) {
        let s = 0;
        if (t.norm === q) s = 100;
        else if (t.norm.startsWith(q)) s = 90;
        else if (qWords.length && qWords.every((w) => t.words.some((tw) => tw.startsWith(w)))) s = 80;
        else if (t.norm.includes(q)) s = 60;
        else if (maxTypos > 0) {
          // aproximado: comparar com o início do termo do mesmo comprimento e com palavras inteiras
          const head = t.norm.slice(0, q.length);
          const d1 = editDistance(q, head, maxTypos);
          const d2 = Math.min(...t.words.map((w) => editDistance(q, w.slice(0, Math.max(q.length, w.length)), maxTypos)), maxTypos + 1);
          const d = Math.min(d1, d2);
          if (d <= maxTypos) s = 40 - d * 10;
        }
        if (!s) continue;
        if (t.primary) s += 3;
        if (!best || s > best.score) best = { entity, matched: t.label, viaAlias: !t.primary, scope: t.scope, score: s };
      }
      if (best) hits.push(best);
    }
    hits.sort(
      (a, b) =>
        b.score - a.score ||
        (a.entity.scalerank ?? 5) - (b.entity.scalerank ?? 5) ||
        a.entity.name.localeCompare(b.entity.name, 'pt-BR'),
    );
    return hits.slice(0, limit);
  }
}

export const TYPE_LABELS: Record<string, string> = {
  country: 'país', territory: 'território', dependency: 'dependência', territorial_component: 'componente territorial',
  river: 'rio', canal: 'canal', lake: 'lago', reservoir: 'reservatório', mountain_range: 'cordilheira', peak: 'montanha',
  desert: 'deserto', plateau: 'planalto', peninsula: 'península', island: 'ilha', archipelago: 'arquipélago', basin: 'bacia',
  plain: 'planície', delta: 'delta', valley: 'vale', wetland: 'área úmida', lowland: 'baixada', isthmus: 'istmo',
  gorge: 'desfiladeiro', tundra: 'tundra', foothills: 'contrafortes', depression: 'depressão', depression_point: 'depressão',
  geoarea: 'região geográfica', coast: 'costa', ocean: 'oceano', sea: 'mar', gulf: 'golfo', bay: 'baía', strait: 'estreito',
  channel: 'canal marítimo', sound: 'braço de mar', fjord: 'fiorde', lagoon: 'laguna', reef: 'recife', inlet: 'enseada',
  water_body: 'corpo d’água', estuary: 'estuário', pass: 'passo de montanha', conflict: 'conflito', event: 'evento',
  treaty: 'tratado', organization: 'organização', ethnic_group: 'grupo étnico', resource: 'recurso estratégico',
  corridor: 'corredor', city: 'cidade', disputed_territory: 'território disputado', geopolitical_region: 'região geopolítica',
  person: 'pessoa', region: 'região',
};

export const typeLabel = (t: string) => TYPE_LABELS[t] ?? t;
