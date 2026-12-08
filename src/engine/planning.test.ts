import { describe, expect, it } from 'vitest';
import { PRESETS } from '../data/presets';
import { EXAMPLE_MISSION, billOfMaterials, fcParams, linearHover, planMission, sensitivity, thrustExpo } from './planning';
import { simulate } from './simulate';
import type { Results } from './types';

const results = (i: number): Results => {
  const o = simulate(PRESETS[i]);
  if (!o.ok) throw new Error('simulation failed');
  return o.results;
};

describe('mission planner', () => {
  it('adds up the example mission and leaves a reserve on the 450 camera quad', () => {
    const m = planMission(PRESETS[3], EXAMPLE_MISSION);
    expect(m.segments).toHaveLength(5);
    expect(m.segments.every((s) => s.problem === null)).toBe(true);
    expect(m.distance).toBeCloseTo(4, 5);
    expect(m.segments.at(-1)!.altitude).toBe(0);
    expect(m.remaining).toBeGreaterThan(0);
    expect(m.remaining).toBeLessThan(1);
    // Into the wind takes longer than back with it.
    expect(m.segments[1].time).toBeGreaterThan(m.segments[3].time);
    // Climbing costs more current than descending.
    expect(m.segments[0].current).toBeGreaterThan(m.segments[4].current);
  });

  it('flags a leg the craft cannot fly', () => {
    const m = planMission(PRESETS[3], [{ kind: 'cruise', value: 1, speed: 5, wind: 8 }]);
    expect(m.segments[0].problem).toBe('groundspeed');
  });
});

describe('flight-controller parameters', () => {
  it('fits a thrust expo in the usual range and a matching hover value', () => {
    const r = results(3);
    const e = thrustExpo(r);
    expect(e).toBeGreaterThan(0.3);
    expect(e).toBeLessThan(0.9);
    const h = linearHover(r.hoverThrustShare!, e);
    expect((1 - e) * h + e * h * h).toBeCloseTo(r.hoverThrustShare!, 6);
    const p = fcParams(PRESETS[3], r);
    expect(p.ardupilot).toMatch(/MOT_THST_HOVER,0\.\d+/);
    expect(p.ardupilot).toContain('BATT_CAPACITY,5200');
    expect(p.ardupilot).toMatch(/INS_HNTCH_FREQ,\d+/);
    expect(p.betaflight).toContain('set vbat_min_cell_voltage = 330');
    expect(p.inav).toMatch(/set nav_mc_hover_thr = 1[0-9]{3}/);
  });
});

describe('sensitivity', () => {
  it('ranks the inputs and gets the signs right', () => {
    const rows = sensitivity(PRESETS[3]);
    expect(rows.length).toBeGreaterThan(5);
    const cap = rows.find((r) => r.input === 'Battery capacity')!;
    expect(cap.time[1]).toBeGreaterThan(0);
    const payload = rows.find((r) => r.input === 'Payload')!;
    expect(payload.time[1]).toBeLessThan(0);
    for (let i = 1; i < rows.length; i++) expect(Math.max(...rows[i - 1].time.map(Math.abs))).toBeGreaterThanOrEqual(Math.max(...rows[i].time.map(Math.abs)));
  });
});

describe('parts list', () => {
  it('weighs the same as the all-up weight and totals the prices', () => {
    const c = { ...PRESETS[0], costs: { currency: '$', frame: 60, motor: 25, prop: 1, esc: 15, battery: 40, other: 120 } };
    const bom = billOfMaterials(c);
    expect(bom.weight).toBeCloseTo(results(0).auw, 6);
    expect(bom.cost).toBe(60 + 4 * 25 + 4 * 1 + 4 * 15 + 40 + 120);
    expect(billOfMaterials(PRESETS[0]).cost).toBeNull();
  });
});
