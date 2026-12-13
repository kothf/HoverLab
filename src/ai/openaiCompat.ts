// OpenAI-compatible chat completions (OpenRouter, OpenAI, Ollama, LM Studio and others), called
// straight from the browser with the user's own key. No SDK: the API is plain JSON over fetch.

import { AiError, type JsonRequest } from './provider';
import type { AiSettings } from './settings';

export interface OaiMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>;
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

export interface OaiResponse {
  choices: { message: OaiMessage; finish_reason: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

const base = (s: AiSettings) => s.oaiBaseUrl.trim().replace(/\/+$/, '');
const host = (s: AiSettings) => base(s).replace(/^https?:\/\//, '').split('/')[0];

function headers(s: AiSettings): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (s.oaiKey.trim()) h.Authorization = `Bearer ${s.oaiKey.trim()}`;
  // OpenRouter shows the app name on the user's activity page.
  if (s.oaiPreset === 'openrouter') h['X-Title'] = 'HoverLab';
  return h;
}

async function errorFor(s: AiSettings, res: Response): Promise<AiError> {
  let detail = '';
  try {
    const j = (await res.json()) as { error?: { message?: string } | string };
    detail = typeof j.error === 'string' ? j.error : (j.error?.message ?? '');
  } catch {
    /* no JSON body */
  }
  if (res.status === 401) return new AiError({ tpl: '{host} rejected the API key. Check it in Assistant settings.', vars: { host: host(s) } });
  if (res.status === 402) return new AiError({ tpl: '{host} says the account has no credit left.', vars: { host: host(s) } });
  if (res.status === 404) return new AiError({ tpl: '{host} does not know the model “{model}”. Pick another in Assistant settings.', vars: { host: host(s), model: s.oaiModel } });
  if (res.status === 429) return new AiError({ tpl: '{host} is limiting requests. Wait a minute and try again.', vars: { host: host(s) } });
  return new AiError({ tpl: '{host} returned an error ({status}): {detail}', vars: { host: host(s), status: String(res.status), detail: detail.slice(0, 200) || '—' } });
}

/** One chat completion request, with errors turned into one sentence each. */
export async function oaiChat(s: AiSettings, body: Record<string, unknown>, signal?: AbortSignal): Promise<OaiResponse> {
  let res: Response;
  try {
    res = await fetch(`${base(s)}/chat/completions`, { method: 'POST', headers: headers(s), body: JSON.stringify({ model: s.oaiModel.trim(), ...body }), signal });
  } catch (e) {
    if (signal?.aborted) throw new AiError({ tpl: 'Stopped.' }, true);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new AiError({ tpl: 'You are offline. The assistant needs a connection; the calculator still works.' });
    // fetch gives no detail for CORS refusals; local servers are the usual cause.
    throw new AiError({ tpl: 'Could not reach {host}. If it runs on this computer, check that it is started and allows requests from this site (CORS).', vars: { host: host(s) } });
  }
  if (!res.ok) throw await errorFor(s, res);
  return (await res.json()) as OaiResponse;
}

/** The first JSON object in a reply (models without structured output sometimes wrap it in prose or fences). */
export function parseJsonReply(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    const i = text.indexOf('{');
    const j = text.lastIndexOf('}');
    if (i >= 0 && j > i) return JSON.parse(text.slice(i, j + 1));
    throw new SyntaxError('no JSON');
  }
}

export async function oaiJson(s: AiSettings, req: JsonRequest): Promise<unknown> {
  const user: OaiMessage['content'] = [{ type: 'text', text: req.text }];
  if (req.image) user.push({ type: 'image_url', image_url: { url: `data:${req.image.mediaType};base64,${req.image.data}` } });
  const messages: OaiMessage[] = [
    { role: 'system', content: `${req.system}\n\nReply with one JSON object that matches this JSON schema, and nothing else:\n${JSON.stringify(req.schema)}` },
    { role: 'user', content: user },
  ];
  // Not every service or model supports a JSON schema; fall back to plain JSON mode, then to the prompt alone.
  const formats = [{ type: 'json_schema', json_schema: { name: 'answer', schema: req.schema } }, { type: 'json_object' }, null];
  let last: unknown = null;
  for (const fmt of formats) {
    try {
      const res = await oaiChat(s, { messages, max_tokens: 4000, ...(fmt ? { response_format: fmt } : {}) }, req.signal);
      const text = res.choices?.[0]?.message?.content;
      if (typeof text !== 'string') throw new AiError({ tpl: 'The answer could not be read. Try again, or paste less text.' });
      try {
        return parseJsonReply(text);
      } catch {
        throw new AiError({ tpl: 'The answer could not be read. Try again, or paste less text.' });
      }
    } catch (e) {
      last = e;
      // Only a rejected request format is worth retrying in another format.
      if (!(e instanceof AiError) || e.stopped || !/error \(400\)|error \(422\)/.test(e.msg.tpl.replace('{status}', String(e.msg.vars?.status ?? '')))) throw e;
    }
  }
  throw last;
}

/** Model ids the service offers, for the model field's suggestions. */
export async function oaiListModels(s: AiSettings, signal?: AbortSignal): Promise<string[]> {
  const res = await fetch(`${base(s)}/models`, { headers: headers(s), signal });
  if (!res.ok) throw await errorFor(s, res);
  const j = (await res.json()) as { data?: { id: string }[]; models?: { name: string }[] };
  return (j.data?.map((m) => m.id) ?? j.models?.map((m) => m.name) ?? []).sort();
}
