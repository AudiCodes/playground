import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ideaMark} from '../../convex/memory/ideaMark';

const H = 3_600_000;
test('nothing right is Not yet; one right is Once; right again on a later day is Holding', () => {
  assert.deepEqual(ideaMark(undefined, 0), {mark: 'not'});
  assert.equal(ideaMark({last: 'wrong', rightDays: 0, dueAt: 0}, 0).mark, 'not');
  assert.equal(ideaMark({last: 'right', rightDays: 1, dueAt: 9e12, firstRightAt: 0, lastRightAt: 2 * H}, 0).mark, 'once');
  assert.equal(ideaMark({last: 'right', rightDays: 2, dueAt: 9e12}, 0).mark, 'holding');
});
test('a miss is one step down, and Due is Holding whose date has come', () => {
  assert.equal(ideaMark({last: 'dontknow', rightDays: 1, dueAt: 0, lastRightAt: 1}, 0).mark, 'not');
  assert.equal(ideaMark({last: 'wrong', rightDays: 2, dueAt: 0, lastRightAt: 1}, 0).mark, 'once');
  assert.deepEqual(ideaMark({last: 'right', rightDays: 2, dueAt: 5}, 10), {mark: 'holding', due: true});
});
test('the map and the Graph read the same mark as the test result, for every row', async () => {
  const {markOf} = await import('../../src/proto/shell/ideas');
  for (const last of [null, 'right', 'partial', 'wrong', 'dontknow'] as const)
    for (const days of [0, 1, 2, 3])
      for (const dueAt of [5, 50]) {
        const row = {last, rightDays: days, dueAt};
        assert.deepEqual(markOf({days, last, due: dueAt}, 10), ideaMark(row, 10), JSON.stringify(row));
      }
  assert.deepEqual(ideaMark({last: 'wrong', rightDays: 0, dueAt: 50}, 10), {mark: 'not', back: true});
  // (the lesson lined up for a miss, answered right after it)
  const taught = {last: 'wrong' as const, rightDays: 0, dueAt: 50, lastAt: 3, lessonRightAt: 4};
  assert.deepEqual(markOf({days: 0, last: 'wrong', due: 50, lastAt: 3, lessonRight: 4}, 10), ideaMark(taught, 10));
  assert.deepEqual(ideaMark(taught, 10), {mark: 'once'});
});

const D = 24 * H;
test('time shows only as the due notch: Once is due at its date, Holding fades to Once at twice its gap', () => {
  assert.deepEqual(ideaMark({last: 'right', rightDays: 1, dueAt: 3 * D, firstRightAt: 0, lastRightAt: 0}, 2 * D), {mark: 'once'});
  assert.deepEqual(ideaMark({last: 'right', rightDays: 1, dueAt: 3 * D, firstRightAt: 0, lastRightAt: 0}, 4 * D), {mark: 'once', due: true});
  const held = {last: 'right' as const, rightDays: 2, firstRightAt: 0, lastRightAt: 2 * D, dueAt: 9 * D};  // a 7 day gap
  assert.deepEqual(ideaMark(held, 10 * D), {mark: 'holding', due: true});
  assert.deepEqual(ideaMark(held, 16 * D), {mark: 'once', due: true});
});
test('day 15 of a two-week absence: every mark still there, the due ones notched, none dropped below Once', () => {
  const left = 0, back = 15 * D;
  const rows = [
    {last: 'right' as const, rightDays: 1, firstRightAt: left, lastRightAt: left, dueAt: left + 1.5 * D},
    {last: 'right' as const, rightDays: 2, firstRightAt: left - 3 * D, lastRightAt: left, dueAt: left + 7 * D},
    {last: 'right' as const, rightDays: 3, firstRightAt: left - 20 * D, lastRightAt: left, dueAt: left + 21 * D},
    {last: 'wrong' as const, rightDays: 0, dueAt: left + D},
  ];
  assert.deepEqual(rows.map(r => ideaMark(r, back)), [{mark: 'once', due: true}, {mark: 'once', due: true}, {mark: 'holding'}, {mark: 'not'}]);
});
