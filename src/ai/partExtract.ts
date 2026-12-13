// Spec sheet → custom part. The model only reads values off the user's text or photo;
// HoverLab then checks every value against physics before the user saves anything.

import type { ComponentKind } from '../data/components';
import { CHEMISTRIES, LAYOUTS, defaultCellResistance, estimateBatteryWeight, estimateMotor, estimatePropWeight } from '../engine/physics';
import type { Chemistry } from '../engine/types';
import type { Msg } from '../i18n';

/** Where a value in the form came from. */
export type Basis = 'stated' | 'converted' | 'estimated' | 'kept';

export interface FieldMark {
  basis: Basis;
  /** The words in the source the value was read from. */
  quote?: string;
  /** Physics checks that the value fails, shown next to the field. */
  issues: Msg[];
}

export interface ExtractResult {
  values: Record<string, string>;
  marks: Record<string, FieldMark>;
  /** Fields the source did not give. */
  missing: string[];
  /** The source looks like a different kind of part than the tab it was opened from. */
  otherKind: ComponentKind | null;
}

interface Spec {
  key: string;
  /** What the model reads, with the unit HoverLab wants. */
  ask: string;
  enumValues?: string[];
}

const SPECS: Record<ComponentKind, Spec[]> = {
  motor: [
    { key: 'kv', ask: 'Kv in RPM per volt' },
    { key: 'rm', ask: 'winding resistance Rm in milliohms (convert ohms × 1000); phase-to-phase resistance as printed' },
    { key: 'i0', ask: 'no-load current I0 in amps' },
    { key: 'v0', ask: 'the voltage at which the no-load current was measured, in volts' },
    { key: 'maxCurrent', ask: 'maximum continuous (or peak if only peak is given) current in amps' },
    { key: 'maxPower', ask: 'maximum power in watts' },
    { key: 'weight', ask: 'motor weight in grams, with cables if both are given' },
  ],
  prop: [
    { key: 'diameter', ask: 'diameter in inches (convert mm ÷ 25.4)' },
    { key: 'pitch', ask: 'pitch in inches (convert mm ÷ 25.4)' },
    { key: 'blades', ask: 'number of blades' },
    { key: 'weight', ask: 'weight of one propeller in grams' },
    { key: 'ct', ask: 'static thrust coefficient Ct, only if a coefficient is printed' },
    { key: 'cp', ask: 'static power coefficient Cp, only if a coefficient is printed' },
  ],
  battery: [
    { key: 'chemistry', ask: 'cell chemistry', enumValues: Object.keys(CHEMISTRIES) },
    { key: 'form', ask: '"pack" for a battery pack or "cell" for a single cell', enumValues: ['pack', 'cell'] },
    { key: 's', ask: 'number of cells in series (the S count)' },
    { key: 'capacity', ask: 'capacity in mAh' },
    { key: 'cRating', ask: 'continuous discharge C rating (for a cell: max continuous current in A ÷ capacity in Ah)' },
    { key: 'cBurst', ask: 'burst discharge C rating' },
    { key: 'resistance', ask: 'internal resistance per cell in milliohms' },
    { key: 'weight', ask: 'weight in grams (whole pack, or one cell)' },
  ],
  esc: [
    { key: 'format', ask: '"4in1" for a 4-in-1 board or "single" for one ESC', enumValues: ['single', '4in1'] },
    { key: 'maxCurrent', ask: 'continuous current per motor in amps' },
    { key: 'burstCurrent', ask: 'burst current per motor in amps' },
    { key: 'resistance', ask: 'MOSFET on-resistance Rds(on) in milliohms' },
    { key: 'weight', ask: 'weight per motor in grams (a 4-in-1 board weight ÷ 4)' },
  ],
  frame: [
    { key: 'layout', ask: 'motor layout', enumValues: Object.keys(LAYOUTS) },
    { key: 'weight', ask: 'frame weight in grams' },
    { key: 'maxPropIn', ask: 'largest propeller that fits, in inches' },
    { key: 'dragArea', ask: 'frontal drag area Cd·A in square metres, only if printed' },
  ],
};

