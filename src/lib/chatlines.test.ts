import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readChat, STALLED} from './chatlines';

const enc = new TextEncoder();
// a response that sends `lines` (a number = wait that many ms first) and then stays open without a byte more
const respond = (lines: (object | number)[]) => new Response(new ReadableStream<Uint8Array>({
  async start(c) {
    for (const l of lines) {
      if (typeof l === 'number') await new Promise(r => setTimeout(r, l));
      else c.enqueue(enc.encode(`${JSON.stringify(l)}\n`));
    }
  },
}));
// fetch that honours its signal the way the browser's does
const opening = (res: () => Promise<Response>) => (signal: AbortSignal) => new Promise<Response>((ok, fail) => {
  signal.addEventListener('abort', () => fail(new DOMException('aborted', 'AbortError')), {once: true});
  res().then(ok, fail);
});
const read = (open: (s: AbortSignal) => Promise<Response>, signal = new AbortController().signal) => {
  const pieces: string[] = [];
  return readChat({open, onPiece: s => pieces.push(s), onError: () => {}, signal, stallMs: 100}).then(r => ({...r, pieces}));
};

test('a request that never answers ends in a retryable error instead of waiting forever', async () => {
  const t0 = Date.now();
  await assert.rejects(read(opening(() => new Promise(() => {}))), {message: STALLED});
  assert.ok(Date.now() - t0 < 1000);
});

test('a stream that goes silent mid-answer ends in the same error', async () => {
  await assert.rejects(read(opening(async () => respond([{delta: 'Half'}]))), {message: STALLED});
});

test('wait lines keep a slow answer alive past the stall limit', async () => {
  const r = await read(opening(async () => respond([60, {wait: true}, 60, {wait: true}, 60, {delta: 'Here'}, {done: true, id: 'm1'}])));
  assert.deepEqual(r, {id: 'm1', pieces: ['Here']});
});

test('Stop is still an abort, not a stall error', async () => {
  const ctl = new AbortController();
  setTimeout(() => ctl.abort(), 20);
  await assert.rejects(read(opening(() => new Promise(() => {})), ctl.signal), {name: 'AbortError'});
});

test('an error line is thrown with its message', async () => {
  await assert.rejects(read(opening(async () => respond([{error: 'Your key was rejected.'}]))), {message: 'Your key was rejected.'});
});
