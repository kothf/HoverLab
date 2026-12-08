import {
  CHEMISTRIES,
  G,
  IN_TO_M,
  LAYOUTS,
  airDensity,
  defaultCellResistance,
  estimateBatteryWeight,
  estimateMotor,
  estimatePropCp,
  estimatePropCt,
  estimatePropWeight,
  speedOfSound,
} from './physics';
import { MAX_TEMP_WINDOW_S, flightMinutes, maxPoint, opAtThrust, thermalModel, type Drive } from './solver';
import { buildDrive, simulate } from './simulate';
import type { Chemistry, Config, Layout, MotorConfig } from './types';

export type OptimizerMode = 'endurance' | 'payload' | 'range';

export interface OptimizerTargets {
  mode: OptimizerMode;
  layout: Layout;
  chemistry: Chemistry;
  frameWeight: number; // g incl. electronics
  payload: number; // g
  flightTime: number; // min, target hover time
  minRange: number; // km, required best-range distance (0 = no requirement)
  minThrustRatio: number;
  maxPropIn: number;
  minCells: number;
  maxCells: number;
  maxHoverThrottle: number; // 0..1
  accessoryCurrent: number; // A
  elevation: number;
  temperature: number;
}

export interface Candidate {
  config: Config;
  score: number;
  hoverTime: number;
  mixedTime: number;
  thrustToWeight: number;
  hoverThrottle: number;
  specificThrust: number;
  auw: number;
  motorTempMax: number;
  liftCapacity: number; // extra payload g available while keeping the target thrust ratio
  meetsFlightTime: boolean;
  range: number; // km, best range
  rangeSpeed: number; // m/s, speed for best range
}

export interface OptimizerResult {
  candidates: Candidate[];
  evaluated: number;
  feasible: number;
  elapsedMs: number;
}

export const DEFAULT_TARGETS: OptimizerTargets = {
  mode: 'endurance',
  layout: 'quadX',
  chemistry: 'lipo',
  frameWeight: 400,
  payload: 300,
  flightTime: 20,
  minRange: 0,
  minThrustRatio: 2,
  maxPropIn: 10,
  minCells: 2,
  maxCells: 6,
  maxHoverThrottle: 0.6,
  accessoryCurrent: 0.8,
  elevation: 0,
  temperature: 20,
};

const DIAMETERS = [2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 22, 24, 26, 28, 30];
const PITCH_RATIOS = [0.45, 0.6, 0.75];
const MASS_FACTORS = [0.6, 1, 1.5, 2.2];
const KV_FACTORS = [0.8, 0.9, 1, 1.12, 1.25, 1.4];
const ENERGY_WH = [2, 4, 7, 11, 16, 22, 30, 40, 55, 75, 100, 130, 170, 220, 300, 400, 550, 750];
const ESC_RATINGS = [6, 12, 20, 30, 35, 45, 55, 65, 80, 100, 120, 150, 200];
const LIION_CELL_MAH = 5000;
const MAX_TIP_MACH = 0.7;
// Designs kept per (prop diameter, cell count) family before the full warning check.
const PER_FAMILY = 8;
// Shortlisted designs simulated in full for the range objective.
const RANGE_POOL = 80;
// Battery may make up at most half of the all-up weight; beyond that endurance gains vanish.
const MAX_BATTERY_TO_DRY = 1;

export function escForCurrent(maxCurrent: number) {
  const rating = ESC_RATINGS.find((r) => r >= maxCurrent * 1.2) ?? ESC_RATINGS[ESC_RATINGS.length - 1];
  return { maxCurrent: rating, burstCurrent: Math.round(rating * 1.25), resistance: +(120 / rating).toFixed(2), weight: +(2 + 0.35 * rating).toFixed(1) };
}

interface Raw {
  d: number;
  pitch: number;
  blades: number;
  s: number;
  p: number;
  capacity: number; // mAh per cell
  motorMass: number;
  kv: number;
  score: number;
}

