import { useContext, useEffect, useRef, useState } from 'react';
import type { ComponentKind, Library } from '../data/components';
import { CHEMISTRIES, LAYOUTS } from '../engine/physics';
import type { Config } from '../engine/types';
import { download } from '../lib/exporters';
import { fuzzyFilter } from '../lib/fuzzy';
import { parseLibraryJson } from '../lib/storage';
import type { AnyPart } from './applyPart';
import { Icon } from './Icons';
import { useDialog } from './useDialog';
import { AiFill } from './AiFill';
import { checkPart, type ExtractResult, type FieldMark } from '../ai/partExtract';
import type { AiSettings } from '../ai/settings';
import { LangContext, t as tr, tm, useT } from '../i18n';
import { applyFilter, buildHint, cleanFilter, searchPrompt, searchSchema, SEARCH_FIELDS, type SearchFilter } from '../ai/librarySearch';
import { requestJson } from '../ai/provider';
import { AiTextBox } from './AiTextBox';
import type { Results } from '../engine/types';

interface Props {
  library: Library; // merged (custom first)
  custom: Library;
  config: Config;
  onChangeCustom: (l: Library) => void;
  onClose: () => void;
  /** Kind to open on, and whether to start a new part prefilled from the current build. */
  initialKind?: ComponentKind;
  initialModel?: string | null;
  onUse?: (kind: ComponentKind, part: AnyPart) => void;
  aiSettings: AiSettings;
  onAiSettings: (s: AiSettings) => void;
  /** Current results, so "a motor for my build" can use its numbers. */
  results?: Results | null;
}

const KINDS: { key: ComponentKind; label: string }[] = [
  { key: 'motor', label: 'Motors' },
  { key: 'prop', label: 'Propellers' },
  { key: 'battery', label: 'Batteries' },
  { key: 'esc', label: 'ESCs' },
  { key: 'frame', label: 'Frames' },
];

type FieldDef = { key: string; label: string; type?: 'text' | 'select'; options?: { value: string; label: string }[] };

const FIELDS: Record<ComponentKind, FieldDef[]> = {
  motor: [
    { key: 'kv', label: 'Kv (RPM/V)' }, { key: 'rm', label: 'Rm (mΩ)' }, { key: 'i0', label: 'I₀ (A)' }, { key: 'v0', label: 'I₀ test V' },
    { key: 'maxCurrent', label: 'Max current (A)' }, { key: 'maxPower', label: 'Max power (W)' }, { key: 'weight', label: 'Weight (g)' },
  ],
  prop: [
    { key: 'diameter', label: 'Diameter (in)' }, { key: 'pitch', label: 'Pitch (in)' }, { key: 'blades', label: 'Blades' }, { key: 'weight', label: 'Weight (g)' },
    { key: 'ct', label: 'Ct (optional)' }, { key: 'cp', label: 'Cp (optional)' },
  ],
  battery: [
    { key: 'chemistry', label: 'Chemistry', type: 'select', options: Object.entries(CHEMISTRIES).map(([k, v]) => ({ value: k, label: v.label })) },
    { key: 'form', label: 'Type', type: 'select', options: [{ value: 'pack', label: 'Pack' }, { value: 'cell', label: 'Single cell' }] },
    { key: 's', label: 'Cells in series' }, { key: 'capacity', label: 'Capacity (mAh)' }, { key: 'cRating', label: 'Continuous C' }, { key: 'cBurst', label: 'Burst C' },
    { key: 'resistance', label: 'Resistance per cell (mΩ)' }, { key: 'weight', label: 'Weight (g)' },
  ],
  esc: [
    { key: 'format', label: 'Format', type: 'select', options: [{ value: 'single', label: 'Single' }, { value: '4in1', label: '4-in-1' }] },
    { key: 'maxCurrent', label: 'Continuous (A)' }, { key: 'burstCurrent', label: 'Burst (A)' }, { key: 'resistance', label: 'Rds(on) (mΩ)' }, { key: 'weight', label: 'Weight per motor (g)' },
  ],
  frame: [
    { key: 'layout', label: 'Layout', type: 'select', options: Object.entries(LAYOUTS).map(([k, v]) => ({ value: k, label: v.label })) },
    { key: 'weight', label: 'Weight incl. electronics (g)' }, { key: 'maxPropIn', label: 'Max prop (in)' }, { key: 'dragArea', label: 'Cd·A m² (optional)' },
  ],
};

