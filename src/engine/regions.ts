// Macrorregiões do jogo e sub-regiões M49 (via Natural Earth).
import type { LandGraph } from './landGraph';

export interface MacroRegionDef {
  id: string;
  label: string;
  regionUN?: string[];
  subregion?: string[];
  add: string[];
  remove: string[];
}

export interface RegionsData {
  macroRegions: MacroRegionDef[];
  subregionLabels: Record<string, string>;
}

export const WORLD = 'region:mundo';

export class Regions {
  readonly macro: MacroRegionDef[];
  readonly members = new Map<string, Set<string>>();
  readonly byJur = new Map<string, string[]>();
  readonly subregions = new Map<string, Set<string>>();
  readonly subregionLabels: Record<string, string>;

  constructor(data: RegionsData, g: LandGraph) {
    this.macro = data.macroRegions;
    this.subregionLabels = data.subregionLabels;
    for (const r of data.macroRegions) {
      const set = new Set<string>();
      for (const j of g.jurisdictions.values()) {
        if (r.regionUN?.includes(j.regionUN ?? '') || r.subregion?.includes(j.subregion ?? '')) set.add(j.id);
      }
      for (const a of r.add) set.add(a);
      for (const rm of r.remove) {
        if (rm.startsWith('@')) {
          for (const j of g.jurisdictions.values()) if (j.subregion === rm.slice(1)) set.delete(j.id);
        } else set.delete(rm);
      }
      this.members.set(r.id, set);
      for (const j of set) {
        if (!this.byJur.has(j)) this.byJur.set(j, []);
        this.byJur.get(j)!.push(r.id);
      }
    }
    for (const j of g.jurisdictions.values()) {
      if (!j.subregion) continue;
      if (!this.subregions.has(j.subregion)) this.subregions.set(j.subregion, new Set());
      this.subregions.get(j.subregion)!.add(j.id);
    }
  }

  label(id: string): string {
    if (id === WORLD) return 'Mundo';
    return this.macro.find((m) => m.id === id)?.label ?? id;
  }

  inRegion(jur: string, regionId: string): boolean {
    if (regionId === WORLD) return true;
    return this.members.get(regionId)?.has(jur) ?? false;
  }

  /** Macrorregião principal de uma jurisdição (para estatísticas). */
  primary(jur: string): string {
    return this.byJur.get(jur)?.[0] ?? WORLD;
  }

  subregionLabel(name: string): string {
    return this.subregionLabels[name] ?? name;
  }
}
