import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanPlan, planDone, planLines, progress, stepState, MAX_STEPS, MAX_STEP_TITLE} from './steps';

const six = ['Read the papers', 'Pick a dataset', 'Train a baseline', 'Add the world model', 'Evaluate', 'Write it up'];

test('a plan keeps its steps and where the learner is', () => {
  assert.deepEqual(cleanPlan({steps: six, at: 2}), {steps: six, at: 2});
});

test('step titles are tidied and cut to length', () => {
  const p = cleanPlan({steps: ['  Read   the\npapers ', 'x'.repeat(200)], at: 0});
  assert.deepEqual(p, {steps: ['Read the papers', 'x'.repeat(MAX_STEP_TITLE)], at: 0});
});

test('`at` is clamped into the plan: never before the first step, never past finished', () => {
  assert.equal((cleanPlan({steps: six, at: -3}) as {at: number}).at, 0);
  assert.equal((cleanPlan({steps: six, at: 99}) as {at: number}).at, 6);
  assert.equal((cleanPlan({steps: six, at: 2.9}) as {at: number}).at, 2);
});

test('what is not a plan is refused with the reason', () => {
  assert.match((cleanPlan({steps: ['only one'], at: 0}) as {error: string}).error, /at least 2 steps/);
  assert.match((cleanPlan({steps: ['one', ' '], at: 0}) as {error: string}).error, /needs a title/);  // dropping it would move `at` onto another step
  assert.match((cleanPlan({steps: Array.from({length: MAX_STEPS + 1}, (_, i) => `step ${i}`), at: 0}) as {error: string}).error, /at most 12 steps/);
  assert.match((cleanPlan({steps: 'Read, then write', at: 0}) as {error: string}).error, /list of short titles/);
  assert.match((cleanPlan({steps: ['a', 7], at: 0}) as {error: string}).error, /list of short titles/);
  assert.match((cleanPlan({steps: six}) as {error: string}).error, /`at`/);
  assert.match((cleanPlan({steps: six, at: NaN}) as {error: string}).error, /`at`/);
  assert.match((cleanPlan(null) as {error: string}).error, /list of short titles/);
});

test('every step before `at` is done, the one at it is current, the rest are to do', () => {
  const p = {steps: six, at: 2};
  assert.deepEqual(six.map((_, i) => stepState(p, i)), ['done', 'done', 'current', 'todo', 'todo', 'todo']);
  assert.equal(progress(p), '2/6');
  assert.equal(planDone(p), false);
});

test('a plan with nothing done has its first step current', () => {
  const p = {steps: six, at: 0};
  assert.equal(stepState(p, 0), 'current');
  assert.equal(progress(p), '0/6');
});

test('a finished plan has every step done and none current', () => {
  const p = {steps: six, at: 6};
  assert.ok(six.every((_, i) => stepState(p, i) === 'done'));
  assert.equal(progress(p), '6/6');
  assert.equal(planDone(p), true);
});

test('the tutor reads the plan as numbered lines with the state of each step', () => {
  assert.equal(planLines({steps: ['Read', 'Train', 'Write'], at: 1}), '1. Read (done)\n2. Train (working on this now)\n3. Write (to do)');
});
