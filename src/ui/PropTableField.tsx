import { useEffect, useId, useState } from 'react';
import { propTableRatios } from '../engine/simulate';
import { HelpTip } from './HelpTip';
import { useT } from '../i18n';

const toText = (rows: number[][] | null) => (rows ? rows.map((r) => r.slice(0, 3).join('  ')).join('\n') : '');

/** Parses pasted rows of "J CT CP" (spaces, tabs, commas or semicolons); header lines are skipped. */
export function parsePropTable(text: string): number[][] | null {
  const rows = text
    .split(/\r?\n/)
    .map((l) => l.trim().split(/[\s,;]+/).map((x) => Number(x)))
    .filter((r) => r.length >= 3 && r.slice(0, 3).every(Number.isFinite))
    .map((r) => r.slice(0, 3));
  return rows.length ? rows : null;
}

export function PropTableField({ table, onChange }: { table: number[][] | null; onChange: (t: number[][] | null) => void }) {
  const t = useT();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(toText(table));
  useEffect(() => setText(toText(table)), [table]);
  const valid = table ? propTableRatios(table) != null : true;
  return (
    <div className="prop-table">
      <div className="row wrap">
        <span className="small">
          {table ? t('Measured Ct/Cp(J) table: {n} rows. Used for climb and speed instead of the static-only estimate.', { n: table.length }) : t('No measured Ct/Cp(J) table: speed and climb use the static map with caps.')}
          <HelpTip topic="Measured prop table" />
        </span>
        <button className="btn small ghost" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          {open ? t('Hide table') : table ? t('Edit table') : t('Paste a table')}
        </button>
        {table && (
          <button className="btn small ghost" onClick={() => onChange(null)}>
            {t('Remove table')}
          </button>
        )}
      </div>
      {open && (
        <textarea
          id={id}
          className="prop-table-text"
          rows={8}
          dir="ltr"
          spellCheck={false}
          placeholder={'J  CT  CP\n0  0.123  0.050\n0.15  0.104  0.047\n…'}
          value={text}
          aria-label={t('Measured prop table')}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => onChange(parsePropTable(text))}
        />
      )}
      {!valid && <p className="field-error">{t('Prop table needs at least 3 rows of J, CT, CP starting at J = 0')}</p>}
    </div>
  );
}
