// Valida o conteúdo editorial (perguntas, entidades curadas, conjuntos) contra o esquema e o catálogo.
// Uso: node scripts/validate-content.mjs   → sai com código 1 se houver erro.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const C = path.join(ROOT, 'data/content');
const errors = [];
const warnings = [];
const readDir = (d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith('.json')).sort() : []);
const load = (p) => {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { errors.push(`${path.relative(ROOT, p)}: JSON inválido (${e.message})`); return null; }
};
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

const catalog = load(path.join(ROOT, 'public/data/catalog.json'));
const types = new Map((catalog?.entities || []).filter((e) => !e.curated).map((e) => [e.id, e.type]));
const neTypes = new Set(types.values());

// Entidades curadas
const CURATED_TYPES = new Set(['conflict', 'event', 'treaty', 'organization', 'ethnic_group', 'resource', 'corridor', 'city',
  'disputed_territory', 'geopolitical_region', 'person', 'strait', 'canal', 'gulf', 'sea', 'bay', 'island', 'peninsula',
  'mountain_range', 'river', 'lake', 'desert', 'plateau', 'basin', 'region']);
const curatedByType = new Map();
for (const f of readDir(path.join(C, 'entities'))) {
  const d = load(path.join(C, 'entities', f));
  if (!d) continue;
  if (!Array.isArray(d.entities)) { errors.push(`entities/${f}: falta array "entities"`); continue; }
  for (const e of d.entities) {
    const where = `entities/${f} ${e.id}`;
    if (!e.id || !e.type || !e.name) { errors.push(`${where}: id/type/name obrigatórios`); continue; }
    if (!e.id.startsWith(`${e.type}:`)) errors.push(`${where}: id deve começar com "${e.type}:"`);
    if (!CURATED_TYPES.has(e.type)) errors.push(`${where}: tipo curado desconhecido "${e.type}"`);
    if (types.has(e.id)) errors.push(`${where}: ID duplicado`);
    if (!Array.isArray(e.sources) || !e.sources.length || e.sources.some((s) => !s.url || !s.accessed)) errors.push(`${where}: fonte com url e accessed obrigatória`);
    types.set(e.id, e.type);
    curatedByType.set(e.type, (curatedByType.get(e.type) || 0) + 1);
  }
}

// Conjuntos
for (const f of readDir(path.join(C, 'sets'))) {
  const d = load(path.join(C, 'sets', f));
  if (!d) continue;
  for (const s of d.sets || []) {
    const where = `sets/${f} ${s.id}`;
    if (!s.id || !s.label || !Array.isArray(s.members) || !s.members.length) errors.push(`${where}: id, label, members obrigatórios`);
    if (!isDate(s.reference_date)) errors.push(`${where}: reference_date obrigatória`);
    if (!s.sources?.length || s.sources.some((x) => !x.url || !x.accessed)) errors.push(`${where}: fontes obrigatórias`);
    for (const m of s.members || []) if (!types.has(`country:${m}`)) errors.push(`${where}: membro ${m} não é jurisdição do grafo`);
  }
}

