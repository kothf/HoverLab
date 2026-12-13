// The engine as tools for the assistant. The model never computes results itself: it asks
// these functions, which run the same physics as the calculator, and quotes what they return.

import type { ComponentKind, Library } from '../data/components';
import { NO_CALIBRATION, fitBench, rowErrors, usableRow } from '../engine/calibrate';
import { matchKv } from '../engine/optimizer';
import { fcParams, linearHover, sensitivity, thrustExpo } from '../engine/planning';
import { CHEMISTRIES } from '../engine/physics';
import { simulate } from '../engine/simulate';
import type { Config, Results } from '../engine/types';
import { fuzzyFilter } from '../lib/fuzzy';
import { applyPart, type AnyPart } from '../ui/applyPart';

const r1 = (x: number, d = 1) => Number(x.toFixed(d));
const pct = (x: number) => r1(x * 100, 0);

/** The numbers a builder looks at, rounded and in labelled units, so they can be quoted and checked. */
export function summarize(r: Results) {
  const h = r.hover;
  return {
    allUpWeight_g: Math.round(r.auw),
    thrustToWeight: r1(r.thrustToWeight, 2),
    hoverTime_min: h ? r1(r.hoverTime) : null,
    mixedFlightTime_min: h ? r1(r.mixedTime) : null,
    hover: h
      ? {
          throttle_pct: pct(h.throttle),
          thrustShareOfMax_pct: r.hoverThrustShare != null ? pct(r.hoverThrustShare) : null,
          batteryCurrent_A: r1(h.batteryCurrent),
          power_W: Math.round(h.electricPower),
          rpm: Math.round(h.rpm),
          motorEfficiency_pct: pct(h.motorEfficiency),
          specificThrust_gPerW: r1(h.specificThrust, 2),
        }
      : 'cannot hover',
    fullThrottle: {
      totalThrust_g: Math.round(r.max.totalThrust),
      motorCurrent_A: r1(r.max.motorCurrent),
      batteryCurrent_A: r1(r.max.batteryCurrent),
      power_W: Math.round(r.max.electricPower),
      cRate: r1(r.max.cRate),
      rpm: Math.round(r.max.rpm),
      motorEfficiency_pct: pct(r.max.motorEfficiency),
      tipMach: r1(r.max.tipMach, 2),
    },
    peakMotorEfficiency: { motorEfficiency_pct: pct(r.optimum.motorEfficiency), throttle_pct: pct(r.optimum.throttle), motorCurrent_A: r1(r.optimum.motorCurrent) },
    motorTempAfterFullThrottle_C: Math.round(r.motorTempMax),
    motorTempHoverSteady_C: Math.round(r.motorTempHover),
    maxSpeed_kmh: h ? Math.round(r.maxSpeed * 3.6) : null,
    climbRate_ms: h ? r1(r.climbRate) : null,
    bestRange: r.range ? { distance_km: r1(r.range.distance, 2), speed_kmh: Math.round(r.range.speed * 3.6) } : null,
    practicalExtraPayload_g: Math.round(r.practicalPayload),
    maxExtraPayload_g: Math.round(r.maxPayload),
    hoverTimeLostPer100g_min: r1(r.payloadCost, 2),
    battery: { nominal_V: r1(r.battery.nominalVoltage), capacity_mAh: Math.round(r.battery.capacity), energy_Wh: r1(r.battery.energy), usable_mAh: Math.round(r.battery.usable) },
    weights_g: Object.fromEntries(Object.entries(r.weights).map(([k, v]) => [k, Math.round(v)])),
    calibratedFromBench: r.calibrated,
    warnings: r.warnings.map((w) => ({ severity: w.severity, message: w.message })),
    status: r.status.map((s) => `${s.label}: ${s.severity} (${s.value})`),
  };
}

/** The inputs that matter, without bench rows, missions and prices. */
export function describeConfig(c: Config) {
  return { name: c.name, environment: c.env, frame: c.frame, battery: c.battery, esc: c.esc, motor: c.motor, prop: { ...c.prop, table: c.prop.table ? '(measured table)' : undefined } };
}

/**
 * Bench and log measurements next to what the model predicts for each row, plus the fitted
 * correction factors, so a diagnosis can quote real numbers. Null when there are no measurements.
 */
