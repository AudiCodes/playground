import {test} from 'node:test';
import assert from 'node:assert/strict';
import {entryOf, storedEntry, type Entry} from './entry';

test('a new account passes about-you, then the key, then the walk-through, then lands on a whiteboard', () => {
  assert.equal(entryOf({step: 0, done: false}, false), 'about');
  assert.equal(entryOf({step: 1, done: false}, false), 'key');
  assert.equal(entryOf({step: 4, done: false}, false), 'walk');
  assert.equal(entryOf(storedEntry('board'), false), 'board');
});

test('an account left on the old course or plan step, or in the old tour, is not stuck: it lands on a whiteboard', () => {
  for (const step of [2, 3, 5, 6]) assert.equal(entryOf({step, done: false}, false), 'board');
});

test('an account that already has a course is never walked in again, and a finished one stays finished', () => {
  for (const step of [0, 1, 2, 3, 4, 5, 6]) assert.equal(entryOf({step, done: false}, true), 'done');
  for (const step of [0, 3, 6, 8]) assert.equal(entryOf({step, done: true}, false), 'done');
});

test('what is stored reads back as the same place', () => {
  for (const e of ['about', 'key', 'walk', 'board', 'done'] as Entry[]) assert.equal(entryOf(storedEntry(e), false), e);
});

test('an account already past the pages, or finished, never sees the walk-through', () => {
  assert.equal(entryOf(storedEntry('board'), false), 'board');
  assert.equal(entryOf({step: 4, done: true}, false), 'done');
});
