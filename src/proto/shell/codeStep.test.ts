import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BLANK, HELD, apply, canHint, firstBlank, guardReply, leakIn, parseStep, solution, starter, type Level, type StepDef, type Work} from './codeStep';

export const HADAMARD = {
  task: 'Put the qubit into an even mix of 0 and 1 with the Hadamard gate, then work out the chance of each.',
  idea: 'matrix times a vector',
  given: 'import numpy as np\nzero = np.array([1, 0], dtype=complex)\nH = np.array([[1, 1], [1, -1]]) / np.sqrt(2)',
  retry: 'import numpy as np\nzero = np.array([0, 1], dtype=complex)\nH = np.array([[1, 1], [1, -1]]) / np.sqrt(2)',
  parts: [
    {label: 'apply the gate to the state', code: 'plus = H @ zero', slot: 'H @ zero'},
    {label: 'turn amplitudes into chances', code: 'probs = np.abs(plus) ** 2', slot: 'np.abs(plus) ** 2'},
    {label: 'show them', code: 'print(probs)'},
  ],
  checks: [
    {label: 'plus is a state of two numbers', test: 'plus.shape == (2,)', got: 'plus.shape'},
    {label: 'The two chances add up to 1', test: 'abs(probs.sum() - 1) < 1e-9', got: 'round(float(probs.sum()), 3)', need: '1'},
    {label: 'Each chance is one half', test: 'np.allclose(probs, [0.5, 0.5])', got: 'probs.round(3)'},
  ],
  hints: ['Look at the first numbered part: it should make a new state from the gate and the old one.', 'What does print(plus) show right now? What should a state that is half 0 and half 1 look like?', 'A matrix acts on a vector with the matrix-multiply operator, matrix on the left.'],
  sibling: {title: 'The same move with the X gate, which flips 0 to 1', code: 'X = np.array([[0, 1], [1, 0]])\nflipped = X @ np.array([1, 0])\nprint(np.abs(flipped) ** 2)'},
  example: {title: 'Scaling a list of prices', parts: [{label: 'make the numbers', code: 'import numpy as np\nprices = np.array([2, 5, 9])'}, {label: 'double them', code: 'doubled = prices * 2'}, {label: 'add them up', code: 'print(doubled.sum())'}]},
};
const def = (() => { const r = parseStep(HADAMARD, true); assert.ok('def' in r, JSON.stringify(r)); return r.def; })();

test('a step the tutor sent is read whole', () => {
  assert.equal(def.parts.length, 3);
  assert.equal(def.checks.length, 3);
  assert.equal(solution(def), 'plus = H @ zero\nprobs = np.abs(plus) ** 2\nprint(probs)');
});

test('a step is refused when what he reads first gives the line away', () => {
  const r = parseStep({...HADAMARD, hints: [HADAMARD.hints[0], HADAMARD.hints[1], 'Write plus = H@zero.']}, true);
  assert.ok('error' in r && r.error.includes('H @ zero'));
  const s = parseStep({...HADAMARD, sibling: {title: 't', code: 'plus = H @ zero'}}, true);
  assert.ok('error' in s);
});

test('a new idea needs a worked example; a known one does not', () => {
  const {example: _, ...bare} = HADAMARD;
  assert.ok('error' in parseStep(bare, true));
  assert.ok('def' in parseStep(bare, false));
});

test('a step needs two to four checks, a slot, one sentence and new values for the retry', () => {
  assert.ok('error' in parseStep({...HADAMARD, checks: HADAMARD.checks.slice(0, 1)}, true));
  assert.ok('error' in parseStep({...HADAMARD, parts: HADAMARD.parts.map(({slot: _, ...p}) => p)}, true));
  assert.ok('error' in parseStep({...HADAMARD, task: 'Make the state. Then measure it.'}, true));
  assert.ok('error' in parseStep({...HADAMARD, retry: HADAMARD.given}, true));
  assert.ok('def' in parseStep({...HADAMARD, retry: undefined}, true));
  assert.ok('error' in parseStep({...HADAMARD, parts: [{label: 'x', code: 'a = 1', slot: 'b'}]}, true));
});

test('the four rungs: one blank, every blank, an outline, nothing', () => {
  const one = starter(def, 1);
  assert.equal(one.split(BLANK).length - 1, 1);
  assert.ok(one.includes(`plus = ${BLANK}`) && one.includes('probs = np.abs(plus) ** 2'));
  const two = starter(def, 2);
  assert.equal(two.split(BLANK).length - 1, 2);
  assert.ok(!two.includes('H @ zero') && !two.includes('np.abs(plus) ** 2'));
  assert.equal(starter(def, 3), '# 1. apply the gate to the state\n\n# 2. turn amplitudes into chances\n\n# 3. show them\n');
  assert.equal(starter(def, 4), '');
  assert.deepEqual(firstBlank(one), {from: one.indexOf(BLANK), to: one.indexOf(BLANK) + BLANK.length});
  assert.equal(firstBlank(starter(def, 3)), null);
});

test('with one slot, the second rung blanks its whole line', () => {
  const r = parseStep({...HADAMARD, parts: [HADAMARD.parts[0], {label: 'show it', code: 'print(plus)'}]}, false);
  assert.ok('def' in r);
  assert.ok(starter(r.def, 2).includes(`\n${BLANK}\n`));
});

