import { describe, expect, it } from 'vitest';
import { applyExtraction, checkPart, extractSchema, extractableFields } from './partExtract';

const f = (value: unknown, basis = 'stated', quote = '') => ({ value, basis, quote });
const tpls = (r: Record<string, { tpl: string }[]>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.map((m) => m.tpl)]));

describe('extract schema', () => {
  it('requires every field and allows nothing else (strict structured output)', () => {
    const s = extractSchema('motor') as { properties: { fields: { required: string[]; additionalProperties: boolean } } };
    expect(s.properties.fields.required).toEqual(extractableFields('motor'));
    expect(s.properties.fields.additionalProperties).toBe(false);
  });
});

describe('applyExtraction', () => {
  const current = { brand: '', model: 'My motor', kv: '2400', rm: '50', i0: '1', v0: '10', maxCurrent: '40', maxPower: '600', weight: '30' };

  it('fills stated values, estimates Rm and I₀ for a motor, and passes the MT2213 listing', () => {
    const raw = {
      partKind: 'motor',
      brand: 'Emax',
      model: 'MT2213 935KV',
      fields: { kv: f(935, 'stated', '935KV'), rm: f(null, 'missing'), i0: f(null, 'missing'), v0: f(null, 'missing'), maxCurrent: f(15), maxPower: f(220), weight: f(55, 'stated', '55g') },
    };
    const r = applyExtraction('motor', raw, current);
    expect(r.values).toMatchObject({ brand: 'Emax', model: 'MT2213 935KV', kv: '935', maxCurrent: '15', maxPower: '220', weight: '55', v0: '10' });
    expect(r.marks.kv).toMatchObject({ basis: 'stated', quote: '935KV' });
    expect(r.marks.rm.basis).toBe('estimated');
    expect(r.marks.i0.basis).toBe('estimated');
    expect(Number(r.values.rm)).toBeGreaterThan(40);
    expect(Number(r.values.rm)).toBeLessThan(400);
    expect(Object.values(r.marks).flatMap((m) => m.issues)).toEqual([]);
    expect(r.otherKind).toBeNull();
  });

  it('keeps the form value when the source has none, and reports the other part kind', () => {
    const r = applyExtraction('motor', { partKind: 'esc', brand: '', model: '', fields: {} }, current);
    expect(r.values.kv).toBe('2400');
    expect(r.marks.kv.basis).toBe('kept');
    expect(r.otherKind).toBe('esc');
  });

  it('flags Rm read in ohms as milliohms (0.12 Ω typed as 0.12 mΩ)', () => {
    const raw = { partKind: 'motor', brand: 'Emax', model: 'MT2213', fields: { kv: f(935), rm: f(0.12), i0: f(0.3), v0: f(10), maxCurrent: f(15), maxPower: f(220), weight: f(55) } };
    const r = applyExtraction('motor', raw, current);
    expect(r.marks.rm.issues.map((m) => m.tpl)[0]).toMatch(/ohms vs milliohms/);
  });

  it('ignores enum values outside the list', () => {
    const r = applyExtraction('battery', { partKind: 'battery', brand: '', model: '', fields: { chemistry: f('plutonium') } }, { chemistry: 'lipo' });
    expect(r.values.chemistry).toBe('lipo');
  });
});

describe('physics checks', () => {
  it('accepts a typical 4S 1500 mAh 100C pack', () => {
    expect(checkPart('battery', { chemistry: 'lipo', form: 'pack', s: '4', capacity: '1500', cRating: '100', cBurst: '150', resistance: '4', weight: '180' })).toEqual({});
  });

  it('flags swapped burst/continuous and a pack weight that does not fit', () => {
    const r = tpls(checkPart('battery', { chemistry: 'lipo', form: 'pack', s: '6', capacity: '5000', cRating: '50', cBurst: '25', resistance: '3', weight: '200' }));
    expect(r.cBurst[0]).toMatch(/swapped/);
    expect(r.weight[0]).toMatch(/usually weighs/);
  });

  it('flags a prop with pitch in mm and impossible coefficients', () => {
    const r = tpls(checkPart('prop', { diameter: '10', pitch: '114', blades: '2', weight: '12', ct: '0.5', cp: '0.03' }));
    expect(r.pitch.join()).toMatch(/swapped or in mm/);
    expect(r.ct.join()).toMatch(/0.03–0.35/);
  });

  it('flags max power and current that imply an impossible voltage', () => {
    const r = tpls(checkPart('motor', { kv: '1950', weight: '33', rm: '60', i0: '1.4', maxCurrent: '45', maxPower: '45' }));
    expect(r.maxPower[0]).toMatch(/imply/);
  });

  it('accepts the built-in T-Motor F60 Pro IV figures', () => {
    expect(checkPart('motor', { kv: '1950', weight: '33', rm: '60', i0: '1.4', v0: '10', maxCurrent: '45', maxPower: '1000' })).toEqual({});
  });
});
