// Assistant (AI) settings. Off by default; everything is kept in this browser only.

export type AiProvider = 'off' | 'chrome' | 'anthropic' | 'openai';
export type OaiPreset = 'openrouter' | 'openai' | 'ollama' | 'lmstudio' | 'custom';

export interface AiSettings {
  provider: AiProvider;
  /** The user's own Anthropic API key. Never leaves this browser except in requests to Anthropic. */
  apiKey: string;
  /** Claude model id: one of AI_MODELS, or any id the user types. */
  model: string;
  /** OpenAI-compatible service (OpenRouter, OpenAI, Ollama, LM Studio or any other). */
  oaiPreset: OaiPreset;
  oaiBaseUrl: string;
  oaiKey: string;
  oaiModel: string;
  /** Show what will be sent, and to whom, before each request. */
  askBeforeSend: boolean;
}

export const AI_MODELS: { id: string; label: string; note: string }[] = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', note: 'Most accurate' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', note: 'Faster, about half the price' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', note: 'Fastest and cheapest' },
  { id: 'claude-fable-5-2', label: 'Claude Fable 5.2', note: 'Most capable, highest price' },
];

export const OAI_PRESETS: Record<OaiPreset, { label: string; baseUrl: string; model: string; keyNeeded: boolean; keyUrl?: string; note?: string }> = {
  openrouter: { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-5', keyNeeded: true, keyUrl: 'https://openrouter.ai/settings/keys', note: 'One key for hundreds of models from many companies.' },
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-5', keyNeeded: true, keyUrl: 'https://platform.openai.com/api-keys' },
  ollama: { label: 'Ollama (on this computer)', baseUrl: 'http://localhost:11434/v1', model: 'qwen3:8b', keyNeeded: false, note: 'Start Ollama with OLLAMA_ORIGINS set to this site, or the browser blocks the requests.' },
  lmstudio: { label: 'LM Studio (on this computer)', baseUrl: 'http://localhost:1234/v1', model: '', keyNeeded: false, note: 'Turn on the local server and CORS in LM Studio.' },
  custom: { label: 'Other OpenAI-compatible service', baseUrl: '', model: '', keyNeeded: false },
};

export const DEFAULT_AI: AiSettings = {
  provider: 'off',
  apiKey: '',
  model: 'claude-opus-5-5',
  oaiPreset: 'openrouter',
  oaiBaseUrl: OAI_PRESETS.openrouter.baseUrl,
  oaiKey: '',
  oaiModel: OAI_PRESETS.openrouter.model,
  askBeforeSend: true,
};

const KEY = 'hoverlab.ai.v1';

export function loadAiSettings(): AiSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_AI;
    const s = { ...DEFAULT_AI, ...(JSON.parse(raw) as Partial<AiSettings>) };
    if (!['off', 'chrome', 'anthropic', 'openai'].includes(s.provider)) s.provider = 'off';
    if (!(s.oaiPreset in OAI_PRESETS)) s.oaiPreset = 'custom';
    if (typeof s.model !== 'string' || !s.model.trim()) s.model = DEFAULT_AI.model;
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
export function aiReady(s: AiSettings): boolean {
  if (s.provider === 'chrome') return true;
  if (s.provider === 'anthropic') return s.apiKey.trim().length > 0 && s.model.trim().length > 0;
  if (s.provider === 'openai') return /^https?:\/\//.test(s.oaiBaseUrl.trim()) && s.oaiModel.trim().length > 0 && (!OAI_PRESETS[s.oaiPreset].keyNeeded || s.oaiKey.trim().length > 0);
  return false;
}

export const modelLabel = (s: AiSettings) =>
  s.provider === 'anthropic' ? (AI_MODELS.find((m) => m.id === s.model)?.label ?? s.model) : s.provider === 'openai' ? s.oaiModel : '';

/** "Anthropic (Claude Opus 5.5)", "OpenRouter (openai/gpt-5)", … for consent messages. */
export function describeProvider(s: AiSettings, t: (en: string) => string): string {
  if (s.provider === 'chrome') return t('the on-device model in Chrome (nothing leaves this computer)');
  if (s.provider === 'anthropic') return `Anthropic (${modelLabel(s)})`;
  if (s.provider === 'openai') {
    const p = OAI_PRESETS[s.oaiPreset];
    const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(s.oaiBaseUrl);
    const name = s.oaiPreset === 'custom' ? s.oaiBaseUrl.replace(/^https?:\/\//, '').split('/')[0] : t(p.label);
    return `${name} (${s.oaiModel})${local ? ' ' + t('(stays on this computer)') : ''}`;
  }
  return '';
}

/** Whether the chosen model can read photos (best effort: unknown models are tried). */
export const visionLikely = (s: AiSettings) => s.provider === 'anthropic' || s.provider === 'openai';
