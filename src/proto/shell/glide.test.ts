import {test} from 'node:test';
import assert from 'node:assert/strict';
import {glide} from './glide';

// a browser with view transitions: the change it is handed runs at its next frame, not at once
const browser = () => {
  let frame = () => {};
  const doc = {startViewTransition: (f: () => void) => { let done = () => {}; const updateCallbackDone = new Promise<void>(r => { done = r; }); frame = () => { f(); done(); }; return {updateCallbackDone}; }};
  return {doc, frame: () => frame()};
};

test('the first message is on screen before its request goes out, though the browser draws the glide a frame later', async () => {
  const b = browser(), seen: string[] = [];
  const sent = (async () => { await glide(() => seen.push('shown as sent'), b.doc, false); seen.push('request'); })();
  await new Promise(r => setTimeout(r, 0));  // a request that fails at once (no key) has failed by now
  b.frame();
  await sent;
  assert.deepEqual(seen, ['shown as sent', 'request']);
});

test('with no view transitions, or with reduced motion, the change happens at once', async () => {
  const seen: string[] = [];
  await glide(() => seen.push('a'), {}, false);
  await glide(() => seen.push('b'), browser().doc, true);
  assert.deepEqual(seen, ['a', 'b']);
});