const OPTIONAL = new Set(['ct', 'cp', 'dragArea']);

type Row = Record<string, unknown>;
/** The specs people compare a part by, with units, for the list rows. */
const SUMMARY: Record<ComponentKind, (x: Row) => string> = {
  motor: (x) => `${x.kv} KV · ${x.weight} ${tr('g')} · ${x.maxCurrent} ${tr('A')} · Rm ${x.rm} ${tr('mΩ')}`,
  prop: (x) => `${x.diameter}×${x.pitch}×${x.blades} · ${x.weight} ${tr('g')}`,
  battery: (x) => `${x.form === 'cell' ? tr('cell') : `${x.s}S`} · ${x.capacity} ${tr('mAh')} · ${x.cRating}C${x.weight ? ` · ${x.weight} ${tr('g')}` : ''}`,
  esc: (x) => `${x.maxCurrent} / ${x.burstCurrent} ${tr('A')} · ${x.format === '4in1' ? '4-in-1' : tr('single')} · ${x.weight} ${tr('g')}`,
  frame: (x) => `${tr(LAYOUTS[x.layout as keyof typeof LAYOUTS]?.label ?? String(x.layout))} · ≤${x.maxPropIn}" · ${x.weight} ${tr('g')}`,
};

function fromConfig(kind: ComponentKind, c: Config): Record<string, string> {
  const s = (o: object) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v == null ? '' : String(v)]));
  switch (kind) {
    case 'motor': return s({ ...c.motor, model: c.motor.name ?? 'My motor' });
    case 'prop': return s({ ...c.prop, model: c.prop.name ?? 'My prop' });
    case 'esc': return s({ ...c.esc, format: 'single', model: c.esc.name ?? 'My ESC' });
    case 'battery': return s({ ...c.battery, form: 'pack', weight: c.battery.weight ?? '', model: c.battery.name ?? 'My battery' });
    case 'frame': return s({ ...c.frame, model: 'My frame' });
  }
}

const BASIS_NOTE: Record<FieldMark['basis'], string> = {
  stated: 'from the source',
  converted: 'converted from the source',
  estimated: 'HoverLab estimate from size and Kv',
  kept: 'not in the source; previous value kept',
};