export const extractableFields = (kind: ComponentKind) => SPECS[kind].map((s) => s.key);

/** JSON schema for the model's answer: every field with its value, how it was found, and the source words. */
export function extractSchema(kind: ComponentKind): Record<string, unknown> {
  const field = (s: Spec) => ({
    type: 'object',
    properties: {
      value: s.enumValues ? { type: ['string', 'null'], enum: [...s.enumValues, null] } : { type: ['number', 'null'] },
      basis: { type: 'string', enum: ['stated', 'converted', 'missing'] },
      quote: { type: 'string' },
    },
    required: ['value', 'basis', 'quote'],
    additionalProperties: false,
  });
  const fields = Object.fromEntries(SPECS[kind].map((s) => [s.key, field(s)]));
  return {
    type: 'object',
    properties: {
      partKind: { type: 'string', enum: ['motor', 'prop', 'battery', 'esc', 'frame', 'other'] },
      brand: { type: 'string' },
      model: { type: 'string' },
      fields: { type: 'object', properties: fields, required: Object.keys(fields), additionalProperties: false },
    },
    required: ['partKind', 'brand', 'model', 'fields'],
    additionalProperties: false,
  };
}

const KIND_NAMES: Record<ComponentKind, string> = { motor: 'brushless motor', prop: 'propeller', battery: 'battery or cell', esc: 'ESC', frame: 'multirotor frame' };

export function extractPrompt(kind: ComponentKind): string {
  const lines = SPECS[kind].map((s) => `- ${s.key}: ${s.ask}${s.enumValues ? ` (one of: ${s.enumValues.join(', ')})` : ''}`);
  return [
    `You read specifications of a ${KIND_NAMES[kind]} for a multirotor calculator from a product listing, datasheet or photo.`,
    'Only report values that the source states. Never guess or fill in typical values: use value null and basis "missing" when the source does not give a value.',
    'Use basis "stated" when the number is printed in the requested unit and "converted" when you changed the unit; in quote, copy the exact words or numbers from the source (at most 60 characters), or an empty string when missing.',
    'When a table lists several variants (for example several Kv versions), use the variant the user names; if none is named, use the first one and say which in model.',
    'partKind is what the source actually describes. brand and model come from the source, or empty strings.',
    'Fields:',
    ...lines,
  ].join('\n');
}

const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const round = (x: number, d = 3) => String(Number(x.toPrecision(d)));

interface RawField {
  value: unknown;
  basis: string;
  quote: string;
}

/**
 * Turns the model's answer into form values: stated values replace the form's, missing ones keep
 * what the form had (or, for a motor, HoverLab's own estimate), and every value is checked.
 */
export function applyExtraction(kind: ComponentKind, raw: unknown, current: Record<string, string>): ExtractResult {
  const r = (raw ?? {}) as { partKind?: string; brand?: string; model?: string; fields?: Record<string, RawField> };
  const values: Record<string, string> = { ...current };
  const marks: Record<string, FieldMark> = {};
  const missing: string[] = [];
  if (r.brand?.trim()) values.brand = r.brand.trim();
  if (r.model?.trim()) values.model = r.model.trim();

  for (const s of SPECS[kind]) {
    const f = r.fields?.[s.key];
    const v = s.enumValues ? (typeof f?.value === 'string' && s.enumValues.includes(f.value) ? f.value : null) : num(f?.value);
    if (v === null || f?.basis === 'missing') {
      missing.push(s.key);
      if (current[s.key] !== undefined && current[s.key] !== '') marks[s.key] = { basis: 'kept', issues: [] };
      continue;
    }
    values[s.key] = typeof v === 'number' ? round(v, 4) : v;
    marks[s.key] = { basis: f?.basis === 'converted' ? 'converted' : 'stated', quote: f?.quote?.slice(0, 80) || undefined, issues: [] };
  }

  // Motors: a listing rarely prints Rm and I₀; HoverLab's size/Kv model fills them, marked as estimates.
  if (kind === 'motor') {
    const kv = Number(values.kv);
    const w = Number(values.weight);
    if (kv > 0 && w > 0) {
      const est = estimateMotor(kv, w);
      const fill = (key: 'rm' | 'i0' | 'maxCurrent', v: number) => {
        if (marks[key]?.basis === 'stated' || marks[key]?.basis === 'converted') return;
        values[key] = round(v);
        marks[key] = { basis: 'estimated', issues: [] };
      };
      fill('rm', est.rm);
      fill('i0', est.i0);
      fill('maxCurrent', est.maxCurrent);
      if (marks.i0?.basis === 'estimated') values.v0 = '10';
    }
  }

  const issues = checkPart(kind, values);
  for (const [key, list] of Object.entries(issues)) (marks[key] ??= { basis: 'kept', issues: [] }).issues.push(...list);

  const pk = r.partKind;
  const otherKind = pk && pk !== kind && pk !== 'other' && pk in SPECS ? (pk as ComponentKind) : null;
  return { values, marks, missing, otherKind };
}

