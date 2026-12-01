// Backup completo em JSON. Importação inválida não toca nos dados existentes (transação única).
import { db, DB_VERSION, STORES } from './db';

export const BACKUP_APP = 'geotraverse';

export interface BackupFile {
  app: typeof BACKUP_APP;
  schema: number;
  exportedAt: string;
  data: Record<(typeof STORES)[number], unknown[]>;
}

export async function exportBackup(): Promise<BackupFile> {
  const d = await db();
  const data = {} as BackupFile['data'];
  for (const s of STORES) {
    if (s === 'kv') {
      const keys = await d.getAllKeys('kv');
      const vals = await d.getAll('kv');
      data.kv = keys.map((k, i) => ({ key: k, value: vals[i] }));
    } else {
      data[s] = await d.getAll(s);
    }
  }
  return { app: BACKUP_APP, schema: DB_VERSION, exportedAt: new Date().toISOString(), data };
}

export function validateBackup(raw: unknown): { ok: true; backup: BackupFile } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'O arquivo não contém um objeto JSON.' };
  const b = raw as Partial<BackupFile>;
  if (b.app !== BACKUP_APP) return { ok: false, error: 'O arquivo não é um backup do GeoTraverse.' };
  if (typeof b.schema !== 'number' || b.schema > DB_VERSION) return { ok: false, error: `Versão de backup ${b.schema} não suportada por esta versão do app.` };
  if (!b.data || typeof b.data !== 'object') return { ok: false, error: 'Backup sem dados.' };
  for (const s of STORES) {
    if (!Array.isArray((b.data as Record<string, unknown>)[s])) return { ok: false, error: `Backup incompleto: falta a coleção "${s}".` };
  }
  const attempts = b.data.attempts as Record<string, unknown>[];
  if (attempts.some((a) => typeof a !== 'object' || typeof a.at !== 'string' || typeof a.mode !== 'string')) {
    return { ok: false, error: 'Tentativas com formato inválido no backup.' };
  }
  const concepts = b.data.concepts as Record<string, unknown>[];
  if (concepts.some((c) => typeof c.conceptId !== 'string')) return { ok: false, error: 'Conceitos com formato inválido no backup.' };
  return { ok: true, backup: b as BackupFile };
}

/** Substitui todo o progresso pelo backup. Se qualquer escrita falhar, a transação é abortada e nada muda. */
export async function importBackup(raw: unknown): Promise<{ ok: true; counts: Record<string, number> } | { ok: false; error: string }> {
  const v = validateBackup(raw);
  if (!v.ok) return v;
  const d = await db();
  const tx = d.transaction([...STORES], 'readwrite');
  try {
    for (const s of STORES) await tx.objectStore(s).clear();
    for (const item of v.backup.data.kv as { key: string; value: unknown }[]) await tx.objectStore('kv').put(item.value, item.key);
    for (const a of v.backup.data.attempts as never[]) await tx.objectStore('attempts').put(a);
    for (const c of v.backup.data.concepts as never[]) await tx.objectStore('concepts').put(c);
    for (const t of v.backup.data.tracks as never[]) await tx.objectStore('tracks').put(t);
    for (const e of v.backup.data.exposures as never[]) await tx.objectStore('exposures').put(e);
    await tx.done;
  } catch (e) {
    try { tx.abort(); } catch { /* já abortada */ }
    return { ok: false, error: `Importação cancelada; seus dados atuais foram preservados. (${(e as Error).message})` };
  }
  const counts = Object.fromEntries(STORES.map((s) => [s, (v.backup.data[s] as unknown[]).length]));
  return { ok: true, counts };
}

export async function resetAll(): Promise<void> {
  const d = await db();
  const tx = d.transaction([...STORES], 'readwrite');
  for (const s of STORES) await tx.objectStore(s).clear();
  await tx.done;
}