export function LibraryDialog({ library, custom, config, onChangeCustom, onClose, initialKind = 'motor', initialModel = null, onUse, aiSettings, onAiSettings, results = null }: Props) {
  const t = useT();
  const [kind, setKind] = useState<ComponentKind>(initialKind);
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<Record<string, string> | null>(() =>
    initialModel === null ? null : { ...fromConfig(initialKind, config), brand: '', model: initialModel || '' },
  );
  const [message, setMessage] = useState<string | null>(null);
  // Where each value in the part form came from, when the assistant filled it.
  const [marks, setMarks] = useState<Record<string, FieldMark>>({});
  const [undo, setUndo] = useState<Library | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const ref = useRef<HTMLDivElement>(null);
  const draftRef = useRef<HTMLDivElement>(null);
  // Escape or a click outside first closes an open part form, so typed values are not lost by accident.
  const dismiss = () => (draft ? setDraft(null) : onClose());
  useDialog(ref, dismiss);
  useEffect(() => {
    if (draft) draftRef.current?.querySelector('input')?.focus();
    setMarks({});
  }, [draft === null, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const issues = draft ? checkPart(kind, draft) : {};
  const applyAi = (r: ExtractResult) => {
    setDraft(r.values);
    setMarks(r.marks);
  };
  const edit = (key: string, value: string) => {
    setDraft({ ...draft, [key]: value });
    if (marks[key]) setMarks(({ [key]: _, ...rest }) => rest);
  };

  const lang = useContext(LangContext);
  const [aiFilter, setAiFilter] = useState<SearchFilter | null>(null);
  const smartSearch = async (text: string, signal: AbortSignal, onProgress: (p: number) => void) => {
    const hint = JSON.stringify(buildHint(config, results));
    const raw = await requestJson(
      aiSettings,
      { system: searchPrompt({ en: 'English', ru: 'Russian', he: 'Hebrew' }[lang]), text: `Request: ${text}\n\nCurrent build: ${hint}\n\nThe tab open now: ${kind}.`, schema: searchSchema(), signal },
      onProgress,
    );
    const f = cleanFilter(raw, kind);
    setAiFilter(f);
    setKind(f.kind);
    setQuery('');
    setDraft(null);
    return null;
  };
  const ranked = aiFilter && aiFilter.kind === kind ? applyFilter(library[kind] as unknown as { id: string; brand: string; model: string; custom?: boolean; note?: string }[], aiFilter) : null;
  const nearOnly = ranked != null && ranked.length > 0 && !ranked[0].match;
  const items = ranked ? ranked.map((x) => x.item) : fuzzyFilter(library[kind] as { id: string; brand: string; model: string; custom?: boolean; note?: string }[], query, (i) => `${i.brand} ${i.model}`, 500);

  const save = (use = false) => {
    if (!draft) return;
    const errors: string[] = [];
    const item: Record<string, unknown> = { id: `${kind}-${Date.now()}`, brand: draft.brand?.trim() || 'Custom', model: draft.model?.trim() || 'Unnamed' };
    for (const f of FIELDS[kind]) {
      const raw = (draft[f.key] ?? '').trim();
      if (f.type === 'select') {
        item[f.key] = raw || f.options![0].value;
        continue;
      }
      if (raw === '' && OPTIONAL.has(f.key)) {
        item[f.key] = null;
        continue;
      }
      const v = Number(raw);
      // FRS 3.4 data verification: physical quantities must be positive.
      if (!Number.isFinite(v) || v <= 0) errors.push(tr('{label} must be a positive number', { label: f.label }));
      item[f.key] = v;
    }
    if (kind === 'battery' && item.form === 'cell') item.s = 1;
    if (kind === 'motor' && !item.v0) item.v0 = 10;
    // Values that fail a physics check can still be saved, but the part keeps a visible note.
    if (Object.keys(checkPart(kind, draft)).length) item.note = 'some values failed a physics check';
    if (errors.length) {
      setMessage(errors.join('. '));
      return;
    }
    onChangeCustom({ ...custom, [kind]: [item, ...custom[kind]] });
    setDraft(null);
    if (use && onUse) {
      onUse(kind, item as unknown as AnyPart);
      onClose();
      return;
    }
    setMessage(tr('Saved {name}.', { name: `${item.brand} ${item.model}` }));
  };

  const remove = (id: string, name: string) => {
    setUndo(custom);
    onChangeCustom({ ...custom, [kind]: (custom[kind] as { id: string }[]).filter((x) => x.id !== id) });
    setMessage(tr('Deleted {name}.', { name }));
  };

  const importFile = async (file: File) => {
    try {
      const { library: lib, count, skipped } = parseLibraryJson(await file.text());
      const merged = { ...custom };
      (Object.keys(lib) as ComponentKind[]).forEach((k) => ((merged[k] as unknown[]) = [...lib[k], ...custom[k]]));
      onChangeCustom(merged);
      setMessage(tr('Imported parts: {n}.', { n: count }) + (skipped ? ' ' + tr('Skipped invalid: {n}.', { n: skipped }) : ''));
    } catch (e) {
      setMessage(tr('Import failed: {e}', { e: String(e) }));
    }
  };

  return (
    <div className="modal-backdrop" onClick={dismiss}>
      <div ref={ref} className="modal" role="dialog" aria-modal="true" aria-label={t('Component library')} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2>{t('Component library')}</h2>
          <button className="btn ghost" onClick={onClose} aria-label={t('Close')}>×</button>
        </header>
        <div className="tabs" role="tablist" aria-label={t('Part type')}>
          {KINDS.map((k) => (
            <button key={k.key} role="tab" aria-selected={kind === k.key} className={kind === k.key ? 'active' : ''} onClick={() => { setKind(k.key); setDraft(null); setMessage(null); setUndo(null); }}>
              <Icon name={k.key} size={16} /> {t(k.label)} <span className="muted">({library[k.key].length})</span>
            </button>
          ))}
        </div>
        <div className="row wrap">
          <input type="search" data-autofocus aria-label={t('Filter by brand or model')} placeholder={t('Filter by brand or model…')} value={query} onChange={(e) => { setQuery(e.target.value); setAiFilter(null); }} />
          <button className="btn small" onClick={() => setDraft({ brand: '', model: '' })}>{t('+ New part')}</button>
          <button className="btn small" onClick={() => setDraft(fromConfig(kind, config))}>{t('+ From current config')}</button>
          <button className="btn small ghost" onClick={() => fileRef.current?.click()}>{t('Import JSON')}</button>
          <button className="btn small ghost" onClick={() => download('hoverlab-custom-parts.json', JSON.stringify(custom, null, 2), 'application/json')}>{t('Export custom')}</button>
          <button className="btn small ghost" onClick={() => download('hoverlab-library.json', JSON.stringify(library, null, 2), 'application/json')}>{t('Export all')}</button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
        </div>
        <AiTextBox
          title={t('Search by description')}
          hint={t('For example “a motor for my build that is lighter” or “6S pack around 1300 mAh for a 5 inch”.')}
          placeholder={t('Describe the part you need…')}
          sendLabel={t('Search')}
          workingLabel={t('Working out the filters…')}
          what={t('the text you typed and a few numbers of your build (cells, prop size, weight, currents)')}
          run={smartSearch}
        />
        {aiFilter && aiFilter.kind === kind && (
          <div className="ai-filter small" role="status">
            <span>
              ✦ {nearOnly ? t('No part is inside every range; the closest ones are shown.') : t('Parts matching: {n}.', { n: ranked!.length })}{' '}
              {[
                ...(aiFilter.words ? [`“${aiFilter.words}”`] : []),
                ...aiFilter.ranges.map((r) => {
                  const label = t(SEARCH_FIELDS[kind].find((f) => f.key === r.field)?.label ?? r.field);
                  return `${label} ${r.min != null && r.max != null ? `${r.min}–${r.max}` : r.min != null ? `≥ ${r.min}` : `≤ ${r.max}`}`;
                }),
              ].join(' · ')}
            </span>
            {aiFilter.why && <span className="muted">{aiFilter.why}</span>}
            <button className="btn small ghost" onClick={() => setAiFilter(null)}>{t('Clear filter')}</button>
          </div>
        )}
        {message && (
          <p className="lib-message small" role="status">
            {message}
            {undo && (
              <button
                className="btn ghost small"
                onClick={() => {
                  onChangeCustom(undo);
                  setUndo(null);
                  setMessage(null);
                }}
              >
                {t('Undo')}
              </button>
            )}
          </p>
        )}
        {draft && (
          <div className="card draft" ref={draftRef}>
            <p className="muted small">{t('Values start from your current build; change whatever differs. Custom parts are saved in this browser and can be exported as JSON.')}</p>
            <AiFill
              kind={kind}
              draft={draft}
              settings={aiSettings}
              onSettings={onAiSettings}
              onResult={applyAi}
              onSwitchKind={(k) => {
                setKind(k);
                setDraft({ ...fromConfig(k, config), brand: draft.brand ?? '', model: draft.model ?? '' });
              }}
            />
            <div className="grid3">
              <label className="field"><span className="field-label">{t('Brand')}</span><input value={draft.brand ?? ''} onChange={(e) => edit('brand', e.target.value)} /></label>
              <label className="field"><span className="field-label">{t('Model')}</span><input value={draft.model ?? ''} onChange={(e) => edit('model', e.target.value)} /></label>
              {FIELDS[kind].map((f) => {
                const mark = marks[f.key];
                const problems = issues[f.key] ?? [];
                const noteId = `part-${f.key}-note`;
                return (
                  <label key={f.key} className={`field${mark ? ` ai-${mark.basis}` : ''}${problems.length ? ' suspicious' : ''}`}>
                    <span className="field-label">{t(f.label)}</span>
                    {f.type === 'select' ? (
                      <select value={draft[f.key] ?? f.options![0].value} onChange={(e) => edit(f.key, e.target.value)} aria-describedby={mark || problems.length ? noteId : undefined}>
                        {f.options!.map((o) => <option key={o.value} value={o.value}>{t(o.label)}</option>)}
                      </select>
                    ) : (
                      <input inputMode="decimal" value={draft[f.key] ?? ''} onChange={(e) => edit(f.key, e.target.value)} aria-describedby={mark || problems.length ? noteId : undefined} />
                    )}
                    {(mark || problems.length > 0) && (
                      <span id={noteId} className="field-note small">
                        {mark && (
                          <span className="ai-basis" title={mark.quote ? `“${mark.quote}”` : undefined}>
                            ✦ {t(BASIS_NOTE[mark.basis])}
                            {mark.quote && <q dir="auto">{mark.quote}</q>}
                          </span>
                        )}
                        {problems.map((m, i) => (
                          <span key={i} className="check-issue">⚠ {tm(m)}</span>
                        ))}
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
            <div className="row">
              {onUse && <button className="btn primary small" onClick={() => save(true)}>{t('Save & use in this build')}</button>}
              <button className={`btn small${onUse ? '' : ' primary'}`} onClick={() => save()}>{t('Save to library')}</button>
              <button className="btn ghost small" onClick={() => setDraft(null)}>{t('Cancel')}</button>
            </div>
          </div>
        )}
        <div className="lib-list">
          {items.length === 0 && (
            <div className="lib-empty muted">
              {t('No parts match “{q}”.', { q: query })}{' '}
              <button className="btn small" onClick={() => setDraft({ ...fromConfig(kind, config), brand: '', model: query })}>
                {t('Define “{q}” as a custom part', { q: query })}
              </button>
            </div>
          )}
          {items.map((it) => (
            <div key={it.id} className="lib-item">
              <span>
                {it.brand} {it.model} {it.custom && <span className="tag">{t('custom')}</span>}
                {it.note && <span className="muted small"> · {t(it.note)}</span>}
              </span>
              <span className="muted small lib-specs">{SUMMARY[kind](it as unknown as Row)}</span>
              <span className="lib-actions">
                {onUse && (
                  <button className="btn small" onClick={() => {
                      onUse(kind, it as unknown as AnyPart);
                      setUndo(null);
                      setMessage(tr('Now using {name} in this build.', { name: `${it.brand} ${it.model}` }));
                    }} aria-label={t('Use {name} in this build', { name: `${it.brand} ${it.model}` })}>
                    {t('Use')}
                  </button>
                )}
                {it.custom && (
                  <button className="btn ghost small" onClick={() => remove(it.id, `${it.brand} ${it.model}`)} aria-label={t('Delete {name}', { name: `${it.brand} ${it.model}` })}>
                    {t('Delete')}
                  </button>
                )}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
