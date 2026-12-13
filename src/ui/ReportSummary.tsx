import { useContext, useState } from 'react';
import { requestJson } from '../ai/provider';
import { summaryInput, summaryPool, summaryPrompt, summarySchema } from '../ai/reportSummary';
import type { Config, Results } from '../engine/types';
import { LangContext, useT } from '../i18n';
import { AiTextBoxButton } from './AiTextBox';
import { Answer } from './AskPanel';
import { useAi } from './context';

const LANG_NAME = { en: 'English', ru: 'Russian', he: 'Hebrew' } as const;

/** "Write a summary": a short assistant-written overview for the printed report, numbers checked. */
export function ReportSummary({ config, results }: { config: Config; results: Results }) {
  const t = useT();
  const ai = useAi();
  const lang = useContext(LangContext);
  const [out, setOut] = useState<{ text: string; pool: number[]; key: string } | null>(null);
  if (!ai || ai.settings.provider === 'off') return null;
  const key = JSON.stringify(config);
  const write = async (signal: AbortSignal, onProgress: (p: number) => void) => {
    const input = summaryInput(config, results);
    const raw = (await requestJson(ai.settings, { system: summaryPrompt(LANG_NAME[lang]), text: JSON.stringify(input), schema: summarySchema, signal }, onProgress)) as { summary?: unknown; points?: unknown };
    const points = Array.isArray(raw?.points) ? raw.points.filter((p): p is string => typeof p === 'string') : [];
    const text = [typeof raw?.summary === 'string' ? raw.summary.trim() : '', points.map((p) => `- ${p}`).join('\n')].filter(Boolean).join('\n\n');
    setOut({ text, pool: summaryPool(input), key });
  };
  const stale = out != null && out.key !== key;
  return (
    <div className={`card report-summary${out ? '' : ' no-print'}`}>
      <h3>{t('Summary')}</h3>
      {out && (
        <div className={stale ? 'stale-results' : undefined}>
          <Answer text={out.text} pool={out.pool} />
          <p className="muted small">
            {stale ? t('Written for the previous inputs.') : t('Written by the assistant from the engine results. Greyed numbers did not come from the engine.')}
          </p>
        </div>
      )}
      <AiTextBoxButton label={out ? (stale ? t('Write it again') : t('Rewrite')) : t('Write a summary for the report')} working={t('Writing the summary…')} what={t('your build and its results')} run={write} />
    </div>
  );
}