/**
 * Physics and plausibility checks for a part as typed in the form. Each problem is a message
 * naming what is off and the likely cause, attached to the field it belongs to.
 */
export function checkPart(kind: ComponentKind, values: Record<string, string>): Record<string, Msg[]> {
  const out: Record<string, Msg[]> = {};
  const add = (key: string, m: Msg) => (out[key] ??= []).push(m);
  const n = (key: string) => {
    const v = Number(values[key]);
    return values[key] !== undefined && values[key] !== '' && Number.isFinite(v) ? v : null;
  };
  const outside = (key: string, lo: number, hi: number, unit: string) => {
    const v = n(key);
    if (v !== null && (v < lo || v > hi)) add(key, { tpl: '{v} {unit} is outside the usual {lo}–{hi} {unit} for this part.', vars: { v: round(v), unit, lo: String(lo), hi: String(hi) } });
    return v;
  };
  const ratio = (a: number, b: number) => (a > b ? a / b : b / a);

  if (kind === 'motor') {
    const kv = outside('kv', 100, 30000, 'RPM/V');
    const w = outside('weight', 1, 3000, 'g');
    const rm = n('rm');
    const i0 = n('i0');
    const imax = n('maxCurrent');
    const pmax = n('maxPower');
    if (kv && w && kv >= 100 && w >= 1) {
      const est = estimateMotor(kv, w);
      // Micro motors (under ~10 g) run far above the size model's Rm, so they get a wider margin.
      if (rm && ratio(rm, est.rm) > (w < 10 ? 12 : 4))
        add('rm', { tpl: 'Rm {v} mΩ is {x}× off the usual value for a {w} g, {kv} KV motor (about {e} mΩ). Check the unit: ohms vs milliohms.', vars: { v: round(rm), x: round(ratio(rm, est.rm), 2), w: round(w), kv: round(kv), e: round(est.rm, 2) } });
      if (i0 && ratio(i0, est.i0) > 5) add('i0', { tpl: 'I₀ {v} A is {x}× off the usual value for this size and Kv (about {e} A).', vars: { v: round(i0), x: round(ratio(i0, est.i0), 2), e: round(est.i0, 2) } });
      if (imax && imax > est.maxCurrent * 3.5) add('maxCurrent', { tpl: 'Max current {v} A is very high for a {w} g motor (about {e} A is typical). It may be a burst rating.', vars: { v: round(imax), w: round(w), e: round(est.maxCurrent, 2) } });
    }
    if (imax && pmax) {
      const volts = pmax / imax;
      if (volts < 3 || volts > 60) add('maxPower', { tpl: 'Max power and max current imply {v} V, which no hobby pack gives. One of them is probably a peak or per-phase value.', vars: { v: round(volts, 2) } });
    }
    if (rm && imax && rm / 1000 * imax * imax > 3 * (pmax ?? Infinity)) add('rm', { tpl: 'With this Rm the copper loss at max current would exceed the max power. Rm is probably in ohms, not milliohms.' });
  }

  if (kind === 'prop') {
    const d = outside('diameter', 1, 40, 'in');
    const p = outside('pitch', 0.5, 30, 'in');
    const b = outside('blades', 2, 6, '');
    const w = n('weight');
    if (d && p && (p / d < 0.2 || p / d > 1.4)) add('pitch', { tpl: 'Pitch/diameter {r} is unusual (multirotor props are 0.3–1.1). Diameter and pitch may be swapped or in mm.', vars: { r: round(p / d, 2) } });
    if (d && b && w) {
      const e = estimatePropWeight(d, b);
      if (ratio(w, e) > 3.5) add('weight', { tpl: 'Weight {v} g is {x}× off the usual for this size (about {e} g). It may be for a set of props.', vars: { v: round(w), x: round(ratio(w, e), 2), e: round(e, 2) } });
    }
    const ct = n('ct');
    const cp = n('cp');
    if (ct !== null && (ct < 0.03 || ct > 0.35)) add('ct', { tpl: 'Ct {v} is outside 0.03–0.35, the range of real propellers. Check that it is the static thrust coefficient.', vars: { v: round(ct) } });
    if (cp !== null && (cp < 0.01 || cp > 0.25)) add('cp', { tpl: 'Cp {v} is outside 0.01–0.25, the range of real propellers. Check that it is the static power coefficient.', vars: { v: round(cp) } });
    if (ct && cp && ct ** 1.5 / (Math.SQRT2 * cp) > 0.85) add('ct', { tpl: 'These Ct and Cp give a figure of merit above 0.85, more efficient than any real propeller.' });
  }

  if (kind === 'battery') {
    const chem = (values.chemistry in CHEMISTRIES ? values.chemistry : 'lipo') as Chemistry;
    const cell = values.form === 'cell';
    const s = cell ? 1 : outside('s', 1, 14, 'S');
    const cap = outside('capacity', 50, 60000, 'mAh');
    const c = n('cRating');
    const cb = n('cBurst');
    const res = n('resistance');
    const w = n('weight');
    if (c !== null && (c < 0.5 || c > 200)) add('cRating', { tpl: '{v}C continuous is outside 0.5–200C. A cell rating in amps may have been taken as C.', vars: { v: round(c) } });
    if (c && cb && cb < c) add('cBurst', { tpl: 'Burst C ({b}) is below continuous C ({c}). They may be swapped.', vars: { b: round(cb), c: round(c) } });
    if (s && cap && w) {
      const e = estimateBatteryWeight(chem, s, 1, cap);
      if (ratio(w, e) > 1.8) add('weight', { tpl: 'Weight {v} g is {x}× off what {s}S {cap} mAh {chem} usually weighs (about {e} g). Check the S count, capacity and chemistry.', vars: { v: round(w), x: round(ratio(w, e), 2), s: String(s), cap: round(cap), chem: CHEMISTRIES[chem].label, e: round(e) } });
    }
    if (cap && res) {
      const e = defaultCellResistance(chem, cap);
      if (ratio(res, e) > 6) add('resistance', { tpl: 'Resistance {v} mΩ per cell is {x}× off the usual for this capacity (about {e} mΩ). It may be for the whole pack.', vars: { v: round(res), x: round(ratio(res, e), 2), e: round(e, 2) } });
    }
  }

  if (kind === 'esc') {
    const ic = outside('maxCurrent', 1, 400, 'A');
    const ib = n('burstCurrent');
    outside('resistance', 0.1, 50, 'mΩ');
    outside('weight', 0, 200, 'g');
    if (ic && ib && ib < ic) add('burstCurrent', { tpl: 'Burst current ({b} A) is below continuous ({c} A). They may be swapped.', vars: { b: round(ib), c: round(ic) } });
  }

  if (kind === 'frame') {
    outside('weight', 5, 20000, 'g');
    outside('maxPropIn', 1, 40, 'in');
    const da = n('dragArea');
    if (da !== null && (da < 0.0005 || da > 0.5)) add('dragArea', { tpl: 'Cd·A {v} m² is outside the usual 0.0005–0.5 m² for multirotors.', vars: { v: round(da) } });
  }
  return out;
}
