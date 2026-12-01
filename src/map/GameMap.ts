// Globo/mapa do jogo (MapLibre). Tudo é derivado do estado do jogo: destaques e faixa são
// recalculados a partir de seleções, nunca guardados só como efeito gráfico (PRD §7.3).
import { Map as MLMap, LngLatBounds, setWorkerUrl, type FilterSpecification, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// O worker do MapLibre é servido como arquivo estático do próprio app (public/vendor), sem CDN — funciona offline.
setWorkerUrl(new URL(`${import.meta.env.BASE_URL}vendor/maplibre-gl-worker.mjs`, location.href).href);
import type { Feature, FeatureCollection, Geometry, LineString, MultiLineString } from 'geojson';
import type { BaseGeo, FC } from '../data/loader';
import type { Assistance } from '../store/db';

export interface Highlight {
  jurs?: string[];
  clusters?: string[];
  units?: string[];
}

export type StripState = 'player' | 'given' | 'revealed';
export interface StripSeg {
  key: string;
  coords: [number, number][];
  state: StripState;
}

export interface MapOptions {
  projection: 'globe' | 'flat';
  assistance: Assistance;
  reducedMotion: boolean;
}

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };
const NONE: FilterSpecification = ['==', ['get', 'j'], '__nenhum__'];

function matchFilter(h?: Highlight | null): FilterSpecification {
  if (!h) return NONE;
  const parts: FilterSpecification[] = [];
  if (h.jurs?.length) parts.push(['in', ['get', 'j'], ['literal', h.jurs]] as FilterSpecification);
  if (h.clusters?.length) parts.push(['in', ['get', 'c'], ['literal', h.clusters]] as FilterSpecification);
  if (h.units?.length) parts.push(['in', ['get', 'u'], ['literal', h.units]] as FilterSpecification);
  if (!parts.length) return NONE;
  return ['all', ['!=', ['get', 'x'], 1], ['any', ...parts]] as FilterSpecification;
}

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888';
}

function palette() {
  return {
    water: cssVar('--water'),
    land: cssVar('--land'),
    border: cssVar('--border-line'),
    route: cssVar('--route'),
    blue: cssVar('--chart-blue'),
    warn: cssVar('--warn'),
    ink: cssVar('--ink'),
    sheet: cssVar('--sheet'),
  };
}

