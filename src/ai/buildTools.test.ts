import { describe, expect, it } from 'vitest';
import { BUILTIN, type Library } from '../data/components';
import { PRESETS } from '../data/presets';
import { simulate } from '../engine/simulate';
import type { Config, Results } from '../engine/types';
import { applyChanges, runTool, summarize, type Proposal } from './buildTools';
import { checkNumbers, numbersIn } from './verify';
import { parseJsonReply } from './openaiCompat';

const config: Config = structuredClone(PRESETS[0]);
const results = (simulate(config) as { ok: true; results: Results }).results;
const lib: Library = { ...BUILTIN, motor: [{ ...BUILTIN.motor[0], id: 'mine', custom: true }, ...BUILTIN.motor] };

describe('engine tools for the assistant', () => {
  it('applies known fields and reports unknown ones without applying them', () => {
    const { config: c, errors } = applyChanges(config, { battery: { s: 4, bogus: 1 }, rotor: { x: 1 }, motor: { kv: 'fast' } });
    expect(c.battery.s).toBe(4);
    expect(errors).toEqual(['unknown field battery.bogus', expect.stringContaining('unknown section "rotor"'), 'motor.kv must be a number']);
    expect(config.battery.s).not.toBe(4); // the current build is never mutated
  });

  it('simulate returns engine numbers and the difference from the current build', () => {
    const out = runTool({ config, results, library: lib, propose: () => {} }, 'simulate', { changes: { frame: { payload: config.frame.payload + 200 } } }) as {
      results: ReturnType<typeof summarize>;
      differenceFromCurrent: { allUpWeight_g: number; hoverTime_min: number };
    };
    expect(out.differenceFromCurrent.allUpWeight_g).toBe(200);
    expect(out.differenceFromCurrent.hoverTime_min).toBeLessThan(0);
  });

  it('never offers the user\'s custom parts to the model', () => {
    const hits = runTool({ config, results, library: lib, propose: () => {} }, 'search_library', { kind: 'motor', query: '', max_results: 12 }) as { id: string }[];
    expect(hits.some((h) => h.id === 'mine')).toBe(false);
    expect(runTool({ config, results, library: lib, propose: () => {} }, 'use_part', { kind: 'motor', id: 'mine' })).toHaveProperty('error');
  });

  it('the engine rejects a proposal that cannot hover', () => {
    const got: Proposal[] = [];
    const out = runTool({ config, results, library: lib, propose: (p) => got.push(p) }, 'propose_change', { title: 'x', reason: 'y', changes: { frame: { payload: 50000 } } });
    expect(out).toMatchObject({ shown: false });
    expect(got).toEqual([]);
  });

  it('a sound proposal reaches the UI with engine results before and after', () => {
    const got: Proposal[] = [];
    const out = runTool({ config, results, library: lib, propose: (p) => got.push(p) }, 'propose_change', { title: 'Lighter frame', reason: 'r', changes: { frame: { weight: config.frame.weight * 0.9 } } });
    expect(out).toMatchObject({ shown: true });
    expect(got[0].after.auw).toBeLessThan(got[0].before.auw);
  });
});

describe('number check', () => {
  const pool = numbersIn({ hoverTime_min: 12.4, throttle_pct: 38, current: 21.7, d: -2.1 });

  it('marks engine numbers verified and invented ones unverified, skipping part names', () => {
    const segs = checkNumbers('Hover time is 12.4 min at 38 % throttle, about 15.2 A (−2.1 min). The T-Motor F60 2207 on 6S with a 5.1x4.8 prop.', pool);
    const nums = segs.filter((s) => s.verified || s.unverified).map((s) => `${s.text}:${s.verified ? 'ok' : 'no'}`);
    expect(nums).toEqual(['12.4:ok', '38:ok', '15.2:no', '−2.1:ok', '2207:no', '6:ok']);
  });

  it('accepts rounding to the digits shown', () => {
    expect(checkNumbers('about 12 min', pool).find((s) => s.text === '12')?.verified).toBe(true);
    expect(checkNumbers('22 A', pool).find((s) => s.text === '22')?.verified).toBe(true);
  });
});

describe('OpenAI-compatible replies', () => {
  it('reads JSON wrapped in prose or code fences', () => {
    expect(parseJsonReply('```json\n{"a": 1}\n```')).toEqual({ a: 1 });
    expect(parseJsonReply('Here you go: {"a": {"b": 2}} done')).toEqual({ a: { b: 2 } });
  });
});
