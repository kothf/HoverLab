import { useState } from 'react';
import { NO_CALIBRATION, fitBench, fitThermal, rowErrors, usableRow, type FitResult } from '../engine/calibrate';
import type { BenchData, BenchRow, Calibration, Config } from '../engine/types';
import { fmtNum, unit } from '../lib/units';
import { useUnits } from './context';
import { HelpTip } from './HelpTip';
import { NumberField, Section } from './fields';
import { parseLog, summarizeLog, type LogSummary } from '../lib/logImport';
import { LAYOUTS } from '../engine/physics';
import { hoverAt, buildDrive, sum, weightBreakdown } from '../engine/simulate';
import { useT } from '../i18n';
import { useAi } from './context';

interface Props {
  config: Config;
  onChange: (c: Config) => void;
}

const EMPTY_ROW: BenchRow = { throttle: 100, thrust: null, current: null, voltage: null, rpm: null };
const EMPTY: BenchData = { rows: [], fit: null, apply: false };

/** A number input inside a table cell: empty means "not measured". */
function Cell({ value, onChange, label, digits = 2 }: { value: number | null; onChange: (v: number | null) => void; label: string; digits?: number }) {
  const shown = value == null ? '' : String(+value.toFixed(digits));
  const [text, setText] = useState<string | null>(null);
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
        const s = e.target.value.trim().replace(',', '.');
        if (s === '') onChange(null);
        else if (Number.isFinite(Number(s))) onChange(Number(s));
      }}
    />
  );
}

const errText = (e: number | null) => (e == null ? '—' : `${e > 0 ? '+' : ''}${fmtNum(e * 100, 0)} %`);
const errClass = (e: number | null) => (e == null ? '' : Math.abs(e) > 0.15 ? 'danger' : Math.abs(e) > 0.08 ? 'warn' : 'good');

