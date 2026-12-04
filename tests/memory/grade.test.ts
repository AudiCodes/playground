import {test} from 'node:test';
import assert from 'node:assert/strict';
import {agrees, inAnswer, settle, verdictOf} from '../../convex/memory/grade';

const POINTS = ['the first', 'more gates fit inside T2'];
const ANSWER = 'first one, you can squeeze about 100 gates in before the phase goes, the other only gets 20';

test('eval case 10: a hit whose quoted words are not in the answer becomes a miss', () => {
  const g = settle({points: [{hit: true, quote: 'first one'}, {hit: true, quote: 'far more gates fit inside the coherence time'}], wrong: ''}, POINTS, ANSWER);
  assert.deepEqual(g.points, [{point: 'the first', hit: true, quote: 'first one'}, {point: 'more gates fit inside T2', hit: false}]);
  assert.equal(g.cant, true, 'and since that changes the verdict, it is "I can\'t tell", not a quiet downgrade');
  const same = settle({points: [{hit: true, quote: 'first one'}, {hit: false}], wrong: ''}, POINTS, ANSWER);
  assert.equal(same.cant, undefined);
  assert.equal(verdictOf(same).result, 'partial');
});

test('a full answer with each point quoted is right; his words are kept for the feedback', () => {
  const g = settle({points: [{hit: true, quote: 'First one'}, {hit: true, quote: 'squeeze about 100 gates in before the phase goes'}], wrong: ''}, POINTS, ANSWER);
  assert.deepEqual([verdictOf(g), g.cant, g.points[1].quote], [{result: 'right', contra: false}, undefined, 'squeeze about 100 gates in before the phase goes']);
});

test('the verdict is by rule: every point right, some partly, none not yet, a contradiction is a miss, a side claim changes nothing', () => {
  const v = (hits: (boolean | 'contra')[]) => verdictOf({points: hits.map((h, i) => ({point: POINTS[i], hit: h === true, ...(h === 'contra' && {contra: true})}))});
  assert.deepEqual(v([true, true]), {result: 'right', contra: false});
  assert.deepEqual(v([true, false]), {result: 'partial', contra: false});
  assert.deepEqual(v([false, false]), {result: 'wrong', contra: false});
  assert.deepEqual(v(['contra', true]), {result: 'wrong', contra: true});
  const side = settle({points: [{hit: true, quote: 'first one'}, {hit: true, quote: 'about 100 gates in'}], wrong: 'T2 is not always longer than T1.'}, POINTS, ANSWER);
  assert.deepEqual([verdictOf(side).result, side.wrong], ['right', 'T2 is not always longer than T1.']);
});

test('"I can\'t tell": the grader says it is unsure, or its reply is not readable', () => {
  assert.equal(settle({points: [{hit: false}, {hit: false}], wrong: '', unsure: true}, POINTS, ANSWER).cant, true);
  for (const bad of [null, 'yes', {}, {points: [{hit: true}]}, {points: 'x'}, {points: [null, null]}]) assert.equal(settle(bad, POINTS, ANSWER).cant, true, JSON.stringify(bad));
  assert.equal(settle({points: [{hit: 'true', quote: 'first one'}, {hit: 1}]}, POINTS, ANSWER).points.every((p) => !p.hit), true, 'only a true is a hit');
});

test('a quote is looked for in his answer, case and punctuation aside; a single short word is no proof', () => {
  assert.ok(inAnswer('First one,', ANSWER));
  assert.ok(inAnswer('100', ANSWER));
  assert.ok(!inAnswer('in', ANSWER));
  assert.ok(!inAnswer('', ANSWER));
  assert.ok(!inAnswer('the second one', ANSWER));
  assert.ok(inAnswer('about 2000 gates', 'so divide 80 µs by 40 ns: about 2000 gates.'), 'a quote that stops before the full stop');
  assert.ok(inAnswer('80 \u03bcs by 40 ns', 'so divide 80 \u00b5s by 40 ns: about 2000 gates.'), 'the micro sign and the Greek mu are one letter');
  assert.ok(inAnswer('99.5%', 'it is 99.5% right') && !inAnswer('99.5%', 'it is 99.6% right'));
});

test('the grader agrees with a writer\'s example when it hits the same points', () => {
  const g = settle({points: [{hit: true, quote: 'first one'}, {hit: false}]}, POINTS, ANSWER);
  assert.equal(agrees(g, [true, false]), true);
  assert.equal(agrees(g, [true, true]), false);
  assert.equal(agrees({...g, cant: true}, [true, false]), false);
});
