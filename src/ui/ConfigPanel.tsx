import type { BatteryItem, ComponentKind, EscItem, FrameItem, Library, MotorItem, PropItem } from '../data/components';
import {
  CHEMISTRIES,
  LAYOUTS,
  STANDARD_QNH,
  airDensity,
  defaultCellResistance,
  estimateBatteryWeight,
  estimateDragArea,
  estimatePropCp,
  estimatePropCt,
  estimatePropWeight,
} from '../engine/physics';
import { useEffect, useMemo, useState } from 'react';
import { fromS, kvRange, rewoundMotor } from '../engine/optimizer';
import type { Chemistry, Config, Costs, Layout } from '../engine/types';
import { billOfMaterials } from '../engine/planning';
import { frameClass, maxPropForWheelbase, wheelbaseMm } from '../lib/frame';
import { fmt } from '../lib/units';
import { applyPart, type AnyPart } from './applyPart';
import { BenchPanel } from './BenchPanel';
import { PropTableField } from './PropTableField';
import { ComponentPicker } from './ComponentPicker';
import { useUnits } from './context';
import { NumberField, Section, SelectField } from './fields';
import { t as tr, tName, useT } from '../i18n';

interface Props {
  config: Config;
  library: Library;
  auw: number | null;
  onChange: (c: Config) => void;
  onDefine: (kind: ComponentKind, query: string) => void;
}

const edited = (name?: string) => (name && !name.endsWith(' (edited)') ? `${name} (edited)` : name);

const motorDetail = (m: MotorItem) => `${m.kv}KV · ${m.weight} ${tr('g')} · ${m.maxCurrent} ${tr('A')}`;
const propDetail = (p: PropItem) => `${p.diameter}x${p.pitch}x${p.blades}`;
const batteryDetail = (b: BatteryItem) =>
  b.form === 'cell' ? `${tr('cell')} · ${b.capacity} ${tr('mAh')} · ${b.cRating}C` : `${b.s}S · ${b.capacity} ${tr('mAh')} · ${b.cRating}C · ${b.weight} ${tr('g')}`;
const escDetail = (e: EscItem) => `${e.maxCurrent} ${tr('A')} · ${e.format === '4in1' ? '4-in-1' : tr('single')}`;
const frameDetail = (f: FrameItem) => `${tr(LAYOUTS[f.layout].label)} · ${f.weight} ${tr('g')} · ≤${f.maxPropIn}"`;

