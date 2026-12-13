// Sends one request to the assistant the user chose and returns JSON that matches a schema.
// There is no HoverLab server: requests go from this browser straight to Anthropic with the
// user's own key, or to Chrome's on-device model.

import type { Msg } from '../i18n';
import type { AiSettings } from './settings';

export interface AiImage {
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
  /** Base64 without the data: prefix. */
  data: string;
}

export interface JsonRequest {
  system: string;
  text: string;
  image?: AiImage | null;
  schema: Record<string, unknown>;
  signal?: AbortSignal;
}

/** A failure the UI can show as one translated sentence. `stopped` means the user pressed Stop. */
export class AiError extends Error {
  constructor(
    public readonly msg: Msg,
    public readonly stopped = false,
  ) {
    super(msg.tpl);
  }
}

// ---------- Chrome built-in model (Prompt API, Gemini Nano on the device) ----------

interface ChromeSession {
  prompt(input: string, opts?: { responseConstraint?: unknown; signal?: AbortSignal }): Promise<string>;
  destroy(): void;
}
interface ChromeLanguageModel {
  availability(opts?: unknown): Promise<'unavailable' | 'downloadable' | 'downloading' | 'available'>;
  create(opts?: unknown): Promise<ChromeSession>;
}
const chromeModel = (): ChromeLanguageModel | null => (globalThis as { LanguageModel?: ChromeLanguageModel }).LanguageModel ?? null;

export type ChromeStatus = 'unsupported' | 'unavailable' | 'downloadable' | 'downloading' | 'available';

export async function chromeStatus(): Promise<ChromeStatus> {
  const lm = chromeModel();
  if (!lm) return 'unsupported';
  try {
    return await lm.availability({ expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] });
  } catch {
    return 'unavailable';
  }
}

async function chromeJson(req: JsonRequest, onProgress?: (share: number) => void): Promise<unknown> {
  const lm = chromeModel();
  if (!lm) throw new AiError({ tpl: 'This browser has no built-in model. Use Chrome 148 or later on a desktop, or an Anthropic API key.' });
  if (req.image) throw new AiError({ tpl: 'The on-device model reads text only. Paste the specs as text, or use an Anthropic API key for photos.' });
  let session: ChromeSession;
  try {
    session = await lm.create({
      initialPrompts: [{ role: 'system', content: req.system }],
      expectedInputs: [{ type: 'text', languages: ['en'] }],
      expectedOutputs: [{ type: 'text', languages: ['en'] }],
      signal: req.signal,
      monitor(m: EventTarget) {
        m.addEventListener('downloadprogress', (e) => onProgress?.((e as unknown as { loaded: number }).loaded));
      },
    });
  } catch (e) {
    if (req.signal?.aborted) throw new AiError({ tpl: 'Stopped.' }, true);
    throw new AiError({ tpl: 'The on-device model could not start: {e}', vars: { e: String(e) } });
  }
  try {
    const out = await session.prompt(req.text, { responseConstraint: req.schema, signal: req.signal });
    return JSON.parse(out);
  } catch (e) {
    if (req.signal?.aborted) throw new AiError({ tpl: 'Stopped.' }, true);
    if (e instanceof SyntaxError) throw new AiError({ tpl: 'The answer could not be read. Try again, or paste less text.' });
    throw new AiError({ tpl: 'The on-device model failed: {e}', vars: { e: String(e) } });
  } finally {
    session.destroy();
  }
}

// ---------- Anthropic Messages API with the user's own key ----------

async function anthropicJson(s: AiSettings, req: JsonRequest): Promise<unknown> {
  // Loaded on first use so the calculator does not download the SDK unless the assistant is used.
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: s.apiKey.trim(), dangerouslyAllowBrowser: true, maxRetries: 1 });
  const content: Array<{ type: 'text'; text: string } | { type: 'image'; source: { type: 'base64'; media_type: AiImage['mediaType']; data: string } }> = [];
  if (req.image) content.push({ type: 'image', source: { type: 'base64', media_type: req.image.mediaType, data: req.image.data } });
  content.push({ type: 'text', text: req.text });
  // Opus and Sonnet re-run a declined request on a fallback model server-side; Haiku has no server-side fallback.
  const fallback = s.model === 'claude-haiku-5-5' ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const };
  try {
    const res = await client.beta.messages.create(
      {
        model: s.model,
        max_tokens: 16000,
        system: req.system,
        messages: [{ role: 'user', content }],
        output_config: { effort: 'low', format: { type: 'json_schema', schema: req.schema } },
        ...fallback,
      },
      { signal: req.signal },
    );
    if (res.stop_reason === 'refusal') throw new AiError({ tpl: 'The model declined this request.' });
    if (res.stop_reason === 'max_tokens') throw new AiError({ tpl: 'The answer was cut off. Paste less text and try again.' });
    const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    try {
      return JSON.parse(text);
    } catch {
      throw new AiError({ tpl: 'The answer could not be read. Try again, or paste less text.' });
    }
  } catch (e) {
    if (e instanceof AiError) throw e;
    if (e instanceof Anthropic.APIUserAbortError || req.signal?.aborted) throw new AiError({ tpl: 'Stopped.' }, true);
    if (e instanceof Anthropic.AuthenticationError) throw new AiError({ tpl: 'Anthropic rejected the API key. Check it in Assistant settings.' });
    if (e instanceof Anthropic.PermissionDeniedError) throw new AiError({ tpl: 'This API key may not use {model}. Pick another model in Assistant settings.', vars: { model: s.model } });
    if (e instanceof Anthropic.RateLimitError) throw new AiError({ tpl: 'Anthropic is limiting requests for this key. Wait a minute and try again.' });
    if (e instanceof Anthropic.APIConnectionError) {
      throw new AiError(typeof navigator !== 'undefined' && navigator.onLine === false ? { tpl: 'You are offline. The assistant needs a connection; the calculator still works.' } : { tpl: 'Could not reach Anthropic. Check the connection and try again.' });
    }
    if (e instanceof Anthropic.APIError) throw new AiError({ tpl: 'Anthropic returned an error ({status}). Try again later.', vars: { status: String(e.status ?? '?') } });
    throw new AiError({ tpl: 'The assistant failed: {e}', vars: { e: String(e) } });
  }
}

/** One structured request to the chosen provider. */
export async function requestJson(s: AiSettings, req: JsonRequest, onProgress?: (share: number) => void): Promise<unknown> {
  if (s.provider === 'chrome') return chromeJson(req, onProgress);
  if (s.provider === 'anthropic') {
    if (!s.apiKey.trim()) throw new AiError({ tpl: 'Add your Anthropic API key in Assistant settings first.' });
    return anthropicJson(s, req);
  }
  throw new AiError({ tpl: 'The assistant is off. Turn it on in Assistant settings.' });
}

/** Checks a key with the smallest possible request. */
export async function testKey(s: AiSettings, signal?: AbortSignal): Promise<void> {
  await anthropicJson(
    { ...s, model: 'claude-haiku-5-5' },
    { system: 'Reply with the JSON object asked for.', text: 'Return {"ok": true}.', schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false }, signal },
  );
}

/** Reads an image file, shrinks it to at most 1568 px on the long side, and returns JPEG base64. */
export async function imageFromFile(file: Blob): Promise<AiImage> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1568 / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const url = canvas.toDataURL('image/jpeg', 0.85);
  return { mediaType: 'image/jpeg', data: url.slice(url.indexOf(',') + 1) };
}
