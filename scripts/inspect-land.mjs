import { buildLand } from './build-land.mjs';
const t0 = Date.now();
const { graph, log } = buildLand();
console.log(log.join('\n'));
const nb = (j) => {
  const s = new Set();
  for (const e of graph.edges) { const a=e.a.split('#')[0], b=e.b.split('#')[0]; if (a===j) s.add(b); if (b===j) s.add(a); }
  return [...s].sort().join(',');
};
for (const j of process.argv.slice(2)) console.log(j, '->', nb(j));
console.log('clusters c/ vizinhos não-principais:', graph.clusters.filter(c=>!c.main).map(c=>c.id+' '+c.name).join(' | '));
console.log('tempo', (Date.now()-t0)/1000, 's');
