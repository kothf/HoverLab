import { useState } from 'react';
import { CartesianGrid, ComposedChart, Legend, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from 'recharts';
import { MOTOR_TEMP_LIMIT } from '../engine/simulate';
import type { BenchRow, Results } from '../engine/types';
import { unit } from '../lib/units';
import { useUnits } from './context';
import { useT } from '../i18n';

export interface Snapshot {
  id: string;
  name: string;
  color: string;
  results: Results;
}

type Tab = 'thrust' | 'power' | 'tvc' | 'motor' | 'eff' | 'battery' | 'speed' | 'thermal' | 'payload';
const TABS: { key: Tab; label: string }[] = [
  { key: 'thrust', label: 'Thrust' },
  { key: 'power', label: 'Current & power' },
  { key: 'tvc', label: 'Thrust vs current' },
  { key: 'motor', label: 'Motor characteristics' },
  { key: 'eff', label: 'Efficiency' },
  { key: 'battery', label: 'Battery discharge' },
  { key: 'speed', label: 'Range vs speed' },
  { key: 'thermal', label: 'Motor thermal' },
  { key: 'payload', label: 'Payload envelope' },
];

const C = {
  a: 'var(--series-1)',
  b: 'var(--series-2)',
  c: 'var(--series-3)',
  d: 'var(--series-4)',
};

/** Short, readable tick text: whole numbers stay whole, fractions keep at most 3 significant digits. */
export function tickText(v: number, suffix = ''): string {
  if (!Number.isFinite(v)) return '';
  const n = Math.abs(v) >= 100 || Number.isInteger(v) ? Math.round(v) : +v.toPrecision(Math.abs(v) >= 10 ? 3 : 2);
  return `${n.toLocaleString('en-US')}${suffix}`;
}

const axisProps = { stroke: 'var(--muted)', tick: { fill: 'var(--muted)', fontSize: 12 }, tickLine: false };
const legendProps = { verticalAlign: 'top' as const, wrapperStyle: { paddingBottom: 8, lineHeight: '20px' } };
const PCT_TICKS = [0, 20, 40, 60, 80, 100];
const tooltipStyle = { background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)' };

export function Charts({ results: r, snapshots, bench = [] }: { results: Results; snapshots: Snapshot[]; bench?: BenchRow[] }) {
  const [tab, setTab] = useState<Tab>('thrust');
  const system = useUnits();
  const t = useT();
  const th = unit(system, 'thrust');
  const thrustDisp = (g: number) => (system === 'metric' ? g / 1000 : th.toDisplay(g));
  const thrustLabel = system === 'metric' ? t('kg') : th.label;
  const tu = unit(system, 'temp');
  const mu = unit(system, 'mass');
  const su = unit(system, 'speed');
  const du = unit(system, 'distance');

  const thrustData = r.curves.map((p, i) => {
    const row: Record<string, number> = { throttle: p.throttlePct, current: +thrustDisp(p.totalThrust).toFixed(3) };
    snapshots.forEach((s) => {
      const q = s.results.curves[i];
      if (q) row[s.id] = +thrustDisp(q.totalThrust).toFixed(3);
    });
    return row;
  });
  const hoverLine = thrustDisp(r.auw);
  const tvcData = r.curves.map((p) => ({ a: +p.supplyPerMotor.toFixed(2), y: +mu.toDisplay(p.thrustPerMotor).toFixed(mu.digits) }));
  const measured = bench.filter((b) => b.current != null && b.thrust != null).map((b) => ({ a: b.current!, y: +mu.toDisplay(b.thrust!).toFixed(mu.digits) }));
  const motorData = r.curves.map((p) => ({
    a: +p.motorCurrent.toFixed(2),
    eff: +(p.motorEfficiency * 100).toFixed(1),
    shaft: +p.mechPowerPerMotor.toFixed(1),
    rpm: Math.round(p.rpm),
    temp: +tu.toDisplay(p.steadyTemp).toFixed(0),
  }));

  return (
    <div className="card charts">
      <div className="tabs" role="tablist">
        {TABS.map((x) => (
          <button key={x.key} role="tab" aria-selected={tab === x.key} className={tab === x.key ? 'active' : ''} onClick={() => setTab(x.key)}>
            {t(x.label)}
          </button>
        ))}
      </div>
      <div className="chart-area" dir="ltr">
        <ResponsiveContainer width="100%" height={300}>
          {tab === 'thrust' ? (
            <LineChart data={thrustData} margin={{ top: 10, right: 16, bottom: 18, left: 0 }}>
              <CartesianGrid stroke="var(--grid)" />
              <XAxis dataKey="throttle" {...axisProps} unit="%" label={{ value: t('Throttle'), position: 'insideBottom', offset: -10, fill: 'var(--muted)' }} />
              <YAxis {...axisProps} tickFormatter={(v: number) => tickText(v, ` ${thrustLabel}`)} width={70} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => `${v.toFixed(2)} ${thrustLabel}`} labelFormatter={(l) => t('Throttle {v}%', { v: l })} />
              <Legend {...legendProps} />
              <ReferenceLine y={hoverLine} stroke="var(--warn)" strokeDasharray="4 4" label={{ value: t('AUW'), fill: 'var(--warn)', fontSize: 12, position: 'insideTopLeft' }} />
              <Line type="monotone" dataKey="current" name={t('Current config')} stroke={C.a} strokeWidth={2.5} dot={false} />
              {snapshots.map((s) => (
                <Line key={s.id} type="monotone" dataKey={s.id} name={s.name} stroke={s.color} strokeWidth={2} strokeDasharray="6 3" dot={false} />
              ))}
            </LineChart>
          ) : tab === 'power' ? (
            <LineChart data={r.curves} margin={{ top: 10, right: 0, bottom: 18, left: 0 }}>
              <CartesianGrid stroke="var(--grid)" />
              <XAxis dataKey="throttlePct" {...axisProps} unit="%" label={{ value: t('Throttle'), position: 'insideBottom', offset: -10, fill: 'var(--muted)' }} />
              <YAxis yAxisId="a" {...axisProps} tickFormatter={(v: number) => tickText(v, ` ${t('A')}`)} width={60} />
              <YAxis yAxisId="w" orientation="right" {...axisProps} tickFormatter={(v: number) => tickText(v, ` ${t('W')}`)} width={70} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v: number, n) => (n === t('Power') ? `${v.toFixed(0)} ${t('W')}` : `${v.toFixed(1)} ${t('A')}`)} labelFormatter={(l) => t('Throttle {v}%', { v: l })} />
              <Legend {...legendProps} />
              <Line yAxisId="a" type="monotone" dataKey="batteryCurrent" name={t('Battery current')} stroke={C.a} strokeWidth={2.5} dot={false} />
              <Line yAxisId="a" type="monotone" dataKey="motorCurrent" name={t('Current per motor')} stroke={C.c} strokeWidth={2} dot={false} />
              <Line yAxisId="w" type="monotone" dataKey="electricPower" name={t('Power')} stroke={C.b} strokeWidth={2} dot={false} />
            </LineChart>
          ) : tab === 'tvc' ? (
            <ComposedChart margin={{ top: 10, right: 16, bottom: 18, left: 0 }}>
              <CartesianGrid stroke="var(--grid)" />
              <XAxis dataKey="a" type="number" domain={[0, 'dataMax']} {...axisProps} tickFormatter={(v: number) => tickText(v, ` ${t('A')}`)} label={{ value: t('Supply current per motor'), position: 'insideBottom', offset: -10, fill: 'var(--muted)' }} />
              <YAxis dataKey="y" type="number" {...axisProps} tickFormatter={(v: number) => tickText(v, ` ${mu.label}`)} width={70} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => `${v} ${mu.label}`} labelFormatter={(l) => `${l} ${t('A')}`} />
              <Legend {...legendProps} />
              <Line data={tvcData} type="monotone" dataKey="y" name={t('Model, per motor')} stroke={C.a} strokeWidth={2.5} dot={false} />
              {measured.length > 0 && <Scatter data={measured} dataKey="y" name={t('Bench measurements')} fill={C.b} />}
              {r.hover && <ReferenceDot x={+r.hover.supplyPerMotor.toFixed(2)} y={+mu.toDisplay(r.hover.thrustPerMotor).toFixed(mu.digits)} r={5} fill="var(--warn)" stroke="none" label={{ value: t('Hover'), position: 'top', fill: 'var(--warn)', fontSize: 12 }} />}
            </ComposedChart>
          ) : tab === 'motor' ? (
            <LineChart data={motorData} margin={{ top: 10, right: 0, bottom: 18, left: 0 }}>
              <CartesianGrid stroke="var(--grid)" />
              <XAxis dataKey="a" type="number" domain={[0, 'dataMax']} {...axisProps} tickFormatter={(v: number) => tickText(v, ` ${t('A')}`)} label={{ value: t('Motor current'), position: 'insideBottom', offset: -10, fill: 'var(--muted)' }} />
              <YAxis yAxisId="e" {...axisProps} domain={[0, 100]} ticks={PCT_TICKS} tickFormatter={(v: number) => tickText(v, '%')} width={55} />
              <YAxis yAxisId="w" orientation="right" {...axisProps} domain={[0, 'auto']} tickFormatter={(v: number) => tickText(v, ` ${t('W')}`)} width={70} />
              <YAxis yAxisId="r" hide domain={[0, 'auto']} />
              <YAxis yAxisId="t" hide domain={['auto', 'auto']} />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(v: number, n) => (n === t('Efficiency') ? `${v} %` : n === t('Shaft power') ? `${v} ${t('W')}` : n === t('RPM') ? `${v}` : `${v} ${tu.label}`)}
                labelFormatter={(l) => `${l} ${t('A')}`}
              />
              <Legend {...legendProps} />
              <Line yAxisId="e" type="monotone" dataKey="eff" name={t('Efficiency')} stroke={C.a} strokeWidth={2.5} dot={false} />
              <Line yAxisId="w" type="monotone" dataKey="shaft" name={t('Shaft power')} stroke={C.b} strokeWidth={2} dot={false} />
              <Line yAxisId="r" type="monotone" dataKey="rpm" name={t('RPM')} stroke={C.c} strokeWidth={1.5} strokeDasharray="5 3" dot={false} />
              <Line yAxisId="t" type="monotone" dataKey="temp" name={t('Steady temperature')} stroke={C.d} strokeWidth={1.5} strokeDasharray="2 3" dot={false} />
            </LineChart>
          ) : tab === 'eff' ? (
            <LineChart
              data={r.curves.map((p) => ({ t: p.throttlePct, motor: p.motorEfficiency * 100, esc: p.escEfficiency * 100, total: p.motorEfficiency * p.escEfficiency * 100, gw: p.specificThrust }))}
              margin={{ top: 10, right: 0, bottom: 18, left: 0 }}
            >
              <CartesianGrid stroke="var(--grid)" />
              <XAxis dataKey="t" {...axisProps} unit="%" label={{ value: t('Throttle'), position: 'insideBottom', offset: -10, fill: 'var(--muted)' }} />
              <YAxis yAxisId="e" {...axisProps} domain={[0, 100]} ticks={PCT_TICKS} allowDataOverflow tickFormatter={(v: number) => tickText(v, '%')} width={55} />
              <YAxis yAxisId="g" orientation="right" {...axisProps} domain={[0, 'auto']} tickFormatter={(v: number) => tickText(v, ` ${t('g/W')}`)} width={70} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v: number, n) => (n === t('Specific thrust') ? `${v.toFixed(2)} ${t('g/W')}` : `${v.toFixed(1)} %`)} labelFormatter={(l) => t('Throttle {v}%', { v: l })} />
              <Legend {...legendProps} />
              <Line yAxisId="e" type="monotone" dataKey="motor" name={t('Motor')} stroke={C.a} strokeWidth={2.5} dot={false} />
              <Line yAxisId="e" type="monotone" dataKey="esc" name={t('ESC')} stroke={C.c} strokeWidth={2} dot={false} />
              <Line yAxisId="e" type="monotone" dataKey="total" name={t('Drive')} stroke={C.d} strokeWidth={2} dot={false} />
              <Line yAxisId="g" type="monotone" dataKey="gw" name={t('Specific thrust')} stroke={C.b} strokeWidth={2} strokeDasharray="5 3" dot={false} />
            </LineChart>
          ) : tab === 'battery' ? (
            <LineChart data={r.discharge.map((p) => ({ t: +p.t.toFixed(2), v: +p.cellVoltage.toFixed(3), thr: +(p.throttle * 100).toFixed(1), tw: +p.tw.toFixed(2) }))} margin={{ top: 10, right: 0, bottom: 18, left: 0 }}>
              <CartesianGrid stroke="var(--grid)" />
              <XAxis dataKey="t" type="number" domain={[0, 'dataMax']} {...axisProps} tickFormatter={(v: number) => tickText(v, ` ${t('min')}`)} label={{ value: t('Hover time'), position: 'insideBottom', offset: -10, fill: 'var(--muted)' }} />
              <YAxis yAxisId="v" {...axisProps} domain={['auto', 'auto']} tickFormatter={(v: number) => tickText(v, ` ${t('V')}`)} width={60} />
              <YAxis yAxisId="p" orientation="right" {...axisProps} domain={[0, 100]} ticks={PCT_TICKS} tickFormatter={(v: number) => tickText(v, '%')} width={55} />
              <YAxis yAxisId="w" hide domain={[0, 'auto']} />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(v: number, n) => (n === t('Cell voltage under load') ? `${v.toFixed(2)} ${t('V')}` : n === t('Thrust / weight') ? `${v.toFixed(2)} : 1` : `${v.toFixed(0)} %`)}
                labelFormatter={(l) => `${l} ${t('min')}`}
              />
              <Legend {...legendProps} />
              <Line yAxisId="v" type="monotone" dataKey="v" name={t('Cell voltage under load')} stroke={C.a} strokeWidth={2.5} dot={false} />
              <Line yAxisId="p" type="monotone" dataKey="thr" name={t('Hover throttle')} stroke={C.b} strokeWidth={2} dot={false} />
              <Line yAxisId="w" type="monotone" dataKey="tw" name={t('Thrust / weight')} stroke={C.c} strokeWidth={1.5} strokeDasharray="5 3" dot={false} />
            </LineChart>
          ) : tab === 'speed' ? (
            <LineChart data={r.speedCurve.map((p) => ({ v: +su.toDisplay(p.speed).toFixed(1), d: +du.toDisplay(p.distance).toFixed(2), time: +p.time.toFixed(1), tilt: +p.tilt.toFixed(0) }))} margin={{ top: 10, right: 0, bottom: 18, left: 0 }}>
              <CartesianGrid stroke="var(--grid)" />
              <XAxis dataKey="v" type="number" domain={[0, 'dataMax']} {...axisProps} tickFormatter={(v: number) => tickText(v, ` ${su.label}`)} label={{ value: t('Airspeed'), position: 'insideBottom', offset: -10, fill: 'var(--muted)' }} />
              <YAxis yAxisId="d" {...axisProps} domain={[0, 'auto']} tickFormatter={(v: number) => tickText(v, ` ${du.label}`)} width={60} />
              <YAxis yAxisId="t" orientation="right" {...axisProps} domain={[0, 'auto']} tickFormatter={(v: number) => tickText(v, ` ${t('min')}`)} width={60} />
              <YAxis yAxisId="a" hide domain={[0, 90]} />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(v: number, n) => (n === t('Range') ? `${v} ${du.label}` : n === t('Flight time') ? `${v} ${t('min')}` : `${v}°`)}
                labelFormatter={(l) => `${l} ${su.label}`}
              />
              <Legend {...legendProps} />
              <Line yAxisId="d" type="monotone" dataKey="d" name={t('Range')} stroke={C.a} strokeWidth={2.5} dot={false} />
              <Line yAxisId="t" type="monotone" dataKey="time" name={t('Flight time')} stroke={C.b} strokeWidth={2} dot={false} />
              <Line yAxisId="a" type="monotone" dataKey="tilt" name={t('Tilt')} stroke={C.c} strokeWidth={1.5} strokeDasharray="5 3" dot={false} />
              {r.range && <ReferenceLine yAxisId="d" x={+su.toDisplay(r.range.speed).toFixed(1)} stroke="var(--warn)" strokeDasharray="4 4" label={{ value: t('Best range'), fill: 'var(--warn)', fontSize: 12, position: 'insideTopRight' }} />}
            </LineChart>
          ) : tab === 'thermal' ? (
            <LineChart data={r.thermal.map((p) => ({ t: p.t, temp: +tu.toDisplay(p.temp).toFixed(1) }))} margin={{ top: 10, right: 16, bottom: 18, left: 0 }}>
              <CartesianGrid stroke="var(--grid)" />
              <XAxis dataKey="t" {...axisProps} unit={` ${t('s')}`} label={{ value: t('Time at full throttle'), position: 'insideBottom', offset: -10, fill: 'var(--muted)' }} />
              <YAxis {...axisProps} tickFormatter={(v: number) => tickText(v, tu.label)} width={60} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => `${v} ${tu.label}`} labelFormatter={(l) => t('{v} s at full throttle', { v: l })} />
              <ReferenceLine y={+tu.toDisplay(MOTOR_TEMP_LIMIT).toFixed(0)} stroke="var(--danger)" strokeDasharray="4 4" label={{ value: t('Limit'), fill: 'var(--danger)', fontSize: 12, position: 'insideTopLeft' }} />
              <Line type="monotone" dataKey="temp" name={t('Motor temperature')} stroke={C.b} strokeWidth={2.5} dot={false} />
            </LineChart>
          ) : (
            <LineChart data={r.payloadEnvelope.map((p) => ({ p: +mu.toDisplay(p.payload).toFixed(mu.digits), time: +p.hoverTime.toFixed(1) }))} margin={{ top: 10, right: 16, bottom: 18, left: 0 }}>
              <CartesianGrid stroke="var(--grid)" />
              <XAxis dataKey="p" type="number" domain={[0, 'auto']} tickCount={6} {...axisProps} tickFormatter={(v: number) => tickText(v, ` ${mu.label}`)} label={{ value: t('Extra payload'), position: 'insideBottom', offset: -10, fill: 'var(--muted)' }} />
              <YAxis {...axisProps} domain={[0, 'auto']} tickFormatter={(v: number) => tickText(v, ` ${t('min')}`)} width={60} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => `${v} ${t('min')}`} labelFormatter={(l) => t('+{v} {u} payload', { v: l, u: mu.label })} />
              <Line type="monotone" dataKey="time" name={t('Hover time')} stroke={C.a} strokeWidth={2.5} dot />
            </LineChart>
          )}
        </ResponsiveContainer>
        {tab === 'battery' && (
          <p className="muted small">
            {r.discharge.length === 0
              ? t('Not available with a bench power supply.')
              : t('Hover from a full pack: {m} min until {why}. Thrust/weight falls from {a} to {b} as the voltage drops.', {
                  m: r.dischargeTime.toFixed(1),
                  why: r.dischargeEnd === 'capacity' ? t('the usable capacity is spent') : r.dischargeEnd === 'voltage' ? t('the cell voltage under load reaches the minimum') : t('the craft can no longer hover'),
                  a: (r.discharge[0]?.tw ?? 0).toFixed(2),
                  b: r.endThrustToWeight.toFixed(2),
                })}
          </p>
        )}
        {tab === 'speed' && <p className="muted small">{r.speedCurve.length ? t('Level flight in still air on the usable capacity. Hover over the chart to read range, time and tilt at any speed.') : t('Craft cannot hover, so there is no speed curve.')}</p>}
        {tab === 'tvc' && <p className="muted small">{t('One motor as a wattmeter in front of its ESC reads it, so you can compare with published motor tests and your own bench.')}</p>}
        {tab === 'motor' && <p className="muted small">{t('Along this prop’s load line. RPM and steady temperature (if held indefinitely) are on hidden scales; hover over the chart to read them.')}</p>}
        {tab === 'payload' && r.payloadEnvelope.length === 0 && <p className="muted center">{t('Craft cannot hover, so there is no payload envelope.')}</p>}
      </div>
    </div>
  );
}
