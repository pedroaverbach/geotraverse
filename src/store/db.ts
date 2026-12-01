// Persistência local (IndexedDB). Nada sai do aparelho. Migrações versionadas.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { ConceptState } from '../engine/srs';
import type { DifficultyTrack } from '../engine/difficulty';

export type Assistance = 'assisted' | 'semi' | 'hard';
export type ModeKey = 'land' | 'sea' | 'linear' | 'physical_geography' | 'geopolitics' | 'history' | 'expedition';

export interface AttemptRecord {
  id?: number;
  at: string;
  mode: ModeKey;
  itemId: string; // assinatura do desafio, id da pergunta ou da rota
  itemVersion: string; // versão do grafo/pergunta/rota usada
  outcome: 'correct' | 'partial' | 'wrong' | 'skipped' | 'abandoned';
  score: number;
  hints: number;
  assistVisual: Assistance; // nível de assistência visual máximo usado
  feedbackAssist: boolean; // feedback opcional de adjacência/distância usado
  level: number;
  region: string;
  review: boolean;
  firstExposure: boolean;
  durationMs?: number;
  details?: Record<string, unknown>;
}

export interface Exposure {
  itemId: string;
  count: number;
  lastAt: string;
}

interface GeoDB extends DBSchema {
  kv: { key: string; value: unknown };
  attempts: { key: number; value: AttemptRecord; indexes: { by_mode: string; by_at: string } };
  concepts: { key: string; value: ConceptState };
  tracks: { key: string; value: DifficultyTrack };
  exposures: { key: string; value: Exposure };
}

export const DB_NAME = 'geotraverse';
export const DB_VERSION = 1;
export const STORES = ['kv', 'attempts', 'concepts', 'tracks', 'exposures'] as const;

let dbp: Promise<IDBPDatabase<GeoDB>> | null = null;

export function db(): Promise<IDBPDatabase<GeoDB>> {
  if (!dbp) {
    dbp = openDB<GeoDB>(DB_NAME, DB_VERSION, {
      upgrade(d, oldVersion) {
        if (oldVersion < 1) {
          d.createObjectStore('kv');
          const a = d.createObjectStore('attempts', { keyPath: 'id', autoIncrement: true });
          a.createIndex('by_mode', 'mode');
          a.createIndex('by_at', 'at');
          d.createObjectStore('concepts', { keyPath: 'conceptId' });
          d.createObjectStore('tracks', { keyPath: 'key' });
          d.createObjectStore('exposures', { keyPath: 'itemId' });
        }
        // migrações futuras: if (oldVersion < 2) { ... } — nunca apagar tentativas antigas
      },
    });
  }
  return dbp;
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  return (await (await db()).get('kv', key)) as T | undefined;
}
export async function kvSet(key: string, value: unknown): Promise<void> {
  await (await db()).put('kv', value, key);
}
export async function kvDel(key: string): Promise<void> {
  await (await db()).delete('kv', key);
}

export async function addAttempt(a: AttemptRecord): Promise<void> {
  const d = await db();
  const tx = d.transaction(['attempts', 'exposures'], 'readwrite');
  await tx.objectStore('attempts').add(a);
  const ex = (await tx.objectStore('exposures').get(a.itemId)) ?? { itemId: a.itemId, count: 0, lastAt: a.at };
  await tx.objectStore('exposures').put({ ...ex, count: ex.count + 1, lastAt: a.at });
  await tx.done;
}

export async function allAttempts(): Promise<AttemptRecord[]> {
  return (await db()).getAll('attempts');
}
export async function exposures(): Promise<Map<string, Exposure>> {
  const list = await (await db()).getAll('exposures');
  return new Map(list.map((e) => [e.itemId, e]));
}
export async function getConcepts(): Promise<Map<string, ConceptState>> {
  const list = await (await db()).getAll('concepts');
  return new Map(list.map((c) => [c.conceptId, c]));
}
export async function putConcept(c: ConceptState): Promise<void> {
  await (await db()).put('concepts', c);
}
export async function getTracks(): Promise<Map<string, DifficultyTrack>> {
  const list = await (await db()).getAll('tracks');
  return new Map(list.map((t) => [t.key, t]));
}
export async function putTrack(t: DifficultyTrack): Promise<void> {
  await (await db()).put('tracks', t);
}
