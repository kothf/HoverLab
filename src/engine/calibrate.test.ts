import { describe, expect, it } from 'vitest';
import { PRESETS } from '../data/presets';
import { NO_CALIBRATION, fitBench, rowErrors } from './calibrate';
import { simulate } from './simulate';
import type { Config } from './types';

// Andrey's bench test: Emax MT2213 935KV on a 1045 prop, 3S, full throttle gave 640 g at 9.5 A.
function mt2213(): Config {
  const c = structuredClone(PRESETS[3]);
  c.motor = { kv: 935, i0: 1.6, v0: 10, rm: 49, maxPower: 220, maxCurrent: 15, weight: 53 };
  c.prop = { diameter: 10, pitch: 4.5, blades: 2, ct: null, cp: null, weight: 13 };
  return c;
}
const row = { throttle: 100, thrust: 640, current: 9.5, voltage: null, rpm: null };

describe('bench calibration', () => {
  it('reproduces the known over-prediction without calibration', () => {
    const { err } = rowErrors(mt2213(), NO_CALIBRATION, row);
    expect(err.thrust!).toBeGreaterThan(0.5);
    expect(err.current!).toBeGreaterThan(0.8);
  });

  it('explains it by the full-throttle end point, not by the prop curve', () => {
    const f = fitBench(mt2213(), [row])!;
    expect(f.main).toBe('throttleMax');
    expect(f.fit.throttleMax).toBeGreaterThan(0.65);
    expect(f.fit.throttleMax).toBeLessThan(0.85);
    expect(Math.abs(f.fit.cp - 1)).toBeLessThan(0.05);
    expect(f.after).toBeLessThan(0.02);
  });

  it('applies the fit to the whole simulation when switched on', () => {
    const c = mt2213();
    const f = fitBench(c, [row])!;
    const off = simulate(c);
    const on = simulate({ ...c, bench: { rows: [row], fit: f.fit, apply: true } });
    if (!off.ok || !on.ok) throw new Error('simulation failed');
    expect(on.results.calibrated).toBe(true);
    expect(on.results.max.totalThrust).toBeLessThan(off.results.max.totalThrust * 0.7);
    // Hover is a thrust demand: the calibrated craft needs a larger share of its throttle.
    expect(on.results.hover!.throttle).toBeGreaterThan(off.results.hover!.throttle);
  });

  it('ignores rows without a measurement', () => {
    expect(fitBench(mt2213(), [{ throttle: 50, thrust: null, current: null, voltage: 12, rpm: null }])).toBeNull();
  });
});
