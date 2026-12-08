import { describe, expect, it } from 'vitest';
import { PRESETS } from '../data/presets';
import { NO_CALIBRATION, fitBench, fitThermal, rowErrors } from './calibrate';
import { simulate } from './simulate';
import { kvRange } from './optimizer';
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

describe('thermal calibration', () => {
  it('finds the thermal-resistance factor that reproduces a measured hover temperature', () => {
    const c = PRESETS[4];
    const base = simulate(c);
    if (!base.ok) throw new Error('simulation failed');
    const rise = base.results.motorTempHover - c.env.temperature;
    // A motor that ran 1.5 times hotter than the model after a long hover.
    const f = fitThermal(c, 60, c.env.temperature + 1.5 * rise, c.env.temperature)!;
    expect(f).toBeGreaterThan(1.3);
    expect(f).toBeLessThan(1.7);
    const hot = simulate({ ...c, bench: { rows: [], fit: null, apply: false, thermalFactor: f } });
    if (!hot.ok) throw new Error('simulation failed');
    expect(hot.results.motorTempHover - c.env.temperature).toBeCloseTo(1.5 * rise, 0);
  });

  it('cooling quality scales the temperature rise', () => {
    const poor = simulate({ ...PRESETS[0], motor: { ...PRESETS[0].motor, cooling: 'poor' } });
    const good = simulate({ ...PRESETS[0], motor: { ...PRESETS[0].motor, cooling: 'good' } });
    if (!poor.ok || !good.ok) throw new Error('simulation failed');
    expect(poor.results.motorTempMax).toBeGreaterThan(good.results.motorTempMax + 3);
  });
});

describe('battery discharge', () => {
  it('hover over the discharge curve lands close to the FRS flight time and ends on capacity', () => {
    for (const c of PRESETS) {
      const out = simulate(c);
      if (!out.ok) throw new Error('simulation failed');
      const r = out.results;
      expect(r.dischargeEnd).toBe('capacity');
      expect(r.dischargeTime / r.hoverTime).toBeGreaterThan(0.9);
      expect(r.dischargeTime / r.hoverTime).toBeLessThan(1.15);
      // Voltage falls and hover throttle rises as the pack empties.
      expect(r.discharge.at(-1)!.cellVoltage).toBeLessThan(r.discharge[0].cellVoltage);
      expect(r.discharge.at(-1)!.throttle).toBeGreaterThan(r.discharge[0].throttle);
      expect(r.endThrustToWeight).toBeLessThan(r.discharge[0].tw);
    }
  });

  it('cold air shortens the flight', () => {
    const warm = simulate(PRESETS[0]);
    const cold = simulate({ ...PRESETS[0], env: { ...PRESETS[0].env, temperature: -10 } });
    if (!warm.ok || !cold.ok) throw new Error('simulation failed');
    expect(cold.results.dischargeTime).toBeLessThan(warm.results.dischargeTime * 0.9);
  });

  it('charge state moves the static voltage', () => {
    const full = simulate({ ...PRESETS[0], battery: { ...PRESETS[0].battery, chargeState: 'full' } });
    const low = simulate({ ...PRESETS[0], battery: { ...PRESETS[0].battery, chargeState: 'low' } });
    if (!full.ok || !low.ok) throw new Error('simulation failed');
    expect(full.results.max.totalThrust).toBeGreaterThan(low.results.max.totalThrust * 1.15);
  });
});

describe('Prop-Kv hint', () => {
  it('brackets a Kv range around the preset motor for a sound build', () => {
    const c = PRESETS[3];
    const out = simulate(c);
    if (!out.ok) throw new Error('simulation failed');
    const r = kvRange(c, out.results.auw)!;
    expect(r.low).toBeLessThan(r.high);
    expect(r.low).toBeGreaterThan(300);
    expect(r.high).toBeLessThan(3000);
  });
});
