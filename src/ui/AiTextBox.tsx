import { useRef, useState, type ReactNode } from 'react';
import { AiError } from '../ai/provider';
import { aiReady, describeProvider } from '../ai/settings';
import { tm, useT } from '../i18n';
import { AiSettingsForm } from './AiSettings';
import { useAi } from './context';

interface Props {
  /** Translated texts. title: the button that opens the box and its accessible name. */
  title: string;
  hint: string;
  placeholder: string;
  sendLabel: string;
  workingLabel: string;
  /** What the request sends besides the typed text, for the consent note (translated). */
  what?: string;
  /** Sends the text and applies the result; returns the summary to show. */
  run: (text: string, signal: AbortSignal, onProgress: (share: number) => void) => Promise<ReactNode>;
}

type Phase = { name: 'closed' } | { name: 'input' } | { name: 'setup' } | { name: 'consent' } | { name: 'working'; progress?: number } | { name: 'error'; text: string } | { name: 'done'; summary: ReactNode };

/** A text box that sends one description to the assistant: set up, ask before sending, work, Stop, result. */
export function AiTextBox({ title, hint, placeholder, sendLabel, workingLabel, what, run }: Props) {
  const t = useT();
  const ai = useAi();
  const [phase, setPhase] = useState<Phase>({ name: 'closed' });
  const [text, setText] = useState('');
  const abort = useRef<AbortController | null>(null);
  if (!ai) return null;
  const { settings, onSettings } = ai;

  const start = () => {
    if (!aiReady(settings)) return setPhase({ name: 'setup' });
    if (settings.askBeforeSend) return setPhase({ name: 'consent' });
    send();
  };

  const send = async () => {
    const ctl = new AbortController();
    abort.current = ctl;
    setPhase({ name: 'working' });
    try {
      const summary = await run(text.trim(), ctl.signal, (p) => setPhase({ name: 'working', progress: p }));
      setPhase({ name: 'done', summary });
    } catch (e) {
      if (e instanceof AiError && e.stopped) return setPhase({ name: 'input' });
      setPhase({ name: 'error', text: e instanceof AiError ? tm(e.msg) : String(e) });
    } finally {
      abort.current = null;
    }
  };

  if (phase.name === 'closed')
    return (
      <div className="ai-fill-closed">
        <button type="button" className="btn small ai-btn" onClick={() => setPhase(aiReady(settings) ? { name: 'input' } : { name: 'setup' })}>
          ✦ {title}
        </button>
        <span className="muted small">{hint}</span>
      </div>
    );

  const working = phase.name === 'working';
  return (
    <section className="ai-panel" aria-label={title}>
      <header className="ai-panel-head">
        <span className="ai-label">✦ {title}</span>
        <button type="button" className="btn ghost small" onClick={() => { abort.current?.abort(); setPhase({ name: 'closed' }); }} aria-label={t('Close')}>×</button>
      </header>
      {phase.name === 'setup' ? (
        <>
          <p className="small">{t('Choose how the assistant runs. You can change this later under Assistant in the top bar.')}</p>
          <AiSettingsForm value={settings} onChange={onSettings} />
          <div className="row">
            <button type="button" className="btn small primary" disabled={!aiReady(settings)} onClick={() => setPhase({ name: 'input' })}>{t('Continue')}</button>
          </div>
        </>
      ) : (
        <>
          <textarea
            className="ai-input"
            rows={3}
            aria-label={title}
            placeholder={placeholder}
            value={text}
            disabled={working}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && text.trim() && !working) start();
            }}
          />
          <div className="row wrap">
            <span className="spacer" />
            {working ? (
              <button type="button" className="btn small" onClick={() => abort.current?.abort()}>{t('Stop')}</button>
            ) : (
              <button type="button" className="btn small primary" disabled={!text.trim()} onClick={start}>{sendLabel}</button>
            )}
          </div>
          {phase.name === 'consent' && (
            <div className="ai-consent" role="alertdialog" aria-label={t('Send to the assistant?')}>
              <p className="small">{t('This sends {what} to {who}. Nothing else from HoverLab is sent.', { what: what ?? t('the text you typed'), who: describeProvider(settings, t) })}</p>
              <div className="row wrap">
                <button type="button" className="btn small primary" onClick={send}>{t('Send')}</button>
                <button type="button" className="btn small ghost" onClick={() => setPhase({ name: 'input' })}>{t('Cancel')}</button>
                <label className="ai-check small">
                  <input type="checkbox" checked={!settings.askBeforeSend} onChange={(e) => onSettings({ ...settings, askBeforeSend: !e.target.checked })} />
                  <span>{t("Don't ask again")}</span>
                </label>
              </div>
            </div>
          )}
          {phase.name === 'working' && (
            <p className="small ai-working" role="status">
              <span className="ai-spinner" aria-hidden="true" />
              {phase.progress !== undefined && phase.progress < 1 ? t('Downloading the on-device model… {p} %', { p: Math.round(phase.progress * 100) }) : workingLabel}
            </p>
          )}
          {phase.name === 'error' && (
            <p className="small ai-fail" role="alert">
              {phase.text}{' '}
              <button type="button" className="btn ghost small" onClick={() => setPhase({ name: 'setup' })}>{t('Assistant settings')}</button>
            </p>
          )}
          {phase.name === 'done' && <div className="small" role="status">{phase.summary}</div>}
        </>
      )}
    </section>
  );
}

