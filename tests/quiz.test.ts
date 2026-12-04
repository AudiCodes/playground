import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lessonCount, toAtom, Lesson, MAX_LESSONS} from '../convex/ai/quiz';
import {asAction} from '../src/proto/shell/actions';

const lesson = (over: Record<string, unknown> = {}) => Lesson.parse({
  title: 'Human data or robot data', rule: 'Ask who made the motion. A person makes human data. A robot makes robot data.',
  terms: [{term: 'VLA', meaning: 'vision language action model'}],
  pairs: [{subject: 'a cup lift', differs_in: 'who lifts it', a: {case: 'A person lifts a cup.', verdict: 'Human Data'}, b: {case: 'A robot arm lifts a cup.', verdict: 'robot data'}}],
  questions: [{q: 'A glove records a hand folding a shirt. Which is it, and why?', must_include: ['human data', 'a person makes the motion'], variants: [{q: 'A tracker on a wrist?', must_include: ['human data']}]}],
  practice: Array.from({length: 10}, (_, i) => ({q: `case ${i}`, answer: i % 2 ? 'human data' : 'ROBOT DATA', ...(i < 4 && {must_include: ['x']})})),
  ...over,
});

test('a written lesson becomes a drill atom with verdicts matched to the planned classes', () => {
  const got = toAtom('t1', ['human data', 'robot data'], lesson());
  assert.ok('atom' in got);
  assert.equal(got.atom.pairs[0].a.verdict, 'human data');
  assert.deepEqual([...new Set(got.atom.practice.map(p => p.answer))].sort(), ['human data', 'robot data']);
  assert.deepEqual(got.atom.terms, {VLA: 'vision language action model'});
  assert.equal(got.atom.id, 't1');
});
test('a lesson that cannot be served is refused with a reason', () => {
  const samePair = lesson({pairs: [{subject: 's', differs_in: 'd', a: {case: 'a', verdict: 'human data'}, b: {case: 'b', verdict: 'human data'}}]});
  assert.match((toAtom('t1', ['human data', 'robot data'], samePair) as {error: string}).error, /no example pair/);
  const offKey = lesson({practice: Array.from({length: 10}, (_, i) => ({q: `c${i}`, answer: i < 5 ? 'human data' : 'something else'}))});
  assert.match((toAtom('t1', ['human data', 'robot data'], offKey) as {error: string}).error, /too few practice/);
  assert.match((toAtom('t1', ['human data', 'robot data'], lesson({practice: Array.from({length: 9}, (_, i) => ({q: `c${i}`, answer: i % 2 ? 'human data' : 'robot data'}))})) as {error: string}).error, /at least 10/);
});
test('the number of lessons follows the amount read, or what was asked', () => {
  assert.equal(lessonCount(3000), 2); assert.equal(lessonCount(36_000), 3); assert.equal(lessonCount(200_000), 4);
  assert.equal(lessonCount(3000, 5), 5); assert.equal(lessonCount(3000, 99), MAX_LESSONS);
});
test('the make_test action keeps only a sane page range and size', () => {
  assert.deepEqual(asAction({do: 'make_test', source: 'paper', first: 1, last: 11, junk: 1}), {do: 'make_test', source: 'paper', first: 1, last: 11});
  assert.deepEqual(asAction({do: 'make_test', source: 'chat', first: 5, last: 2, count: 40}), {do: 'make_test', source: 'whiteboard', first: 5});
  assert.deepEqual(asAction({do: 'make_test', source: 'elsewhere', focus: ' scaling law '}), {do: 'make_test', source: 'whiteboard', focus: 'scaling law'});
});
