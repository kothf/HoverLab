import { Fragment, useContext, useEffect, useRef, useState } from 'react';
import type { Library } from '../data/components';
import type { Config, Results } from '../engine/types';
import { ask, newConversation, type Conversation, type Step } from '../ai/ask';
import type { Proposal } from '../ai/buildTools';
import { AiError } from '../ai/provider';
import { aiReady, describeProvider, modelLabel, type AiSettings } from '../ai/settings';
import { checkNumbers } from '../ai/verify';
import { LangContext, tm, useT } from '../i18n';
import { fmtNum } from '../lib/units';
import { AiSettingsForm } from './AiSettings';

interface Turn {
  id: number;
  question: string;
  /** The build the answer was written for. */
  buildKey: string;
  steps: Step[];
  answer?: string;
  pool?: number[];
  proposals: Proposal[];
  applied?: string;
  error?: string;
  working?: boolean;
}

interface Props {
  config: Config;
  results: Results | null;
  library: Library;
  settings: AiSettings;
  onSettings: (s: AiSettings) => void;
  /** A question to send as soon as the panel opens (from an "Ask why" button). */
  pending: { text: string; id: number } | null;
  onApply: (c: Config, title: string) => void;
  onClose: () => void;
}

const SUGGESTIONS = ['What limits this build?', 'Why is the hover throttle where it is?', 'What if I use one more cell?', 'How can I get 3 more minutes of hover?'];

const keyOf = (c: Config) => JSON.stringify(c);

