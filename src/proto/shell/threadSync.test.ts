import {test} from 'node:test';
import assert from 'node:assert/strict';
import {threadSync} from './threadSync';

type M = {id: string; text: string; marks?: number};
const a: M[] = [{id: 'm1', text: 'q', marks: 1}], b: M[] = [{id: 'm1', text: 'q', marks: 2}], c: M[] = [{id: 'm1', text: 'q', marks: 3}];

test('a late echo of the chat\'s own older write never replaces what the chat holds now', () => {
  // (live: answering a check wrote the thread twice a moment apart; the first write came back in the same render as the
  // second, the chat took it, wrote it up again, and the two copies traded places until the panel failed)
  const s = threadSync<M>();
  s.wrote(a); s.wrote(b);
  assert.equal(s.takes(a, b), false, 'the first write, arriving late');
  assert.equal(s.takes(JSON.parse(JSON.stringify(a)), b), false, 'the same thread as other objects');
  assert.equal(s.takes([{marks: 1, text: 'q', id: 'm1'}], b), false, 'the same thread with its fields in the server\'s order');
});

test('what the chat did not write is taken: a row the server added, another tab\'s change', () => {
  const s = threadSync<M>();
  s.wrote(a);
  assert.equal(s.takes([...a, {id: 'm2', text: 'a question the server stored with the answer'}], a), true);
  assert.equal(s.takes(c, a), true);
  assert.equal(s.takes(a, a), false);
  assert.equal(s.takes(JSON.parse(JSON.stringify(a)), a), false, 'nothing changed');
});

test('the chat\'s newest write is taken back when the chat has since been handed something older', () => {
  const s = threadSync<M>();
  s.wrote(a); s.wrote(b);
  // the chat took a stale copy from the server (c stands for it) after writing b: when b comes down, b wins
  assert.equal(s.takes(b, c), true);
  assert.equal(s.takes(a, c), false);
});
