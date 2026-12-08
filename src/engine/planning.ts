import { CHEMISTRIES, LAYOUTS, estimateDragArea, estimatePropWeight } from './physics';
import { batteryWeight, buildDrive, climbFlight, levelFlight, simulate, sum, weightBreakdown } from './simulate';
import type { Config, MissionSegment, Results } from './types';

// Planning tools built on the simulation: missions, flight-controller parameters, sensitivity and
// the parts list.

export interface SegmentResult {
  segment: MissionSegment;
  time: number; // min
  distance: number; // km over the ground
  altitude: number; // m at the end
  current: number; // A
  throttle: number;
  mah: number;
  wh: number;
  remaining: number; // share of the usable capacity left at the end
  problem: 'throttle' | 'tilt' | 'groundspeed' | null;
}

export interface MissionResult {
  segments: SegmentResult[];
  time: number;
  distance: number;
  mah: number;
  usableMah: number;
  remaining: number;
}

export const EXAMPLE_MISSION: MissionSegment[] = [
  { kind: 'climb', value: 50, speed: 3, wind: 0 },
  { kind: 'cruise', value: 2, speed: 12, wind: 3 },
  { kind: 'hover', value: 3, speed: 0, wind: 3 },
  { kind: 'cruise', value: 2, speed: 12, wind: -3 },
  { kind: 'descend', value: 50, speed: 2, wind: 0 },
];

export function planMission(c: Config, segments: MissionSegment[]): MissionResult {
  const dr = buildDrive(c);
  const auw = sum(weightBreakdown(c));
  const cda = c.frame.dragArea ?? estimateDragArea(auw);
  const usableMah = c.battery.capacity * c.battery.p * c.battery.maxDischarge;
  const tiltLimit = c.frame.maxTilt ? (c.frame.maxTilt * Math.PI) / 180 : Infinity;
  const out: SegmentResult[] = [];
  let altitude = 0;
  let used = 0;
  let time = 0;
  let distance = 0;
  for (const seg of segments) {
    let op;
    let minutes = 0;
    let km = 0;
    let problem: SegmentResult['problem'] = null;
    if (seg.kind === 'climb' || seg.kind === 'descend') {
      const vs = Math.max(seg.speed, 0.1);
      op = climbFlight(dr, auw, cda, seg.kind === 'climb' ? vs : -vs);
      minutes = Math.abs(seg.value) / vs / 60;
      altitude += seg.kind === 'climb' ? Math.abs(seg.value) : -Math.abs(seg.value);
    } else if (seg.kind === 'cruise') {
      const v = Math.max(seg.speed, 0.1);
      op = levelFlight(dr, auw, cda, v);
      const ground = v - seg.wind;
      if (ground <= 0.1) problem = 'groundspeed';
      if (op.tilt > tiltLimit) problem = 'tilt';
      km = Math.abs(seg.value);
      minutes = ground > 0.1 ? (km * 1000) / ground / 60 : 0;
    } else {
      op = levelFlight(dr, auw, cda, Math.abs(seg.wind));
      if (op.tilt > tiltLimit) problem = 'tilt';
      minutes = Math.abs(seg.value);
    }
    if (!(op.throttle <= 1)) problem = 'throttle';
    const mah = (op.batteryCurrent * minutes * 1000) / 60;
    used += mah;
    time += minutes;
    distance += km;
    out.push({
      segment: seg,
      time: minutes,
      distance: km,
      altitude,
      current: op.batteryCurrent,
      throttle: op.throttle,
      mah,
      wh: (op.batteryVoltage * op.batteryCurrent * minutes) / 60,
      remaining: 1 - used / usableMah,
      problem,
    });
  }
  return { segments: out, time, distance, mah: used, usableMah, remaining: 1 - used / usableMah };
}

/** Thrust expo e in T/T_max = (1 − e)·x + e·x², least squares over the throttle curve (ArduPilot MOT_THST_EXPO). */
export function thrustExpo(r: Results): number {
  const tmax = r.max.totalThrust;
  let num = 0;
  let den = 0;
  for (const p of r.curves) {
    const x = p.throttle;
    const y = p.totalThrust / tmax;
    const a = x * x - x;
    num += a * (y - x);
    den += a * a;
  }
  return den > 0 ? Math.min(1, Math.max(0, num / den)) : 0.65;
}

/** Linearised hover throttle for a thrust expo e: solves (1 − e)·h + e·h² = hover thrust share. */
export function linearHover(share: number, e: number): number {
  if (e < 1e-6) return share;
  return (-(1 - e) + Math.sqrt((1 - e) ** 2 + 4 * e * share)) / (2 * e);
}

