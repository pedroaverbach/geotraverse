// Busca no catálogo gerado (public/data/catalog.json) e nas entidades curadas.
// Uso: node scripts/find-entity.mjs "termo" [--type strait] [--limit 20]
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const typeIdx = args.indexOf('--type');
const type = typeIdx >= 0 ? args.splice(typeIdx, 2)[1] : null;
const limIdx = args.indexOf('--limit');
const limit = limIdx >= 0 ? Number(args.splice(limIdx, 2)[1]) : 25;
const q = args.join(' ');
const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

let entities = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/catalog.json'), 'utf8')).entities;
const curDir = path.join(ROOT, 'data/content/entities');
if (fs.existsSync(curDir)) {
  for (const f of fs.readdirSync(curDir).filter((x) => x.endsWith('.json'))) {
    entities = entities.concat(JSON.parse(fs.readFileSync(path.join(curDir, f), 'utf8')).entities.map((e) => ({ ...e, _file: f })));
  }
}
const nq = norm(q);
const hits = entities.filter((e) => (!type || e.type === type) && (!nq || [e.name, e.id, ...(e.aliases || []).map((a) => (typeof a === 'object' ? a.alias : a))].some((s) => norm(s).includes(nq))));
for (const e of hits.slice(0, limit)) console.log(`${e.id}\t${e.type}\t${e.name}${e._file ? `\t(curada: ${e._file})` : ''}`);
console.log(`-- ${hits.length} resultado(s)`);
