import type { BenchRow } from '../engine/types';

// Flight-log import: reads a CSV export of a Betaflight/INAV blackbox (blackbox_decode or Blackbox
// Explorer "Export CSV") or an ArduPilot log (Mission Planner or MAVExplorer CSV), finds the
// throttle, battery current, battery voltage and, when present, motor eRPM columns, and turns them
// into averaged bench-style rows for the whole craft.

export interface LogSample {
  throttle: number; // 0..1
  current: number | null; // A, whole craft
  voltage: number | null; // V
  erpm: number | null; // average eRPM of the motors
}

export interface ParsedLog {
  samples: LogSample[];
  columns: { throttle: string; current: string | null; voltage: string | null; erpm: string[] };
}

const norm = (h: string) => h.trim().replace(/^"|"$/g, '').toLowerCase();

function findColumn(headers: string[], patterns: RegExp[]): number {
  for (const p of patterns) {
    const i = headers.findIndex((h) => p.test(norm(h)));
    if (i >= 0) return i;
  }
  return -1;
}

export function parseLog(text: string): ParsedLog | null {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const headerAt = lines.findIndex((l) => /[a-z]/i.test(l) && l.split(',').length >= 3);
  if (headerAt < 0) return null;
  const headers = lines[headerAt].split(',');
  const thr = findColumn(headers, [/^rccommand\[3\]/, /^ctun[._]tho$/, /^tho$/, /^throttle/, /^rc_throttle/, /^rcout[._]c3$/]);
  const cur = findColumn(headers, [/^amperagelatest/, /^bat[._]curr$/, /^curr$/, /^current/, /^amperage/]);
  const volt = findColumn(headers, [/^vbatlatest/, /^bat[._]volt$/, /^volt$/, /^voltage/, /^vbat/]);
  const erpm = headers.map((h, i) => (/^erpm\[\d+\]/.test(norm(h)) ? i : -1)).filter((i) => i >= 0);
  if (thr < 0) return null;
  const rows = lines.slice(headerAt + 1).map((l) => l.split(',').map((x) => Number(x.trim())));
  const raw = rows.map((r) => r[thr]).filter(Number.isFinite);
  const maxThr = Math.max(...raw);
  // Throttle units: 1000–2000 µs, percent, or a 0–1 fraction.
  const thrScale = (v: number) => (maxThr > 200 ? (v - 1000) / 1000 : maxThr > 1.5 ? v / 100 : v);
  const vMax = volt >= 0 ? Math.max(...rows.map((r) => r[volt]).filter(Number.isFinite)) : 0;
  // Older Betaflight CSVs log volts × 100 and amps × 100.
  const vScale = vMax > 100 ? 0.01 : 1;
  const iMax = cur >= 0 ? Math.max(...rows.map((r) => r[cur]).filter(Number.isFinite)) : 0;
  const iScale = cur >= 0 && /latest/.test(norm(headers[cur])) && iMax > 1000 ? 0.01 : 1;
  const samples: LogSample[] = [];
  for (const r of rows) {
    const t = thrScale(r[thr]);
    if (!Number.isFinite(t)) continue;
    const e = erpm.map((i) => r[i]).filter(Number.isFinite);
    samples.push({
      throttle: Math.min(1, Math.max(0, t)),
      current: cur >= 0 && Number.isFinite(r[cur]) ? r[cur] * iScale : null,
      voltage: volt >= 0 && Number.isFinite(r[volt]) ? r[volt] * vScale : null,
      // Betaflight logs eRPM / 100.
      erpm: e.length ? (e.reduce((a, b) => a + b, 0) / e.length) * 100 : null,
    });
  }
  if (samples.length < 10) return null;
  return { samples, columns: { throttle: headers[thr].trim(), current: cur >= 0 ? headers[cur].trim() : null, voltage: volt >= 0 ? headers[volt].trim() : null, erpm: erpm.map((i) => headers[i].trim()) } };
}

export interface LogSummary {
  /** Most common throttle, taken as the hover point. */
  hoverThrottle: number;
  hoverCurrent: number | null;
  /** Averages in 5 % throttle bins with enough samples, converted to one motor. */
  rows: BenchRow[];
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function summarizeLog(log: ParsedLog, motors: number, accessoryCurrent: number, poles: number, hoverThrustPerMotor: number): LogSummary {
  const bins = new Map<number, LogSample[]>();
  for (const s of log.samples) {
    if (s.throttle < 0.05) continue;
    const b = Math.round(s.throttle * 20);
    bins.set(b, [...(bins.get(b) ?? []), s]);
  }
  const minCount = Math.max(5, log.samples.length * 0.01);
  let hoverBin = 0;
  let most = 0;
  for (const [b, xs] of bins) if (xs.length > most) [most, hoverBin] = [xs.length, b];
  const rows: BenchRow[] = [];
  for (const [b, xs] of [...bins.entries()].sort((a, c) => a[0] - c[0])) {
    if (xs.length < minCount) continue;
    const i = mean(xs.map((s) => s.current).filter((v): v is number => v != null));
    const v = mean(xs.map((s) => s.voltage).filter((x): x is number => x != null));
    const e = mean(xs.map((s) => s.erpm).filter((x): x is number => x != null));
    rows.push({
      throttle: b * 5,
      // In flight the thrust is only known at hover, where it equals the weight.
      thrust: b === hoverBin ? hoverThrustPerMotor : null,
      current: i != null ? Math.max(0, (i - accessoryCurrent) / motors) : null,
      voltage: v,
      rpm: e != null ? e / (poles / 2) : null,
    });
  }
  const hover = bins.get(hoverBin) ?? [];
  return { hoverThrottle: hoverBin / 20, hoverCurrent: mean(hover.map((s) => s.current).filter((v): v is number => v != null)), rows };
}