export interface FcParams {
  ardupilot: string;
  betaflight: string;
  inav: string;
}

/** Starting flight-controller parameters derived from the results. Always review before flight. */
export function fcParams(c: Config, r: Results): FcParams {
  const chem = CHEMISTRIES[c.battery.chemistry];
  const s = c.battery.s;
  const cap = Math.round(c.battery.capacity * c.battery.p);
  const reserve = Math.round(cap * (1 - c.battery.maxDischarge));
  const low = chem.min + 0.2;
  const e = thrustExpo(r);
  const share = r.hoverThrustShare ?? 0.5;
  const hover = linearHover(share, e);
  const hoverHz = r.hover ? r.hover.rpm / 60 : 0;
  const poles = c.motor.poles ?? 14;
  const v = (x: number) => (+x.toFixed(2)).toString();
  const header = `HoverLab ${c.name}: ${LAYOUTS[c.frame.layout].label}, ${s}S ${cap} mAh, ${c.prop.diameter}x${c.prop.pitch}x${c.prop.blades}, ${c.motor.kv} KV`;
  const ap = [
    `# ${header}`,
    '# Starting values only: check every value and tune in flight.',
    `MOT_THST_EXPO,${v(e)}`,
    `MOT_THST_HOVER,${v(hover)}`,
    `MOT_BAT_VOLT_MAX,${v(s * chem.full)}`,
    `MOT_BAT_VOLT_MIN,${v(s * chem.min)}`,
    `BATT_CAPACITY,${cap}`,
    `BATT_LOW_VOLT,${v(s * low)}`,
    `BATT_CRT_VOLT,${v(s * chem.min)}`,
    `BATT_LOW_MAH,${reserve}`,
    `BATT_CRT_MAH,${Math.round(reserve / 2)}`,
    ...(c.frame.maxTilt ? [`ANGLE_MAX,${Math.round(c.frame.maxTilt * 100)}`] : []),
    ...(hoverHz > 0
      ? ['INS_HNTCH_ENABLE,1', 'INS_HNTCH_MODE,1', `INS_HNTCH_FREQ,${Math.round(hoverHz)}`, `INS_HNTCH_BW,${Math.round(hoverHz / 2)}`, `INS_HNTCH_REF,${v(hover)}`]
      : []),
  ].join('\n');
  const cell = (x: number) => Math.round(x * 100);
  const bf = [
    `# ${header}`,
    '# Starting values only: check every value before flight.',
    `set motor_poles = ${poles}`,
    `set vbat_max_cell_voltage = ${cell(chem.full)}`,
    `set vbat_warning_cell_voltage = ${cell(low)}`,
    `set vbat_min_cell_voltage = ${cell(chem.min)}`,
    'save',
  ].join('\n');
  const inav = [
    `# ${header}`,
    '# Starting values only: check every value before flight.',
    `set nav_mc_hover_thr = ${Math.round(1000 + (r.hover?.throttle ?? 0.5) * 1000)}`,
    `set motor_poles = ${poles}`,
    `set vbat_max_cell_voltage = ${cell(chem.full)}`,
    `set vbat_warning_cell_voltage = ${cell(low)}`,
    `set vbat_min_cell_voltage = ${cell(chem.min)}`,
    `set battery_capacity = ${cap}`,
    `set battery_capacity_warning = ${reserve}`,
    `set battery_capacity_critical = ${Math.round(reserve / 2)}`,
    ...(c.frame.maxTilt ? [`set max_angle_inclination_rll = ${Math.round(c.frame.maxTilt * 10)}`, `set max_angle_inclination_pit = ${Math.round(c.frame.maxTilt * 10)}`] : []),
    'save',
  ].join('\n');
  return { ardupilot: ap, betaflight: bf, inav };
}

export interface SensitivityRow {
  input: string;
  /** Relative change of hover time and thrust/weight for the input lowered and raised. */
  time: [number, number];
  tw: [number, number];
  step: string;
}

