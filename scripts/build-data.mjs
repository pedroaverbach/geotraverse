// Orquestrador: gera todos os arquivos de dados de public/data a partir de data-raw/ e data/.
// Uso: npm run data   (requer os zips do Natural Earth em data-raw/, ver docs/DADOS.md)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildLand, ms, OUT, BUILD, ROOT, RAW, readJSON } from './build-land.mjs';
import { buildCoastalRoutes } from './build-routes.mjs';
import { buildCatalog } from './build-catalog.mjs';

const t0 = Date.now();
fs.mkdirSync(OUT, { recursive: true });
const write = (name, obj) => {
  const s = JSON.stringify(obj);
  fs.writeFileSync(path.join(OUT, name), s);
  return { file: name, bytes: s.length, sha1: crypto.createHash('sha1').update(s).digest('hex').slice(0, 12) };
};

// 1. Grafo terrestre
const land = buildLand();
console.log(land.log.join('\n'));
const files = [];
files.push(write('land-graph.json', land.graph));

// 2. Geometria de renderização (países simplificados + terra dissolvida + grandes lagos)
const lakesIn = path.join(BUILD, 'base_lakes.geojson');
ms([path.join(RAW, 'ne_10m_lakes', 'ne_10m_lakes.shp'), '-filter', 'scalerank <= 4', '-filter-fields', 'name', '-o', lakesIn, 'format=geojson']);
const renderOut = path.join(OUT, 'base.topo.json');
ms([
  '-i', land.renderIn, lakesIn, 'combine-files',
  '-rename-layers', 'countries,lakes',
  '-simplify', '5%', 'weighted', 'keep-shapes',
  '-filter-islands', 'min-area=4km2', 'target=lakes',
  '-dissolve', 'target=countries', '+', 'name=land',
  '-o', renderOut, 'format=topojson', 'quantization=100000', 'target=countries,land,lakes',
]);
files.push({ file: 'base.topo.json', bytes: fs.statSync(renderOut).size });

// 3. Rotas lineares costeiras
const defs = readJSON(path.join(ROOT, 'data/routes/linear-routes.src.json')).routes;
const { routes, report } = buildCoastalRoutes(land, defs, land.jurName);
console.log(report.filter((r) => r.startsWith('ROTA') || r.includes('AVISO')).join('\n'));
files.push(write('linear-routes.json', { version: `routes-${land.graph.version}`, routes }));

// 4. Catálogo + geometria física
const entities = buildCatalog(land.graph);
const curatedDir = path.join(ROOT, 'data/content/entities');
let curated = [];
if (fs.existsSync(curatedDir)) {
  for (const f of fs.readdirSync(curatedDir).filter((x) => x.endsWith('.json')).sort()) {
    try {
      curated = curated.concat(readJSON(path.join(curatedDir, f)).entities || []);
    } catch (e) {
      console.warn(`AVISO: ${f} ignorado (${e.message})`);
    }
  }
}
const known = new Set(entities.map((e) => e.id));
for (const e of curated) {
  if (known.has(e.id)) { console.warn(`AVISO: entidade curada duplica ID existente e foi ignorada: ${e.id}`); continue; }
  known.add(e.id);
  entities.push({ ...e, curated: true });
}
files.push(write('catalog.json', { version: `catalog-${land.graph.version}-${entities.length}`, entities }));
console.log(`catálogo: ${entities.length} entidades (${curated.length} curadas)`);

const physOut = path.join(OUT, 'physical.topo.json');
ms([
  '-i', ...['rivers', 'lakes', 'regions', 'marine'].map((k) => path.join(BUILD, `phys_${k}.geojson`)), 'combine-files',
  '-rename-layers', 'rivers,lakes,regions,marine',
  '-simplify', '8%', 'weighted', 'keep-shapes',
  '-o', physOut, 'format=topojson', 'quantization=50000', 'target=*',
]);
files.push({ file: 'physical.topo.json', bytes: fs.statSync(physOut).size });

// 5. Manifesto
write('manifest.json', { generatedAt: new Date().toISOString(), graphVersion: land.graph.version, files });
for (const f of files) console.log(`${f.file}: ${(f.bytes / 1024).toFixed(0)} KB`);
console.log(`ok em ${((Date.now() - t0) / 1000).toFixed(1)} s`);
