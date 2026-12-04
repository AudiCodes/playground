import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stampVideo} from './markdata';
import {keptNotes} from './notes';

test('an emptied note, or one never typed in, is not stored; the rest keep their order', () => {
  const a = {id: 'a', x: 10, y: 20, text: 'ATP'}, b = {id: 'b', x: 1, y: 2, text: '  '}, c = {id: 'c', x: 5, y: 5, text: 'NADH'};
  assert.deepEqual(keptNotes([a, b, c]), [a, c]);
  assert.deepEqual(keptNotes([]), []);
});

test('a note made beside a video keeps where the video was, once, so the note can be opened at that moment', () => {
  const old = {id: 'a', on: 'm1', quote: 'x', note: 'first', at: 1};
  const made = stampVideo([old], [old, {id: 'b', on: 'm2', quote: 'y', note: '', at: 2}], {src: 'ECWC-YlAk1o', t: 187.6});
  assert.deepEqual(made[1].video, {src: 'ECWC-YlAk1o', t: 187});
  assert.equal(made[0].video, undefined, 'an older note is not given a time it was not made at');
  // writing its words later, with the video elsewhere, does not move it
  const later = stampVideo(made, made.map(m => (m.id === 'b' ? {...m, note: 'why the latent matters'} : m)), {src: 'ECWC-YlAk1o', t: 400});
  assert.deepEqual(later[1].video, {src: 'ECWC-YlAk1o', t: 187});
  // with no video open, or one not started, nothing is added
  assert.equal(stampVideo([], [{id: 'c', on: 'm', quote: 'z', note: '', at: 3}], null)[0].video, undefined);
});