/** The assistant side panel: questions about the current build, answered from engine results. */
export function AskPanel({ config, results, library, settings, onSettings, pending, onApply, onClose }: Props) {
  const t = useT();
  const lang = useContext(LangContext);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [consent, setConsent] = useState<string | null>(null);
  const [setup, setSetup] = useState(!aiReady(settings));
  const [usage, setUsage] = useState({ input: 0, output: 0 });
  const conv = useRef<Conversation>(newConversation());
  const abort = useRef<AbortController | null>(null);
  const consented = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const busy = turns.some((x) => x.working);
  const providerName = describeProvider(settings, t);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('.modal') && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [turns]);

  const send = async (question: string) => {
    if (!results || busy) return;
    if (!aiReady(settings)) {
      setText(question);
      return setSetup(true);
    }
    if (settings.askBeforeSend && !consented.current) {
      setText(question);
      return setConsent(question);
    }
    setConsent(null);
    setText('');
    const id = Date.now();
    const turn: Turn = { id, question, buildKey: keyOf(config), steps: [], proposals: [], working: true };
    setTurns((ts) => [...ts, turn]);
    const update = (p: Partial<Turn>) => setTurns((ts) => ts.map((x) => (x.id === id ? { ...x, ...p } : x)));
    const ctl = new AbortController();
    abort.current = ctl;
    const steps: Step[] = [];
    try {
      const r = await ask({
        settings,
        conv: conv.current,
        question,
        config,
        results,
        library,
        lang,
        signal: ctl.signal,
        onStep: (s) => {
          steps.push(s);
          update({ steps: [...steps] });
        },
      });
      update({ answer: r.answer, pool: r.pool, proposals: r.proposals, working: false });
      setUsage((u) => ({ input: u.input + r.usage.input, output: u.output + r.usage.output }));
    } catch (e) {
      const err = e instanceof AiError ? e : null;
      update({ working: false, error: err?.stopped ? t('Stopped.') : err ? tm(err.msg) : String(e) });
    } finally {
      abort.current = null;
    }
  };

  useEffect(() => {
    if (pending) send(pending.text);
  }, [pending?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = keyOf(config);
  return (
    <aside className="ask-panel" role="complementary" aria-label={t('Ask about this build')}>
      <header className="ask-head">
        <span className="ai-label">✦ {t('Ask about this build')}</span>
        <span className="muted small ask-provider">{settings.provider === 'off' ? t('Assistant is off') : settings.provider === 'chrome' ? t('On this device') : modelLabel(settings)}</span>
        <button className="btn ghost small" onClick={() => setSetup(!setup)} aria-expanded={setup} title={t('Assistant settings')} aria-label={t('Assistant settings')}>⚙</button>
        {turns.length > 0 && (
          <button className="btn ghost small" disabled={busy} onClick={() => { conv.current = newConversation(); setTurns([]); }}>{t('New conversation')}</button>
        )}
        <button className="btn ghost small" onClick={onClose} aria-label={t('Close')}>×</button>
      </header>

      {setup && (
        <div className="ask-setup">
          <AiSettingsForm value={settings} onChange={onSettings} />
          <button className="btn small primary" disabled={!aiReady(settings)} onClick={() => setSetup(false)}>{t('Done')}</button>
        </div>
      )}

      <div className="ask-list" ref={listRef} aria-live="polite">
        {turns.length === 0 && (
          <div className="ask-empty">
            <p className="small muted">{t('Ask why a result is what it is, or what a change would do. Answers quote numbers from the HoverLab engine; numbers it did not compute are greyed out.')}</p>
            <div className="ask-suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="btn small" disabled={!results} onClick={() => send(t(s))}>{t(s)}</button>
              ))}
            </div>
          </div>
        )}
        {turns.map((turn) => {
          const stale = !turn.working && turn.buildKey !== current;
          return (
            <article key={turn.id} className={`ask-turn${stale ? ' stale' : ''}`}>
              <p className="ask-q">{turn.question}</p>
              {turn.steps.length > 0 && (
                <ul className="ask-steps small muted">
                  {turn.steps.map((s, i) => <li key={i}>⚙ {tm(s.msg)}</li>)}
                </ul>
              )}
              {turn.working && (
                <p className="small ai-working" role="status">
                  <span className="ai-spinner" aria-hidden="true" />
                  {t('Thinking…')}
                  <button className="btn ghost small" onClick={() => abort.current?.abort()}>{t('Stop')}</button>
                </p>
              )}
              {turn.error && <p className="small ai-fail" role="alert">{turn.error}</p>}
              {turn.answer && <Answer text={turn.answer} pool={turn.pool ?? []} />}
              {turn.proposals.map((p) => (
                <ProposalCard key={p.id} p={p} applied={turn.applied === p.id} disabled={stale} onApply={() => { onApply(p.config, p.title); setTurns((ts) => ts.map((x) => (x.id === turn.id ? { ...x, applied: p.id } : x))); }} />
              ))}
              {stale && (
                <p className="small muted ask-stale">
                  {t('Written for the previous inputs.')}{' '}
                  <button className="btn ghost small" disabled={busy} onClick={() => send(turn.question)}>{t('Ask again')}</button>
                </p>
              )}
            </article>
          );
        })}
      </div>

      {consent !== null && (
        <div className="ai-consent ask-consent" role="alertdialog" aria-label={t('Send to the assistant?')}>
          <p className="small">{t('This sends your current build (its parts and settings), its results and your question to {who}. Saved designs and custom parts in your library are not sent.', { who: providerName })}</p>
          <div className="row wrap">
            <button className="btn small primary" onClick={() => { consented.current = true; send(consent); }}>{t('Send')}</button>
            <button className="btn small ghost" onClick={() => setConsent(null)}>{t('Cancel')}</button>
            <label className="ai-check small">
              <input type="checkbox" checked={!settings.askBeforeSend} onChange={(e) => onSettings({ ...settings, askBeforeSend: !e.target.checked })} />
              <span>{t("Don't ask again")}</span>
            </label>
          </div>
        </div>
      )}

      <form className="ask-input" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send(text.trim()); }}>
        <textarea
          ref={inputRef}
          rows={2}
          value={text}
          aria-label={t('Your question')}
          placeholder={results ? t('Ask about this build…') : t('Fix the inputs first; the assistant needs valid results.')}
          disabled={!results}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              if (text.trim()) send(text.trim());
            }
          }}
        />
        <button className="btn small primary" type="submit" disabled={!text.trim() || busy || !results}>{t('Ask')}</button>
      </form>
      {usage.input + usage.output > 0 && (
        <p className="muted small ask-usage">{t('Tokens this session: {i} in, {o} out', { i: usage.input.toLocaleString(), o: usage.output.toLocaleString() })}</p>
      )}
    </aside>
  );
}