test('a reply that writes his line is caught, spaced or not, or through what it assigns', () => {
  assert.equal(leakIn('Try `plus = H @ zero` and run it.', def), 'H @ zero');
  assert.equal(leakIn('the answer is H@zero', def), 'H @ zero');
  assert.equal(leakIn('```python\nplus = np.matmul(H, zero)\n```', def), 'plus = np.matmul(H, zero)');
  assert.equal(leakIn('```\nprobs = abs(plus)**2\n```', def), 'probs = abs(plus)**2');
  assert.equal(leakIn('Your line should make a new state called plus from the gate and zero.', def), null);
  assert.equal(leakIn('Compare `plus == zero` to see.', def), null);
});

test('a caught reply is held back and keeps the cards the app raised', () => {
  const g = guardReply('Here: `plus = H @ zero`\n<pg-action>{"do":"ask"}</pg-action>', def, true);
  assert.equal(g.held, 'H @ zero');
  assert.equal(g.text, `${HELD}\n<pg-action>{"do":"ask"}</pg-action>`);
  assert.deepEqual(guardReply('Here: `plus = H @ zero`', def, false), {text: 'Here: `plus = H @ zero`', held: null});
});

const w0: Work = {rung: 2, code: '', hints: 0, ran: false, fails: 0, retry: false, passed: false, moved: false};
const lv0: Level = {rung: 2, clean: 0};

test('two clean passes in a row start the next step one rung emptier', () => {
  const a = apply(w0, lv0, {do: 'run', ok: true});
  assert.deepEqual(a.level, {rung: 2, clean: 1});
  const b = apply(w0, a.level, {do: 'run', ok: true});
  assert.deepEqual(b.level, {rung: 3, clean: 0});
});

test('a pass after a failed run is not clean', () => {
  const f = apply(w0, {rung: 2, clean: 1}, {do: 'run', ok: false});
  const p = apply(f.work, f.level, {do: 'run', ok: true});
  assert.deepEqual(p.level, {rung: 2, clean: 0});
  assert.equal(p.work.passed, true);
});

test('two failed runs start the next step one rung fuller, once per step', () => {
  let s = apply(w0, lv0, {do: 'run', ok: false});
  assert.equal(s.level.rung, 2);
  s = apply(s.work, s.level, {do: 'run', ok: false});
  assert.equal(s.level.rung, 1);
  s = apply(s.work, {rung: 3, clean: 0}, {do: 'run', ok: false});
  assert.equal(s.level.rung, 3);
});

test('a hint opens only after a Run; past the second it moves the rung fuller; the fourth brings new values', () => {
  assert.equal(canHint(w0), false);
  assert.deepEqual(apply(w0, lv0, {do: 'hint'}).work, w0);
  let s = apply(w0, lv0, {do: 'run', ok: false});
  for (let i = 1; i <= 4; i++) {
    s = apply(s.work, s.level, {do: 'hint'});
    assert.equal(s.work.hints, i);
    assert.equal(canHint(s.work), false);
    if (i === 2) assert.equal(s.level.rung, 2);
    if (i === 3) assert.equal(s.level.rung, 1);
    s = {...s, work: {...s.work, ran: true}};
  }
  assert.equal(s.work.retry, true);
  assert.equal(apply(s.work, s.level, {do: 'hint'}).work.hints, 4);
});

test('More help and Less help move this step at once and are kept for the idea', () => {
  const m = apply(w0, lv0, {do: 'help', more: true});
  assert.equal(m.work.rung, 1); assert.deepEqual(m.level, {rung: 1, clean: 0});
  const l = apply({...w0, rung: 4}, lv0, {do: 'help', more: false});
  assert.equal(l.work.rung, 4);
});

test('the proofs a new step must pass, run in real Python', async () => {
  const dir = new URL('../../../public/pyodide/', import.meta.url).pathname;
  const {loadPyodide} = await import(dir + 'pyodide.mjs');
  const py = await loadPyodide({indexURL: dir});
  await py.loadPackage('numpy');
  const {proofs, proofFailed} = await import('./codeStep');
  const results = [];
  for (const p of proofs(def)) results.push(proofFailed(p, JSON.parse(String(await py.runPythonAsync(p.code)))));
  assert.deepEqual(results, [null, null, null, null, null]);
  const weak = parseStep({...HADAMARD, checks: [{label: 'zero is still there', test: 'zero.shape == (2,)'}, {label: 'H is square', test: 'H.shape == (2, 2)'}]}, false);
  assert.ok('def' in weak);
  const p0 = proofs(weak.def)[0];
  assert.match(proofFailed(p0, JSON.parse(String(await py.runPythonAsync(p0.code))))!, /already passes/);
});

test('a slot he already wrote himself may be quoted back to him; the others stay guarded', () => {
  const mine = 'plus = H @ zero\nprobs = ____';
  assert.equal(guardReply('Your `plus = H @ zero` is right.', def, true, mine).held, null);
  assert.equal(guardReply('Then `probs = np.abs(plus) ** 2`.', def, true, mine).held, 'np.abs(plus) ** 2');
});

test('a step whose Python reaches outside Python, or whose labels give the line away, is refused', () => {
  assert.ok('error' in parseStep({...HADAMARD, given: 'import js\n' + HADAMARD.given}, true));
  assert.ok('error' in parseStep({...HADAMARD, checks: [{label: 'plus is H @ zero', test: 'True'}, HADAMARD.checks[1]]}, true));
});

test('the bridge runs the proofs in its own Python process and gets the same verdicts, prints and all', async () => {
  const {proofs, proofFailed} = await import('./codeStep');
  const {runProofs} = await import('../../../local/py-proof.mjs');
  const ps = proofs(def), got = await runProofs(ps);
  assert.equal(got.failed, undefined);
  assert.deepEqual(got.results.map((r: Parameters<typeof proofFailed>[1], i: number) => proofFailed(ps[i], r)), [null, null, null, null, null]);
});
