// A18/A19: persistência local e backup com importação segura (IndexedDB simulado).
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { exportBackup, importBackup, validateBackup } from '../src/store/backup';
import { addAttempt, allAttempts, getConcepts, kvGet, kvSet, putConcept } from '../src/store/db';
import { emptyConcept } from '../src/engine/srs';

describe('backup', () => {
  it('exporta e reimporta tentativas, domínio e configurações', async () => {
    await kvSet('settings', { assistance: 'hard' });
    await addAttempt({ at: '2026-11-30T10:00:00Z', mode: 'land', itemId: 'A>B|F:X', itemVersion: 'v1', outcome: 'correct', score: 100, hints: 0, assistVisual: 'semi', feedbackAssist: false, level: 3, region: 'region:mundo', review: false, firstExposure: true });
    await putConcept(emptyConcept('strait:strait-of-tiran'));
    const b = await exportBackup();
    expect(b.data.attempts.length).toBe(1);
    const r = await importBackup(JSON.parse(JSON.stringify(b)));
    expect(r.ok).toBe(true);
    expect((await allAttempts()).length).toBe(1);
    expect((await getConcepts()).has('strait:strait-of-tiran')).toBe(true);
    expect(await kvGet('settings')).toEqual({ assistance: 'hard' });
  });
  it('importação inválida não sobrescreve o progresso existente', async () => {
    const before = (await allAttempts()).length;
    const r1 = await importBackup({ app: 'outro' });
    expect(r1.ok).toBe(false);
    const r2 = await importBackup({ app: 'geotraverse', schema: 1, exportedAt: '', data: { kv: [], attempts: [{ bad: true }], concepts: [], tracks: [], exposures: [] } });
    expect(r2.ok).toBe(false);
    expect((await allAttempts()).length).toBe(before);
  });
  it('rejeita backup de versão futura', () => {
    expect(validateBackup({ app: 'geotraverse', schema: 99, data: {} }).ok).toBe(false);
  });
});
