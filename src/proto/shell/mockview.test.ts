import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mockMeta, scoreLine, sittingsOf, type Sitting} from './mockview';

const s = (over: Partial<Sitting>): Sitting => ({_id: 'm', subjectId: 'a', state: 'done', createdAt: 1, total: 10, ...over});

test('a test with no sittings shows nothing beside its mock test', () => {
  assert.equal(mockMeta([], 'a'), undefined);
  assert.equal(mockMeta([s({subjectId: 'b', right: 3})], 'a'), undefined);
});

test('what is happening now comes before the last score', () => {
  const done = s({right: 7, finishedAt: 5});
  assert.equal(mockMeta([done], 'a'), '7/10');
  assert.equal(mockMeta([done, s({state: 'failed', createdAt: 6})], 'a'), 'Not made');
  assert.equal(mockMeta([done, s({state: 'ready', createdAt: 6})], 'a'), 'Ready');
  assert.equal(mockMeta([done, s({state: 'ready', createdAt: 6, startedAt: 7})], 'a'), 'Started');
  assert.equal(mockMeta([done, s({state: 'writing', createdAt: 6})], 'a'), 'Writing…');
});

test('past sittings are kept, newest first, with their scores', () => {
  const {past} = sittingsOf([s({_id: 'old', right: 4, finishedAt: 2}), s({_id: 'new', right: 9, finishedAt: 8}), s({_id: 'other', subjectId: 'b'})], 'a');
  assert.deepEqual(past.map(m => [m._id, scoreLine(m)]), [['new', '9 of 10 right'], ['old', '4 of 10 right']]);
});