export function describeBench(c: Config) {
  const b = c.bench;
  const rows = (b?.rows ?? []).filter(usableRow);
  if (!b || !rows.length) return null;
  const fit = fitBench(c, rows);
  const e = (x: number | null) => (x == null ? null : pct(x));
  return {
    about: 'One motor with this prop on a test stand (rows may also come from a flight log). Model error = predicted ÷ measured − 1, without calibration.',
    rows: rows.map((r) => {
      const { op, err } = rowErrors(c, NO_CALIBRATION, r);
      return {
        throttle_pct: r.throttle,
        measured: { thrust_g: r.thrust, current_A: r.current, supplyVoltage_V: r.voltage, rpm: r.rpm },
        model: { thrust_g: Math.round(op.thrustPerMotor), current_A: r1(op.supplyPerMotor), rpm: Math.round(op.rpm) },
        modelError_pct: { thrust: e(err.thrust), current: e(err.current), rpm: e(err.rpm) },
      };
    }),
    fittedFactors: fit
      ? {
          propThrust_ct: r1(fit.fit.ct, 2),
          propPower_cp: r1(fit.fit.cp, 2),
          motorKv: r1(fit.fit.kv, 2),
          fullThrottleVoltageShare: r1(fit.fit.throttleMax, 2),
          rmsErrorBefore_pct: pct(fit.before),
          rmsErrorAfter_pct: pct(fit.after),
          factorThatMovedMost: fit.main,
        }
      : null,
    calibrationInUse: !!(b.fit && b.apply),
    motorTemperatureTest: b.thermal && b.thermal.temp > 0 ? { hoverMinutes: b.thermal.minutes, measured_C: b.thermal.temp, ambient_C: b.thermal.ambient, fittedThermalFactor: b.thermalFactor != null ? r1(b.thermalFactor, 2) : null } : null,
  };
}

export const SECTIONS = ['env', 'frame', 'battery', 'esc', 'motor', 'prop'] as const;
type Section = (typeof SECTIONS)[number];
export type Changes = Partial<Record<Section, Record<string, number | string | null>>>;

/** Applies field changes the model asked for; unknown sections, fields or wrong types are reported, not applied. */
export function applyChanges(c: Config, changes: unknown): { config: Config; errors: string[] } {
  const next = structuredClone(c) as Config & Record<Section, Record<string, unknown>>;
  const errors: string[] = [];
  if (!changes || typeof changes !== 'object') return { config: c, errors: ['changes must be an object like {"battery": {"s": 6}}'] };
  for (const [sec, fields] of Object.entries(changes as Record<string, unknown>)) {
    if (!(SECTIONS as readonly string[]).includes(sec)) {
      errors.push(`unknown section "${sec}" (use ${SECTIONS.join(', ')})`);
      continue;
    }
    const target = next[sec as Section] as Record<string, unknown>;
    for (const [k, v] of Object.entries((fields ?? {}) as Record<string, unknown>)) {
      if (!(k in target)) {
        errors.push(`unknown field ${sec}.${k}`);
        continue;
      }
      const old = target[k];
      if (typeof old === 'number' && typeof v !== 'number') {
        errors.push(`${sec}.${k} must be a number`);
        continue;
      }
      if (typeof old === 'string' && typeof v !== 'string') {
        errors.push(`${sec}.${k} must be a string`);
        continue;
      }
      target[k] = v;
    }
    // A changed part is no longer the named library part.
    if ('name' in target && Object.keys((fields ?? {}) as object).some((k) => k !== 'name') && target.name && !String(target.name).endsWith('(edited)')) target.name = `${target.name} (edited)`;
  }
  return { config: next, errors };
}

/** Differences in the headline numbers between two results, for the model and for the proposal card. */
export function delta(a: Results, b: Results) {
  const d = (x: number | null, y: number | null, digits = 1) => (x == null || y == null ? null : r1(y - x, digits));
  return {
    hoverTime_min: d(a.hover ? a.hoverTime : null, b.hover ? b.hoverTime : null),
    thrustToWeight: d(a.thrustToWeight, b.thrustToWeight, 2),
    allUpWeight_g: d(a.auw, b.auw, 0),
    hoverThrottle_pct: d(a.hover ? a.hover.throttle * 100 : null, b.hover ? b.hover.throttle * 100 : null, 0),
    fullThrottleMotorCurrent_A: d(a.max.motorCurrent, b.max.motorCurrent),
    newWarnings: b.warnings.filter((w) => !a.warnings.some((x) => x.code === w.code)).map((w) => w.message),
    clearedWarnings: a.warnings.filter((w) => !b.warnings.some((x) => x.code === w.code)).map((w) => w.message),
  };
}

export interface Proposal {
  id: string;
  title: string;
  reason: string;
  config: Config;
  before: Results;
  after: Results;
}

/** Tool definitions in the Messages API format (strict JSON schema). */
const changesSchema = {
  type: 'object',
  description:
    'Fields to change, grouped by section, using the same field names and units as the build JSON (mass g, prop size in, resistance mΩ, current A). Example: {"battery": {"s": 6, "capacity": 1300}, "motor": {"kv": 1750}}',
  properties: Object.fromEntries(SECTIONS.map((s) => [s, { type: 'object', additionalProperties: { type: ['number', 'string', 'null'] } }])),
  additionalProperties: false,
};

