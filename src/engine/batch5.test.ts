import { describe, expect, it } from 'vitest';
import { PRESETS } from '../data/presets';
import { parseLog, summarizeLog } from '../lib/logImport';
import { simulate } from './simulate';
import { tableRatios } from './solver';
import type { Config, Results } from './types';

const run = (c: Config): Results => {
  const o = simulate(c);
  if (!o.ok) throw new Error(o.errors.join('; '));
  return o.results;
};

describe('measured prop tables', () => {
  it('the APC 10x4.7SF carries UIUC data and it removes the speed caps on the 450 preset', () => {
    const c = PRESETS[3];
    expect(c.prop.table?.length).toBeGreaterThan(10);
    const withTable = run(c);
    const without = run({ ...c, prop: { ...c.prop, table: null } });
    const pitchSpeed = (withTable.max.rpm / 60) * c.prop.pitch * 0.0254;
    expect(without.maxSpeed).toBeCloseTo(0.85 * pitchSpeed, 0);
    expect(withTable.maxSpeed).not.toBeCloseTo(0.85 * pitchSpeed, 0);
    // Static results are unchanged by the table.
    expect(withTable.hoverTime).toBeCloseTo(without.hoverTime, 6);
    expect(withTable.max.totalThrust).toBeCloseTo(without.max.totalThrust, 6);
  });

  it('interpolates and runs out of thrust past the table', () => {
    const t = [[0, 1, 1], [0.5, 0.5, 0.8], [1, 0.1, 0.5]];
    expect(tableRatios(t, 0.25).ct).toBeCloseTo(0.75, 6);
    expect(tableRatios(t, 2).ct).toBe(0);
  });

  it('rejects a table without a static row', () => {
    const o = simulate({ ...PRESETS[3], prop: { ...PRESETS[3].prop, table: [[0.1, 0.1, 0.04], [0.2, 0.09, 0.04], [0.3, 0.08, 0.04]] } });
    expect(o.ok).toBe(false);
  });
});

describe('flight log import', () => {
  const csv = (rows: string[]) => ['loopIteration,time (us),rcCommand[3],vbatLatest (V),amperageLatest (A),eRPM[0],eRPM[1],eRPM[2],eRPM[3]', ...rows].join('\n');
  it('reads a Betaflight CSV and finds the hover point', () => {
    const rows: string[] = [];
    for (let i = 0; i < 400; i++) {
      const thr = i < 300 ? 1350 : 1700;
      const amps = i < 300 ? 12 : 35;
      rows.push(`${i},${i * 1000},${thr},${(16.2 - i * 0.001).toFixed(3)},${amps},200,202,198,200`);
    }
    const log = parseLog(csv(rows))!;
    expect(log.samples).toHaveLength(400);
    expect(log.columns.erpm).toHaveLength(4);
    const s = summarizeLog(log, 4, 1, 14, 150);
    expect(s.hoverThrottle).toBeCloseTo(0.35, 6);
    expect(s.hoverCurrent).toBeCloseTo(12, 6);
    const hoverRow = s.rows.find((r) => r.thrust != null)!;
    expect(hoverRow.throttle).toBe(35);
    expect(hoverRow.current).toBeCloseTo((12 - 1) / 4, 6);
    expect(hoverRow.rpm).toBeCloseTo(20000 / 7, 0);
    expect(s.rows).toHaveLength(2);
  });

  it('returns null when there is no throttle column', () => {
    expect(parseLog('a,b,c\n1,2,3\n')).toBeNull();
  });
});

describe('noise estimate', () => {
  it('stays in a plausible range for every preset', () => {
    const five = run(PRESETS[0]).noise!;
    expect(five).toBeGreaterThan(70);
    expect(five).toBeLessThan(95);
    for (const c of PRESETS) {
      const n = run(c).noise!;
      expect(n).toBeGreaterThan(60);
      expect(n).toBeLessThan(100);
    }
  });
});
