import {test} from 'node:test';
import assert from 'node:assert/strict';
import {testAfterLesson} from './afterLesson';

const NOW = Date.UTC(2026, 11, 3, 15), MIN = 60_000;
const base = {key: 'test-lesson:L1', level: 1 as const, shown: [], declined: [], boardId: 'B', now: NOW, sessionStart: NOW - 30 * MIN, profile: {often: 'on' as const, recommendTest: true}};

test('a finished lesson offers a test on its source once, as the finished line would', () => {
  assert.equal(testAfterLesson(base), true);
  assert.equal(testAfterLesson({...base, level: 2}), true);
});

test('it keeps to the offer caps: nothing at level 0, with tests not recommended, with suggestions off, or just after a no', () => {
  assert.equal(testAfterLesson({...base, level: 0}), false);
  assert.equal(testAfterLesson({...base, profile: {often: 'on', recommendTest: false}}), false);
  assert.equal(testAfterLesson({...base, profile: {often: 'off', recommendTest: true}}), false);
  assert.equal(testAfterLesson({...base, shown: [{key: 'x', skill: 'lesson-open', at: NOW - 20 * MIN, end: 'declined', endedAt: NOW - 10 * MIN}]}), false, 'a no ten minutes ago');
});

test('it is remembered: not again for a lesson he said no to or was offered on, and never beside a card still up on the source', () => {
  assert.equal(testAfterLesson({...base, declined: ['test-lesson:L1']}), false);
  assert.equal(testAfterLesson({...base, shown: [{key: 'test-lesson:L1', skill: 'test-line', at: NOW - 3 * 60 * MIN, end: 'answered'}]}), false);
  assert.equal(testAfterLesson({...base, shown: [{key: 'test-lesson:L1', skill: 'test-line', at: NOW - MIN, boardId: 'B'}]}), true, 'shown and not answered: still up after a reload');
  assert.equal(testAfterLesson({...base, shown: [{key: 'k', skill: 'test-line', at: NOW - 40 * MIN, boardId: 'B'}]}), false, 'a card standing on this chat');
});
