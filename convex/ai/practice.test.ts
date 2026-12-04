import {test} from 'node:test';
import assert from 'node:assert/strict';
import {guardAnswer, HELD_ANSWER, leakOf, lineLines, NOTE_TAUGHT, openNotes, sameClaim, withHelp, type OpenQuestion} from './practice';
import {matchIdea} from '../practice';
import {pickChecks, type Cand} from '../memory/checks';
import {fresh} from '../memory/mastery';

const q: OpenQuestion = {kind: 'test', stem: 'Why can a NISQ device not run long circuits?', choices: ['Qubits are too few to hold the answer', 'Errors pile up with every gate until noise swamps the result', 'Classical control is too slow'], right: 1, answered: false, idea: 'Noise limits circuit size'};

test('the tutor is told the open question and its choices, never which is right', () => {
  const n = openNotes(q);
  assert.match(n, /He has not tried it yet/); assert.match(n, /B\) Errors pile up/);
  assert.doesNotMatch(n, /right|correct|key/i);
});

test('a reply is held when it gives the answer three ways, and passes when it hints', () => {
  assert.ok(leakOf('It is that errors pile up with every gate until noise swamps the result.', q), 'the right choice in its own words');
  assert.ok(leakOf('The answer is B.', q), 'its letter');
  assert.ok(leakOf('Go with option 2 here.', q), 'its number');
  assert.equal(leakOf('Think about what happens to a small error at each gate. What does the passage say about depth?', q), null);
  assert.equal(leakOf('A is tempting, but count the qubits the source uses.', q), null, 'naming a wrong letter is a hint');
  const g = guardAnswer('Sure: the answer is B. <pg-action>{"do":"offer"}</pg-action>', q);
  assert.equal(g.text, `${HELD_ANSWER}\n<pg-action>{"do":"offer"}</pg-action>`);
  assert.equal(guardAnswer('The answer is B.', null).held, null, 'nothing open, nothing held');
  for (const t of ['B is correct.', 'B.', 'Yes, B', "It's B.", 'answer is 2', 'pick the second one']) assert.ok(leakOf(t, q), t);
  for (const t of ['Go with the 2 qubit case first.', 'The answer is in section 2', 'Plan B would be to reread.']) assert.equal(leakOf(t, q), null, t);
  const a = {...q, right: 0};
  for (const t of ["It's a common mistake, look at what the source says.", 'Good question. Pick a step to start from.', 'The answer lies in a pattern of errors.', 'A qubit is not a bit.']) assert.equal(leakOf(t, a), null, t);
  assert.ok(leakOf('You type 1000 there.', {kind: 'test', stem: 'How many?', accept: ['1000'], answered: false}), 'a typed fact');
});

test('with help: a message while the question was on screen, then his answer after it', () => {
  assert.equal(withHelp(undefined, 5), false);
  assert.equal(withHelp(10, 20), true);
  assert.equal(withHelp(10, 5), false, 'he answered, then asked: the answer stood before the help');
  assert.equal(withHelp(10, undefined), true);
});

test('the tool words are the same in the bridge and the hosted chat', async () => {
  const tools = await import('../../local/board-tools.mjs');
  assert.deepEqual(tools.NOTE_TAUGHT, NOTE_TAUGHT);
});

test('a taught idea is found by name, alias or shared key words, never by one common word', () => {
  const nodes = [{name: 'Noise limits NISQ circuit size', aliases: []}, {name: 'Grover search', aliases: ['quadratic speedup search']}];
  assert.equal(matchIdea('noise limits NISQ circuit size', nodes), nodes[0]);
  assert.equal(matchIdea('Why noise limits circuit depth', nodes), nodes[0]);
  assert.equal(matchIdea('Quadratic speedup search', nodes), nodes[1]);
  assert.equal(matchIdea('Circuit breakers in power grids', nodes), undefined);
  assert.ok(sameClaim('Adding qubits always lowers the error rate', 'adding more qubits always lowers error rate'));
  assert.ok(!sameClaim('Adding qubits always lowers the error rate', 'Errors pile up with gates'));
});

test('a test asks what the chat taught first, even when it was answered today', () => {
  const now = Date.now(), cand = (id: string, line: string, over: Partial<Cand['state']> = {}): Cand => ({id, line, state: {...fresh(now - 3 * 86_400_000), ...over}});
  const pool = [cand('a', 'L1', {asked: 1, askedAt: now - 3_600_000, last: 'right', dueAt: now + 86_400_000}), cand('b', 'L1'), cand('c', 'L2'), cand('d', 'L2')];
  assert.deepEqual(pickChecks(pool, now, 3, {test: true}).map(p => p.id).includes('a'), false, 'answered an hour ago: not asked');
  const got = pickChecks(pool, now, 3, {test: true, taught: ['a']});
  assert.ok(got.some(p => p.id === 'a' && p.why === 'taught'));
});

test('the line block names each idea and thing with its mark', () => {
  const t = lineLines([{name: 'Noise and NISQ devices', mark: 'once', due: true, things: [{name: 'Say why noise limits circuit size', mark: 'not'}]}]);
  assert.match(t, /- Noise and NISQ devices: right once, due\n  - Say why noise limits circuit size: not yet/);
  assert.equal(lineLines([]), '');
});