export const TOOLS = [
  {
    name: 'simulate',
    description: 'Runs the HoverLab physics engine on the current build with some fields changed and returns the full results plus the difference from the current build. Use it for every what-if before answering with numbers.',
    input_schema: { type: 'object', properties: { changes: changesSchema }, required: ['changes'], additionalProperties: false },
  },
  {
    name: 'match_kv_for_cells',
    description: 'Changes the battery cell count and rewinds the motor Kv so prop speed stays the same (capacity scaled to keep energy), then simulates. Use for "what if I go 4S/6S" questions.',
    input_schema: { type: 'object', properties: { cells: { type: 'integer', minimum: 1, maximum: 14 } }, required: ['cells'], additionalProperties: false },
  },
  {
    name: 'search_library',
    description: 'Searches the built-in component library by brand/model text (an empty query lists parts). Returns parts with their specs. Use use_part to try one.',
    input_schema: {
      type: 'object',
      properties: { kind: { type: 'string', enum: ['motor', 'prop', 'battery', 'esc', 'frame'] }, query: { type: 'string' }, max_results: { type: 'integer', minimum: 1, maximum: 12 } },
      required: ['kind', 'query'],
      additionalProperties: false,
    },
  },
  {
    name: 'use_part',
    description: 'Simulates the current build with one library part swapped in (by the id from search_library).',
    input_schema: { type: 'object', properties: { kind: { type: 'string', enum: ['motor', 'prop', 'battery', 'esc', 'frame'] }, id: { type: 'string' } }, required: ['kind', 'id'], additionalProperties: false },
  },
  {
    name: 'sensitivity',
    description: 'How much hover time and thrust/weight change when each main input is moved one step down and up. Good for "what moves flight time most".',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'fc_parameters',
    description: 'The flight-controller parameters HoverLab suggests for the current build (ArduPilot, Betaflight or INAV) and how each value was derived from the engine results. Use it to explain the parameters.',
    input_schema: { type: 'object', properties: { firmware: { type: 'string', enum: ['ardupilot', 'betaflight', 'inav'] } }, required: ['firmware'], additionalProperties: false },
  },
  {
    name: 'propose_change',
    description:
      'Shows the user a change they can apply to their build with one click, with before/after numbers from the engine. Call it at most twice per answer, only for changes you recommend. Pass either changes, cells (Kv matched) or a library part.',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short label, e.g. "6S with 1750 KV motors"' },
        reason: { type: 'string', description: 'One sentence on why' },
        changes: changesSchema,
        cells: { type: 'integer', minimum: 1, maximum: 14 },
        part: { type: 'object', properties: { kind: { type: 'string', enum: ['motor', 'prop', 'battery', 'esc', 'frame'] }, id: { type: 'string' } }, required: ['kind', 'id'], additionalProperties: false },
      },
      required: ['title', 'reason'],
      additionalProperties: false,
    },
  },
] as const;

export interface ToolContext {
  config: Config;
  results: Results;
  library: Library;
  propose: (p: Proposal) => void;
}

const PART_SPECS: Record<ComponentKind, string[]> = {
  motor: ['kv', 'weight', 'rm', 'i0', 'maxCurrent', 'maxPower'],
  prop: ['diameter', 'pitch', 'blades', 'weight'],
  battery: ['chemistry', 's', 'capacity', 'cRating', 'weight'],
  esc: ['maxCurrent', 'burstCurrent', 'weight'],
  frame: ['layout', 'weight', 'maxPropIn'],
};

function findPart(lib: Library, kind: ComponentKind, id: string): AnyPart | null {
  const p = (lib[kind] as unknown as { id: string; custom?: boolean }[]).find((x) => x.id === id && !x.custom);
  return (p as unknown as AnyPart) ?? null;
}

function run(ctx: ToolContext, config: Config, errors: string[] = []) {
  if (errors.length) return { applied: false, errors };
  const out = simulate(config);
  if (!out.ok) return { applied: false, invalidInputs: out.errors };
  return { results: summarize(out.results), differenceFromCurrent: delta(ctx.results, out.results), changedInputs: describeConfig(config) };
}

