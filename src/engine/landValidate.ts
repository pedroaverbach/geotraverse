// Validação do percurso do jogador contra o grafo de componentes e as restrições do desafio.
import type { LandGraph } from './landGraph';
import { advance, compileProblem } from './landSearch';
import type { LandChallenge, LandIssue, LandValidation, Selection } from './types';

interface St {
  c: number;
  k: number;
  m: number;
  prev: St | null;
}

/**
 * `seq` é a sequência completa: origem, etapas intermediárias e destino.
 * Aceita se existir pelo menos uma cadeia de componentes fisicamente conectados que satisfaça
 * todas as exigências (PRD §3.1). A busca acompanha o progresso das exigências por componente.
 */
export function validateLandRoute(g: LandGraph, ch: LandChallenge, seq: Selection[]): LandValidation {
  const issues: LandIssue[] = [];
  if (seq.length < 2) return { valid: false, cost: 0, issues: [{ kind: 'empty' }] };
  const cost = seq.length - 1;
  const cp = compileProblem(g, ch);
  const K = cp.ordered.length;
  const full = (1 << cp.unordered.length) - 1;

  for (let i = 1; i < seq.length; i++) {
    if (seq[i].jur === seq[i - 1].jur) issues.push({ kind: 'repeated_consecutive', index: i, jur: seq[i].jur });
  }
  seq.forEach((s, i) => {
    if (cp.forbidden.has(s.jur)) issues.push({ kind: 'forbidden', index: i, jur: s.jur });
  });

  const allowed = seq.map((s, i) => {
    if (i === 0) return cp.originIdx.filter((c) => !s.cluster || g.clusterIds[c] === s.cluster);
    if (i === seq.length - 1) return cp.destIdx.filter((c) => !s.cluster || g.clusterIds[c] === s.cluster);
    return g.allowedClusters(s.jur, s.cluster);
  });

  // Camadas de estados (componente, progresso ordenado, máscara).
  let layer = new Map<string, St>();
  for (const c of allowed[0]) {
    const [k, m] = advance(cp, 0, 0, seq[0].jur, g.clusterIds[c]);
    layer.set(`${c}|${k}|${m}`, { c, k, m, prev: null });
  }
  let connected = layer.size > 0;
  for (let i = 1; i < seq.length && connected; i++) {
    const next = new Map<string, St>();
    for (const st of layer.values()) {
      for (const c of allowed[i]) {
        if (!g.adj[st.c].includes(c)) continue;
        const [k, m] = advance(cp, st.k, st.m, seq[i].jur, g.clusterIds[c]);
        const key = `${c}|${k}|${m}`;
        if (!next.has(key)) next.set(key, { c, k, m, prev: st });
      }
    }
    if (!next.size) {
      connected = false;
      const a = seq[i - 1].jur;
      const b = seq[i].jur;
      if (a !== b) {
        const anyAdj = allowed[i - 1].some((x) => allowed[i].some((y) => g.adj[x].includes(y)));
        issues.push({ kind: anyAdj ? 'disconnected_component' : 'not_adjacent', index: i, a, b });
      }
      break;
    }
    layer = next;
  }

  let componentPath: string[] | undefined;
  const reqIssues = (k: number, m: number) => {
    const out: LandIssue[] = [];
    if (k < K) {
      const visitedAll = cp.ordered.every((r) => seq.some((s) => r.members.has(s.jur)));
      if (visitedAll && !cp.ordered.some((r) => r.clusters)) out.push({ kind: 'wrong_order', expected: cp.ordered.map((r) => r.label) });
      else for (const r of cp.ordered.slice(k)) out.push({ kind: 'missing_required', label: r.label });
    }
    cp.unordered.forEach((r, bit) => {
      if (!(m & (1 << bit))) out.push({ kind: 'missing_required', label: r.label });
    });
    return out;
  };

  if (connected) {
    const states = [...layer.values()];
    const best = states.find((s) => s.k === K && s.m === full) ?? states.sort((x, y) => y.k + popcount(y.m) - (x.k + popcount(x.m)))[0];
    const path: number[] = [];
    for (let s: St | null = best; s; s = s.prev) path.push(s.c);
    componentPath = path.reverse().map((i) => g.clusterIds[i]);
    issues.push(...reqIssues(best.k, best.m));
  } else {
    // sem cadeia física: ainda informa exigências não cumpridas pela sequência de jurisdições
    let k = 0;
    let m = 0;
    for (const s of seq) [k, m] = advance(cp, k, m, s.jur, s.cluster ?? g.jurisdictions.get(s.jur)?.clusters[0]);
    issues.push(...reqIssues(k, m));
  }
  return { valid: issues.length === 0, cost, issues, componentPath };
}

function popcount(x: number): number {
  let n = 0;
  while (x) {
    n += x & 1;
    x >>= 1;
  }
  return n;
}

export function describeIssue(g: LandGraph, issue: LandIssue): string {
  switch (issue.kind) {
    case 'not_adjacent':
      return `${g.jurName(issue.a)} e ${g.jurName(issue.b)} não têm fronteira terrestre na política do jogo.`;
    case 'disconnected_component':
      return `${g.jurName(issue.a)} e ${g.jurName(issue.b)} só se tocam por um componente territorial que não está conectado ao trecho anterior do seu percurso (sem teletransporte entre exclaves e território principal).`;
    case 'forbidden':
      return `${g.jurName(issue.jur)} está proibido neste desafio.`;
    case 'missing_required':
      return `Faltou passar por ${issue.label ?? (issue.jur ? g.jurName(issue.jur) : 'uma passagem obrigatória')}.`;
    case 'wrong_order':
      return `As passagens obrigatórias precisam seguir esta ordem: ${issue.expected.join(' → ')}.`;
    case 'repeated_consecutive':
      return `${g.jurName(issue.jur)} aparece duas vezes seguidas; isso não é uma mudança de fronteira.`;
    case 'empty':
      return 'O percurso está vazio.';
  }
}
