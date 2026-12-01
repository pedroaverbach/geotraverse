// Tipos compartilhados do motor de jogo (sem dependência de interface).

export interface Source {
  title: string;
  organization?: string;
  url: string;
  published?: string;
  accessed?: string;
  supports?: string;
  license?: string;
}

export type AliasEntry = string | { alias: string; scope: string };

export interface Entity {
  id: string;
  type: string;
  name: string;
  aliases: AliasEntry[];
  region_ids: string[];
  geometry_ref?: {
    layer: 'countries' | 'physical' | 'point';
    jurisdiction?: string;
    unit?: string;
    cluster?: string;
    object?: string;
    coordinates?: [number, number];
    precision?: string;
  };
  jurisdiction?: string;
  cluster?: string;
  status?: string;
  statusLabel?: string;
  description?: string;
  valid_from?: string;
  valid_to?: string;
  sources?: Source[];
  curated?: boolean;
  scalerank?: number;
  disambig?: string;
}

// ---------- Grafo terrestre ----------
export interface JurisdictionData {
  id: string;
  name: string;
  status: 'sovereign' | 'special';
  statusLabel?: string;
  regionUN?: string;
  subregion?: string;
  continent?: string;
  wikidata?: string;
  subunits: string[];
  clusters: string[];
  landNeighbors: number;
}

export interface ClusterData {
  id: string;
  jur: string;
  name: string;
  aliases: AliasEntry[];
  named: boolean;
  main: boolean;
  area_km2: number;
  bbox: [number, number, number, number];
  centroid: [number, number];
}

export interface EdgeData {
  a: string;
  b: string;
  km: number;
  manual?: string;
}

export interface LandGraphData {
  version: string;
  policyVersion: string;
  dataset: { name: string; version: string; url: string; license: string };
  jurisdictions: JurisdictionData[];
  clusters: ClusterData[];
  edges: EdgeData[];
  internalLinks: { id: string; jurisdiction: string; label: string; neededByDataset: boolean }[];
  excludedUnits: string[];
}

// ---------- Travessia terrestre ----------
export interface Endpoint {
  jur: string;
  cluster?: string; // quando o desafio exige um componente específico
}

export type LandConstraint =
  | { type: 'forbid'; jurisdictions: string[] }
  | { type: 'forbidSet'; setId: string; label: string; members: string[]; exemptEndpoints: boolean }
  | { type: 'require'; jurisdictions: string[]; ordered: boolean }
  | { type: 'requireRegion'; regionId: string; label: string; members: string[]; clusters?: string[] }; // clusters: só o território principal conta

export type Level = 1 | 2 | 3 | 4;

export interface LandChallenge {
  id: string;
  kind: 'land';
  seed: number;
  graphVersion: string;
  level: Level;
  region: string; // id de macrorregião ou 'region:mundo'
  origin: Endpoint;
  destination: Endpoint;
  constraints: LandConstraint[];
  d0: number;
  d1: number;
  optimalPath: string[]; // componentes (clusters)
  signature: string;
  createdAt: string;
  fallback?: boolean;
}

/** Uma etapa escolhida pelo jogador: jurisdição e, opcionalmente, um componente específico. */
export interface Selection {
  jur: string;
  cluster?: string;
  entityId: string; // entidade escolhida no combobox (país, território ou componente)
}

export type LandIssue =
  | { kind: 'not_adjacent'; index: number; a: string; b: string }
  | { kind: 'disconnected_component'; index: number; a: string; b: string }
  | { kind: 'forbidden'; index: number; jur: string }
  | { kind: 'missing_required'; jur?: string; label?: string }
  | { kind: 'wrong_order'; expected: string[] }
  | { kind: 'repeated_consecutive'; index: number; jur: string }
  | { kind: 'empty' };

export interface LandValidation {
  valid: boolean;
  cost: number; // número de mudanças de jurisdição no percurso do jogador
  issues: LandIssue[];
  componentPath?: string[]; // uma cadeia de componentes fisicamente conectada que realiza o percurso
}

// ---------- Rotas lineares ----------
export interface LinearStep {
  index: number;
  jurisdiction: string;
  clusters: string[];
  name: string;
  km: number;
  given: boolean;
  coords: [number, number][];
}

export interface LinearRoute {
  id: string;
  family: 'coast' | 'river' | 'maritime' | 'physical';
  title: string;
  prompt: string;
  start: string;
  end: string;
  rules: string[];
  difficulty: Level;
  regions: string[];
  totalKm: number;
  steps: LinearStep[];
  editorialStatus: string;
  source: string;
}

// ---------- Perguntas ----------
export type QuestionMode = 'physical_geography' | 'geopolitics' | 'history';
export type AnswerType = 'single_entity' | 'entity_set' | 'ordered_sequence' | 'year';

export interface Question {
  id: string;
  version: number;
  mode: QuestionMode;
  format: 'text' | 'map_locate';
  prompt: string;
  answer_type: AnswerType;
  answer_categories?: string[];
  correct_entity_ids?: string[];
  accepted_alternatives?: string[][];
  correct_number?: number;
  number_tolerance?: number;
  map?: { highlight_entity_ids: string[]; focus_bbox?: [number, number, number, number] } | null;
  explanation: string;
  context?: string;
  hints: [string, string];
  primary_concept_id: string;
  secondary_concept_ids?: string[];
  difficulty: Level;
  region_ids: string[];
  entity_ids?: string[];
  sources: Source[];
  reference_date?: string;
  review_date: string;
  editorial_status: 'draft' | 'published' | 'archived';
  volatility: 'stable' | 'periodic' | 'volatile';
}

export interface MembershipSet {
  id: string;
  label: string;
  short: string;
  members: string[];
  reference_date: string;
  volatility: string;
  notes?: string;
  sources: Source[];
}