function batteryFor(chem: Chemistry, s: number, wh: number) {
  const cellWh = (CHEMISTRIES[chem].nominal * s) / 1000;
  if (chem === 'liion') {
    const p = Math.max(1, Math.round(wh / (cellWh * LIION_CELL_MAH)));
    return { p, capacity: LIION_CELL_MAH };
  }
  return { p: 1, capacity: Math.max(50, Math.round(wh / cellWh / 50) * 50) };
}

/**
 * FRS 3.3 inverse design: sweep prop diameter/pitch, cell count, motor size, Kv and battery
 * energy; reject candidates failing thrust, throttle, thermal, rating or tip-speed checks; rank
 * by the selected objective and return the best configuration per (prop, cell count) family.
 */
export function optimize(t: OptimizerTargets): OptimizerResult {
  const start = performance.now();
  const layout = LAYOUTS[t.layout];
  const n = layout.motors;
  const chem = CHEMISTRIES[t.chemistry];
  const rho = airDensity(t.elevation, t.temperature);
  const sos = speedOfSound(t.temperature);
  const minD = Math.max(2, t.maxPropIn * 0.45);
  const diameters = DIAMETERS.filter((d) => d <= t.maxPropIn + 1e-9 && d >= minD);
  if (!diameters.length) diameters.push(t.maxPropIn);

  const best = new Map<string, Raw[]>();
  let evaluated = 0;
  let feasible = 0;

  const dr: Drive = {
    motors: n, rho, d: 0, pitch: 0, ct: 0, cp: 0, kv: 0, i0: 0, v0: 10, rm: 0, resc: 0, voc: 0, rbat: 0,
    iacc: t.accessoryCurrent, capacityAh: 0, usable: 0.8, motorWeight: 0, ambient: t.temperature, speedOfSound: sos,
  };

  for (const d of diameters) {
    const blades = d < 7 ? 3 : 2;
    const propWeight = estimatePropWeight(d, blades);
    const m0 = 1.1 * Math.pow(d, 1.85);
    for (const pr of PITCH_RATIOS) {
      const pitch = +(d * pr).toFixed(1);
      dr.d = d * IN_TO_M;
      dr.pitch = pitch * IN_TO_M;
      dr.ct = estimatePropCt(d, pitch, blades) * layout.thrustFactor;
      dr.cp = estimatePropCp(d, pitch, blades);
      for (let s = Math.max(1, t.minCells); s <= t.maxCells; s++) {
        const voc = s * chem.nominal;
        dr.voc = voc;
        for (const mf of MASS_FACTORS) {
          const motorMass = Math.round(m0 * mf);
          const escWeight = 2 + 0.15 * motorMass;
          const dryMass = t.frameWeight + t.payload + n * (motorMass + propWeight + escWeight);
          for (const wh of ENERGY_WH) {
            const { p, capacity } = batteryFor(t.chemistry, s, wh);
            const batMass = estimateBatteryWeight(t.chemistry, s, p, capacity);
            if (batMass > dryMass * MAX_BATTERY_TO_DRY) continue;
            const auw = dryMass + batMass;
            dr.capacityAh = (capacity * p) / 1000;
            dr.rbat = (s * defaultCellResistance(t.chemistry, capacity)) / 1000 / p;
            dr.motorWeight = motorMass;
            const thrustReq = (t.minThrustRatio * auw) / n;
            const rpmReq = Math.sqrt(((thrustReq / 1000) * G) / (dr.ct * rho * dr.d ** 4)) * 60;
            if ((Math.PI * dr.d * rpmReq) / 60 / sos > MAX_TIP_MACH) continue;
            const kvRef = rpmReq / (0.85 * voc);
            for (const kf of KV_FACTORS) {
              evaluated++;
              const kv = Math.max(10, Math.round((kvRef * kf) / 10) * 10);
              const m = estimateMotor(kv, motorMass);
              dr.kv = kv;
              dr.rm = m.rm / 1000;
              dr.i0 = m.i0;
              dr.resc = 0.12 / 40;
              const max = maxPoint(dr);
              if (max.totalThrust < t.minThrustRatio * auw) continue;
              if (max.tipMach > MAX_TIP_MACH) continue;
              if (max.motorCurrent > m.maxCurrent) continue;
              if (max.cRate > chem.cBurst) continue;
              const hover = opAtThrust(dr, auw / n);
              if (hover.throttle > t.maxHoverThrottle) continue;
              const temp = thermalModel(dr, hover.motorLoss, max.motorLoss).at(MAX_TEMP_WINDOW_S);
              if (temp > 80) continue;
              const hoverTime = flightMinutes(dr, hover.batteryCurrent);
              let score: number;
              // Range needs the forward-flight sweep, too slow here; hover time is a close proxy and the
              // shortlist is re-ranked by the real best range below.
              if (t.mode === 'endurance' || t.mode === 'range') score = hoverTime;
              else {
                if (hoverTime < t.flightTime) continue;
                score = max.totalThrust / t.minThrustRatio - auw;
              }
              feasible++;
              const key = `${d}|${s}`;
              const list = best.get(key) ?? [];
              if (list.length < PER_FAMILY || score > list[list.length - 1].score) {
                list.push({ d, pitch, blades, s, p, capacity, motorMass, kv, score });
                list.sort((a, b) => b.score - a.score);
                if (list.length > PER_FAMILY) list.pop();
                best.set(key, list);
              }
            }
          }
        }
      }
    }
  }

  // The sweep uses quick checks; every shortlisted design then gets the full simulation and is
  // dropped if it shows any error or warning. Keep the best clean design per (prop, cells) family.
  const ranked = [...best.values()].flat().sort((a, b) => b.score - a.score);
  const candidates: Candidate[] = [];
  const families = new Set<string>();
  const meetsRange = (c: Candidate) => c.range >= t.minRange;
  if (t.mode === 'range') {
    // Simulate a wider shortlist, then order by real best range.
    const pool = ranked
      .slice(0, RANGE_POOL)
      .map((r) => toCandidate(r, t))
      .filter((c): c is Candidate => c !== null && meetsRange(c))
      .sort((a, b) => b.range - a.range);
    for (const c of pool) {
      if (candidates.length >= 5) break;
      const key = `${c.config.prop.diameter}|${c.config.battery.s}`;
      if (families.has(key)) continue;
      families.add(key);
      candidates.push({ ...c, score: c.range });
    }
  } else {
    for (const r of ranked) {
      if (candidates.length >= 5) break;
      const key = `${r.d}|${r.s}`;
      if (families.has(key)) continue;
      const c = toCandidate(r, t);
      if (!c || !meetsRange(c)) continue;
      families.add(key);
      candidates.push(c);
    }
  }
  return { candidates, evaluated, feasible, elapsedMs: performance.now() - start };
}