/** Divide linhas que cruzam o antimeridiano para não desenhar traços atravessando o planeta (A34). */
export function splitAntimeridian(coords: [number, number][]): [number, number][][] {
  const out: [number, number][][] = [];
  let cur: [number, number][] = [];
  for (let i = 0; i < coords.length; i++) {
    if (i > 0 && Math.abs(coords[i][0] - coords[i - 1][0]) > 180) {
      if (cur.length > 1) out.push(cur);
      cur = [];
    }
    cur.push(coords[i]);
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

const BORDER_OPACITY: Record<Assistance, number> = { assisted: 0.85, semi: 0.32, hard: 0 };

/**
 * Estado das feições físicas (propriedade `s`): sel/cur = escolha do jogador ou acerto (magenta); ctx = contexto do
 * enunciado; org/dst = origem e destino; miss/opt = faltou ou solução ótima (azul tracejado); bad = errado; forb = proibido.
 */
export type PhysState = 'sel' | 'cur' | 'ctx' | 'org' | 'dst' | 'miss' | 'opt' | 'bad' | 'forb';
const DASHED: PhysState[] = ['miss', 'opt', 'dst', 'forb'];
const physColor = (p: { route: string; blue: string; warn: string }) => ['match', ['get', 's'], ['ctx', 'miss', 'org', 'dst', 'opt'], p.blue, ['bad', 'forb'], p.warn, p.route];
const PHYS_OPACITY = ['match', ['get', 's'], 'ctx', 0.2, 'org', 0.4, 'dst', 0.22, 'forb', 0.1, 'cur', 0.55, 'opt', 0.3, 0.35];

export class GameMap {
  map: MLMap;
  ready: Promise<void>;
  private opts: MapOptions;
  private anim: number | null = null;
  private strip: StripSeg[] = [];
  /** Último enquadramento pedido pelo jogo; refeito quando a tela muda muito (dobrar, desdobrar, girar). */
  private lastFit: { bboxes: [number, number, number, number][]; padding: number } | null = null;
  private userMoved = false;
  private resizeObs: ResizeObserver | null = null;
  private lastSize = { w: 0, h: 0 };
  private refitTimer: number | undefined;

  constructor(container: HTMLElement, base: BaseGeo, opts: MapOptions) {
    this.opts = opts;
    const p = palette();
    const style: StyleSpecification = {
      version: 8,
      projection: { type: opts.projection === 'globe' ? 'globe' : 'mercator' },
      sky: { 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.5, 4, 0.15, 6, 0] },
      sources: {
        land: { type: 'geojson', data: base.land as FC, attribution: 'Natural Earth (domínio público)' },
        countries: { type: 'geojson', data: base.countries as FC },
        lakes: { type: 'geojson', data: base.lakes as FC },
        strip: { type: 'geojson', data: EMPTY },
        stripAnim: { type: 'geojson', data: EMPTY },
        phys: { type: 'geojson', data: EMPTY },
      },
      layers: [
        { id: 'water', type: 'background', paint: { 'background-color': p.water } },
        { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': p.land, 'fill-antialias': false } },
        { id: 'lakes', type: 'fill', source: 'lakes', paint: { 'fill-color': p.water } },
        { id: 'excluded', type: 'fill', source: 'countries', filter: ['==', ['get', 'x'], 1], paint: { 'fill-color': p.border, 'fill-opacity': 0.12 } },
        { id: 'origin-fill', type: 'fill', source: 'countries', filter: NONE, paint: { 'fill-color': p.blue, 'fill-opacity': 0.42 } },
        { id: 'dest-fill', type: 'fill', source: 'countries', filter: NONE, paint: { 'fill-color': p.blue, 'fill-opacity': 0.2 } },
        { id: 'forbid-fill', type: 'fill', source: 'countries', filter: NONE, paint: { 'fill-color': p.warn, 'fill-opacity': 0.1 } },
        { id: 'optimal-fill', type: 'fill', source: 'countries', filter: NONE, paint: { 'fill-color': p.blue, 'fill-opacity': 0.3 } },
        { id: 'sel-fill', type: 'fill', source: 'countries', filter: NONE, paint: { 'fill-color': p.route, 'fill-opacity': 0.26 } },
        { id: 'cur-fill', type: 'fill', source: 'countries', filter: NONE, paint: { 'fill-color': p.route, 'fill-opacity': 0.5 } },
        { id: 'invalid-fill', type: 'fill', source: 'countries', filter: NONE, paint: { 'fill-color': p.warn, 'fill-opacity': 0.45 } },
        { id: 'borders', type: 'line', source: 'countries', paint: { 'line-color': p.border, 'line-width': 0.6, 'line-opacity': BORDER_OPACITY[opts.assistance] } },
        { id: 'origin-line', type: 'line', source: 'countries', filter: NONE, paint: { 'line-color': p.blue, 'line-width': 1.6 } },
        { id: 'dest-line', type: 'line', source: 'countries', filter: NONE, paint: { 'line-color': p.blue, 'line-width': 1.6, 'line-dasharray': [2, 1.5] } },
        { id: 'forbid-line', type: 'line', source: 'countries', filter: NONE, paint: { 'line-color': p.warn, 'line-width': 1, 'line-dasharray': [1, 1.5], 'line-opacity': 0.8 } },
        { id: 'optimal-line', type: 'line', source: 'countries', filter: NONE, paint: { 'line-color': p.blue, 'line-width': 1.4, 'line-dasharray': [3, 2] } },
        { id: 'sel-line', type: 'line', source: 'countries', filter: NONE, paint: { 'line-color': p.route, 'line-width': 1.1 } },
        { id: 'cur-line', type: 'line', source: 'countries', filter: NONE, paint: { 'line-color': p.route, 'line-width': 2 } },
        { id: 'invalid-line', type: 'line', source: 'countries', filter: NONE, paint: { 'line-color': p.warn, 'line-width': 2, 'line-dasharray': [1, 1] } },
        { id: 'phys-fill', type: 'fill', source: 'phys', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': physColor(p) as never, 'fill-opacity': PHYS_OPACITY as never } },
        { id: 'phys-line', type: 'line', source: 'phys', filter: ['all', ['!=', ['geometry-type'], 'Point'], ['!', ['in', ['get', 's'], ['literal', DASHED]]]] as FilterSpecification, paint: { 'line-color': physColor(p) as never, 'line-width': ['case', ['==', ['geometry-type'], 'LineString'], 3, ['==', ['get', 's'], 'cur'], 2.2, 1.4] } },
        { id: 'phys-line-dash', type: 'line', source: 'phys', filter: ['all', ['!=', ['geometry-type'], 'Point'], ['in', ['get', 's'], ['literal', DASHED]]] as FilterSpecification, paint: { 'line-color': physColor(p) as never, 'line-width': ['case', ['==', ['geometry-type'], 'LineString'], 3, 1.6], 'line-dasharray': [2, 1.5] } },
        { id: 'phys-pt', type: 'circle', source: 'phys', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': ['match', ['get', 's'], 'cur', 8, 'ctx', 5, 7], 'circle-color': physColor(p) as never, 'circle-stroke-color': p.sheet, 'circle-stroke-width': 2 } },
        { id: 'strip-revealed', type: 'line', source: 'strip', filter: ['==', ['get', 's'], 'revealed'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': p.blue, 'line-width': 4, 'line-dasharray': [1.2, 1.2] } },
        { id: 'strip-casing', type: 'line', source: 'strip', filter: ['!=', ['get', 's'], 'revealed'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': p.sheet, 'line-width': 8 } },
        { id: 'strip', type: 'line', source: 'strip', filter: ['!=', ['get', 's'], 'revealed'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': p.route, 'line-width': 5, 'line-opacity': ['case', ['==', ['get', 's'], 'given'], 0.6, 1] } },
        { id: 'strip-anim', type: 'line', source: 'stripAnim', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': p.route, 'line-width': 5 } },
      ],
    };
    this.map = new MLMap({
      container,
      style,
      center: [10, 25],
      zoom: 1.4,
      minZoom: 0.5,
      maxZoom: 9,
      renderWorldCopies: false,
      attributionControl: { compact: true },
      dragRotate: false,
      touchPitch: false,
      fadeDuration: 0,
    });
    this.ready = new Promise((res) => this.map.once('load', () => res()));
    if (import.meta.env.DEV) (window as unknown as { __gm: GameMap }).__gm = this;
    this.applyAssistance(opts.assistance);
    // em mapas estreitos o crédito começa recolhido no botão ⓘ (continua acessível com um toque)
    void this.ready.then(() => {
      if (container.clientWidth < 560) container.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
    });
    // o jogador mexeu no mapa? então não reenquadramos por conta própria
    this.map.on('movestart', (e) => {
      if ((e as { originalEvent?: unknown }).originalEvent) this.userMoved = true;
    });
    if (typeof ResizeObserver !== 'undefined') {
      this.lastSize = { w: container.clientWidth, h: container.clientHeight };
      this.resizeObs = new ResizeObserver(() => this.onResize(container));
      this.resizeObs.observe(container);
    }
  }

  /** Mudança grande de tamanho (ex.: abrir o dobrável): ajusta o desenho e, se o jogador não mexeu, reenquadra o desafio. */
  private onResize(el: HTMLElement) {
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (!w || !h) return;
    const { w: pw, h: ph } = this.lastSize;
    const big = !pw || !ph || Math.abs(w - pw) / pw > 0.15 || Math.abs(h - ph) / ph > 0.15;
    if (!big) return;
    this.lastSize = { w, h };
    window.clearTimeout(this.refitTimer);
    this.refitTimer = window.setTimeout(() => {
      this.map.resize();
      if (this.lastFit && !this.userMoved) this.fit(this.lastFit.bboxes, this.lastFit.padding, true);
    }, 180);
  }

  destroy() {
    if (this.anim) cancelAnimationFrame(this.anim);
    window.clearTimeout(this.refitTimer);
    this.resizeObs?.disconnect();
    this.map.remove();
  }

  private whenReady(fn: () => void) {
    if (this.map.loaded() || this.map.isStyleLoaded()) fn();
    else void this.ready.then(fn);
  }

  setProjection(p: 'globe' | 'flat') {
    this.whenReady(() => this.map.setProjection({ type: p === 'globe' ? 'globe' : 'mercator' }));
  }

  applyAssistance(a: Assistance) {
    this.opts.assistance = a;
    this.whenReady(() => {
      this.map.setPaintProperty('borders', 'line-opacity', BORDER_OPACITY[a]);
      this.map.setLayoutProperty('excluded', 'visibility', a === 'hard' ? 'none' : 'visible');
    });
  }

  refreshTheme() {
    const p = palette();
    this.whenReady(() => {
      const set = (id: string, prop: string, v: unknown) => this.map.setPaintProperty(id, prop as never, v as never);
      set('water', 'background-color', p.water);
      set('land', 'fill-color', p.land);
      set('lakes', 'fill-color', p.water);
      set('borders', 'line-color', p.border);
      set('excluded', 'fill-color', p.border);
      for (const id of ['origin-fill', 'dest-fill', 'optimal-fill']) set(id, 'fill-color', p.blue);
      for (const id of ['origin-line', 'dest-line', 'optimal-line', 'strip-revealed']) set(id, 'line-color', p.blue);
      for (const id of ['sel-fill', 'cur-fill']) set(id, 'fill-color', p.route);
      for (const id of ['sel-line', 'cur-line', 'strip', 'strip-anim']) set(id, 'line-color', p.route);
      set('phys-fill', 'fill-color', physColor(p));
      set('phys-line', 'line-color', physColor(p));
      set('phys-line-dash', 'line-color', physColor(p));
      set('phys-pt', 'circle-color', physColor(p));
      set('phys-pt', 'circle-stroke-color', p.sheet);
      set('strip-casing', 'line-color', p.sheet);
      for (const id of ['forbid-fill', 'invalid-fill']) set(id, 'fill-color', p.warn);
      for (const id of ['forbid-line', 'invalid-line']) set(id, 'line-color', p.warn);
    });
  }

  /** Atualiza todos os destaques de uma vez (sem resíduos visuais). */
  setHighlights(h: {
    origin?: Highlight | null;
    dest?: Highlight | null;
    forbidden?: Highlight | null;
    selected?: Highlight | null;
    current?: Highlight | null;
    optimal?: Highlight | null;
    invalid?: Highlight | null;
  }) {
    this.whenReady(() => {
      const f = (id: string, hl?: Highlight | null) => this.map.setFilter(id, matchFilter(hl));
      f('origin-fill', h.origin); f('origin-line', h.origin);
      f('dest-fill', h.dest); f('dest-line', h.dest);
      f('forbid-fill', h.forbidden); f('forbid-line', h.forbidden);
      f('sel-fill', h.selected); f('sel-line', h.selected);
      f('cur-fill', h.current); f('cur-line', h.current);
      f('optimal-fill', h.optimal); f('optimal-line', h.optimal);
      f('invalid-fill', h.invalid); f('invalid-line', h.invalid);
    });
  }

  /** Faixa linear: só o prefixo resolvido (e, ao final, trechos revelados). Anima o último trecho novo. */
  setStrip(segs: StripSeg[], animateKey?: string) {
    this.whenReady(() => {
      const prevKeys = new Set(this.strip.map((s) => s.key));
      this.strip = segs;
      const toAnimate = animateKey && !prevKeys.has(animateKey) && !this.opts.reducedMotion ? segs.find((s) => s.key === animateKey) : undefined;
      const still = segs.filter((s) => s !== toAnimate);
      (this.map.getSource('strip') as GeoJSONSource).setData(this.stripFC(still));
      if (this.anim) cancelAnimationFrame(this.anim);
      (this.map.getSource('stripAnim') as GeoJSONSource).setData(EMPTY);
      if (toAnimate) this.animate(toAnimate);
    });
  }

  private stripFC(segs: StripSeg[]): FeatureCollection {
    const features: Feature<MultiLineString>[] = segs.map((s) => ({
      type: 'Feature',
      properties: { s: s.state, k: s.key },
      geometry: { type: 'MultiLineString', coordinates: splitAntimeridian(s.coords) },
    }));
    return { type: 'FeatureCollection', features };
  }

  private animate(seg: StripSeg) {
    const coords = seg.coords;
    const cum = [0];
    for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + Math.hypot(coords[i][0] - coords[i - 1][0], coords[i][1] - coords[i - 1][1]));
    const total = cum[cum.length - 1] || 1;
    const duration = 450;
    const t0 = performance.now();
    const src = this.map.getSource('stripAnim') as GeoJSONSource;
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / duration);
      const target = total * (1 - Math.pow(1 - t, 3));
      let k = 1;
      while (k < coords.length && cum[k] < target) k++;
      const part = coords.slice(0, k);
      if (k < coords.length && k > 0) {
        const r = (target - cum[k - 1]) / (cum[k] - cum[k - 1] || 1);
        part.push([coords[k - 1][0] + (coords[k][0] - coords[k - 1][0]) * r, coords[k - 1][1] + (coords[k][1] - coords[k - 1][1]) * r]);
      }
      const line: Feature<LineString> = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: part } };
      void src.setData(part.length > 1 ? { type: 'FeatureCollection', features: [line] } : EMPTY);
      if (t < 1) this.anim = requestAnimationFrame(step);
      else {
        this.anim = null;
        void src.setData(EMPTY);
        (this.map.getSource('strip') as GeoJSONSource).setData(this.stripFC(this.strip));
      }
    };
    this.anim = requestAnimationFrame(step);
  }

  setPhysical(features: Feature<Geometry>[]) {
    this.whenReady(() => (this.map.getSource('phys') as GeoJSONSource).setData({ type: 'FeatureCollection', features }));
  }

  /** Enquadra uma lista de retângulos [O, S, L, N]; retângulos que cruzam o antimeridiano viram o centro ± 25°. */
  fit(bboxes: [number, number, number, number][], padding = 40, instant = false) {
    if (!bboxes.length) return;
    this.lastFit = { bboxes, padding };
    this.userMoved = false;
    const b = new LngLatBounds();
    for (const bb of bboxes) {
      let [w, s, e, n] = bb;
      if (e - w > 180) {
        const cx = (w + e) / 2;
        w = cx - 25;
        e = cx + 25;
      }
      b.extend([w, s]);
      b.extend([e, n]);
    }
    this.whenReady(() => {
      // margem proporcional ao mapa: num mapa pequeno de celular, 40 px de cada lado sobraria pouco
      const el = this.map.getContainer();
      const pad = Math.max(8, Math.round(Math.min(padding, Math.min(el.clientWidth, el.clientHeight) * 0.12)));
      this.map.fitBounds(b, { padding: pad, maxZoom: 6, duration: instant || this.opts.reducedMotion ? 0 : 700 });
    });
  }

  /** Olha para um ponto com zoom fixo (rotas grandes demais para caber num enquadramento). */
  lookAt(center: [number, number], zoom = 0.8) {
    this.lastFit = null;
    this.userMoved = false;
    this.whenReady(() => this.map.easeTo({ center: [((center[0] + 540) % 360) - 180, center[1]], zoom, duration: this.opts.reducedMotion ? 0 : 700 }));
  }

  /** Move a câmera suavemente só se o alvo estiver fora da área visível (não tira o controle do jogador). */
  ensureVisible(bbox: [number, number, number, number]) {
    this.whenReady(() => {
      const [w, s, e, n] = bbox;
      const c: [number, number] = e - w > 180 ? [(w + e) / 2, (s + n) / 2] : [(w + e) / 2, (s + n) / 2];
      const vb = this.map.getBounds();
      if (vb.contains(c)) return;
      this.map.easeTo({ center: c, duration: this.opts.reducedMotion ? 0 : 600 });
    });
  }

  setReducedMotion(r: boolean) {
    this.opts.reducedMotion = r;
  }
}

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}
