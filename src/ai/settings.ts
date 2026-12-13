// Assistant (AI) settings. Off by default; everything is kept in this browser only.

export type AiProvider = 'off' | 'chrome' | 'anthropic';
export type AiModel = 'claude-opus-5-5' | 'claude-sonnet-5-5' | 'claude-haiku-5-5';

export interface AiSettings {
  provider: AiProvider;
  /** The user's own Anthropic API key. Never leaves this browser except in requests to Anthropic. */
  apiKey: string;
  model: AiModel;
  /** Show what will be sent, and to whom, before each request. */
  askBeforeSend: boolean;
}

export const AI_MODELS: { id: AiModel; label: string; note: string }[] = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', note: 'Most accurate' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', note: 'Faster, about half the price' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', note: 'Fastest and cheapest' },
];

export const DEFAULT_AI: AiSettings = { provider: 'off', apiKey: '', model: 'claude-opus-5-5', askBeforeSend: true };

const KEY = 'hoverlab.ai.v1';

export function loadAiSettings(): AiSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_AI;
    const s = { ...DEFAULT_AI, ...(JSON.parse(raw) as Partial<AiSettings>) };
    if (!['off', 'chrome', 'anthropic'].includes(s.provider)) s.provider = 'off';
    if (!AI_MODELS.some((m) => m.id === s.model)) s.model = DEFAULT_AI.model;
    return s;
  } catch {
    return DEFAULT_AI;
  }
}

export function storeAiSettings(s: AiSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: settings last for this visit only */
  }
}

/** Whether the chosen provider is set up enough to send a request. */
export const aiReady = (s: AiSettings) => s.provider === 'chrome' || (s.provider === 'anthropic' && s.apiKey.trim().length > 0);
