import { useEffect, useId, useState, type ReactNode } from 'react';
import { fmtNum, unit, type Quantity } from '../lib/units';
import { useUnits } from './context';
import { helpText, useT } from '../i18n';
import { HelpTip } from './HelpTip';
import { Icon, type IconName } from './Icons';

interface NumberFieldProps {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  quantity?: Quantity;
  unitLabel?: string;
  step?: number;
  min?: number;
  max?: number;
  integer?: boolean;
  /** Allows an empty value meaning "estimate automatically"; the estimate is shown as placeholder. */
  auto?: number;
  /** Extra help appended to the shared text from help.ts. */
  hint?: string;
  slider?: boolean;
}

export function NumberField({ label, value, onChange, quantity, unitLabel, step, min, max, integer, auto, hint, slider }: NumberFieldProps) {
  const system = useUnits();
  const t = useT();
  const u = quantity ? unit(system, quantity) : null;
  const toDisp = (v: number) => (u ? u.toDisplay(v) : v);
  const fromDisp = (v: number) => (u ? u.fromDisplay(v) : v);
  const round = (v: number) => +v.toFixed(u ? Math.max(u.digits, 1) : 4);
  const shown = value == null ? '' : String(round(toDisp(value)));
  const [text, setText] = useState(shown);
  const [focused, setFocused] = useState(false);
  const id = useId();

  useEffect(() => {
    if (!focused) setText(shown);
  }, [shown, focused]);

  const commit = (t: string) => {
    setText(t);
    if (t.trim() === '') {
      if (auto !== undefined) onChange(null);
      return;
    }
    let v = Number(t.replace(',', '.'));
    if (!Number.isFinite(v)) return;
    if (integer) v = Math.round(v);
    onChange(fromDisp(v));
  };

  const invalid = text.trim() !== '' && !Number.isFinite(Number(text.replace(',', '.')));
  return (
    <div className={`field${invalid ? ' invalid' : ''}`}>
      <span className="field-label">
        <label htmlFor={id}>{t(label)}</label>
        <HelpTip topic={label} text={[helpText(label), hint].filter(Boolean).join(' ') || undefined} />
      </span>
      <span className="field-input">
        <input
          id={id}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-err` : undefined}
          type="text"
          inputMode="decimal"
          value={text}
          placeholder={auto !== undefined ? t('auto ≈ {v}', { v: fmtNum(toDisp(auto), u ? u.digits : integer ? 0 : 2) }) : undefined}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            setText(shown);
          }}
          onChange={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            const cur = value ?? auto ?? 0;
            const st = (step ?? 1) * (e.shiftKey ? 10 : 1);
            let next = round(toDisp(cur)) + (e.key === 'ArrowUp' ? st : -st);
            if (min !== undefined) next = Math.max(min, next);
            if (max !== undefined) next = Math.min(max, next);
            commit(String(+next.toFixed(6)));
          }}
        />
        {(u || unitLabel) && <span className="field-unit">{u ? u.label : t(unitLabel!)}</span>}
      </span>
      {invalid && (
        <span className="field-error" id={`${id}-err`}>
          {t('Enter a number. The calculation keeps using {last} until then.', { last: shown || '—' })}
        </span>
      )}
      {slider && min !== undefined && max !== undefined && (
        <input
          className="field-slider"
          type="range"
          min={min}
          max={max}
          step={step ?? 1}
          value={toDisp(value ?? auto ?? min)}
          onChange={(e) => onChange(fromDisp(Number(e.target.value)))}
          aria-label={t(label)}
        />
      )}
    </div>
  );
}

interface SelectFieldProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}

export function SelectField<T extends string>({ label, value, options, onChange }: SelectFieldProps<T>) {
  const id = useId();
  const t = useT();
  return (
    <div className="field">
      <span className="field-label">
        <label htmlFor={id}>{t(label)}</label>
        <HelpTip topic={label} />
      </span>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {t(o.label)}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Section({ title, summary, children, icon, defaultOpen = true }: { title: string; summary?: string; children: ReactNode; icon?: IconName; defaultOpen?: boolean }) {
  const t = useT();
  return (
    <details className="section" open={defaultOpen}>
      <summary>
        <span className="section-title">
          {icon && <Icon name={icon} className="section-icon" />}
          {t(title)}
        </span>
        {summary && <span className="section-summary">{summary}</span>}
      </summary>
      <div className="section-body">{children}</div>
    </details>
  );
}