/** One-at-a-time sensitivity of hover time and thrust/weight to the main inputs. */
export function sensitivity(c: Config): SensitivityRow[] {
  const base = simulate(c);
  if (!base.ok) return [];
  const b = base.results;
  const scaleBattery = (k: number): Config => ({
    ...c,
    battery: { ...c.battery, capacity: c.battery.capacity * k, weight: c.battery.weight != null ? c.battery.weight * k : null },
  });
  const cases: { input: string; step: string; make: (sign: -1 | 1) => Config }[] = [
    { input: 'Battery capacity', step: '±10 %', make: (sg) => scaleBattery(1 + 0.1 * sg) },
    { input: 'Frame + electronics', step: '±10 %', make: (sg) => ({ ...c, frame: { ...c.frame, weight: c.frame.weight * (1 + 0.1 * sg) } }) },
    { input: 'Payload', step: '±100 g', make: (sg) => ({ ...c, frame: { ...c.frame, payload: Math.max(0, c.frame.payload + 100 * sg) } }) },
    { input: 'Motor Kv', step: '±10 %', make: (sg) => ({ ...c, motor: { ...c.motor, kv: c.motor.kv * (1 + 0.1 * sg) } }) },
    {
      input: 'Prop diameter',
      step: '±10 %',
      make: (sg) => ({ ...c, prop: { ...c.prop, diameter: c.prop.diameter * (1 + 0.1 * sg), pitch: c.prop.pitch * (1 + 0.1 * sg), weight: c.prop.weight != null ? c.prop.weight * (1 + 0.1 * sg) ** 2.3 : estimatePropWeight(c.prop.diameter * (1 + 0.1 * sg), c.prop.blades) } }),
    },
    { input: 'Pitch', step: '±10 %', make: (sg) => ({ ...c, prop: { ...c.prop, pitch: c.prop.pitch * (1 + 0.1 * sg) } }) },
    { input: 'Series S', step: '±1', make: (sg) => ({ ...c, battery: { ...c.battery, s: Math.max(1, c.battery.s + sg), weight: c.battery.weight != null ? (c.battery.weight * Math.max(1, c.battery.s + sg)) / c.battery.s : null } }) },
    { input: 'Cell resistance', step: '±20 %', make: (sg) => ({ ...c, battery: { ...c.battery, resistance: c.battery.resistance * (1 + 0.2 * sg) } }) },
    { input: 'Field elevation', step: '±500 m', make: (sg) => ({ ...c, env: { ...c.env, elevation: c.env.elevation + 500 * sg } }) },
  ];
  const rel = (x: number, y: number) => (y > 0 ? x / y - 1 : 0);
  const rows: SensitivityRow[] = [];
  for (const k of cases) {
    const lo = simulate(k.make(-1));
    const hi = simulate(k.make(1));
    const time = (o: typeof lo) => (o.ok ? rel(o.results.hoverTime, b.hoverTime) : -1);
    const tw = (o: typeof lo) => (o.ok ? rel(o.results.thrustToWeight, b.thrustToWeight) : -1);
    rows.push({ input: k.input, step: k.step, time: [time(lo), time(hi)], tw: [tw(lo), tw(hi)] });
  }
  return rows.sort((a, b2) => Math.max(...b2.time.map(Math.abs)) - Math.max(...a.time.map(Math.abs)));
}

export interface BomLine {
  part: string;
  name: string;
  qty: number;
  weight: number; // g each
  price: number | null; // each
}

export function billOfMaterials(c: Config): { lines: BomLine[]; weight: number; cost: number | null } {
  const n = LAYOUTS[c.frame.layout].motors;
  const k = c.costs;
  const w = weightBreakdown(c);
  const lines: BomLine[] = [
    { part: 'Frame + electronics', name: c.frame.name ?? '', qty: 1, weight: c.frame.weight, price: k?.frame ?? null },
    { part: 'Motor', name: c.motor.name ?? `${c.motor.kv}KV`, qty: n, weight: c.motor.weight, price: k?.motor ?? null },
    { part: 'Propeller', name: c.prop.name ?? `${c.prop.diameter}x${c.prop.pitch}x${c.prop.blades}`, qty: n, weight: w.props / n, price: k?.prop ?? null },
    { part: 'ESC', name: c.esc.name ?? `${c.esc.maxCurrent} A`, qty: n, weight: c.esc.weight, price: k?.esc ?? null },
    { part: 'Battery', name: c.battery.name ?? `${c.battery.s}S${c.battery.p}P ${c.battery.capacity} mAh`, qty: 1, weight: batteryWeight(c), price: k?.battery ?? null },
    { part: 'Other electronics', name: '', qty: 1, weight: 0, price: k?.other ?? null },
    { part: 'Payload', name: '', qty: 1, weight: c.frame.payload, price: null },
  ];
  const priced = lines.filter((l) => l.price != null);
  return {
    lines,
    weight: lines.reduce((s, l) => s + l.qty * l.weight, 0),
    cost: priced.length ? priced.reduce((s, l) => s + l.qty * (l.price ?? 0), 0) : null,
  };
}