export function ConfigPanel({ config: c, library, auw, onChange, onDefine }: Props) {
  const system = useUnits();
  const t = useT();
  // When the cell count changes, suggest the Kv that keeps the same prop speed (FRS 3.3 mode 3).
  const [kvHint, setKvHint] = useState<{ fromS: number; motorKv: number } | null>(null);
  useEffect(() => setKvHint(null), [c.motor.kv, c.motor.name]);
  const changeS = (s: number) => {
    const origin = kvHint ?? { fromS: c.battery.s, motorKv: c.motor.kv };
    setKvHint(s === origin.fromS ? null : origin);
    onChange({ ...c, battery: { ...c.battery, s } });
  };
  const suggestedKv = kvHint ? fromS(kvHint.fromS, c.battery.s, kvHint.motorKv) : null;

  const up = <K extends 'env' | 'frame' | 'battery' | 'esc' | 'motor' | 'prop'>(k: K, patch: Partial<Config[K]>, markEdited = true) => {
    const next = { ...c[k], ...patch } as Config[K];
    if (markEdited && 'name' in next && !('name' in patch)) (next as { name?: string }).name = edited((next as { name?: string }).name);
    onChange({ ...c, [k]: next });
  };

  const pick = (kind: ComponentKind) => (part: AnyPart) => onChange(applyPart(c, kind, part));
  const define = (kind: ComponentKind) => (query: string) => onDefine(kind, query);

  const costs: Costs = c.costs ?? { currency: '$', frame: null, motor: null, prop: null, esc: null, battery: null, other: null };
  const setCost = (p: Partial<Costs>) => onChange({ ...c, costs: { ...costs, ...p } });
  const bomCost = billOfMaterials(c).cost;
  const costSummary = bomCost == null ? t('no prices') : `${costs.currency}${Math.round(bomCost)}`;
  const kvFit = useMemo(() => (auw ? kvRange(c, auw) : null), [c, auw]);
  const rho = airDensity(c.env.elevation, c.env.temperature, c.env.qnh);
  const b = c.battery;
  const chem = CHEMISTRIES[b.chemistry];
  const batAuto = b.cellWeight ? b.cellWeight * b.s * b.p * 1.08 : estimateBatteryWeight(b.chemistry, b.s, b.p, b.capacity);

  return (
    <div className="config">
      <Section icon="env" title="Atmosphere & environment" summary={`ρ = ${rho.toFixed(3)} kg/m³`}>
        <div className="grid2">
          <NumberField label="Field elevation" quantity="altitude" value={c.env.elevation} onChange={(v) => up('env', { elevation: v ?? 0 })} step={50} min={-500} max={8000} />
          <NumberField label="Air temperature" quantity="temp" value={c.env.temperature} onChange={(v) => up('env', { temperature: v ?? 15 })} step={1} />
          <NumberField label="Wind to hold against" quantity="speed" value={c.env.wind ?? 0} onChange={(v) => up('env', { wind: Math.max(0, v ?? 0) })} step={1} />
          <NumberField label="Air pressure QNH" unitLabel="hPa" value={c.env.qnh ?? null} auto={STANDARD_QNH} onChange={(v) => up('env', { qnh: v })} step={1} />
        </div>
      </Section>

      <Section
        icon="frame"
        title="Frame & payload"
        summary={`${frameClass(c.frame.maxPropIn, c.frame.layout)} · ${Math.round(wheelbaseMm(c.frame.maxPropIn, c.frame.layout))} mm · ${fmt(system, 'mass', c.frame.weight + c.frame.payload)}`}
      >
        <ComponentPicker
          items={library.frame}
          current={c.frame.name}
          detail={frameDetail}
          placeholder={t('Search frames…')}
          onPick={pick('frame')}
          onDefine={define('frame')}
          icon="frame"
          kindLabel={t('frames')}
        />
        <div className="grid2">
          <SelectField<Layout>
            label="Rotor configuration"
            value={c.frame.layout}
            options={(Object.keys(LAYOUTS) as Layout[]).map((k) => ({ value: k, label: LAYOUTS[k].label }))}
            onChange={(v) => up('frame', { layout: v })}
          />
          <NumberField label="Max prop size" unitLabel="in" value={c.frame.maxPropIn} onChange={(v) => up('frame', { maxPropIn: v ?? 5 })} step={0.5} />
          <NumberField
            label="Wheelbase"
            unitLabel="mm"
            value={Math.round(wheelbaseMm(c.frame.maxPropIn, c.frame.layout))}
            onChange={(v) => v && up('frame', { maxPropIn: +maxPropForWheelbase(v, c.frame.layout).toFixed(1) })}
            step={10}
          />
          <NumberField label="Frame + electronics" quantity="mass" value={c.frame.weight} onChange={(v) => up('frame', { weight: v ?? 0 })} step={10} />
          <NumberField label="Payload" quantity="mass" value={c.frame.payload} onChange={(v) => up('frame', { payload: v ?? 0 }, false)} step={10} slider min={0} max={Math.max(2000, Math.ceil(c.frame.payload / 500) * 500)} />
          <NumberField label="Max tilt angle" unitLabel="°" value={c.frame.maxTilt ?? null} auto={90} onChange={(v) => up('frame', { maxTilt: v }, false)} step={5} />
          <NumberField label="Accessory current" unitLabel="A" value={c.frame.accessoryCurrent} onChange={(v) => up('frame', { accessoryCurrent: v ?? 0 }, false)} step={0.1} />
          <NumberField
            label="Frontal drag area Cd·A"
            unitLabel="m²"
            value={c.frame.dragArea}
            auto={estimateDragArea(auw ?? c.frame.weight * 2)}
            onChange={(v) => up('frame', { dragArea: v })}
            step={0.001}
          />
        </div>
      </Section>

      <Section icon="battery" title="Battery" summary={`${chem.label} ${b.s}S${b.p}P ${b.capacity * b.p} ${t('mAh')} · ${((b.s * chem.nominal * b.capacity * b.p) / 1000).toFixed(0)} ${t('Wh')}`}>
        <ComponentPicker
          items={library.battery}
          current={b.name}
          detail={batteryDetail}
          placeholder={t('Search batteries or cells…')}
          onPick={pick('battery')}
          onDefine={define('battery')}
          icon="battery"
          kindLabel={t('batteries')}
        />
        <div className="grid2">
          <SelectField<Chemistry>
            label="Cell chemistry"
            value={b.chemistry}
            options={(Object.keys(CHEMISTRIES) as Chemistry[]).map((k) => ({ value: k, label: `${CHEMISTRIES[k].label} (${CHEMISTRIES[k].nominal} V)` }))}
            onChange={(v) => up('battery', { chemistry: v })}
          />
          <div className="grid2 tight">
            <NumberField label="Series S" value={b.s} integer onChange={(v) => changeS(Math.max(1, Math.round(v ?? 1)))} step={1} min={1} max={24} />
            <NumberField label="Parallel P" value={b.p} integer onChange={(v) => up('battery', { p: v ?? 1 })} step={1} min={1} max={20} />
          </div>
          <NumberField label="Capacity per cell" unitLabel="mAh" value={b.capacity} onChange={(v) => up('battery', { capacity: v ?? 100 })} step={100} />
          <NumberField label="Cell resistance" unitLabel="mΩ" value={b.resistance} onChange={(v) => up('battery', { resistance: v ?? 0 })} step={0.5} hint={t('For this capacity a typical value is {v} mΩ', { v: defaultCellResistance(b.chemistry, b.capacity).toFixed(1) })} />
          <NumberField label="Continuous C" unitLabel="C" value={b.cRating} onChange={(v) => up('battery', { cRating: v ?? 1 })} step={5} />
          <NumberField label="Burst C" unitLabel="C" value={b.cBurst} onChange={(v) => up('battery', { cBurst: v ?? 1 })} step={5} />
          <NumberField label="Pack weight" quantity="mass" value={b.weight} auto={batAuto} onChange={(v) => up('battery', { weight: v })} step={10} />
          <NumberField label="Usable capacity" unitLabel="%" value={b.maxDischarge * 100} onChange={(v) => up('battery', { maxDischarge: (v ?? 80) / 100 })} step={5} min={10} max={100} />
          <SelectField<'normal' | 'full' | 'low'>
            label="Charge state"
            value={b.chargeState ?? 'normal'}
            options={[
              { value: 'normal', label: 'Normal (average over the flight)' },
              { value: 'full', label: 'Full (just charged)' },
              { value: 'low', label: 'Low (end of flight)' },
            ]}
            onChange={(v) => up('battery', { chargeState: v }, false)}
          />
          <NumberField label="Lead resistance" unitLabel="mΩ" value={b.leadResistance ?? null} auto={0} onChange={(v) => up('battery', { leadResistance: v ?? 0 }, false)} step={0.5} />
          <NumberField label="Bench supply voltage" unitLabel="V" value={b.supplyVoltage ?? null} auto={b.s * chem.nominal} onChange={(v) => up('battery', { supplyVoltage: v }, false)} step={0.1} />
        </div>
        {kvHint && suggestedKv !== null && suggestedKv !== c.motor.kv && (
          <div className="kv-hint" role="status">
            <span>
              {t('Changed from {a}S to {b}S. To keep the same prop speed and thrust, use a {kv} KV motor (now {now} KV).', { a: kvHint.fromS, b: b.s, kv: suggestedKv, now: c.motor.kv })}
            </span>
            <span className="row">
              <button className="btn small primary" onClick={() => onChange({ ...c, motor: rewoundMotor(c.motor, suggestedKv) })}>
                {t('Use {kv} KV', { kv: suggestedKv })}
              </button>
              <button className="btn small ghost" onClick={() => setKvHint(null)}>
                {t('Keep motor')}
              </button>
            </span>
          </div>
        )}
      </Section>

      <Section icon="esc" title="ESC" summary={t('{a} A cont. / {b} A burst', { a: c.esc.maxCurrent, b: c.esc.burstCurrent })}>
        <ComponentPicker
          items={library.esc}
          current={c.esc.name}
          detail={escDetail}
          placeholder={t('Search ESCs…')}
          onPick={pick('esc')}
          onDefine={define('esc')}
          icon="esc"
          kindLabel={t('ESCs')}
        />
        <div className="grid2">
          <NumberField label="Continuous current" unitLabel="A" value={c.esc.maxCurrent} onChange={(v) => up('esc', { maxCurrent: v ?? 1 })} step={5} />
          <NumberField label="Burst current" unitLabel="A" value={c.esc.burstCurrent} onChange={(v) => up('esc', { burstCurrent: v ?? 1 })} step={5} />
          <NumberField label="Rds(on) resistance" unitLabel="mΩ" value={c.esc.resistance} onChange={(v) => up('esc', { resistance: v ?? 0 })} step={0.5} />
          <NumberField label="Weight per motor" quantity="mass" value={c.esc.weight} onChange={(v) => up('esc', { weight: v ?? 0 })} step={1} />
        </div>
      </Section>

      <Section icon="motor" title="Motor" summary={`${tName(c.motor.name)} ${c.motor.kv}KV`}>
        <ComponentPicker
          items={library.motor}
          current={c.motor.name}
          detail={motorDetail}
          placeholder={t('Search motors, e.g. T-Motor 2207…')}
          onPick={pick('motor')}
          onDefine={define('motor')}
          icon="motor"
          kindLabel={t('motors')}
        />
        <div className="grid2">
          <NumberField label="Motor Kv" unitLabel="RPM/V" value={c.motor.kv} onChange={(v) => up('motor', { kv: v ?? 1 })} step={50} slider min={50} max={5000} />
          <NumberField label="Phase resistance Rm" unitLabel="mΩ" value={c.motor.rm} onChange={(v) => up('motor', { rm: v ?? 1 })} step={5} />
          <NumberField label="No-load current I₀" unitLabel="A" value={c.motor.i0} onChange={(v) => up('motor', { i0: v ?? 0 })} step={0.1} />
          <NumberField label="I₀ test voltage" unitLabel="V" value={c.motor.v0} onChange={(v) => up('motor', { v0: v ?? 10 })} step={1} />
          <NumberField label="Max current (15 s)" unitLabel="A" value={c.motor.maxCurrent} onChange={(v) => up('motor', { maxCurrent: v ?? 1 })} step={1} />
          <NumberField label="Max power (15 s)" unitLabel="W" value={c.motor.maxPower} onChange={(v) => up('motor', { maxPower: v ?? 1 })} step={10} />
          <NumberField label="Motor weight" quantity="mass" value={c.motor.weight} onChange={(v) => up('motor', { weight: v ?? 1 })} step={1} />
          <SelectField<NonNullable<Config['motor']['cooling']>>
            label="Motor cooling"
            value={c.motor.cooling ?? 'medium'}
            options={[
              { value: 'excellent', label: 'Excellent (open, in prop wash)' },
              { value: 'good', label: 'Good' },
              { value: 'medium', label: 'Medium (typical quad arm)' },
              { value: 'poor', label: 'Poor (enclosed or ducted)' },
              { value: 'very poor', label: 'Very poor (no airflow)' },
            ]}
            onChange={(v) => up('motor', { cooling: v }, false)}
          />
          <NumberField label="Magnet poles" value={c.motor.poles ?? null} auto={14} integer onChange={(v) => up('motor', { poles: v }, false)} step={2} min={2} max={60} />
        </div>
        {kvFit && (
          <p className={`small kv-range ${c.motor.kv < kvFit.low ? 'warn' : ''}`} role="status">
            {t('For an efficient hover at 40–55 % throttle with this prop, pack and weight, use {a}–{b} KV.', { a: kvFit.low, b: kvFit.high })}
            {kvFit.powerLimited ? ` ${t('Above that the motor exceeds its power rating at full throttle.')}` : ''}
            {' '}
            {c.motor.kv > kvFit.high
              ? t('Now {kv} KV: hover sits lower, which gives more punch but shorter flights.', { kv: c.motor.kv })
              : c.motor.kv < kvFit.low
                ? t('Now {kv} KV: hover sits higher, leaving less margin for control.', { kv: c.motor.kv })
                : t('Now {kv} KV: in range.', { kv: c.motor.kv })}
          </p>
        )}
      </Section>

      <Section icon="prop" title="Propeller" summary={`${c.prop.diameter}x${c.prop.pitch}x${c.prop.blades}`}>
        <ComponentPicker
          items={library.prop}
          current={c.prop.name}
          detail={propDetail}
          placeholder={t('Search props, e.g. gemfan 5…')}
          onPick={pick('prop')}
          onDefine={define('prop')}
          icon="prop"
          kindLabel={t('propellers')}
        />
        <div className="grid2">
          <NumberField label="Diameter" unitLabel="in" value={c.prop.diameter} onChange={(v) => up('prop', { diameter: v ?? 1 })} step={0.5} slider min={2} max={32} />
          <NumberField label="Pitch" unitLabel="in" value={c.prop.pitch} onChange={(v) => up('prop', { pitch: v ?? 1 })} step={0.1} />
          <NumberField label="Blades" value={c.prop.blades} integer onChange={(v) => up('prop', { blades: v ?? 2 })} step={1} min={2} max={8} />
          <NumberField label="Weight" quantity="mass" value={c.prop.weight} auto={estimatePropWeight(c.prop.diameter, c.prop.blades)} onChange={(v) => up('prop', { weight: v })} step={1} />
          <NumberField label="Thrust const. Ct" value={c.prop.ct} auto={estimatePropCt(c.prop.diameter, c.prop.pitch, c.prop.blades)} onChange={(v) => up('prop', { ct: v })} step={0.005} />
          <NumberField label="Power const. Cp" value={c.prop.cp} auto={estimatePropCp(c.prop.diameter, c.prop.pitch, c.prop.blades)} onChange={(v) => up('prop', { cp: v })} step={0.005} />
        </div>
        <PropTableField table={c.prop.table ?? null} onChange={(table) => up('prop', { table })} />
      </Section>

      <Section icon="frame" title="Parts and cost" summary={costSummary} defaultOpen={false}>
        <div className="grid2">
          <SelectField<string>
            label="Currency"
            value={costs.currency}
            options={['$', '€', '£', '₪', '₽', '¥'].map((x) => ({ value: x, label: x }))}
            onChange={(v) => setCost({ currency: v })}
          />
          <NumberField label="Frame price" unitLabel={costs.currency} value={costs.frame} auto={0} onChange={(v) => setCost({ frame: v })} step={5} />
          <NumberField label="Motor price (each)" unitLabel={costs.currency} value={costs.motor} auto={0} onChange={(v) => setCost({ motor: v })} step={1} />
          <NumberField label="Prop price (each)" unitLabel={costs.currency} value={costs.prop} auto={0} onChange={(v) => setCost({ prop: v })} step={0.5} />
          <NumberField label="ESC price (per motor)" unitLabel={costs.currency} value={costs.esc} auto={0} onChange={(v) => setCost({ esc: v })} step={1} />
          <NumberField label="Battery price" unitLabel={costs.currency} value={costs.battery} auto={0} onChange={(v) => setCost({ battery: v })} step={5} />
          <NumberField label="Other electronics price" unitLabel={costs.currency} value={costs.other} auto={0} onChange={(v) => setCost({ other: v })} step={5} />
        </div>
      </Section>

      <BenchPanel config={c} onChange={onChange} />
    </div>
  );
}
