import { describe, expect, it } from 'vitest';
import { DEFAULT_TARGETS } from '../engine/optimizer';
import { planMission } from '../engine/planning';
import { PRESETS } from '../data/presets';
import { applyDescription, describeSchema } from './describeBuild';
import { applyMissionText } from './missionText';
import { describeBench } from './buildTools';

const f = (value: unknown, basis = 'stated') => ({ value, basis });
const empty = () => Object.fromEntries(Object.keys((describeSchema() as { properties: { fields: { properties: object } } }).properties.fields.properties).map((k) => [k, f(null, 'missing')]));

describe('describe a build', () => {
  it('fills stated and assumed fields and converts units', () => {
    const fields = { ...empty(), payload_g: f(120), flightTime_min: f(25), maxPropIn: f(7), minThrustRatio: f(4, 'assumed'), maxHoverThrottle_pct: f(50), minCells: f(6), maxCells: f(6), elevation_m: f(2000), objective: f('range') };
    const r = applyDescription(DEFAULT_TARGETS, { fields, notCovered: ['under $300'] });
    expect(r.targets).toMatchObject({ payload: 120, flightTime: 25, maxPropIn: 7, minThrustRatio: 4, maxHoverThrottle: 0.5, minCells: 6, maxCells: 6, elevation: 2000, mode: 'range' });
    expect(r.filled.find((x) => x.label === 'Min thrust/weight')?.basis).toBe('assumed');
    expect(r.refused).toEqual([]);
    expect(r.notCovered).toEqual(['under $300']);
  });

  it('refuses values outside physical limits and keeps the old ones', () => {
    const fields = { ...empty(), minThrustRatio: f(1.1), flightTime_min: f(300), maxHoverThrottle_pct: f(95), layout: f('dodecacopter') };
    const r = applyDescription(DEFAULT_TARGETS, { fields, notCovered: [] });
    expect(r.targets.minThrustRatio).toBe(DEFAULT_TARGETS.minThrustRatio);
    expect(r.targets.flightTime).toBe(DEFAULT_TARGETS.flightTime);
    expect(r.targets.layout).toBe(DEFAULT_TARGETS.layout);
    expect(r.refused.map((x) => x.label)).toEqual(['Target endurance', 'Min thrust/weight', 'Max hover throttle']);
    expect(r.refused[2].msg.vars?.old).toBe('60');
  });

  it('turns a wheelbase into a prop size, flags heavy disc loading and long LiPo hover', () => {
    const r = applyDescription(DEFAULT_TARGETS, { fields: { ...empty(), wheelbase_mm: f(250), payload_g: f(3000), flightTime_min: f(50) }, notCovered: [] });
    expect(r.targets.maxPropIn).toBeGreaterThan(4);
    expect(r.targets.maxPropIn).toBeLessThan(7);
    expect(r.notes.map((n) => n.tpl).join(' ')).toMatch(/disc loading/);
    expect(r.notes.map((n) => n.tpl).join(' ')).toMatch(/LiPo/);
  });

  it('survives junk', () => {
    expect(applyDescription(DEFAULT_TARGETS, null).filled).toEqual([]);
    expect(applyDescription(DEFAULT_TARGETS, { fields: { payload_g: f('lots') } }).filled).toEqual([]);
  });
});

describe('mission from text', () => {
  it('builds legs, fills default speeds and keeps the wind sign', () => {
    const r = applyMissionText({
      legs: [
        { kind: 'climb', amount: 80, speed_ms: null, headwind_ms: null },
        { kind: 'cruise', amount: 3, speed_ms: 12, headwind_ms: 4 },
        { kind: 'hover', amount: 5, speed_ms: null, headwind_ms: 4 },
        { kind: 'cruise', amount: 3, speed_ms: 12, headwind_ms: -4 },
        { kind: 'descend', amount: 80, speed_ms: null, headwind_ms: null },
      ],
      notCovered: [],
    });
    expect(r.segments).toEqual([
      { kind: 'climb', value: 80, speed: 3, wind: 0 },
      { kind: 'cruise', value: 3, speed: 12, wind: 4 },
      { kind: 'hover', value: 5, speed: 0, wind: 4 },
      { kind: 'cruise', value: 3, speed: 12, wind: -4 },
      { kind: 'descend', value: 80, speed: 2, wind: 0 },
    ]);
    expect(r.refused).toEqual([]);
    expect(r.notes).toEqual([]);
    // The engine, not the model, gives time and energy.
    const plan = planMission(PRESETS[0], r.segments);
    expect(plan.time).toBeGreaterThan(5);
  });

  it('refuses impossible legs and clips a descent below take-off', () => {
    const r = applyMissionText({
      legs: [
        { kind: 'climb', amount: 50, speed_ms: 40, headwind_ms: null },
        { kind: 'cruise', amount: 900, speed_ms: 10, headwind_ms: 0 },
        { kind: 'hover', amount: 2, speed_ms: null, headwind_ms: 60 },
        { kind: 'teleport', amount: 1, speed_ms: null, headwind_ms: null },
        { kind: 'descend', amount: 120, speed_ms: 2, headwind_ms: null },
      ],
      notCovered: ['drop the parcel'],
    });
    expect(r.segments.map((s) => s.kind)).toEqual(['climb', 'hover', 'descend']);
    expect(r.segments[0].speed).toBe(3);
    expect(r.segments[1].wind).toBe(0);
    expect(r.segments[2].value).toBe(50);
    expect(r.refused).toHaveLength(4);
    expect(r.notes).toHaveLength(1);
    expect(r.notCovered).toEqual(['drop the parcel']);
  });

  it('notes a flight that does not come back down', () => {
    const r = applyMissionText({ legs: [{ kind: 'climb', amount: 30, speed_ms: 2, headwind_ms: null }], notCovered: [] });
    expect(r.notes[0].tpl).toMatch(/above the take-off point/);
  });
});

describe('bench data for the assistant', () => {
  it('is null without measurements and lists model errors and fitted factors with them', () => {
    const c = structuredClone(PRESETS[0]);
    expect(describeBench(c)).toBeNull();
    c.bench = { rows: [{ throttle: 100, thrust: 640, current: 9.5, voltage: null, rpm: null }], fit: null, apply: false };
    const b = describeBench(c)!;
    expect(b.rows).toHaveLength(1);
    expect(b.rows[0].measured.thrust_g).toBe(640);
    expect(typeof b.rows[0].modelError_pct.thrust).toBe('number');
    expect(b.fittedFactors?.rmsErrorAfter_pct).toBeLessThanOrEqual(b.fittedFactors!.rmsErrorBefore_pct);
  });
});
