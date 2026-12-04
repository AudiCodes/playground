// node --import jiti/register --test src/drill/engine.test.ts
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {isCold, nextStep, restartKey, reteachPairs, reviewStep, gradeTarget, verdictOf, type Atom, type Row} from './engine';

const topic = JSON.parse(readFileSync(`${homedir()}/learning/world-models/topic.json`, 'utf8'));
const a1: Atom = topic.atoms[0];
const a3: Atom = topic.atoms.find((a: Atom) => a.id === 'a3');

let t = 0;
const row = (item: string, result: Row['result']): Row => ({item, result, at: ++t});
const pairs = (a: Atom) => a.pairs.map((_, i) => row(`${a.id}:pair${i}`, 'right'));

test('a fresh task opens on the first worked pair', () => {
  const {step} = nextStep(a1, []);
  assert.equal(step.kind, 'lesson');
  assert.equal(step.kind === 'lesson' && step.idx, 0);
});

test('after the pairs comes q0 cold, a miss queues the retry with the rule shown', () => {
  const rows = pairs(a1);
  const s1 = nextStep(a1, rows).step;
  assert.ok(s1.kind === 'question' && s1.phase === 'first' && s1.idx === 0 && isCold(s1));
  const s2 = nextStep(a1, [...rows, row('a1:q0', 'wrong')]).step;
  assert.ok(s2.kind === 'question' && s2.phase === 'retry' && s2.idx === 0 && s2.rule && !isCold(s2));
  const s3 = nextStep(a1, [...rows, row('a1:q0', 'wrong'), row('a1:q0', 'right')]).step;
  assert.ok(s3.kind === 'question' && s3.phase === 'again' && s3.idx === 0, 'a right retry brings the missed one back cold');
});

test('a missed question owes its variant after practice, and all right ends firm', () => {
  const rows = [...pairs(a1), row('a1:q0', 'wrong'), row('a1:q0', 'right'), row('a1:q0', 'right')];
  for (let i = 1; i < a1.questions.length; i++) rows.push(row(`a1:q${i}`, 'right'));
  let s = nextStep(a1, rows).step;
  for (let n = 0; s.kind === 'practice' && n < 40; n++) { rows.push(row(s.item, 'right')); s = nextStep(a1, rows).step; }
  assert.ok(s.kind === 'question' && s.phase === 'variant' && s.item === 'a1:v0.0', `variant owed, got ${JSON.stringify(s).slice(0, 80)}`);
  rows.push(row('a1:v0.0', 'right'));
  s = nextStep(a1, rows).step;
  assert.ok(s.kind === 'outcome' && s.outcome === 'firm');
  assert.equal(nextStep(a1, [...rows, row('a1:pair0', 'right')]).step.kind, 'lesson', 'rows after an outcome start a new set');
});

test('a miss with the model answer shown splits the set', () => {
  const rows = [...pairs(a3), row('a3:q0', 'wrong'), row('a3:q0', 'wrong'), row('a3:q0', 'wrong')];
  const s = nextStep(a3, rows).step;
  assert.ok(s.kind === 'outcome' && s.outcome === 'split', JSON.stringify(s).slice(0, 120));
});

test('reteach picks the pair the item names, and the grader target comes from the item key', () => {
  assert.deepEqual(reteachPairs(a1, ['rule', 'pair:2']).map(p => p.idx), [2]);
  assert.deepEqual(reteachPairs(a1, ['rule']).map(p => p.idx), [0]);
  assert.deepEqual(gradeTarget(a1, 'a1:q1', [])?.points, a1.questions[1].must_include);
  assert.deepEqual(gradeTarget(a1, 'a1:r:v0.0', [])?.points, a1.questions[0].variants[0].must_include);
  assert.equal(gradeTarget(a1, 'a1:p0', []), null, 'a one-tap item is graded on the client');
  const r = reviewStep(a1, 0);
  assert.ok(r.item === 'a1:r:v0.0' && isCold(r));
  assert.ok(!isCold(reviewStep(a1, 0, r.local)), 'the hinted retry of a review is not cold');
});

const bare = (practice: Atom['practice'] = []): Atom => ({
  id: 'b1', title: 'Bare', rule: 'the rule', classes: ['A', 'B'],
  pairs: [{subject: 's', differs_in: 'd', a: {case: 'x', verdict: 'A'}, b: {case: 'y', verdict: 'B'}}],
  questions: [...Array(7).keys()].map(i => ({q: `q${i}`, must_include: ['p'], variants: []})),
  practice,
});

test('a set whose last cold answer was missed never ends firm, and splits when nothing cold is left to ask', () => {
  const b = bare();
  const rows = [row('b1:pair0', 'skip')];
  for (let i = 0; i < 6; i++) rows.push(row(`b1:q${i}`, 'right'));
  rows.push(row('b1:q6', 'wrong'), row('b1:q6', 'right'), row('b1:q5', 'right'), row('b1:q6', 'wrong'), row('b1:q6', 'right'));
  const s = nextStep(b, rows).step;
  assert.ok(s.kind === 'outcome' && s.outcome === 'split', JSON.stringify(s).slice(0, 160));
});

test('a practice run that clears the bar on a miss gets one more cold practice item before firm', () => {
  const b = bare([{q: 'p0', answer: 'A'}, {q: 'p1', answer: 'B'}, {q: 'p2', answer: 'A'}]);
  const rows = [row('b1:pair0', 'skip')];
  for (let i = 0; i < 7; i++) rows.push(row(`b1:q${i}`, 'right'));
  for (let n = 0; n < 10; n++) {
    const s = nextStep(b, rows).step;
    assert.ok(s.kind === 'practice', `practice ${n}`);
    rows.push(row(s.item, n === 9 ? 'wrong' : 'right'));
  }
  const s = nextStep(b, rows).step;
  assert.ok(s.kind === 'practice' && isCold(s), `extra practice, got ${JSON.stringify(s).slice(0, 120)}`);
  rows.push(row(s.item, 'right'));
  const end = nextStep(b, rows).step;
  assert.ok(end.kind === 'outcome' && end.outcome === 'firm');
});

test('a skipped lesson pick still advances the lesson', () => {
  const s = nextStep(a1, [row('a1:pair0', 'skip')]).step;
  assert.ok(s.kind === 'lesson' && s.idx === 1);
});

test('verdictOf finds the one class a key names, or nothing', () => {
  const cls = ['human pretraining', 'aligned mid-training', 'task post-training'];
  assert.equal(verdictOf(['human pretraining', 'only people were recorded'], cls), 'human pretraining');
  assert.equal(verdictOf(['Aligned mid training.'], cls), 'aligned mid-training');
  assert.equal(verdictOf(['it is pretraining'], cls), null, 'a short form names no listed class');
  assert.equal(verdictOf(['asset', 'it will bring cash'], ['asset', 'not an asset']), 'asset');
  assert.equal(verdictOf(['not an asset'], ['asset', 'not an asset']), 'not an asset', 'the longer class wins over the one inside it');
  assert.equal(verdictOf([], cls), null);
});

test('a restart mid-task starts a fresh set: back to the first pair, nothing counted', () => {
  const rows = [...pairs(a1), row('a1:q0', 'wrong'), row('a1:q0', 'right')];
  assert.ok(nextStep(a1, rows).setRows > 0);
  const after = nextStep(a1, [...rows, row(restartKey(a1), 'skip')]);
  assert.equal(after.setRows, 0);
  assert.ok(after.step.kind === 'lesson' && after.step.idx === 0);
});
