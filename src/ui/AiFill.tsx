import { useRef, useState } from 'react';
import type { ComponentKind } from '../data/components';
import { applyExtraction, extractPrompt, extractSchema, type ExtractResult } from '../ai/partExtract';
import { AiError, imageFromFile, requestJson, type AiImage } from '../ai/provider';
import { AI_MODELS, aiReady, type AiSettings } from '../ai/settings';
import { tm, useT } from '../i18n';
import { AiSettingsForm } from './AiSettings';

interface Props {
  kind: ComponentKind;
  draft: Record<string, string>;
  settings: AiSettings;
  onSettings: (s: AiSettings) => void;
  onResult: (r: ExtractResult) => void;
  onSwitchKind: (k: ComponentKind) => void;
}

type Phase = { name: 'closed' } | { name: 'input' } | { name: 'setup' } | { name: 'consent' } | { name: 'working'; progress?: number } | { name: 'error'; text: string } | { name: 'done'; result: ExtractResult };

const KIND_LABEL: Record<ComponentKind, string> = { motor: 'Motors', prop: 'Propellers', battery: 'Batteries', esc: 'ESCs', frame: 'Frames' };

/** "Fill from text or photo": the assistant reads a spec sheet into the custom part form. */
export function AiFill({ kind, draft, settings, onSettings, onResult, onSwitchKind }: Props) {
  const t = useT();
  const [phase, setPhase] = useState<Phase>({ name: 'closed' });
  const [text, setText] = useState('');
  const [image, setImage] = useState<{ img: AiImage; name: string } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const providerName = settings.provider === 'chrome' ? t('the on-device model in Chrome (nothing leaves this computer)') : `Anthropic (${AI_MODELS.find((m) => m.id === settings.model)?.label ?? settings.model})`;

  const addImage = async (file: File) => {
    try {
      setImage({ img: await imageFromFile(file), name: file.name || t('pasted image') });
    } catch {
      setPhase({ name: 'error', text: t('That image could not be read. Try a JPEG or PNG.') });
    }
  };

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
      const raw = await requestJson(
        settings,
        { system: extractPrompt(kind), text: text.trim() || 'Read the specifications from the photo.', image: image?.img, schema: extractSchema(kind), signal: ctl.signal },
        (p) => setPhase({ name: 'working', progress: p }),
      );
      const result = applyExtraction(kind, raw, draft);
      onResult(result);
      setPhase({ name: 'done', result });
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
          ✦ {t('Fill from text or photo')}
        </button>
        <span className="muted small">{t('Paste a product listing or datasheet, or drop a photo of the specs.')}</span>
      </div>
    );

  const canSend = text.trim().length > 0 || !!image;
  return (
    <section className="ai-panel" aria-label={t('Fill from text or photo')}>
      <header className="ai-panel-head">
        <span className="ai-label">✦ {t('Assistant')}</span>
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
            rows={4}
            aria-label={t('Specifications text')}
            placeholder={t('Paste the specs here, for example: “Emax MT2213 935KV, 55 g, max current 15 A, max power 220 W, Rm 0.12 Ω …”')}
            value={text}
            disabled={phase.name === 'working'}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              const file = [...e.clipboardData.items].find((i) => i.type.startsWith('image/'))?.getAsFile();
              if (file) {
                e.preventDefault();
                addImage(file);
              }
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              const file = [...e.dataTransfer.files].find((f) => f.type.startsWith('image/'));
              if (file) {
                e.preventDefault();
                addImage(file);
              }
            }}
          />
          <div className="row wrap">
            <button type="button" className="btn small ghost" disabled={phase.name === 'working'} onClick={() => fileRef.current?.click()}>{t('Add photo…')}</button>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) addImage(f); e.target.value = ''; }} />
            {image && (
              <span className="ai-chip small">
                {image.name}
                <button type="button" className="icon" aria-label={t('Remove photo')} onClick={() => setImage(null)}>×</button>
              </span>
            )}
            {settings.provider === 'chrome' && image && <span className="ai-fail small">{t('The on-device model reads text only.')}</span>}
            <span className="spacer" />
            {phase.name === 'working' ? (
              <button type="button" className="btn small" onClick={() => abort.current?.abort()}>{t('Stop')}</button>
            ) : (
              <button type="button" className="btn small primary" disabled={!canSend} onClick={start}>{t('Read specs')}</button>
            )}
          </div>
          {!canSend && phase.name === 'input' && <p className="muted small">{t('Paste text or add a photo to start.')}</p>}

          {phase.name === 'consent' && (
            <div className="ai-consent" role="alertdialog" aria-label={t('Send to the assistant?')}>
              <p className="small">
                {t('This sends {what} to {who}. Nothing else from HoverLab is sent.', {
                  what: [text.trim() && t('the text you pasted'), image && t('the photo')].filter(Boolean).join(t(' and ')),
                  who: providerName,
                })}
              </p>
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
              {phase.progress !== undefined && phase.progress < 1
                ? t('Downloading the on-device model… {p} %', { p: Math.round(phase.progress * 100) })
                : t('Reading the specs…')}
            </p>
          )}
          {phase.name === 'error' && (
            <p className="small ai-fail" role="alert">
              {phase.text}{' '}
              <button type="button" className="btn ghost small" onClick={() => setPhase({ name: 'setup' })}>{t('Assistant settings')}</button>
            </p>
          )}
          {phase.name === 'done' && <DoneSummary result={phase.result} kind={kind} onSwitchKind={(k) => { onSwitchKind(k); setPhase({ name: 'input' }); }} />}
        </>
      )}
    </section>
  );
}

function DoneSummary({ result, kind, onSwitchKind }: { result: ExtractResult; kind: ComponentKind; onSwitchKind: (k: ComponentKind) => void }) {
  const t = useT();
  const marks = Object.values(result.marks);
  const read = marks.filter((m) => m.basis === 'stated' || m.basis === 'converted').length;
  const estimated = marks.filter((m) => m.basis === 'estimated').length;
  const flagged = marks.filter((m) => m.issues.length).length;
  const kept = marks.filter((m) => m.basis === 'kept').length;
  return (
    <div className="small" role="status">
      <p className="ai-summary">
        {read === 0
          ? t('No {kind} specs were found in the source. The form is unchanged.', { kind: t(KIND_LABEL[kind]).toLowerCase() })
          : t('Values read from the source: {n}.', { n: read })}
        {estimated > 0 && ' ' + t('Estimated by HoverLab from size and Kv: {n}.', { n: estimated })}
        {kept > 0 && read > 0 && ' ' + t('Not in the source, previous value kept: {n}.', { n: kept })}
        {' '}
        {flagged > 0 ? <strong className="ai-fail">{t('Failed a physics check: {n}. See the notes under the fields.', { n: flagged })}</strong> : read > 0 && t('All values passed the physics checks.')}
      </p>
      {result.otherKind && result.otherKind !== kind && (
        <p>
          {t('This looks like a part from {tab}, not {here}.', { tab: t(KIND_LABEL[result.otherKind]), here: t(KIND_LABEL[kind]) })}{' '}
          <button type="button" className="btn small" onClick={() => onSwitchKind(result.otherKind!)}>{t('Switch to {tab} and read again', { tab: t(KIND_LABEL[result.otherKind]) })}</button>
        </p>
      )}
      <p className="muted">{t('Check the marked fields, then save. Nothing is saved until you press Save.')}</p>
    </div>
  );
}
