// Teste de fumaça de interface com o Chrome local em modo invisível (perfil temporário).
// Uso: node scripts/smoke.mjs <url> <pasta-de-saída> [cenário]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const url = process.argv[2] ?? 'http://127.0.0.1:5317/';
const out = process.argv[3] ?? '.';
const scenario = process.argv[4] ?? 'land';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'geo-smoke-'));
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  userDataDir: profile,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-first-run', '--no-default-browser-check'],
});
const page = await browser.newPage();
const width = Number(process.env.W ?? 1280), height = Number(process.env.H ?? 820);
await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: width < 600, hasTouch: width < 600 });
await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: process.env.SCHEME ?? 'light' }]);
const logs = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
const shot = async (name) => { await page.screenshot({ path: path.join(out, `${name}.png`) }); console.log('shot', name); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clickText = async (sel, text) => {
  const ok = await page.evaluate((sel, text) => {
    const el = [...document.querySelectorAll(sel)].find((x) => x.textContent.includes(text));
    if (el) { el.click(); return true; }
    return false;
  }, sel, text);
  if (!ok) throw new Error(`não achei ${sel} "${text}"`);
};
const typeAndPick = async (text, optionText) => {
  const input = await page.$('input[role=combobox]');
  await input.click();
  await input.type(text, { delay: 20 });
  await sleep(250);
  const opts = await page.$$eval('[role=option]', (els) => els.map((e) => e.textContent));
  const idx = opts.findIndex((o) => o.includes(optionText));
  if (idx < 0) throw new Error(`opção "${optionText}" não encontrada em ${JSON.stringify(opts)}`);
  for (let i = 0; i <= idx; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await sleep(300);
  return opts;
};
const mapLoaded = () => page.evaluate(() => window.__gm?.map?.isStyleLoaded?.() ?? false);

try {
  await page.goto(url, { waitUntil: 'networkidle0' });
  await sleep(600);
  await shot(`${scenario}-00-home`);
  if (scenario === 'land') {
    await clickText('button.mode', 'Travessia terrestre');
    await sleep(2500);
    console.log('mapa carregado:', await mapLoaded());
    const brief = await page.$eval('.brief', (e) => e.innerText);
    console.log('enunciado:', brief.replace(/\n/g, ' | '));
    await shot(`${scenario}-01-desafio`);
    // escolher um vizinho plausível da origem para testar o destaque
    const origin = await page.$eval('.node.origin .nm', (e) => e.textContent);
    console.log('origem:', origin);
    const opts = await typeAndPick('ira', 'Irã');
    console.log('busca "ira":', opts.slice(0, 5));
    await sleep(800);
    await shot(`${scenario}-02-selecao`);
    await clickText('button', 'Dica (1/2');
    await sleep(200);
    await clickText('button', 'Confirmar percurso');
    await sleep(1500);
    await shot(`${scenario}-03-resultado`);
    await clickText('button', 'Solução ótima');
    await sleep(1200);
    await shot(`${scenario}-04-otima`);
  } else if (scenario === 'quiz') {
    await clickText('button.mode', 'Geografia física');
    await sleep(2500);
    for (let k = 0; k < 3; k++) {
      const prompt = await page.$eval('.question-text', (e) => e.innerText);
      console.log(`pergunta ${k + 1}:`, prompt.slice(0, 140));
      await shot(`${scenario}-0${k}-pergunta`);
      const hasYear = await page.$('input[type=number]');
      if (hasYear) await page.type('input[type=number]', '1950');
      else {
        const input = await page.$('input[role=combobox]');
        await input.type('ma', { delay: 20 });
        await sleep(250);
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');
        await sleep(200);
      }
      await clickText('button', 'Confirmar');
      await sleep(1200);
      await shot(`${scenario}-0${k}-correcao`);
      await clickText('button', 'Próxima pergunta');
      await sleep(1500);
    }
  } else if (scenario === 'mobile') {
    await clickText('button.mode', 'Travessia terrestre');
    await sleep(2500);
    await shot(`${scenario}-01-desafio`);
    await typeAndPick('fran', 'França');
    await sleep(600);
    await shot(`${scenario}-02-selecao`);
  } else if (scenario === 'linear') {
    await clickText('button.mode', 'Rota costeira');
    await sleep(2500);
    console.log('mapa carregado:', await mapLoaded());
    const title = await page.$eval('.brief h1', (e) => e.innerText);
    console.log('rota:', title);
    await shot(`${scenario}-01-inicio`);
    const steps = await page.evaluate(async () => {
      const r = await fetch('/data/linear-routes.json').then((x) => x.json());
      const t = document.querySelector('.brief h1').innerText.toLowerCase();
      const route = r.routes.find((x) => t.includes(x.title.toLowerCase().split(' ')[0]));
      return route ? route.steps.map((s) => s.name) : [];
    });
    console.log('etapas:', steps.join(' > '));
    await typeAndPick('Mali', 'Mali'); // erro proposital
    await shot(`${scenario}-02-erro`);
    for (const nm of steps.slice(1, 5)) await typeAndPick(nm.slice(0, 6), nm);
    await sleep(900);
    await shot(`${scenario}-03-progresso`);
    await clickText('button', 'Desistir e revelar');
    await sleep(1200);
    await shot(`${scenario}-04-revelado`);
  }
} catch (e) {
  console.log('FALHA:', e.message);
  await shot(`${scenario}-erro`);
} finally {
  console.log(logs.length ? `console:\n${logs.slice(0, 15).join('\n')}` : 'console limpo');
  await browser.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