/** One button that sends a fixed request (no text box), with the same setup, consent, Stop and error states. */
export function AiTextBoxButton({ label, working, what, run }: { label: string; working: string; what: string; run: (signal: AbortSignal, onProgress: (share: number) => void) => Promise<void> }) {
  const t = useT();
  const ai = useAi();
  const [phase, setPhase] = useState<Phase>({ name: 'closed' });
  const abort = useRef<AbortController | null>(null);
  if (!ai) return null;
  const { settings, onSettings } = ai;
  const send = async () => {
    const ctl = new AbortController();
    abort.current = ctl;
    setPhase({ name: 'working' });
    try {
      await run(ctl.signal, (p) => setPhase({ name: 'working', progress: p }));
      setPhase({ name: 'closed' });
    } catch (e) {
      if (e instanceof AiError && e.stopped) return setPhase({ name: 'closed' });
      setPhase({ name: 'error', text: e instanceof AiError ? tm(e.msg) : String(e) });
    } finally {
      abort.current = null;
    }
  };
  const start = () => {
    if (!aiReady(settings)) return setPhase({ name: 'setup' });
    if (settings.askBeforeSend) return setPhase({ name: 'consent' });
    send();
  };
  return (
    <div className="ai-oneshot no-print">
      {phase.name === 'working' ? (
        <p className="small ai-working" role="status">
          <span className="ai-spinner" aria-hidden="true" />
          {phase.progress !== undefined && phase.progress < 1 ? t('Downloading the on-device model… {p} %', { p: Math.round(phase.progress * 100) }) : working}
          <button type="button" className="btn small" onClick={() => abort.current?.abort()}>{t('Stop')}</button>
        </p>
      ) : (
        <button type="button" className="btn small ai-btn" onClick={start}>✦ {label}</button>
      )}
      {phase.name === 'setup' && (
        <div className="ai-panel">
          <AiSettingsForm value={settings} onChange={onSettings} />
          <div className="row">
            <button type="button" className="btn small primary" disabled={!aiReady(settings)} onClick={() => setPhase({ name: 'closed' })}>{t('Continue')}</button>
          </div>
        </div>
      )}
      {phase.name === 'consent' && (
        <div className="ai-consent" role="alertdialog" aria-label={t('Send to the assistant?')}>
          <p className="small">{t('This sends {what} to {who}. Nothing else from HoverLab is sent.', { what, who: describeProvider(settings, t) })}</p>
          <div className="row wrap">
            <button type="button" className="btn small primary" onClick={send}>{t('Send')}</button>
            <button type="button" className="btn small ghost" onClick={() => setPhase({ name: 'closed' })}>{t('Cancel')}</button>
            <label className="ai-check small">
              <input type="checkbox" checked={!settings.askBeforeSend} onChange={(e) => onSettings({ ...settings, askBeforeSend: !e.target.checked })} />
              <span>{t("Don't ask again")}</span>
            </label>
          </div>
        </div>
      )}
      {phase.name === 'error' && (
        <p className="small ai-fail" role="alert">
          {phase.text}{' '}
          <button type="button" className="btn ghost small" onClick={() => setPhase({ name: 'setup' })}>{t('Assistant settings')}</button>
        </p>
      )}
    </div>
  );
}
