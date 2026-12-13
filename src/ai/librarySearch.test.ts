import { describe, expect, it } from 'vitest';
import { BUILTIN } from '../data/components';
import { PRESETS } from '../data/presets';
import { simulate } from '../engine/simulate';
import { applyFilter, buildHint, cleanFilter } from './librarySearch';
import { runTool } from './buildTools';

describe('smart library search', () => {
  it('keeps only fields of the kind and orders swapped ranges', () => {
    const f = cleanFilter({ kind: 'motor', words: '', ranges: [{ field: 'kv', min: 1500, max: 1100 }, { field: 'capacity', min: 1000, max: null }, { field: 'weight', min: null, max: null }], sort: { field: 'weight', order: 'low' }, why: 'x' }, 'prop');
    expect(f.kind).toBe('motor');
    expect(f.ranges).toEqual([{ field: 'kv', min: 1100, max: 1500 }]);
    expect(f.sort).toEqual({ field: 'weight', order: 'low' });
  });

  it('filters locally and sorts, and falls back to the closest parts', () => {
    const motors = BUILTIN.motor;
    const f = cleanFilter({ kind: 'motor', words: '', ranges: [{ field: 'kv', min: 1100, max: 1500 }], sort: { field: 'weight', order: 'low' }, why: '' }, 'motor');
    const hits = applyFilter(motors, f);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((h) => h.match && h.item.kv >= 1100 && h.item.kv <= 1500)).toBe(true);
    for (let i = 1; i < hits.length; i++) expect(hits[i].item.weight).toBeGreaterThanOrEqual(hits[i - 1].item.weight);
    const none = applyFilter(motors, cleanFilter({ kind: 'motor', words: '', ranges: [{ field: 'kv', min: 90000, max: null }], sort: null, why: '' }, 'motor'));
    expect(none.length).toBeGreaterThan(0);
    expect(none.every((h) => !h.match)).toBe(true);
  });

  it('sends only build numbers, no part names', () => {
    const c = PRESETS[0];
    const out = simulate(c);
    const hint = JSON.stringify(buildHint(c, out.ok ? out.results : null));
    expect(hint).not.toContain(c.motor.name ?? '@@');
    expect(hint).toContain('"cells"');
  });
});

describe('flight-controller parameters tool', () => {
  it('returns the parameters with their derivation', () => {
    const c = PRESETS[0];
    const out = simulate(c);
    if (!out.ok) throw new Error('preset failed');
    const r = runTool({ config: c, results: out.results, library: BUILTIN, propose: () => {} }, 'fc_parameters', { firmware: 'ardupilot' }) as { parameters: string; derivation: Record<string, string> };
    expect(r.parameters).toContain('MOT_THST_HOVER');
    expect(r.derivation.harmonicNotch).toMatch(/Hz/);
  });
});
