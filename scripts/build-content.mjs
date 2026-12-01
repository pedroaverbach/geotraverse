// Empacota o conteúdo editorial publicado em public/data/content.json.
// Só entram perguntas com editorial_status "published" e fonte completa; rascunhos ficam fora do app.
// Rode `npm run validate:content` antes (o build também valida o essencial aqui).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(import.meta.dirname, '..');
const C = path.join(ROOT, 'data/content');
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const files = (d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith('.json')).sort() : []);

const catalog = read(path.join(ROOT, 'public/data/catalog.json'));
const ids = new Set(catalog.entities.map((e) => e.id));

let questions = [];
let drafts = 0;
for (const f of files(path.join(C, 'questions'))) {
  for (const q of read(path.join(C, 'questions', f)).questions || []) {
    const srcOk = Array.isArray(q.sources) && q.sources.length && q.sources.every((s) => s.url && s.title && s.accessed);
    const idsOk = [...(q.correct_entity_ids || []), ...(q.map?.highlight_entity_ids || [])].every((id) => ids.has(id));
    if (q.editorial_status !== 'published' || !srcOk) { drafts++; continue; }
    if (!idsOk) { console.warn(`AVISO: ${q.id} referencia entidade ausente do catálogo — fora do pacote`); drafts++; continue; }
    const { verification_note, ...rest } = q;
    questions.push(rest);
  }
}
let sets = [];
for (const f of files(path.join(C, 'sets'))) {
  const d = read(path.join(C, 'sets', f));
  if (Array.isArray(d.sets)) sets = sets.concat(d.sets);
}
const body = { questions, sets };
const version = `content-${crypto.createHash('sha1').update(JSON.stringify(body)).digest('hex').slice(0, 10)}`;
fs.writeFileSync(path.join(ROOT, 'public/data/content.json'), JSON.stringify({ version, ...body }));
console.log(`content.json: ${questions.length} perguntas publicadas (${drafts} rascunhos/excluídas), ${sets.length} conjuntos — ${version}`);
