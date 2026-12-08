import { describe, expect, it } from 'vitest';
import { PRESETS } from '../data/presets';
import { simulate } from './simulate';
import type { Config, Results } from './types';

const run = (c: Config): Results => {
  const out = simulate(c);
  if (!out.ok) throw new Error(out.errors.join('; '));
  return out.results;
};
const x8 = PRESETS[5];
const quad = PRESETS[3];

describe('wind and tilt', () => {
  it('a flight-controller tilt limit caps top speed', () => {
    const free = run(PRESETS[0]);
    const capped = run({ ...PRESETS[0], frame: { ...PRESETS[0].frame, maxTilt: 25 } });
    expect(capped.maxSpeed).toBeLessThan(free.maxSpeed * 0.8);
    expect(capped.tiltLimited).toBe(true);
    expect(free.tiltLimited).toBe(false);
  });

  it('holding position in wind costs throttle and flight time, and too much wind is flagged', () => {
    const calm = run(quad);
    const windy = run({ ...quad, env: { ...quad.env, wind: 8 } });
    expect(windy.windHold!.ok).toBe(true);
    expect(windy.windHold!.tilt).toBeGreaterThan(3);
    const storm = run({ ...quad, env: { ...quad.env, wind: 30 } });
    expect(storm.windHold!.ok).toBe(false);
    expect(storm.warnings.some((w) => w.code === 'wind')).toBe(true);
    expect(calm.windHold).toBeNull();
  });

  it('range and endurance against speed peak at the best-range speed', () => {
    const r = run(quad);
    expect(r.speedCurve.length).toBeGreaterThan(10);
    const best = r.speedCurve.reduce((a, b) => (b.distance > a.distance ? b : a));
    expect(best.speed).toBeCloseTo(r.range!.speed, 5);
    expect(r.speedCurve[0].distance).toBe(0);
  });
});

describe('layouts and redundancy', () => {
  it('a quad cannot survive a motor failure, a well-sized X8 can', () => {
    expect(run(quad).motorOut.survivable).toBe(false);
    expect(run(quad).warnings.some((w) => w.code === 'motor-out')).toBe(false);
    const r = run(x8);
    expect(r.motorOut.survivable).toBe(true);
    expect(r.motorOut.throttle!).toBeGreaterThan(r.hover!.throttle);
  });

  it('flags a heavy hexa that cannot hover on the remaining motors', () => {
    const hexa: Config = { ...quad, frame: { ...quad.frame, layout: 'hexa', payload: 2500 } };
    const r = run(hexa);
    expect(r.hover).not.toBeNull();
    expect(r.motorOut.survivable).toBe(false);
    expect(r.warnings.some((w) => w.code === 'motor-out')).toBe(true);
  });

  it('simulates tricopter and Y6 frames', () => {
    const tri = run({ ...quad, frame: { ...quad.frame, layout: 'tri', payload: 0 } });
    const y6 = run({ ...quad, frame: { ...quad.frame, layout: 'y6' } });
    expect(tri.motors).toBe(3);
    expect(y6.motors).toBe(6);
    expect(tri.control.yawAccel).toBeNull();
    expect(y6.control.yawAccel!).toBeGreaterThan(0);
    // Y6 lower props work in the upper wake: less thrust than a flat hexa with the same parts.
    const hexa = run({ ...quad, frame: { ...quad.frame, layout: 'hexa' } });
    expect(y6.max.totalThrust).toBeLessThan(hexa.max.totalThrust);
  });

  it('control margins are sensible for the presets', () => {
    for (const c of PRESETS) {
      const r = run(c);
      expect(r.control.attitude).toBeGreaterThan(0.3);
      expect(r.control.attitude).toBeLessThan(1);
      expect(r.control.yawAccel!).toBeGreaterThan(50);
    }
  });
});