function toCandidate(r: Raw, t: OptimizerTargets): Candidate | null {
  const est = estimateMotor(r.kv, r.motorMass);
  const config: Config = {
    name: `Optimized ${r.d}" ${r.s}S`,
    env: { elevation: t.elevation, temperature: t.temperature },
    frame: { layout: t.layout, weight: t.frameWeight, payload: t.payload, maxPropIn: t.maxPropIn, accessoryCurrent: t.accessoryCurrent, dragArea: null },
    battery: {
      name: 'Generic',
      chemistry: t.chemistry,
      s: r.s,
      p: r.p,
      capacity: r.capacity,
      cRating: CHEMISTRIES[t.chemistry].cRating,
      cBurst: CHEMISTRIES[t.chemistry].cBurst,
      resistance: +defaultCellResistance(t.chemistry, r.capacity).toFixed(2),
      weight: null,
      maxDischarge: 0.8,
    },
    esc: { name: 'Generic', ...escForCurrent(est.maxCurrent) },
    motor: {
      name: `Generic ${r.motorMass} g ${r.kv}KV`,
      kv: r.kv,
      i0: +est.i0.toFixed(2),
      v0: est.v0,
      rm: +est.rm.toFixed(1),
      maxCurrent: Math.round(est.maxCurrent),
      maxPower: Math.round(est.maxCurrent * r.s * CHEMISTRIES[t.chemistry].nominal),
      weight: r.motorMass,
    },
    prop: { name: `Generic ${r.d}x${r.pitch}x${r.blades}`, diameter: r.d, pitch: r.pitch, blades: r.blades, ct: null, cp: null, weight: null },
  };
  const out = simulate(config);
  if (!out.ok || !out.results.hover || out.results.warnings.length > 0) return null;
  const res = out.results;
  return {
    config,
    score: r.score,
    hoverTime: res.hoverTime,
    mixedTime: res.mixedTime,
    thrustToWeight: res.thrustToWeight,
    hoverThrottle: res.hover!.throttle,
    specificThrust: res.hover!.specificThrust,
    auw: res.auw,
    motorTempMax: res.motorTempMax,
    liftCapacity: Math.max(0, res.max.totalThrust / t.minThrustRatio - res.auw),
    meetsFlightTime: res.hoverTime >= t.flightTime,
    range: res.range?.distance ?? 0,
    rangeSpeed: res.range?.speed ?? 0,
  };
}

