// npx tsx --test convex/ai/transcribe.test.ts
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {APICallError} from 'ai';
import {cleanTranscript, transcribe, OPENROUTER_MODELS, MAX_AUDIO_B64} from './transcribe';
import {AiError, describe} from './core';

const KEY = 'sk-or-v1-test-not-real';
const wav = btoa('RIFF....WAVEfmt ');

type Seen = {url: string; init: RequestInit};
const fake = (replies: Response[], seen: Seen[] = []) => (async (url: string, init: RequestInit) => {
  seen.push({url, init});
  return replies.shift()!;
}) as unknown as typeof fetch;

test('the no-speech marker and wrapping quotes come out', () => {
  assert.equal(cleanTranscript('<empty>'), '');
  assert.equal(cleanTranscript('<empty>00:00'), '');
  assert.equal(cleanTranscript('  "Hello there."\n'), 'Hello there.');
  assert.equal(cleanTranscript('Hello there.'), 'Hello there.');
});

test('OpenRouter: audio goes as input_audio wav, key only in the Authorization header', async () => {
  const seen: Seen[] = [];
  const text = await transcribe({provider: 'openrouter', key: KEY, model: 'x'}, wav, undefined,
    fake([Response.json({choices: [{message: {content: 'Ten minutes a day.'}}]})], seen));
  assert.equal(text, 'Ten minutes a day.');
  const body = JSON.parse(seen[0].init.body as string);
  assert.deepEqual(body.models, OPENROUTER_MODELS);
  assert.deepEqual(body.messages[1].content[0], {type: 'input_audio', input_audio: {data: wav, format: 'wav'}});
  assert.ok(!JSON.stringify(body).includes(KEY));
  assert.equal((seen[0].init.headers as Record<string, string>).Authorization, `Bearer ${KEY}`);
});

test('OpenAI: falls back to the older model when the newest is unknown to the account', async () => {
  const seen: Seen[] = [];
  const text = await transcribe({provider: 'openai', key: 'sk-test', model: 'x'}, wav, undefined,
    fake([new Response('{"error":{"message":"The model does not exist"}}', {status: 404}), Response.json({text: 'Hi.'})], seen));
  assert.equal(text, 'Hi.');
  assert.deepEqual(seen.map(s => (s.init.body as FormData).get('model')), ['gpt-transcribe', 'gpt-4o-mini-transcribe']);
});

test('a rejected key reads like every other AI call, with the key redacted', async () => {
  const c = {provider: 'openrouter' as const, key: KEY, model: 'x'};
  const err = await transcribe(c, wav, undefined, fake([new Response(`bad key ${KEY}`, {status: 401})])).catch(e => e);
  assert.ok(APICallError.isInstance(err));
  const d = describe(err, c);
  assert.equal(d.status, 401);
  assert.equal(d.code, 'key_rejected');
  assert.ok(!d.message.includes(KEY));
});

test('an Anthropic key gets a clear message instead of a provider error', async () => {
  const err = await transcribe({provider: 'anthropic', key: 'sk-ant-x', model: 'x'}, wav, undefined, fake([])).catch(e => e);
  assert.ok(err instanceof AiError);
  assert.match(err.message, /OpenAI or OpenRouter key/);
});

test('an over-long recording is refused before any call', async () => {
  const err = await transcribe({provider: 'openrouter', key: KEY, model: 'x'}, 'A'.repeat(MAX_AUDIO_B64 + 1), undefined, fake([])).catch(e => e);
  assert.ok(err instanceof AiError);
  assert.equal(err.status, 413);
});

test('OpenAI with neither transcription model says so, not the chat model', async () => {
  const nf = () => new Response('{"error":{"message":"The model does not exist"}}', {status: 404});
  const err = await transcribe({provider: 'openai', key: 'sk-test', model: 'gpt-6.1-sol'}, wav, undefined, fake([nf(), nf()])).catch(e => e);
  assert.ok(err instanceof AiError);
  assert.match(err.message, /transcription is not available/);
});