// Perguntas
const MODES = new Set(['physical_geography', 'geopolitics', 'history']);
const ANSWER = new Set(['single_entity', 'entity_set', 'ordered_sequence', 'year']);
const qids = new Set();
const answerTypeCount = new Map();
let published = 0, total = 0;
const perMode = {};
for (const f of readDir(path.join(C, 'questions'))) {
  const d = load(path.join(C, 'questions', f));
  if (!d) continue;
  for (const q of d.questions || []) {
    total++;
    const where = `questions/${f} ${q.id}`;
    const req = ['id', 'version', 'mode', 'format', 'prompt', 'answer_type', 'explanation', 'hints', 'primary_concept_id', 'difficulty', 'region_ids', 'sources', 'editorial_status', 'volatility', 'review_date'];
    for (const k of req) if (q[k] === undefined || q[k] === null || q[k] === '') errors.push(`${where}: campo obrigatório "${k}"`);
    if (qids.has(q.id)) errors.push(`${where}: ID de pergunta duplicado`);
    qids.add(q.id);
    if (!MODES.has(q.mode)) errors.push(`${where}: mode inválido`);
    if (!ANSWER.has(q.answer_type)) errors.push(`${where}: answer_type inválido`);
    if (!['text', 'map_locate'].includes(q.format)) errors.push(`${where}: format inválido`);
    if (!(q.difficulty >= 1 && q.difficulty <= 4)) errors.push(`${where}: difficulty 1–4`);
    if (!Array.isArray(q.hints) || q.hints.length !== 2) errors.push(`${where}: exatamente 2 dicas`);
    const sentences = (q.explanation || '').split(/[.!?](\s|$)/).filter((s) => s && s.trim().length > 3).length;
    if (sentences > 7) warnings.push(`${where}: explicação longa (${sentences} frases)`);
    if (q.volatility !== 'stable' && !isDate(q.reference_date)) errors.push(`${where}: reference_date obrigatória para conteúdo não estável`);
    if (!['stable', 'periodic', 'volatile'].includes(q.volatility)) errors.push(`${where}: volatility inválida`);
    if (q.answer_type === 'year') {
      if (typeof q.correct_number !== 'number') errors.push(`${where}: correct_number obrigatório`);
    } else {
      const ids = q.correct_entity_ids || [];
      if (!ids.length) errors.push(`${where}: correct_entity_ids vazio`);
      if (q.answer_type === 'single_entity' && ids.length !== 1) errors.push(`${where}: single_entity exige 1 ID`);
      if (q.answer_type === 'entity_set' && ids.length < 2) errors.push(`${where}: entity_set exige ≥ 2 IDs`);
      const cats = new Set(q.answer_categories || []);
      if (!cats.size) errors.push(`${where}: answer_categories vazio`);
      for (const id of [...ids, ...(q.accepted_alternatives || []).flat()]) {
        if (!types.has(id)) errors.push(`${where}: entidade inexistente ${id}`);
        else if (!cats.has(types.get(id))) errors.push(`${where}: ${id} (${types.get(id)}) fora de answer_categories`);
      }
    }
    for (const id of [...(q.entity_ids || []), ...(q.map?.highlight_entity_ids || [])]) if (!types.has(id)) errors.push(`${where}: entidade associada inexistente ${id}`);
    if (q.format === 'map_locate' && !q.map?.highlight_entity_ids?.length) errors.push(`${where}: map_locate exige map.highlight_entity_ids`);
    const srcOk = Array.isArray(q.sources) && q.sources.length && q.sources.every((s) => s.url && s.title && isDate(s.accessed));
    if (q.editorial_status === 'published') {
      if (!srcOk) errors.push(`${where}: publicada sem fonte completa (title, url, accessed AAAA-MM-DD)`);
      published++;
      perMode[q.mode] = (perMode[q.mode] || 0) + 1;
    }
    for (const c of q.answer_categories || []) answerTypeCount.set(c, (answerTypeCount.get(c) || 0) + (q.correct_entity_ids?.length || 0));
  }
}
for (const [t, n] of answerTypeCount) {
  if (!neTypes.has(t) && (curatedByType.get(t) || 0) < Math.max(4, n * 2)) warnings.push(`tipo "${t}": ${curatedByType.get(t) || 0} entidades no catálogo para ${n} respostas — poucos distratores`);
}

console.log(`perguntas: ${total} (publicadas: ${published}) ${JSON.stringify(perMode)}`);
console.log(`entidades curadas: ${[...curatedByType].map(([k, v]) => `${k}=${v}`).join(', ') || 0}`);
for (const w of warnings) console.log(`AVISO  ${w}`);
for (const e of errors) console.log(`ERRO   ${e}`);
if (errors.length) { console.log(`${errors.length} erro(s)`); process.exit(1); }
console.log('conteúdo válido');
