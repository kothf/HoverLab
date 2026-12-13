import { useEffect, useRef, useState } from 'react';
import { AiError, chromeStatus, testKey, type ChromeStatus } from '../ai/provider';
import { AI_MODELS, type AiProvider, type AiSettings } from '../ai/settings';
import { tm, useT } from '../i18n';
import { useDialog } from './useDialog';

const CHROME_NOTE: Record<ChromeStatus, string> = {
  unsupported: 'Not available in this browser. It needs Chrome 148 or later on a desktop computer.',
  unavailable: 'Chrome cannot run its built-in model on this computer (it needs about 22 GB of free disk and a capable GPU or CPU).',
  downloadable: 'Ready. The first use downloads the model once; that can take a while.',
  downloading: 'Chrome is downloading the model.',
  available: 'Ready on this device.',
};

/** Provider, key and privacy choices. Used in the Assistant dialog and inline where a feature needs setup. */
export function AiSettingsForm({ value, onChange }: { value: AiSettings; onChange: (s: AiSettings) => void }) {
  const t = useT();
  const [chrome, setChrome] = useState<ChromeStatus | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [test, setTest] = useState<{ state: 'idle' | 'busy' | 'ok' | 'fail'; text?: string }>({ state: 'idle' });
  useEffect(() => {
    chromeStatus().then(setChrome);
  }, []);
  const set = (p: Partial<AiSettings>) => onChange({ ...value, ...p });
  const providers: { id: AiProvider; label: string; note: string }[] = [
    { id: 'off', label: 'Off', note: 'No assistant features. Nothing is ever sent anywhere.' },
    { id: 'chrome', label: 'On this device (Chrome built-in model)', note: chrome ? CHROME_NOTE[chrome] : 'Checking…' },
    { id: 'anthropic', label: 'Claude, with your own Anthropic API key', note: 'Most capable, reads photos too. Requests go from this browser straight to Anthropic and are billed to your key.' },
  ];
  const runTest = async () => {
    setTest({ state: 'busy' });
    try {
      await testKey(value);
      setTest({ state: 'ok', text: t('The key works.') });
    } catch (e) {
      setTest({ state: 'fail', text: e instanceof AiError ? tm(e.msg) : String(e) });
    }
  };
  return (
    <div className="ai-settings">
      <fieldset className="ai-providers">
        <legend className="field-label">{t('Assistant')}</legend>
        {providers.map((p) => (
          <label key={p.id} className={`ai-provider${value.provider === p.id ? ' active' : ''}`}>
            <input type="radio" name="ai-provider" checked={value.provider === p.id} disabled={p.id === 'chrome' && (chrome === 'unsupported' || chrome === 'unavailable')} onChange={() => set({ provider: p.id })} />
            <span>
              <strong>{t(p.label)}</strong>
              <span className="muted small"> {t(p.note)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {value.provider === 'anthropic' && (
        <div className="ai-key">
          <label className="field">
            <span className="field-label">{t('Anthropic API key')}</span>
            <span className="row">
              <input type={showKey ? 'text' : 'password'} autoComplete="off" spellCheck={false} placeholder="sk-ant-…" value={value.apiKey} onChange={(e) => { set({ apiKey: e.target.value }); setTest({ state: 'idle' }); }} />
              <button type="button" className="btn small ghost" onClick={() => setShowKey(!showKey)}>{showKey ? t('Hide') : t('Show')}</button>
            </span>
          </label>
          <div className="row wrap">
            <button type="button" className="btn small" disabled={!value.apiKey.trim() || test.state === 'busy'} onClick={runTest}>{test.state === 'busy' ? t('Testing…') : t('Test key')}</button>
            <button type="button" className="btn small ghost" disabled={!value.apiKey} onClick={() => { set({ apiKey: '' }); setTest({ state: 'idle' }); }}>{t('Forget key')}</button>
            <a className="small" href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">{t('Get a key')}</a>
            {test.text && <span className={`small ${test.state === 'ok' ? 'ai-ok' : 'ai-fail'}`} role="status">{test.text}</span>}
          </div>
          <label className="field">
            <span className="field-label">{t('Model')}</span>
            <select value={value.model} onChange={(e) => set({ model: e.target.value as AiSettings['model'] })}>
              {AI_MODELS.map((m) => (
                <option key={m.id} value={m.id}>{m.label} · {t(m.note)}</option>
              ))}
            </select>
          </label>
          <p className="muted small">{t('The key is stored only in this browser. Anyone who uses this browser profile can use it; press Forget key on a shared computer.')}</p>
        </div>
      )}
      {value.provider !== 'off' && (
        <label className="ai-check">
          <input type="checkbox" checked={value.askBeforeSend} onChange={(e) => set({ askBeforeSend: e.target.checked })} />
          <span>{t('Show what will be sent before each request')}</span>
        </label>
      )}
      <p className="muted small">{t('HoverLab has no server. The assistant only reads what you give it for a task, and every number it fills in is checked against the physics model before you save. Your saved designs and custom parts are never sent.')}</p>
    </div>
  );
}

export function AiSettingsDialog({ value, onChange, onClose }: { value: AiSettings; onChange: (s: AiSettings) => void; onClose: () => void }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useDialog(ref, onClose);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div ref={ref} className="modal ai-modal" role="dialog" aria-modal="true" aria-label={t('Assistant settings')} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2>{t('Assistant settings')}</h2>
          <button className="btn ghost" onClick={onClose} aria-label={t('Close')}>×</button>
        </header>
        <AiSettingsForm value={value} onChange={onChange} />
        <div className="row">
          <button className="btn primary small" onClick={onClose}>{t('Done')}</button>
        </div>
      </div>
    </div>
  );
}