/** Renders an answer: paragraphs, "- " bullets, **bold**, and every number marked by whether the engine produced it. */
export function Answer({ text, pool }: { text: string; pool: number[] }) {
  const t = useT();
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((part, i) => {
      const bold = part.startsWith('**') && part.endsWith('**');
      const body = bold ? part.slice(2, -2) : part;
      const segs = checkNumbers(body, pool).map((g, j) =>
        g.unverified ? (
          <span key={j} className="ai-unverified" title={t('Not from a HoverLab calculation')}>{g.text}</span>
        ) : g.verified ? (
          <span key={j} className="ai-num" title={t('From the HoverLab engine')}>{g.text}</span>
        ) : (
          <Fragment key={j}>{g.text}</Fragment>
        ),
      );
      return bold ? <strong key={i}>{segs}</strong> : <Fragment key={i}>{segs}</Fragment>;
    });
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="ask-a" dir="auto">
      {blocks.map((b, i) => {
        const lines = b.split('\n');
        if (lines.every((l) => /^\s*[-•*]\s+/.test(l)))
          return <ul key={i}>{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*[-•*]\s+/, ''))}</li>)}</ul>;
        return <p key={i}>{inline(b)}</p>;
      })}
    </div>
  );
}

function ProposalCard({ p, applied, disabled, onApply }: { p: Proposal; applied: boolean; disabled: boolean; onApply: () => void }) {
  const t = useT();
  const [gone, setGone] = useState(false);
  if (gone) return null;
  const a = p.before;
  const b = p.after;
  const row = (label: string, x: number | null, y: number | null, unit: string, d = 1) => {
    const raw = x != null && y != null ? y - x : null;
    const diff = raw != null && Math.abs(raw) < 10 ** -d / 2 ? 0 : raw;
    return (
      <tr key={label}>
        <th scope="row">{t(label)}</th>
        <td>{x == null ? '—' : `${fmtNum(x, d)} ${t(unit)}`}</td>
        <td>→ {y == null ? '—' : `${fmtNum(y, d)} ${t(unit)}`}</td>
        <td className={!diff ? 'muted' : ''}>{diff == null ? '' : `${diff > 0 ? '+' : ''}${fmtNum(diff, d)}`}</td>
      </tr>
    );
  };
  const newWarn = b.warnings.filter((w) => !a.warnings.some((x) => x.code === w.code));
  const cleared = a.warnings.filter((w) => !b.warnings.some((x) => x.code === w.code));
  return (
    <div className="ask-proposal">
      <p className="small"><strong>{p.title}</strong> · {p.reason}</p>
      <table className="small">
        <caption className="sr-only">{t('Effect computed by the HoverLab engine')}</caption>
        <tbody>
          {row('Hover time', a.hover ? a.hoverTime : null, b.hover ? b.hoverTime : null, 'min')}
          {row('Thrust / weight', a.thrustToWeight, b.thrustToWeight, ': 1', 2)}
          {row('All-up weight', a.auw, b.auw, 'g', 0)}
          {row('Hover throttle', a.hover ? a.hover.throttle * 100 : null, b.hover ? b.hover.throttle * 100 : null, '%', 0)}
          {row('Full-throttle current per motor', a.max.motorCurrent, b.max.motorCurrent, 'A')}
        </tbody>
      </table>
      {newWarn.map((w) => <p key={w.code} className="small check-issue">⚠ {tm(w)}</p>)}
      {cleared.map((w) => <p key={w.code} className="small ai-ok">✓ {t('Clears: {w}', { w: tm(w) })}</p>)}
      <p className="muted small">{t('Numbers computed by the HoverLab engine.')}</p>
      <div className="row">
        {applied ? (
          <span className="small ai-ok">{t('Applied. Use Undo in the message at the bottom to go back.')}</span>
        ) : (
          <>
            <button className="btn small primary" disabled={disabled} onClick={onApply}>{t('Apply to my build')}</button>
            <button className="btn small ghost" onClick={() => setGone(true)}>{t('Discard')}</button>
          </>
        )}
      </div>
    </div>
  );
}
