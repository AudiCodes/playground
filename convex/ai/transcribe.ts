// Speech to text for Dictate in browsers whose built-in recognizer does not work (Aside, Brave, Arc, Firefox, Safari).
// The browser records 16 kHz mono WAV and sends it with the same per-request key headers chat uses; nothing is stored.
// OpenAI key: OpenAI's transcription endpoint. OpenRouter key: an audio-input chat model told to transcribe.
// Models and prices checked 2026-11-09 against openrouter.ai/api/v1/models and the OpenAI speech-to-text guide.
import {APICallError} from 'ai';
import {AiError, type Creds} from './core';

export const OPENAI_MODELS = ['gpt-transcribe', 'gpt-4o-mini-transcribe'];
// ~1 s for a 37 s clip, $0.0011 per audio minute; MiMo is the fallback at ~$0.0002 per minute but 3-7 s slower.
export const OPENROUTER_MODELS = ['google/gemini-3.1-flash-lite', 'xiaomi/mimo-v2.6-flash'];
// Five minutes of 16 kHz 16-bit mono WAV is 9.6 MB, 12.8 MB as base64; Convex takes 20 MB per request.
export const MAX_AUDIO_B64 = 13_000_000;

const EMPTY = '<empty>';
const INSTRUCTIONS = `You are a speech-to-text engine. Transcribe the attached audio verbatim, in the language spoken, with normal punctuation. Output only the transcript. If the audio has no speech, output exactly: ${EMPTY}`;

// Models sometimes wrap the transcript in quotes or answer the no-speech marker with trailing noise.
export function cleanTranscript(raw: string) {
  const t = raw.trim();
  if (!t || t.startsWith(EMPTY)) return '';
  return t.replace(/^"([\s\S]*)"$/, '$1').trim();
}

type Fetch = typeof fetch;

async function check(r: Response, url: string): Promise<Response> {
  if (r.ok) return r;
  const responseBody = await r.text().catch(() => '');
  throw new APICallError({message: `HTTP ${r.status}`, url, requestBodyValues: {}, statusCode: r.status, responseBody});
}

async function openai(key: string, wav: Uint8Array, signal: AbortSignal | undefined, f: Fetch) {
  const url = 'https://api.openai.com/v1/audio/transcriptions';
  let last: unknown;
  for (const model of OPENAI_MODELS) {
    const form = new FormData();
    form.append('model', model);
    form.append('response_format', 'json');
    form.append('file', new Blob([wav as BlobPart], {type: 'audio/wav'}), 'dictation.wav');
    try {
      const r = await check(await f(url, {method: 'POST', headers: {Authorization: `Bearer ${key}`}, body: form, signal}), url);
      return ((await r.json()) as {text?: string}).text ?? '';
    } catch (e) {
      last = e;
      // an older account may not have the newest model yet; anything else is not the model's fault
      if (!(APICallError.isInstance(e) && (e.statusCode === 404 || (e.statusCode === 400 && /model/i.test(e.responseBody ?? ''))))) throw e;
    }
  }
  // describe() would name the user's chat model here, so this says what is actually missing
  if (APICallError.isInstance(last) && last.statusCode === 404) throw new AiError(502, 'OpenAI transcription is not available for this key.');
  throw last;
}

async function openrouter(key: string, b64: string, signal: AbortSignal | undefined, f: Fetch) {
  const url = 'https://openrouter.ai/api/v1/chat/completions';
  const r = await check(await f(url, {
    method: 'POST', signal,
    headers: {Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'Playground'},
    body: JSON.stringify({
      model: OPENROUTER_MODELS[0], models: OPENROUTER_MODELS, temperature: 0,
      messages: [
        {role: 'system', content: INSTRUCTIONS},
        {role: 'user', content: [{type: 'input_audio', input_audio: {data: b64, format: 'wav'}}]},
      ],
    }),
  }), url);
  const out = (await r.json()) as {choices?: {message?: {content?: string | null}}[]; error?: {message?: string}};
  if (out.error) throw new AiError(502, `OpenRouter could not transcribe: ${out.error.message ?? 'unknown error'}`);
  return out.choices?.[0]?.message?.content ?? '';
}

export function assertCanTranscribe(c: Creds) {
  if (c.provider === 'anthropic') throw new AiError(400, 'Dictation needs an OpenAI or OpenRouter key. Anthropic does not take audio. Add one in Settings.');
  // its key is the local bridge token, which must never be sent to another host
  if (c.provider === 'claude') throw new AiError(400, 'Dictation needs an OpenAI or OpenRouter key. The Claude subscription does not take audio.');
}

export async function transcribe(c: Creds, b64: string, signal?: AbortSignal, f: Fetch = fetch): Promise<string> {
  assertCanTranscribe(c);
  if (b64.length > MAX_AUDIO_B64) throw new AiError(413, 'That recording is too long. Dictate up to five minutes at a time.');
  const raw = c.provider === 'openai'
    ? await openai(c.key, Uint8Array.from(atob(b64), ch => ch.charCodeAt(0)), signal, f)
    : await openrouter(c.key, b64, signal, f);
  return cleanTranscript(raw);
}
