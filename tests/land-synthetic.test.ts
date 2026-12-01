// Testes do motor em grafos sintéticos (PRD §11: A07–A10).
import { describe, expect, it } from 'vitest';
import { shortestPath } from '../src/engine/landSearch';
import { validateLandRoute } from '../src/engine/landValidate';
import { challenge, sel, syntheticGraph } from './helpers';

// A — B — D
// A — C — D        (dois caminhos ótimos A→D)
// E#0 — A ; E#1 — F (E tem dois componentes desconectados)
const g = syntheticGraph(['A#0-B#0', 'B#0-D#0', 'A#0-C#0', 'C#0-D#0', 'E#0-A#0', 'E#1-F#0', 'F#0-D#0', 'D#0-G#0']);

describe('caminho mínimo', () => {
  it('encontra o custo mínimo sem restrições', () => {
    expect(shortestPath(g, challenge('A', 'D'))!.cost).toBe(2);
  });
  it('proibição aumenta o custo ou torna impossível', () => {
    expect(shortestPath(g, challenge('A', 'D', [{ type: 'forbid', jurisdictions: ['B'] }]))!.cost).toBe(2);
    expect(shortestPath(g, challenge('A', 'D', [{ type: 'forbid', jurisdictions: ['B', 'C'] }]))).toBeNull();
  });
  it('passagem obrigatória entra no estado, sem concatenar caminhos', () => {
    // A → D passando por F: A-E#0 não liga a E#1, então F só é alcançável via D: A-B-D-F-D? (repetição permitida)
    const r = shortestPath(g, challenge('A', 'G', [{ type: 'require', jurisdictions: ['F'], ordered: false }]));
    expect(r!.cost).toBe(5); // A-B-D-F-D-G
  });
  it('exigências ordenadas respeitam a ordem', () => {
    const unordered = shortestPath(g, challenge('A', 'D', [{ type: 'require', jurisdictions: ['C', 'B'], ordered: false }]));
    const ordered = shortestPath(g, challenge('A', 'D', [{ type: 'require', jurisdictions: ['C', 'B'], ordered: true }]));
    expect(unordered!.cost).toBe(4); // A-B-A-C-D ou A-C-A-B-D
    expect(ordered!.cost).toBe(4); // A-C-A-B-D
  });
});

describe('validação do percurso', () => {
  it('A07: dois caminhos ótimos diferentes são aceitos com o mesmo custo', () => {
    const ch = challenge('A', 'D', [], 2);
    const r1 = validateLandRoute(g, ch, sel('A', 'B', 'D'));
    const r2 = validateLandRoute(g, ch, sel('A', 'C', 'D'));
    expect(r1.valid && r2.valid).toBe(true);
    expect(r1.cost).toBe(r2.cost);
  });
  it('A08: fronteira inexistente é rejeitada com explicação', () => {
    const r = validateLandRoute(g, challenge('A', 'D'), sel('A', 'G', 'D'));
    expect(r.valid).toBe(false);
    expect(r.issues[0].kind).toBe('not_adjacent');
  });
  it('A08: país proibido é rejeitado', () => {
    const r = validateLandRoute(g, challenge('A', 'D', [{ type: 'forbid', jurisdictions: ['B'] }]), sel('A', 'B', 'D'));
    expect(r.issues.some((i) => i.kind === 'forbidden')).toBe(true);
  });
  it('A09: salto entre componentes desconectados da mesma jurisdição é rejeitado', () => {
    // A–E vale (E#0); E–F só pelo E#1, que não se liga a E#0
    const r = validateLandRoute(g, challenge('A', 'F'), sel('A', 'E', 'F'));
    expect(r.valid).toBe(false);
    expect(r.issues[0].kind).toBe('disconnected_component');
  });
  it('A10: falta de passagem obrigatória e ordem errada são detectadas', () => {
    const ch = challenge('A', 'D', [{ type: 'require', jurisdictions: ['C', 'B'], ordered: true }]);
    expect(validateLandRoute(g, ch, sel('A', 'C', 'A', 'B', 'D')).valid).toBe(true);
    const wrong = validateLandRoute(g, ch, sel('A', 'B', 'A', 'C', 'D'));
    expect(wrong.issues.some((i) => i.kind === 'wrong_order')).toBe(true);
    const missing = validateLandRoute(g, ch, sel('A', 'C', 'D'));
    expect(missing.issues.some((i) => i.kind === 'missing_required')).toBe(true);
  });
  it('repetição consecutiva não conta como fronteira', () => {
    const r = validateLandRoute(g, challenge('A', 'D'), sel('A', 'B', 'B', 'D'));
    expect(r.issues.some((i) => i.kind === 'repeated_consecutive')).toBe(true);
  });
});
