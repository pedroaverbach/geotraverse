// Auditoria de layout em vários tamanhos de tela (celulares, dobráveis fechados e abertos, tablet, desktop).
// Uso: node scripts/responsive.mjs <url> <pasta-de-saída> [tamanhos separados por vírgula, ex.: 412x830,720x800]
// Para cada tamanho: abre cada tela, mede transbordamento horizontal e tira uma foto.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const url = process.argv[2] ?? 'http://127.0.0.1:5317/';
const out = process.argv[3] ?? '.';
const DEFAULT = [
  'fold1-capa:280x600', 'capa:344x780', 'capa-nova:412x830', 'celular:360x700', 'celular-alto:390x760',
  'aberto:690x780', 'aberto-largo:750x800', 'aberto-deitado:830x690', 'celular-deitado:780x360', 'desktop:1280x820',
];
const sizes = (process.argv[4] ? process.argv[4].split(',') : DEFAULT).map((s) => {
  const [name, dims] = s.includes(':') ? s.split(':') : [s, s];
  const [w, h] = dims.split('x').map(Number);
  return { name, w, h };
});
const screensArg = process.env.SCREENS ? process.env.SCREENS.split(',') : ['home', 'land', 'sea', 'expedition', 'linear', 'quiz', 'progress', 'settings', 'about', 'review'];
fs.mkdirSync(out, { recursive: true });

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'geo-resp-'));
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  userDataDir: profile,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-first-run', '--no-default-browser-check'],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];

async function audit(page, label) {
  return page.evaluate(() => {
    const W = document.documentElement.clientWidth;
    const H = window.innerHeight;
    const scrollW = document.documentElement.scrollWidth;
    const bad = [];
    for (const el of document.querySelectorAll('body *')) {
      if (el.closest('.maplibregl-map, .itinerary, .table-scroll')) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > W + 1 || r.left < -1) {
        const cls = typeof el.className === 'string' ? el.className : '';
        bad.push(`${el.tagName.toLowerCase()}${cls ? '.' + cls.split(' ').join('.') : ''} [${Math.round(r.left)}..${Math.round(r.right)}] "${(el.textContent ?? '').trim().slice(0, 40)}"`);
      }
    }
    // só o elemento mais externo de cada cadeia interessa
    const map = document.querySelector('.map-wrap');
    const mr = map?.getBoundingClientRect();
    const canvas = document.querySelector('.maplibregl-canvas');
    const cr = canvas?.getBoundingClientRect();
    return {
      W, H, scrollW, scrollH: document.documentElement.scrollHeight,
      bad: bad.slice(0, 8),
      map: mr ? { w: Math.round(mr.width), h: Math.round(mr.height) } : null,
      canvas: cr ? { w: Math.round(cr.width), h: Math.round(cr.height) } : null,
    };
  }).then((r) => ({ label, ...r }));
}

async function clickText(page, sel, text) {
  const ok = await page.evaluate((sel, text) => {
    const el = [...document.querySelectorAll(sel)].find((x) => x.textContent.includes(text));
    if (el) { el.click(); return true; }
    return false;
  }, sel, text);
  if (!ok) throw new Error(`não achei ${sel} "${text}"`);
}

const SCREENS = {
  home: async () => {},
  land: async (p) => { await clickText(p, 'button.mode', 'Travessia terrestre'); await sleep(2600); },
  sea: async (p) => { await clickText(p, 'button.mode', 'Travessia marítima'); await sleep(2800); },
  expedition: async (p) => { await clickText(p, 'button.mode', 'Expedição integrada'); await sleep(3500); },
  linear: async (p) => { await clickText(p, 'button.mode', 'Rota costeira'); await sleep(2600); },
  quiz: async (p) => { await clickText(p, 'button.mode', 'Geografia física'); await sleep(2600); },
  progress: async (p) => { await clickText(p, 'button', 'Progresso'); await sleep(500); },
  settings: async (p) => { await clickText(p, 'button', 'Configurações'); await sleep(500); },
  about: async (p) => { await clickText(p, 'button', 'Dados e política'); await sleep(500); },
  review: async (p) => { await clickText(p, 'button.mode', 'Revisão de erros'); await sleep(500); },
};

