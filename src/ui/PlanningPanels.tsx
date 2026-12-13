import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { EXAMPLE_MISSION, billOfMaterials, fcParams, planMission, type SensitivityRow } from '../engine/planning';
import type { Config, MissionSegment, Results } from '../engine/types';
import { download, slug } from '../lib/exporters';
import { fmt, fmtNum, unit } from '../lib/units';
import { sensEngine } from '../worker/engineClient';
import { useAi, useUnits } from './context';
import { AiTextBox } from './AiTextBox';
import { applyMissionText, missionPrompt, missionSchema, type MissionTextResult } from '../ai/missionText';
import { requestJson } from '../ai/provider';
import { HelpTip } from './HelpTip';
import { tickText, type Snapshot } from './Charts';
import { LangContext, tName, tm, useT } from '../i18n';

const pct = (v: number) => `${fmtNum(v * 100, 0)} %`;
const signed = (v: number) => `${v > 0 ? '+' : ''}${fmtNum(v * 100, 0)} %`;

function NumCell({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const [text, setText] = useState<string | null>(null);
  const shown = String(+value.toFixed(2));
  return (
    <input
      className="cell-input"
      type="text"
      inputMode="decimal"
      aria-label={label}
      value={text ?? shown}
      onFocus={() => setText(shown)}
      onBlur={() => setText(null)}
      onChange={(e) => {
        setText(e.target.value);
        const v = Number(e.target.value.trim().replace(',', '.'));
        if (e.target.value.trim() !== '' && Number.isFinite(v)) onChange(v);
      }}
    />
  );
}

/** Mission planner: a list of legs with the energy each one uses and what is left at landing. */
export function MissionCard({ config: c, onChange }: { config: Config; onChange: (c: Config) => void }) {
  const t = useT();
  const system = useUnits();
  const su = unit(system, 'speed');
  const au = unit(system, 'altitude');
  const du = unit(system, 'distance');
  const segs = c.mission ?? [];
  const plan = useMemo(() => (segs.length ? planMission(c, segs) : null), [c, segs]);
  const set = (m: MissionSegment[]) => onChange({ ...c, mission: m });
  const ai = useAi();
  const lang = useContext(LangContext);
  const latest = useRef(c);
  latest.current = c;
  const fromText = async (text: string, signal: AbortSignal, onProgress: (p: number) => void) => {
    const raw = await requestJson(ai!.settings, { system: missionPrompt({ en: 'English', ru: 'Russian', he: 'Hebrew' }[lang]), text, schema: missionSchema(), signal }, onProgress);
    const res = applyMissionText(raw);
    const before = latest.current;
    if (res.segments.length) onChange({ ...before, mission: res.segments });
    return <MissionTextSummary res={res} onUndo={() => onChange({ ...latest.current, mission: before.mission ?? [] })} />;
  };
  const setSeg = (i: number, p: Partial<MissionSegment>) => set(segs.map((s, j) => (j === i ? { ...s, ...p } : s)));
  const kinds: { value: MissionSegment['kind']; label: string }[] = [
    { value: 'climb', label: 'Climb' },
    { value: 'cruise', label: 'Cruise' },
    { value: 'hover', label: 'Hover' },
    { value: 'descend', label: 'Descend' },
  ];
  const valueUnit = (k: MissionSegment['kind']) => (k === 'cruise' ? du.label : k === 'hover' ? t('min') : au.label);
  const toValue = (k: MissionSegment['kind'], v: number) => (k === 'cruise' ? du.toDisplay(v) : k === 'hover' ? v : au.toDisplay(v));
  const fromValue = (k: MissionSegment['kind'], v: number) => (k === 'cruise' ? du.fromDisplay(v) : k === 'hover' ? v : au.fromDisplay(v));
  const problem = (p: string | null) =>
    p === 'throttle' ? t('needs more than full throttle') : p === 'tilt' ? t('needs more tilt than the limit') : p === 'groundspeed' ? t('cannot make headway against this wind') : '';
  const profile = plan
    ? plan.segments.reduce<{ t: number; alt: number }[]>((acc, s) => [...acc, { t: +(acc[acc.length - 1].t + s.time).toFixed(2), alt: +au.toDisplay(s.altitude).toFixed(0) }], [{ t: 0, alt: 0 }])
    : [];

  return (
    <div className="card mission">
      <h3>
        {t('Mission planner')}
        <HelpTip topic="Mission planner" />
      </h3>
      {segs.length === 0 ? (
        <p className="muted small">{t('Plan a flight leg by leg: climb, cruise against the wind, hover, return and descend. HoverLab adds up the time and energy and shows the reserve at landing.')}</p>
      ) : (
        <div className="table-scroll">
          <table className="compact bench-table">
            <thead>
              <tr>
                <th>{t('Leg')}</th>
                <th>{t('Amount')}</th>
                <th>{t('Speed')} {su.label}</th>
                <th>{t('Headwind')} {su.label}</th>
                <th>{t('Time')}</th>
                <th>{t('Current')}</th>
                <th>{t('mAh')}</th>
                <th>{t('Left')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {segs.map((s, i) => {
                const r = plan?.segments[i];
                return (
                  <tr key={i} className={r?.problem ? 'problem' : ''}>
                    <td>
                      <select aria-label={t('Leg')} value={s.kind} onChange={(e) => setSeg(i, { kind: e.target.value as MissionSegment['kind'] })}>
                        {kinds.map((k) => (
                          <option key={k.value} value={k.value}>{t(k.label)}</option>
                        ))}
                      </select>
                    </td>
                    <td className="with-unit">
                      <NumCell label={t('Amount')} value={toValue(s.kind, s.value)} onChange={(v) => setSeg(i, { value: fromValue(s.kind, v) })} />
                      <span className="small muted">{valueUnit(s.kind)}</span>
                    </td>
                    <td>{s.kind === 'hover' ? '—' : <NumCell label={t('Speed')} value={su.toDisplay(s.speed)} onChange={(v) => setSeg(i, { speed: su.fromDisplay(v) })} />}</td>
                    <td>{s.kind === 'climb' || s.kind === 'descend' ? '—' : <NumCell label={t('Headwind')} value={su.toDisplay(s.wind)} onChange={(v) => setSeg(i, { wind: su.fromDisplay(v) })} />}</td>
                    <td>{r ? `${fmtNum(r.time, 1)} ${t('min')}` : ''}</td>
                    <td>{r ? `${fmtNum(r.current, 1)} ${t('A')}` : ''}</td>
                    <td>{r ? fmtNum(r.mah) : ''}</td>
                    <td className={r && r.remaining < 0 ? 'danger' : ''}>{r ? pct(r.remaining) : ''}</td>
                    <td>
                      <button className="btn small ghost" aria-label={t('Remove row {n}', { n: i + 1 })} onClick={() => set(segs.filter((_, j) => j !== i))}>×</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {plan?.segments.some((s) => s.problem) && (
        <ul className="warnings">
          {plan.segments.map((s, i) => (s.problem ? <li key={i} className="warn">{t('Leg {n}: {why}.', { n: i + 1, why: problem(s.problem) })}</li> : null))}
        </ul>
      )}
      {plan && (
        <p className={plan.remaining < 0 ? 'danger-text' : plan.remaining < 0.15 ? 'warn-text' : ''}>
          {t('{time} min and {dist} over the ground, {mah} mAh used: {left} of the usable capacity left at landing.', {
            time: fmtNum(plan.time, 1),
            dist: fmt(system, 'distance', plan.distance),
            mah: fmtNum(plan.mah),
            left: pct(plan.remaining),
          })}
        </p>
      )}
      {profile.length > 2 && (
        <div className="mission-chart" dir="ltr">
          <ResponsiveContainer width="100%" height={140}>
            <AreaChart data={profile} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
              <CartesianGrid stroke="var(--grid)" />
              <XAxis dataKey="t" type="number" domain={[0, 'dataMax']} stroke="var(--muted)" tick={{ fill: 'var(--muted)', fontSize: 12 }} tickFormatter={(v: number) => tickText(v, ` ${t('min')}`)} />
              <YAxis stroke="var(--muted)" tick={{ fill: 'var(--muted)', fontSize: 12 }} tickFormatter={(v: number) => tickText(v, ` ${au.label}`)} width={60} />
              <Tooltip contentStyle={{ background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)' }} formatter={(v: number) => `${v} ${au.label}`} labelFormatter={(l) => `${l} ${t('min')}`} />
              <Area type="linear" dataKey="alt" name={t('Altitude')} stroke="var(--series-1)" fill="color-mix(in srgb, var(--series-1) 20%, transparent)" isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
      <AiTextBox
        title={t('Describe the flight')}
        hint={t('Say where it flies; the assistant writes the legs and HoverLab works out the energy.')}
        placeholder={t('For example: “Climb to 80 m, fly 3 km out against a 4 m/s wind at 12 m/s, circle for 5 minutes, come back and land”')}
        sendLabel={t('Write the legs')}
        workingLabel={t('Reading your description…')}
        run={fromText}
      />
      <div className="row wrap">
        <button className="btn small" onClick={() => set([...segs, { kind: 'cruise', value: 1, speed: 10, wind: 0 }])}>{t('+ Add leg')}</button>
        <button className="btn small ghost" onClick={() => set(EXAMPLE_MISSION)}>{t('Load example mission')}</button>
        {segs.length > 0 && <button className="btn small ghost" onClick={() => set([])}>{t('Clear')}</button>}
      </div>
    </div>
  );
}

function MissionTextSummary({ res, onUndo }: { res: MissionTextResult; onUndo: () => void }) {
  const t = useT();
  return (
    <>
      <p className="ai-summary">
        {res.segments.length ? t('Legs written from your description: {n}. The table above replaced the earlier legs.', { n: res.segments.length }) : t('No flight legs were found in the description. The mission is unchanged.')}
      </p>
      {res.refused.length + res.notes.length > 0 && (
        <ul className="ai-list">
          {res.refused.map((m, i) => <li key={`r${i}`} className="ai-fail">{tm(m)}</li>)}
          {res.notes.map((m, i) => <li key={`n${i}`}>{tm(m)}</li>)}
        </ul>
      )}
      {res.notCovered.length > 0 && <p className="muted">{t('Not in the plan: {list}.', { list: res.notCovered.join('; ') })}</p>}
      <div className="row wrap">
        <span className="muted">{t('Time, energy and reserve come from the physics engine, not the assistant.')}</span>
        {res.segments.length > 0 && <button type="button" className="btn small ghost" onClick={onUndo}>{t('Undo')}</button>}
      </div>
    </>
  );
}

/** Starting parameters for ArduPilot, Betaflight and INAV. */
export function FcCard({ config: c, results: r }: { config: Config; results: Results }) {
  const t = useT();
  const ai = useAi();
  const [fw, setFw] = useState<'ardupilot' | 'betaflight' | 'inav'>('ardupilot');
  const [copied, setCopied] = useState(false);
  const params = useMemo(() => fcParams(c, r), [c, r]);
  const text = params[fw];
  const names = { ardupilot: 'ArduPilot', betaflight: 'Betaflight', inav: 'INAV' };
  return (
    <div className="card fc">
      <h3>
        {t('Flight controller setup')}
        <HelpTip topic="Flight controller setup" />
      </h3>
      <div className="tabs" role="tablist">
        {(Object.keys(names) as (keyof typeof names)[]).map((k) => (
          <button key={k} role="tab" aria-selected={fw === k} className={fw === k ? 'active' : ''} onClick={() => setFw(k)}>
            {names[k]}
          </button>
        ))}
      </div>
      <pre className="fc-params" dir="ltr">{text}</pre>
      <p className="muted small">{t('Starting values from this design: thrust expo and hover throttle, battery voltages and capacity, and for ArduPilot a throttle-based harmonic notch at the hover prop frequency. Check them before flight.')}</p>
      <div className="row wrap">
        <button
          className="btn small"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            } catch {
              /* clipboard unavailable: the text stays selectable */
            }
          }}
        >
          {copied ? t('Copied') : t('Copy')}
        </button>
        {ai && (
          <button className="btn small ai-btn" onClick={() => ai.ask(t('Explain the {fw} parameters HoverLab suggests for this build: what each one does, why it has this value, and what to check before the first flight.', { fw: names[fw] }))}>
            ✦ {t('Explain these parameters')}
          </button>
        )}
        <button className="btn small ghost" onClick={() => download(`${slug(c.name)}-${fw}.${fw === 'ardupilot' ? 'param' : 'txt'}`, text, 'text/plain')}>
          {t('Download')}
        </button>
      </div>
    </div>
  );
}

/** Which input moves hover time and thrust/weight the most (one at a time). */
export function SensitivityCard({ config: c }: { config: Config }) {
  const t = useT();
  const [rows, setRows] = useState<SensitivityRow[] | null>(null);
  useEffect(() => {
    let live = true;
    const id = window.setTimeout(() => {
      sensEngine.sensitivity(c).then((r) => live && setRows(r));
    }, 400);
    return () => {
      live = false;
      window.clearTimeout(id);
    };
  }, [c]);
  const scale = Math.max(0.05, ...(rows ?? []).flatMap((r) => r.time.map(Math.abs)));
  const bar = (v: number) => ({ width: `${(Math.min(Math.abs(v), scale) / scale) * 50}%` });
  return (
    <div className="card sensitivity">
      <h3>
        {t('What moves hover time')}
        <HelpTip topic="Sensitivity" />
      </h3>
      {!rows ? (
        <p className="muted small">{t('Calculating…')}</p>
      ) : (
        <table className="compact tornado">
          <thead>
            <tr>
              <th>{t('Input')}</th>
              <th>{t('Change')}</th>
              <th className="tornado-head">{t('Hover time: lower ← → higher input')}</th>
              <th>{t('Thrust / weight')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.input}>
                <th scope="row">{t(r.input)}</th>
                <td className="small muted">{r.step}</td>
                <td>
                  <div className="tornado-bar" dir="ltr">
                    <span className={`neg ${r.time[0] >= 0 ? 'up' : 'down'}`} style={bar(r.time[0])} title={signed(r.time[0])} />
                    <span className={`pos ${r.time[1] >= 0 ? 'up' : 'down'}`} style={bar(r.time[1])} title={signed(r.time[1])} />
                  </div>
                  <span className="small muted">{signed(r.time[0])} / {signed(r.time[1])}</span>
                </td>
                <td className="small">{signed(r.tw[0])} / {signed(r.tw[1])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** Side-by-side numbers for the current build and the pinned ones. */
export function CompareTable({ current, name, snapshots }: { current: Results; name: string; snapshots: Snapshot[] }) {
  const t = useT();
  const system = useUnits();
  if (!snapshots.length) return null;
  const rows: { label: string; get: (r: Results) => number | null; show: (v: number) => string; better: 1 | -1 }[] = [
    { label: 'Hover time', get: (r) => r.hoverTime, show: (v) => `${fmtNum(v, 1)} ${t('min')}`, better: 1 },
    { label: 'Thrust / weight', get: (r) => r.thrustToWeight, show: (v) => `${fmtNum(v, 2)} : 1`, better: 1 },
    { label: 'All-up weight', get: (r) => r.auw, show: (v) => fmt(system, 'mass', v), better: -1 },
    { label: 'Hover throttle', get: (r) => r.hover?.throttle ?? null, show: pct, better: -1 },
    { label: 'Specific thrust', get: (r) => r.hover?.specificThrust ?? null, show: (v) => `${fmtNum(v, 2)} ${t('g/W')}`, better: 1 },
    { label: 'Peak power', get: (r) => r.max.electricPower, show: (v) => `${fmtNum(v)} ${t('W')}`, better: -1 },
    { label: 'Max speed', get: (r) => r.maxSpeed, show: (v) => fmt(system, 'speed', v), better: 1 },
    { label: 'Best range', get: (r) => r.range?.distance ?? null, show: (v) => fmt(system, 'distance', v), better: 1 },
    { label: 'Practical extra payload', get: (r) => r.practicalPayload, show: (v) => fmt(system, 'mass', v), better: 1 },
  ];
  return (
    <div className="card compare">
      <h3>{t('Comparison')}</h3>
      <div className="table-scroll">
        <table className="compact">
          <thead>
            <tr>
              <th />
              <th>{name}</th>
              {snapshots.map((s) => (
                <th key={s.id}>
                  <span className="swatch" style={{ background: s.color }} /> {s.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const base = row.get(current);
              return (
                <tr key={row.label}>
                  <th scope="row">{t(row.label)}</th>
                  <td>{base == null ? '—' : row.show(base)}</td>
                  {snapshots.map((s) => {
                    const v = row.get(s.results);
                    const d = v != null && base != null && base !== 0 ? v / base - 1 : null;
                    const tone = d == null || Math.abs(d) < 0.02 ? '' : d * row.better > 0 ? 'good-text' : 'warn-text';
                    return (
                      <td key={s.id}>
                        {v == null ? '—' : row.show(v)} {d != null && Math.abs(d) >= 0.005 && <span className={`small ${tone}`}>({signed(d)})</span>}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">{t('Differences are relative to the current build; green is better.')}</p>
    </div>
  );
}

/** Parts list with weights and, when prices are entered, the cost. */
export function BomCard({ config: c, results: r }: { config: Config; results: Results }) {
  const t = useT();
  const system = useUnits();
  const bom = billOfMaterials(c);
  const cur = c.costs?.currency ?? '$';
  const money = (v: number) => `${cur}${fmtNum(v, v < 100 ? 2 : 0)}`;
  return (
    <div className="card bom">
      <h3>
        {t('Parts list')}
        <HelpTip topic="Parts list" />
      </h3>
      <div className="table-scroll">
        <table className="compact">
          <thead>
            <tr>
              <th>{t('Part')}</th>
              <th />
              <th>{t('Qty')}</th>
              <th>{t('Weight')}</th>
              <th>{t('Price')}</th>
            </tr>
          </thead>
          <tbody>
            {bom.lines.filter((l) => l.weight > 0 || l.price != null).map((l) => (
              <tr key={l.part}>
                <th scope="row">{t(l.part)}</th>
                <td className="small muted">{tName(l.name)}</td>
                <td>{l.qty}</td>
                <td>{fmt(system, 'mass', l.qty * l.weight)}</td>
                <td>{l.price == null ? '—' : money(l.qty * l.price)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{t('Total')}</th>
              <td />
              <td />
              <td>{fmt(system, 'mass', bom.weight)}</td>
              <td>{bom.cost == null ? '—' : money(bom.cost)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      {bom.cost != null && r.hoverTime > 0 && <p className="small">{t('{cost} per minute of hover.', { cost: money(bom.cost / r.hoverTime) })}</p>}
      {bom.cost == null && <p className="muted small">{t('Enter prices under “Parts and cost” to see the total.')}</p>}
    </div>
  );
}
