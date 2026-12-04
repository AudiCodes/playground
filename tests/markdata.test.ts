import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findQuote, MAX_MARKS, occurrence, withMark, withNote, withoutMark, type Mark} from '../src/proto/shell/markdata';

const mark = (id: string, note = ''): Mark => ({id, on: 'p1', quote: 'q', note, at: 1});

test('a quote is found whatever the white space between its words', () => {
  assert.equal(findQuote('Does large-scale\n egocentric  human pretraining', 'large-scale egocentric human'), 4);
  assert.equal(findQuote('ab cd', 'abcd'), 0);
  assert.equal(findQuote('ab cd', 'xyz'), -1);
  assert.equal(findQuote('anything', '   '), -1);
});
test('the nth occurrence is found, and counted back from where a selection starts', () => {
  const text = 'the hand and the arm and the hand';
  assert.equal(findQuote(text, 'the hand', 0), 0);
  assert.equal(findQuote(text, 'the hand', 1), 19);
  assert.equal(findQuote(text, 'the hand', 2), -1);
  assert.equal(occurrence(text, 'the hand', 0), 0);
  assert.equal(occurrence(text, 'the hand', 19), 1);
});
test('marks are added newest last up to the cap, edited and removed', () => {
  let all: Mark[] = [];
  for (let i = 0; i < MAX_MARKS + 5; i++) all = withMark(all, mark(`m${i}`));
  assert.equal(all.length, MAX_MARKS); assert.equal(all[0].id, 'm5');
  all = withNote(all, 'm6', 'x'.repeat(5000));
  assert.equal(all.find(m => m.id === 'm6')!.note.length, 2000);
  assert.equal(withoutMark(all, 'm6').length, MAX_MARKS - 1);
  assert.equal(withMark([mark('a', 'old')], mark('a', 'new')).length, 1);
});

import {liveMarks, spanOf} from '../src/proto/shell/markdata';
test('a quote maps back to its place in the raw text, whatever the white space', () => {
  const text = 'Found a  scaling\nlaw using 20,000 hrs';
  assert.deepEqual(spanOf(text, 'scaling law'), [9, 20]);
  assert.equal(text.slice(9, 20), 'scaling\nlaw');
  assert.deepEqual(spanOf('ab ab ab', 'ab', 2), [6, 8]);
  assert.equal(spanOf(text, 'missing'), null);
});
test('marks whose target is gone are dropped', () => {
  const all: Mark[] = [{id: '1', on: 'a', quote: '', note: '', at: 1}, {id: '2', on: 'b', quote: '', note: '', at: 1}];
  assert.deepEqual(liveMarks(all, on => on === 'b').map(m => m.id), ['2']);
});