// Simula um dobrável: começa fechado (tela de fora), abre, meio dobra nos dois sentidos e fecha de novo.
async function foldScenario() {
  const page = await browser.newPage();
  const cdp = await page.createCDPSession();
  const set = async (w, h, feature) => {
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    // a dobradiça só é emulada pelo campo displayFeature das métricas do aparelho
    if (feature) await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true, displayFeature: feature });
    await sleep(1200);
  };
  const check = async (label) => {
    const r = await audit(page, label);
    const seg = await page.evaluate(() => ({
      v: matchMedia('(vertical-viewport-segments: 2)').matches,
      h: matchMedia('(horizontal-viewport-segments: 2)').matches,
      map: (() => { const m = document.querySelector('.map-wrap')?.getBoundingClientRect(); return m ? [Math.round(m.left), Math.round(m.top), Math.round(m.right), Math.round(m.bottom)] : null; })(),
      panel: (() => { const m = document.querySelector('.panel')?.getBoundingClientRect(); return m ? [Math.round(m.left), Math.round(m.top), Math.round(m.right), Math.round(m.bottom)] : null; })(),
    }));
    const mapOk = r.map && r.canvas && Math.abs(r.map.w - r.canvas.w) <= 2 && Math.abs(r.map.h - r.canvas.h) <= 2;
    const overflow = r.scrollW > r.W + 1 || r.bad.length;
    console.log(`${overflow || !mapOk ? '✗' : '✓'} dobra ${label}: ${r.W}x${r.H} mapa=${seg.map} painel=${seg.panel} canvas=${r.canvas?.w}x${r.canvas?.h} segmentos v=${seg.v} h=${seg.h}`);
    if (overflow || !mapOk) problems.push(`dobra ${label}`);
    await page.screenshot({ path: path.join(out, `dobra-${label}.png`) });
  };
  await set(412, 830);
  await page.goto(url, { waitUntil: 'networkidle0' });
  await sleep(400);
  await clickText(page, 'button.mode', 'Travessia terrestre');
  await sleep(2600);
  await check('1-fechado');
  await set(750, 800);
  await check('2-aberto');
  await set(830, 700, { orientation: 'horizontal', offset: 340, maskLength: 20 });
  await check('3-meio-dobrado-notebook');
  await set(750, 800, { orientation: 'vertical', offset: 365, maskLength: 20 });
  await check('4-meio-dobrado-livro');
  await set(412, 830);
  await check('5-fechado-de-novo');
  await page.close();
}

try {
  if (process.env.DOBRA) await foldScenario();
  for (const s of process.env.DOBRA === 'so' ? [] : sizes) {
    const page = await browser.newPage();
    const mobile = s.w < 1000;
    await page.setViewport({ width: s.w, height: s.h, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
    const logs = [];
    page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') logs.push(`console: ${m.text()}`); });
    for (const name of screensArg) {
      await page.goto(url, { waitUntil: 'networkidle0' });
      await sleep(400);
      try {
        await SCREENS[name](page);
      } catch (e) {
        problems.push(`${s.name} ${name}: ${e.message}`);
        continue;
      }
      const r = await audit(page, `${s.name} ${name}`);
      await page.screenshot({ path: path.join(out, `${s.name}-${name}.png`), fullPage: false });
      const overflow = r.scrollW > r.W + 1 || r.bad.length;
      const mapBad = r.map && r.canvas && (Math.abs(r.map.w - r.canvas.w) > 2 || Math.abs(r.map.h - r.canvas.h) > 2);
      console.log(`${overflow ? '✗' : '✓'} ${s.name} (${s.w}x${s.h}) ${name}: scrollW=${r.scrollW} scrollH=${r.scrollH}${r.map ? ` mapa=${r.map.w}x${r.map.h}` : ''}${mapBad ? ` CANVAS=${r.canvas.w}x${r.canvas.h}` : ''}`);
      if (overflow) { problems.push(`${s.name} ${name}`); for (const b of r.bad) console.log('    ', b); }
    }
    if (logs.length) console.log('   erros:', logs.slice(0, 5).join(' | '));
    await page.close();
  }
} finally {
  console.log(problems.length ? `\nPROBLEMAS: ${problems.length}\n${problems.join('\n')}` : '\nsem transbordamento');
  await browser.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