export function BenchPanel({ config: c, onChange }: Props) {
  const t = useT();
  const system = useUnits();
  const mu = unit(system, 'mass');
  const bench = c.bench ?? EMPTY;
  const [erpm, setErpm] = useState(false);
  const [last, setLast] = useState<FitResult | null>(null);
  const poles = c.motor.poles ?? 14;
  const [log, setLog] = useState<{ name: string; samples: number; summary: LogSummary } | { error: string } | null>(null);
  const modelHover = log && 'summary' in log ? hoverAt(buildDrive(c), sum(weightBreakdown(c))) : null;
  const thermal = bench.thermal ?? { minutes: 5, temp: 0, ambient: c.env.temperature };

  const ai = useAi();
  const diagnose = () => {
    const logLine =
      log && 'summary' in log
        ? ' ' + t('From the flight log {name}: hover at {a} throttle and {b}; the model says {c} and {d}.', {
            name: log.name,
            a: `${fmtNum(log.summary.hoverThrottle * 100, 0)} %`,
            b: log.summary.hoverCurrent != null ? `${fmtNum(log.summary.hoverCurrent, 1)} ${t('A')}` : '—',
            c: modelHover ? `${fmtNum(modelHover.throttle * 100, 0)} %` : '—',
            d: modelHover ? `${fmtNum(modelHover.batteryCurrent, 1)} ${t('A')}` : '—',
          })
        : '';
    ai?.ask(t('Diagnose my bench test: why do the measurements differ from the model, what are the likely causes in order, and what should I measure next?') + logLine);
  };
  const canDiagnose = bench.rows.some(usableRow) || (log != null && 'summary' in log);
  const set = (b: Partial<BenchData>) => onChange({ ...c, bench: { ...bench, ...b } });
  const setRow = (i: number, patch: Partial<BenchRow>) => set({ rows: bench.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const fit = () => {
    const f = fitBench(c, bench.rows);
    setLast(f);
    if (f) set({ fit: f.fit, apply: true });
  };
  const cal: Calibration = bench.fit && bench.apply ? bench.fit : NO_CALIBRATION;
  const toRpm = (v: number | null) => (v == null ? null : erpm ? v / (poles / 2) : v);
  const fromRpm = (v: number | null) => (v == null ? null : erpm ? v * (poles / 2) : v);

  const explain: Record<keyof Calibration, string> = {
    throttleMax: t('Full throttle reached only {v} of the expected motor voltage. Usual causes: supply voltage sagging under load, an ESC whose throttle range was never calibrated, or a tester that does not send a full signal. Measure the voltage under load next time.'),
    kv: t('The motor behaves like {v} of its rated Kv. Cheap motors often measure 10–20 % below the label.'),
    ct: t('The prop gives {v} of the estimated thrust at the same speed. Enter measured Ct for this prop if you have it.'),
    cp: t('The prop needs {v} of the estimated power at the same speed. Flexible or rough props absorb more power.'),
  };

  return (
    <Section icon="motor" title="Bench test calibration" summary={bench.fit && bench.apply ? t('calibrated') : t('{n} rows', { n: bench.rows.length })} defaultOpen={bench.rows.length > 0}>
      <p className="muted small">
        {t('Enter what one motor with this prop measured on a test stand. HoverLab fits correction factors so the whole simulation matches your bench.')}
      </p>
      {bench.rows.length > 0 && (
        <div className="table-scroll">
          <table className="compact bench-table">
            <thead>
              <tr>
                <th>{t('Throttle')} %</th>
                <th>{t('Thrust')} {mu.label}</th>
                <th>{t('Current')} {t('A')}</th>
                <th>{t('Voltage')} {t('V')}</th>
                <th>{erpm ? t('eRPM') : t('RPM')}</th>
                <th>{t('Model error')}<HelpTip topic="Model error" /></th>
                <th />
              </tr>
            </thead>
            <tbody>
              {bench.rows.map((r, i) => {
                const e = usableRow(r) ? rowErrors(c, cal, r).err : null;
                return (
                  <tr key={i}>
                    <td><Cell label={t('Throttle')} value={r.throttle} digits={0} onChange={(v) => setRow(i, { throttle: v ?? 0 })} /></td>
                    <td><Cell label={t('Thrust')} value={r.thrust == null ? null : mu.toDisplay(r.thrust)} digits={mu.digits} onChange={(v) => setRow(i, { thrust: v == null ? null : mu.fromDisplay(v) })} /></td>
                    <td><Cell label={t('Current')} value={r.current} onChange={(v) => setRow(i, { current: v })} /></td>
                    <td><Cell label={t('Voltage')} value={r.voltage} onChange={(v) => setRow(i, { voltage: v })} /></td>
                    <td><Cell label={t('RPM')} value={fromRpm(r.rpm)} digits={0} onChange={(v) => setRow(i, { rpm: toRpm(v) })} /></td>
                    <td className="small">
                      {e ? (
                        <>
                          <span className={errClass(e.thrust)} title={t('Thrust')}>{errText(e.thrust)}</span>{' / '}
                          <span className={errClass(e.current)} title={t('Current')}>{errText(e.current)}</span>
                          {e.rpm != null && <>{' / '}<span className={errClass(e.rpm)} title={t('RPM')}>{errText(e.rpm)}</span></>}
                        </>
                      ) : '—'}
                    </td>
                    <td>
                      <button className="btn small ghost" aria-label={t('Remove row {n}', { n: i + 1 })} onClick={() => set({ rows: bench.rows.filter((_, j) => j !== i) })}>×</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="row wrap">
        <button className="btn small" onClick={() => set({ rows: [...bench.rows, bench.rows.length ? { ...EMPTY_ROW, throttle: Math.max(10, (bench.rows[bench.rows.length - 1].throttle || 100) - 25) } : EMPTY_ROW] })}>
          {t('+ Add measurement')}
        </button>
        <button className="btn small primary" disabled={!bench.rows.some(usableRow)} onClick={fit}>
          {t('Fit model to bench')}
        </button>
        {ai && canDiagnose && (
          <button className="btn small ai-btn" onClick={diagnose}>
            ✦ {t('Diagnose with the assistant')}
          </button>
        )}
        <label className="small check">
          <input type="checkbox" checked={erpm} onChange={(e) => setErpm(e.target.checked)} /> {t('RPM column is eRPM from ESC telemetry ({p} poles)', { p: poles })}
        </label>
      </div>
      {bench.fit && (
        <div className="kv-hint" role="status">
          <span>
            {t('Fitted factors: thrust {ct}, power {cp}, Kv {kv}, full-throttle voltage {th}.', {
              ct: fmtNum(bench.fit.ct, 2),
              cp: fmtNum(bench.fit.cp, 2),
              kv: fmtNum(bench.fit.kv, 2),
              th: `${fmtNum(bench.fit.throttleMax * 100, 0)} %`,
            })}
            {last && ` ${t('Error {a} → {b}.', { a: `${fmtNum(last.before * 100, 0)} %`, b: `${fmtNum(last.after * 100, 0)} %` })}`}
          </span>
          {last?.main && <span>{explain[last.main].replace('{v}', `${fmtNum(last.fit[last.main] * 100, 0)} %`)}</span>}
          <label className="small check">
            <input type="checkbox" checked={bench.apply} onChange={(e) => set({ apply: e.target.checked })} /> {t('Use the calibration in all results')}
          </label>
        </div>
      )}
      <h4 className="bench-sub">{t('Flight log')}</h4>
      <p className="muted small">{t('Import a CSV export of a Betaflight/INAV blackbox or an ArduPilot log. HoverLab averages current, voltage and eRPM by throttle, takes the most common throttle as hover, and compares with the model.')}</p>
      <div className="row wrap">
        <label className="btn small">
          {t('Import flight log (CSV)')}
          <input
            type="file"
            accept=".csv,.txt,text/csv"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              const parsed = parseLog(await f.text());
              if (!parsed) {
                setLog({ error: t('No throttle column found in {name}.', { name: f.name }) });
                return;
              }
              const motors = LAYOUTS[c.frame.layout].motors;
              const auw = sum(weightBreakdown(c));
              setLog({ name: f.name, summary: summarizeLog(parsed, motors, c.frame.accessoryCurrent, poles, auw / motors), samples: parsed.samples.length });
            }}
          />
        </label>
        {log && 'summary' in log && (
          <button className="btn small" onClick={() => set({ rows: [...bench.rows, ...log.summary.rows] })}>
            {t('Add {n} rows to the bench data', { n: log.summary.rows.length })}
          </button>
        )}
      </div>
      {log && 'error' in log && <p className="field-error">{log.error}</p>}
      {log && 'summary' in log && (
        <p className="small">
          {t('{name}: {n} samples. Hover at {a} throttle and {b} in the log; the model says {c} and {d}.', {
            name: log.name,
            n: log.samples,
            a: `${fmtNum(log.summary.hoverThrottle * 100, 0)} %`,
            b: log.summary.hoverCurrent != null ? `${fmtNum(log.summary.hoverCurrent, 1)} ${t('A')}` : '—',
            c: modelHover ? `${fmtNum(modelHover.throttle * 100, 0)} %` : '—',
            d: modelHover ? `${fmtNum(modelHover.batteryCurrent, 1)} ${t('A')}` : '—',
          })}
        </p>
      )}

      <h4 className="bench-sub">{t('Motor temperature')}</h4>
      <p className="muted small">{t('Hover for a few minutes, land and measure the motor bell. HoverLab scales the thermal model to match.')}</p>
      <div className="grid3">
        <NumberField label="Hover time before measuring" unitLabel="min" value={thermal.minutes} onChange={(v) => set({ thermal: { ...thermal, minutes: v ?? 0 } })} step={1} />
        <NumberField label="Measured motor temperature" quantity="temp" value={thermal.temp} onChange={(v) => set({ thermal: { ...thermal, temp: v ?? 0 } })} step={1} />
        <NumberField label="Air temperature during test" quantity="temp" value={thermal.ambient} onChange={(v) => set({ thermal: { ...thermal, ambient: v ?? 20 } })} step={1} />
      </div>
      <div className="row wrap">
        <button className="btn small" disabled={!(thermal.minutes > 0 && thermal.temp > thermal.ambient)} onClick={() => set({ thermalFactor: fitThermal(c, thermal.minutes, thermal.temp, thermal.ambient), thermal })}>
          {t('Fit thermal model')}
        </button>
        {bench.thermalFactor != null && (
          <>
            <span className="small">{t('Thermal factor {f}: the motor runs {dir} than the model predicted.', { f: fmtNum(bench.thermalFactor, 2), dir: bench.thermalFactor >= 1 ? t('hotter') : t('cooler') })}</span>
            <button className="btn small ghost" onClick={() => set({ thermalFactor: null })}>{t('Reset')}</button>
          </>
        )}
      </div>
    </Section>
  );
}
