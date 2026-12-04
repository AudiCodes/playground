import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fsrsReview, ratingOf, shadowLog, unaidedNext, type Fsrs, type Rating} from '../../convex/memory/shadow';
import {computeMastery, DAY as D, type EvidenceIn} from '../../convex/memory/mastery';

const T = 1_800_000_000_000 - (1_800_000_000_000 % D);
let n = 0;
const ev = (day: number, p: Partial<EvidenceIn> = {}): EvidenceIn => ({_id: `e${String(n++).padStart(4, '0')}`, nodeId: 'N', weight: 1, result: 'right', at: T + day * D, source: 'check', form: 'tap', ...p});
const typed = (day: number, p: Partial<EvidenceIn> = {}) => ev(day, {form: 'words', graded: 'grader', ...p});
/** each review taken on its due date, as the research's own check ran it */
const onTime = (ratings: Rating[]) => { let card: Fsrs = null, at = T; return ratings.map((g) => { const r = fsrsReview(card, g, at); card = r.card; at += r.days * D; return r.days; }); };

test('FSRS-6 defaults give the intervals the research measured with py-fsrs (deep/02-fsrs-check.py)', () => {
  assert.deepEqual(onTime([3, 3, 3, 3, 3]), [2, 11, 46, 163, 497], 'good every time');
  assert.deepEqual(onTime([2, 2, 2, 2]), [1, 3, 7, 12], 'hard every time');
  assert.deepEqual(onTime([3, 3, 3, 1, 3, 3]), [2, 11, 46, 3, 8, 19], 'a lapse at the fourth review');
});

test('a check answer maps to a rating: a full typed answer is good, any other right answer hard, a miss or "I don\'t know" again', () => {
  assert.deepEqual([ratingOf(typed(1)), ratingOf(ev(1)), ratingOf(typed(1, {result: 'partial'})), ratingOf(typed(1, {graded: 'self'})), ratingOf(ev(1, {result: 'wrong'})), ratingOf(ev(1, {result: 'dontknow'}))], [3, 2, 2, 2, 1, 1]);
});

test('the shadow log says, per answer, where the idea was put and where each unused policy would have put it', () => {
  const rows = [ev(1), ev(2.5, {source: 'used', weight: 0}), typed(4), ev(8, {source: 'implicit', weight: 0}), ev(11), ev(12, {result: 'skip'}), ev(13, {tag: 'slip', result: 'wrong'})];
  const log = shadowLog(rows, T);
  assert.equal(log.length, 3, 'one entry per answer that counted: not the shadow rows, the skip or the slip');
  assert.deepEqual(log.map((r) => r.result), ['right', 'right', 'right']);
  assert.deepEqual(log[0], {at: T + D, result: 'right', gap: 1.7, ifKeyPoints: 1.7, ifUse: 1.7, fsrs: 1});
  assert.deepEqual([log[1].gap, log[1].ifUse], [4.6, 4.5], 'his own use counted on day 2.5 makes the day 4 answer an early one, so it earns a little less');
  assert.equal(log[1].ifKeyPoints, log[1].gap, 'the key point came later, so nothing differs yet');
  assert.deepEqual([log[2].gap, log[2].ifKeyPoints, log[2].ifUse], [7, 7, 6.8], 'a tap stops at the 7 day rung either way');
  assert.deepEqual(log.map((r) => r.fsrs), [1, 8, 18], 'FSRS on the same three answers: hard, good, hard');
});

test('a replay with the shadow rows and without them gives the same state: they are logged, never applied', () => {
  const rows = [ev(1), ev(2.5, {source: 'used', weight: 0}), typed(4), ev(8, {source: 'implicit', weight: 0}), ev(11), ev(20, {result: 'wrong'})];
  const [on] = computeMastery(rows, new Map([['node:N', T]])), [off] = computeMastery(rows.filter((r) => r.source === 'check'), new Map([['node:N', T]]));
  assert.ok(on.would > 0);
  assert.deepEqual({...on, would: 0}, {...off, would: 0});
});

test('the unaided-next rate: of ideas missed or first asked, the share right the next time', () => {
  const a = [ev(1, {result: 'wrong'}), ev(2), ev(9)], b = [ev(1), ev(3, {result: 'dontknow'}), ev(4, {result: 'wrong'}), ev(5, {result: 'skip'}), ev(6, {source: 'used', weight: 0})], c = [ev(1)];
  assert.deepEqual(unaidedNext([a, b, c]), {afterMiss: {of: 2, right: 1}, afterFirst: {of: 2, right: 1}});
  assert.deepEqual(unaidedNext([[ev(1, {result: 'wrong'}), ev(2, {tag: 'retest'}), ev(3, {result: 'wrong'})]]), {afterMiss: {of: 1, right: 0}, afterFirst: {of: 1, right: 0}}, '"asked another way" is not the next time');
  assert.deepEqual(unaidedNext([]), {afterMiss: {of: 0, right: 0}, afterFirst: {of: 0, right: 0}});
});
