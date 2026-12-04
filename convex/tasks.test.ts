import {test} from 'node:test';
import assert from 'node:assert/strict';
import {skipMoves} from './tasks';

const t = (id: string, order: number, state: string) => ({_id: id, order, state});

test('skipping the current task locks it and makes the next waiting task current', () => {
  assert.deepEqual(skipMoves([t('a', 0, 'firm'), t('b', 1, 'now'), t('c', 2, 'locked'), t('d', 3, 'locked')], 'b'),
    [{id: 'b', state: 'locked'}, {id: 'c', state: 'now'}]);
});

test('skipping the last task wraps to the earliest waiting one (an earlier skip comes back)', () => {
  assert.deepEqual(skipMoves([t('a', 0, 'locked'), t('b', 1, 'firm'), t('c', 2, 'now')], 'c'),
    [{id: 'c', state: 'locked'}, {id: 'a', state: 'now'}]);
});

test('nothing moves when no other task is waiting, or the task is not current', () => {
  assert.deepEqual(skipMoves([t('a', 0, 'firm'), t('b', 1, 'now')], 'b'), []);
  assert.deepEqual(skipMoves([t('a', 0, 'now'), t('b', 1, 'locked')], 'b'), []);
});