/** Runs one tool call and returns a JSON-able result for the model. */
export function runTool(ctx: ToolContext, name: string, input: Record<string, unknown>): unknown {
  switch (name) {
    case 'simulate': {
      const { config, errors } = applyChanges(ctx.config, input.changes);
      return run(ctx, config, errors);
    }
    case 'match_kv_for_cells':
      return run(ctx, matchKv(ctx.config, Number(input.cells)));
    case 'search_library': {
      const kind = input.kind as ComponentKind;
      // The user's custom parts stay in the browser: only built-in parts are offered to the model.
      const list = ((ctx.library[kind] ?? []) as unknown as Record<string, unknown>[]).filter((p) => !p.custom);
      const hits = fuzzyFilter(list, String(input.query ?? ''), (p) => `${p.brand} ${p.model}`, Number(input.max_results ?? 8));
      return hits.map((p) => ({ id: p.id, name: `${p.brand} ${p.model}`, ...Object.fromEntries(PART_SPECS[kind].map((k) => [k, p[k]])) }));
    }
    case 'use_part': {
      const part = findPart(ctx.library, input.kind as ComponentKind, String(input.id));
      if (!part) return { error: 'no part with that id; call search_library first' };
      return run(ctx, applyPart(ctx.config, input.kind as ComponentKind, part));
    }
    case 'sensitivity':
      return sensitivity(ctx.config).map((s) => ({ input: s.input, step: s.step, hoverTimeChange_pct: s.time.map((x) => pct(x)), thrustToWeightChange_pct: s.tw.map((x) => pct(x)) }));
    case 'fc_parameters': {
      const fw = (['ardupilot', 'betaflight', 'inav'] as const).includes(input.firmware as 'inav') ? (input.firmware as 'ardupilot' | 'betaflight' | 'inav') : 'ardupilot';
      const r = ctx.results;
      const chem = CHEMISTRIES[ctx.config.battery.chemistry];
      const e = thrustExpo(r);
      const share = r.hoverThrustShare ?? 0.5;
      return {
        firmware: fw,
        parameters: fcParams(ctx.config, r)[fw],
        derivation: {
          thrustExpo: `fitted so thrust/maxThrust = (1-e)*x + e*x^2 matches the engine's throttle-to-thrust curve; e = ${r1(e, 2)}`,
          hoverThrottle: `hover thrust is ${pct(share)} % of full thrust; through the expo curve that is a linearised hover throttle of ${r1(linearHover(share, e), 2)} (ArduPilot MOT_THST_HOVER); raw ESC hover throttle is ${r.hover ? pct(r.hover.throttle) : 'n/a'} % (INAV nav_mc_hover_thr = 1000 + raw × 1000)`,
          batteryVoltages: `${ctx.config.battery.s} cells of ${chem.label}: full ${chem.full} V/cell, empty ${chem.min} V/cell, low warning at empty + 0.2 V/cell`,
          capacity: `${Math.round(ctx.config.battery.capacity * ctx.config.battery.p)} mAh; low-capacity warning keeps ${pct(1 - ctx.config.battery.maxDischarge)} % in reserve, critical at half of that`,
          harmonicNotch: r.hover ? `ArduPilot throttle-based notch centred on the hover motor frequency ${Math.round(r.hover.rpm)} rpm / 60 = ${Math.round(r.hover.rpm / 60)} Hz, bandwidth half of that, scaled by the hover throttle` : 'not set: the build cannot hover',
          motorPoles: `${ctx.config.motor.poles ?? 14} magnet poles (for RPM telemetry and the RPM filter)`,
        },
      };
    }
    case 'propose_change': {
      let config: Config;
      let errors: string[] = [];
      if (input.part) {
        const p = input.part as { kind: ComponentKind; id: string };
        const part = findPart(ctx.library, p.kind, p.id);
        if (!part) return { error: 'no part with that id' };
        config = applyPart(ctx.config, p.kind, part);
      } else if (input.cells) config = matchKv(ctx.config, Number(input.cells));
      else ({ config, errors } = applyChanges(ctx.config, input.changes));
      if (errors.length) return { shown: false, errors };
      const out = simulate(config);
      if (!out.ok) return { shown: false, invalidInputs: out.errors };
      const d = delta(ctx.results, out.results);
      // The engine has the last word: a change that cannot hover or adds a danger warning is not offered.
      if (!out.results.hover) return { shown: false, rejectedByEngine: 'the build cannot hover with this change' };
      const danger = out.results.warnings.filter((w) => w.severity === 'danger' && !ctx.results.warnings.some((x) => x.code === w.code));
      if (danger.length) return { shown: false, rejectedByEngine: danger.map((w) => w.message) };
      ctx.propose({ id: `p${Date.now()}${Math.random().toString(36).slice(2, 6)}`, title: String(input.title ?? ''), reason: String(input.reason ?? ''), config, before: ctx.results, after: out.results });
      return { shown: true, differenceFromCurrent: d };
    }
    default:
      return { error: `unknown tool ${name}` };
  }
}

