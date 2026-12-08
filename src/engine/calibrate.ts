import { buildDrive, simulate } from './simulate';
import { opAtThrottle, thermalModel, type Drive } from './solver';
import type { BenchRow, Calibration, Config, OperatingPoint } from './types';

// Bench calibration: fits four correction factors so that a single motor on the test stand matches
// what was measured. The factors start at 1 and are pulled back towards 1 by a prior, so one or two
// rows only move the factor that best explains them.

export const NO_CALIBRATION: Calibration = { ct: 1, cp: 1, kv: 1, throttleMax: 1 };

/** Expected measurement error (relative) and how far each factor may plausibly move (log-σ). */
const MEAS_SIGMA = 0.05;
const PRIOR: Record<keyof Calibration, number> = { ct: 0.15, cp: 0.15, kv: 0.1, throttleMax: 0.3 };
const KEYS: (keyof Calibration)[] = ['ct', 'cp', 'kv', 'throttleMax'];

export const usableRow = (r: BenchRow) => r.throttle > 0 && r.throttle <= 100 && [r.thrust, r.current, r.rpm].some((v) => v != null && v > 0);

/** Drive of one motor on the bench: no accessories, and the measured supply voltage when given. */
export function benchDrive(c: Config, cal: Calibration, row: BenchRow): Drive {
  const dr = { ...buildDrive(c, cal), motors: 1, iacc: 0 };
  if (row.voltage != null && row.voltage > 0) return { ...dr, voc: row.voltage, rbat: 0 };
  return dr;
}

export function predictRow(c: Config, cal: Calibration, row: BenchRow): OperatingPoint {
  return opAtThrottle(benchDrive(c, cal, row), row.throttle / 100);
}

export interface RowError {
  thrust: number | null; // relative error of the prediction
  current: number | null;
  rpm: number | null;
}

export function rowErrors(c: Config, cal: Calibration, row: BenchRow): { op: OperatingPoint; err: RowError } {
  const op = predictRow(c, cal, row);
  const rel = (pred: number, meas: number | null) => (meas != null && meas > 0 && Number.isFinite(pred) ? pred / meas - 1 : null);
  return { op, err: { thrust: rel(op.thrustPerMotor, row.thrust), current: rel(op.supplyPerMotor, row.current), rpm: rel(op.rpm, row.rpm) } };
}

/** Root-mean-square relative error over every measured value. */
export function rmsError(c: Config, cal: Calibration, rows: BenchRow[]): number {
  let sum = 0;
  let n = 0;
  for (const r of rows.filter(usableRow)) {
    for (const e of Object.values(rowErrors(c, cal, r).err)) {
      if (e == null) continue;
      sum += e * e;
      n++;
    }
  }
  return n ? Math.sqrt(sum / n) : 0;
}

const toCal = (x: number[]): Calibration => ({ ct: Math.exp(x[0]), cp: Math.exp(x[1]), kv: Math.exp(x[2]), throttleMax: Math.min(1, Math.exp(x[3])) });

function objective(c: Config, rows: BenchRow[], x: number[]): number {
  const cal = toCal(x);
  let f = 0;
  for (const r of rows) {
    for (const e of Object.values(rowErrors(c, cal, r).err)) if (e != null) f += (Math.log1p(Math.max(e, -0.99)) / MEAS_SIGMA) ** 2;
  }
  KEYS.forEach((k, i) => (f += (Math.min(x[i], k === 'throttleMax' ? 0 : Infinity) / PRIOR[k]) ** 2));
  if (x[3] > 0) f += (x[3] / 0.01) ** 2; // the ESC cannot apply more than the supply voltage
  return f;
}

/** Nelder–Mead simplex minimisation. */
function minimise(f: (x: number[]) => number, x0: number[], step = 0.1, iterations = 400): number[] {
  const n = x0.length;
  let pts = [x0, ...x0.map((_, i) => x0.map((v, j) => (i === j ? v + step : v)))].map((x) => ({ x, f: f(x) }));
  const add = (a: number[], b: number[], k: number) => a.map((v, i) => v + k * (b[i] - v));
  for (let it = 0; it < iterations; it++) {
    pts.sort((a, b) => a.f - b.f);
    if (Math.abs(pts[n].f - pts[0].f) < 1e-10 * (1 + Math.abs(pts[0].f))) break;
    const centroid = x0.map((_, i) => pts.slice(0, n).reduce((s, p) => s + p.x[i], 0) / n);
    const worst = pts[n];
    const xr = add(centroid, worst.x, -1);
    const fr = f(xr);
    if (fr < pts[0].f) {
      const xe = add(centroid, worst.x, -2);
      const fe = f(xe);
      pts[n] = fe < fr ? { x: xe, f: fe } : { x: xr, f: fr };
    } else if (fr < pts[n - 1].f) {
      pts[n] = { x: xr, f: fr };
    } else {
      const xc = add(centroid, worst.x, 0.5);
      const fc = f(xc);
      if (fc < worst.f) pts[n] = { x: xc, f: fc };
      else pts = pts.map((p, i) => (i === 0 ? p : { x: add(pts[0].x, p.x, 0.5), f: f(add(pts[0].x, p.x, 0.5)) }));
    }
  }
  pts.sort((a, b) => a.f - b.f);
  return pts[0].x;
}

export interface FitResult {
  fit: Calibration;
  before: number; // rms relative error without calibration
  after: number;
  /** The factor that moved most, for the plain-language explanation. */
  main: keyof Calibration | null;
}

export function fitBench(c: Config, rows: BenchRow[]): FitResult | null {
  const use = rows.filter(usableRow);
  if (!use.length) return null;
  const x = minimise((v) => objective(c, use, v), [0, 0, 0, 0]);
  const fit = toCal(x);
  let main: keyof Calibration | null = null;
  let biggest = 0.03;
  for (const k of KEYS) {
    const d = Math.abs(Math.log(fit[k])) / PRIOR[k];
    if (Math.abs(Math.log(fit[k])) > 0.03 && d > biggest) {
      biggest = d;
      main = k;
    }
  }
  return { fit, before: rmsError(c, NO_CALIBRATION, use), after: rmsError(c, fit, use), main };
}

/**
 * Factor on the motor's thermal resistance that makes the model reach the measured temperature
 * after hovering for the given time. Both the steady rise and the time constant scale with it.
 */
export function fitThermal(c: Config, minutes: number, temp: number, ambient: number): number | null {
  if (!(minutes > 0) || !(temp > ambient)) return null;
  const at = (f: number) => {
    const cf: Config = { ...c, env: { ...c.env, temperature: ambient }, bench: { ...(c.bench ?? { rows: [], fit: null, apply: false }), thermalFactor: f } };
    const out = simulate(cf);
    if (!out.ok || !out.results.hover) return null;
    const dr = buildDrive(cf);
    const tm = thermalModel(dr, out.results.hover.motorLoss, out.results.hover.motorLoss);
    // Starts cold at ambient, so the rise follows the first-order step response.
    return ambient + (tm.hover - ambient) * (1 - Math.exp((-minutes * 60) / tm.timeConstant));
  };
  let lo = 0.2;
  let hi = 5;
  const tLo = at(lo);
  const tHi = at(hi);
  if (tLo == null || tHi == null) return null;
  if (temp <= tLo) return lo;
  if (temp >= tHi) return hi;
  for (let i = 0; i < 40; i++) {
    const mid = Math.sqrt(lo * hi);
    if ((at(mid) ?? 0) < temp) lo = mid;
    else hi = mid;
  }
  return Math.sqrt(lo * hi);
}