/**
 * FRS 3.3 mode 3: Kv & cell matcher. Changing S by a factor k keeps prop speed identical when
 * Kv scales by 1/k. A rewound motor of equal mass has Rm ∝ 1/Kv² and I0 ∝ Kv; pack energy is
 * held constant so battery weight is unchanged.
 */
export function matchKv(c: Config, newS: number): Config {
  const k = c.battery.s / newS;
  return {
    ...c,
    name: `${c.name} (${newS}S matched)`,
    motor: rewoundMotor(c.motor, fromS(c.battery.s, newS, c.motor.kv)),
    battery: { ...c.battery, s: newS, capacity: Math.round(c.battery.capacity * k), resistance: +(c.battery.resistance / k).toFixed(2) },
  };
}

/** Kv that keeps prop speed when the pack goes from oldS to newS cells. */
export function fromS(oldS: number, newS: number, kv: number): number {
  return Math.round((kv * oldS) / newS);
}

/** Same motor size rewound to another Kv: Rm ∝ 1/Kv², I₀ ∝ Kv, max current ∝ Kv. */
export function rewoundMotor(m: MotorConfig, kv: number): MotorConfig {
  const ratio = kv / m.kv;
  const base = (m.name ?? 'Motor').replace(/ rewound \d+KV$/, '');
  return { ...m, name: `${base} rewound ${kv}KV`, kv, rm: +(m.rm / ratio ** 2).toFixed(1), i0: +(m.i0 * ratio).toFixed(2), maxCurrent: Math.round(m.maxCurrent * ratio) };
}

/**
 * Prop-Kv hint: the Kv range for the chosen prop, pack and all-up weight that puts hover between
 * 40 and 55 % throttle while full throttle stays within the motor's power rating. Motors of the
 * same size wound for other Kv values are assumed (rewoundMotor).
 */
export function kvRange(c: Config, auw: number): { low: number; high: number; powerLimited: boolean } | null {
  const hoverThrottle = (kv: number) => {
    const dr = buildDrive({ ...c, motor: rewoundMotor(c.motor, kv) });
    return opAtThrust(dr, auw / dr.motors).throttle;
  };
  const maxPower = (kv: number) => {
    const op = maxPoint(buildDrive({ ...c, motor: rewoundMotor(c.motor, kv) }));
    return op.motorVoltage * op.motorCurrent;
  };
  // Hover throttle falls as Kv rises; find the Kv where it equals the target.
  const solve = (target: number) => {
    let lo = Math.log(20);
    let hi = Math.log(60000);
    if (!(hoverThrottle(Math.exp(hi)) <= target)) return null;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (hoverThrottle(Math.exp(mid)) > target) lo = mid;
      else hi = mid;
    }
    return Math.exp(hi);
  };
  const low = solve(0.55);
  let high = solve(0.4);
  if (low == null || high == null) return null;
  let powerLimited = false;
  if (maxPower(high) > c.motor.maxPower) {
    let lo = Math.log(low);
    let hi = Math.log(high);
    if (maxPower(low) > c.motor.maxPower) return { low: Math.round(low), high: Math.round(low), powerLimited: true };
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (maxPower(Math.exp(mid)) > c.motor.maxPower) hi = mid;
      else lo = mid;
    }
    high = Math.exp(lo);
    powerLimited = true;
  }
  return { low: Math.round(low / 10) * 10, high: Math.round(high / 10) * 10, powerLimited };
}
