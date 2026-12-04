import {test} from 'node:test';
import assert from 'node:assert/strict';
import {answered, batches, emptyLine, endLine, firstMiss, isOver, noteOf, remarksFor, REMARKS, saidOf, seated, showing, sourceOf, testArgs, type Plan, type RunItem} from './checks';

type Ans = NonNullable<RunItem['answer']>;
const FROM = {kind: 'captions' as const, label: "12:40 in Lukin's talk", videoId: 'v1', t: 760};
const KEY = {why: 'Everything has to finish inside the phase time.', model: 'About 100 operations fit, because phase lasts 100 microseconds.', quote: 'the number of gates that fit is  roughly T2 divided by the time one gate takes.', from: FROM};
const plan = (over: Partial<Plan> = {}): Plan => ({run: 'r1', source: 'check', seats: [{idea: 'n1', form: 'tap', format: 'apply'}, {idea: 'n2', form: 'tap', format: 'apply'}, {idea: 'n3', form: 'words', format: 'explain'}],
  names: {n1: 'decoherence', n2: 'atom loss', n3: 'error threshold'}, ...over});
const tap = (seat: number, a?: Partial<Ans>): RunItem => ({id: `i${seat}`, seat, idea: `n${seat + 1}`, state: a ? 'answered' : 'ready', form: 'tap', format: 'apply', stem: `Question ${seat + 1}?`,
  choices: ['About 100', 'About 200', 'As many as needed'], ...(a && {answer: {at: 1, right: 0, ...KEY, ...a} as Ans})});
const words = (seat: number, a?: Partial<Ans>): RunItem => ({...tap(seat), form: 'words', format: 'explain', choices: undefined, state: a ? 'answered' : 'ready', ...(a && {answer: {at: 1, ...KEY, points: ['the first', 'more gates fit inside T2'], ...a} as Ans})});
const right = {result: 'right' as const, pick: 0, said: 'About 100', row: 'e1' as never}, wrong = {result: 'wrong' as const, pick: 1, said: 'About 200', row: 'e2' as never, because: 'T1, not T2, set the limit', confuses: 'n9'};
const g = (hits: (boolean | 'contra')[], wrongClaim = '', quotes: string[] = []) => ({points: ['the first', 'more gates fit inside T2'].map((point, i) => ({point, hit: hits[i] === true, ...(hits[i] === 'contra' && {contra: true}), ...(quotes[i] && {quote: quotes[i]})})), wrong: wrongClaim});
const done = (i: RunItem) => i as RunItem & {answer: Ans};

test('the card shows the first question as soon as it is written, feedback after each answer, and nothing once the check is over', () => {
  const p = plan(), none = new Set<string>();
  assert.deepEqual(showing(p, [], none), {phase: 'writing', n: 1, of: 3});
  assert.equal(showing(p, [tap(0)], none)!.phase, 'asking');
  const one = [tap(0, right), tap(1)];
  assert.deepEqual([showing(p, one, none)!.phase, showing(p, one, none)!.n], ['feedback', 1], 'his answer stays up until he presses Next');
  assert.deepEqual([showing(p, one, new Set(['i0']))!.phase, showing(p, one, new Set(['i0']))!.n], ['asking', 2]);
  assert.deepEqual(showing(p, [tap(0, right), tap(1, wrong)], new Set(['i0', 'i1'])), {phase: 'writing', n: 3, of: 3}, 'the third is still being written');
  const all = [tap(0, right), tap(1, wrong), words(2, {result: 'right', said: 'x', graded: g([true, true])})];
  assert.equal(showing(p, all, new Set(['i0', 'i1', 'i2'])), null);
  assert.equal(isOver(p, all), true);
});

test('the next question is the first one written, whichever seat it is, and a typed one waits while a tap is still to come', () => {
  const p = plan(), none = new Set<string>();
  assert.equal((showing(p, [tap(1)], none) as {item: RunItem}).item.id, 'i1', 'seat 2 landed first: it is asked first');
  assert.deepEqual(showing(p, [words(2)], none), {phase: 'writing', n: 1, of: 3}, 'the typed one does not open the check');
  assert.equal((showing(p, [tap(0, right), words(2)], new Set(['i0'])) as {phase: string}).phase, 'writing', 'nor come second while a tap is being written');
  assert.equal((showing(p, [tap(0, right), {id: 'd', seat: 1, idea: 'n2', state: 'dropped'}, words(2)], new Set(['i0'])) as {item: RunItem}).item.id, 'i2', 'with no tap left it is asked');
});

test('a seat nothing fair could be written for is left out: the check is shorter and nothing says so', () => {
  const p = plan(), items: RunItem[] = [tap(0), {id: 'd', seat: 1, idea: 'n2', state: 'dropped'}, words(2)];
  assert.equal(seated(p, items).length, 2);
  assert.deepEqual(showing(p, items, new Set()), {phase: 'asking', item: items[0], n: 1, of: 2});
  assert.equal(endLine(plan({seats: [p.seats[0]]}), [{id: 'd', seat: 0, idea: 'n1', state: 'dropped'}]), 'Nothing here I can ask a fair question about yet.');
});

test('Stop keeps what he answered: the feedback he has not read stays, and nothing more is asked', () => {
  const p = plan({stopped: true}), items = [tap(0, right), tap(1, wrong), words(2)];
  assert.equal(showing(p, items, new Set(['i0']))!.phase, 'feedback');
  assert.equal(showing(p, items, new Set(['i0', 'i1'])), null);
  assert.equal(isOver(p, items), true);
  assert.equal(endLine(p, items), 'Stopped after 2. Both count.');
  assert.equal(endLine(plan({stopped: true}), [tap(0, right)]), 'Stopped after 1. It counts.');
  assert.equal(endLine(plan({stopped: true}), [tap(0, right), tap(1, right), words(2, {result: 'partial', said: 'x', row: 'e' as never, graded: g([true, false])})]), 'Stopped after 3. They all count.');
  assert.equal(endLine(plan({stopped: true}), []), 'Stopped. Nothing was recorded.');
});

test('feedback for a tap: the reason after a right answer; the right choice, the reason and what his pick would mean after a wrong one', () => {
  assert.equal(noteOf(done(tap(0, right))), 'Right. Everything has to finish inside the phase time.');
  assert.equal(noteOf(done(tap(0, wrong))), 'It was "About 100". Everything has to finish inside the phase time. Your pick would be right if T1, not T2, set the limit.');
  assert.equal(noteOf(done(tap(0, {result: 'dontknow', row: 'e' as never}))), 'About 100 operations fit, because phase lasts 100 microseconds.', '"I don\'t know" gets the answer and no verdict');
  assert.equal(saidOf(done(tap(0, {result: 'dontknow'}))), 'I don\'t know');
  assert.equal(sourceOf(done(tap(0, right))), 'From 12:40 in Lukin\'s talk: "the number of gates that fit is roughly T2 divided by the time one gate takes."');
});

test('feedback for a typed answer: right in his words, partly with both halves named, not yet with the full answer, a false side claim fixed, and "I can\'t tell"', () => {
  const w = (a: Partial<Ans>) => noteOf(done(words(2, {said: 'x', ...a})));
  assert.equal(w({result: 'right', graded: g([true, true], '', ['first one'])}), 'Right. You said "first one".');
  assert.equal(w({result: 'right', graded: g([true, true], 'T2 is not always longer than T1.', ['first one'])}), 'Right. You said "first one". One thing to fix: T2 is not always longer than T1.');
  assert.equal(w({result: 'partial', graded: g([true, false])}), 'Partly. You have the first. Missing: more gates fit inside T2.');
  assert.equal(w({result: 'wrong', graded: g([false, false])}), 'Not yet. A full answer says: About 100 operations fit, because phase lasts 100 microseconds.');
  assert.equal(w({result: 'cant', graded: {...g([false, false]), cant: true}}), 'I can\'t tell from this whether you have it. A full answer says: About 100 operations fit, because phase lasts 100 microseconds. Not counted.');
  for (const note of [w({result: 'right', graded: g([true, true])}), w({result: 'partial', graded: g([true, false])}), w({result: 'wrong', graded: g([false, false])})]) assert.ok(!/great|nice|close|!/i.test(note), note);
});

test('the end is one line: a count and what happens next, never a grade word', () => {
  const p = plan(), partly = words(2, {result: 'partial', said: 'x', row: 'e3' as never, graded: g([true, false])});
  assert.equal(endLine(p, [tap(0, right), tap(1, right), words(2, {result: 'right', said: 'x', row: 'e3' as never, graded: g([true, true])})]), '3 of 3 right.');
  assert.equal(endLine(p, [tap(0, right), tap(1, wrong), partly]), '1 of 3 right, 1 partly. Atom loss comes back tomorrow.');
  assert.equal(endLine(p, [tap(0, wrong), tap(1, {result: 'dontknow', row: 'e' as never}), partly]), '0 of 3 right, 1 partly. Decoherence and atom loss come back tomorrow.');
  assert.equal(endLine(p, [tap(0, right), tap(1, {result: 'skip'}), words(2, {result: 'cant', said: 'x'})]), '1 of 1 right.', 'a skip and an answer the grader could not tell are not counted either way');
  assert.equal(endLine(p, [tap(0, {result: 'skip'}), tap(1, {result: 'skip'}), words(2, {result: 'skip'})]), 'Nothing was recorded.');
  assert.deepEqual(firstMiss(p, [tap(0, right), tap(1, wrong), partly]), {idea: 'n2', confuses: 'n9'});
  assert.deepEqual(firstMiss(p, [tap(0, {result: 'dontknow', row: 'e' as never}), tap(1, wrong)]), {idea: 'n1'}, '"I don\'t know" comes back too');
  assert.equal(firstMiss(p, [tap(0, right)]), null);
  assert.equal(endLine(plan({tag: 'retest', seats: [p.seats[0]]}), [tap(0, right)]), 'Right this time. It still comes back tomorrow.', 'asked another way moves nothing');
});

test('"That\'s not right" offers two or three choices that fit the answer, and each leaves the count as the design says', () => {
  const notYet = words(2, {result: 'wrong', said: 'no', row: 'e3' as never, graded: g([false, false])}), partly = words(2, {result: 'partial', said: 'x', row: 'e3' as never, graded: g([true, false])});
  assert.deepEqual(remarksFor(done(tap(0, right))), ['bad', 'aided']);
  assert.deepEqual(remarksFor(done(tap(0, wrong))), ['bad', 'slip']);
  assert.deepEqual(remarksFor(done(notYet)), ['bad', 'slip', 'self']);
  assert.deepEqual(remarksFor(done(partly)), ['bad', 'self']);
  assert.deepEqual(remarksFor(done(tap(0, {result: 'dontknow', row: 'e' as never}))), ['bad'], '"I don\'t know" is neither a slip nor a guess');
  assert.deepEqual(remarksFor(done(tap(0, {...wrong, remark: 'slip'}))), [], 'one call per answer');
  assert.deepEqual(remarksFor(done(tap(0, {result: 'skip'}))), []);
  assert.deepEqual(remarksFor(done(words(2, {result: 'cant', said: 'x'}))), [], 'nothing was recorded, so there is nothing to call');
  const p = plan(), c = (a0: Partial<Ans>, a1: Partial<Ans>, a2: RunItem) => endLine(p, [tap(0, a0), tap(1, a1), a2]);
  assert.equal(c(right, wrong, notYet), '1 of 3 right. Atom loss and error threshold come back tomorrow.');
  assert.equal(c(right, {...wrong, remark: 'bad'}, notYet), '1 of 2 right. Error threshold comes back tomorrow.', 'a bad question leaves the count');
  assert.equal(c(right, {...wrong, remark: 'slip'}, notYet), '1 of 2 right. Error threshold comes back tomorrow.', 'a slip is not counted against it');
  assert.equal(c({...right, remark: 'aided'}, wrong, notYet), '0 of 2 right. Atom loss and error threshold come back tomorrow.', 'a guess is not counted');
  assert.equal(c(right, wrong, words(2, {...notYet.answer!, remark: 'self'})), '2 of 3 right. Atom loss comes back tomorrow.', '"I had it" counts as right');
  assert.equal(REMARKS.bad.after, 'Removed. That question won\'t be asked again.');
});

test('questions are asked for one, one, then in threes, and only the seats not written yet', () => {
  const five = plan({seats: Array.from({length: 5}, (_, k) => ({idea: `n${k}`, form: 'tap' as const, format: 'apply' as const}))});
  assert.deepEqual(batches(five, []), [[0], [1], [2, 3, 4]]);
  assert.deepEqual(batches(five, [tap(0), tap(3)]), [[1], [2, 4]]);
  assert.deepEqual(batches(plan({seats: Array.from({length: 10}, (_, k) => ({idea: `n${k}`, form: 'tap' as const, format: 'apply' as const}))}), []), [[0], [1], [2, 3, 4], [5, 6, 7], [8, 9]]);
  assert.deepEqual(batches(five, Array.from({length: 5}, (_, k) => tap(k))), []);
  assert.equal(answered(five, [tap(0, right), tap(1)]).length, 1);
});

test('/test takes a count, "all" and words; and nothing to ask is one line that says what to do', () => {
  assert.deepEqual(testArgs(null), {n: 5, all: false});
  assert.deepEqual(testArgs('10'), {n: 10, all: false});
  assert.deepEqual(testArgs('all 3'), {n: 3, all: true});
  assert.deepEqual(testArgs('decoherence'), {n: 5, all: false, words: 'decoherence'});
  assert.deepEqual(testArgs('99 error correction'), {n: 10, all: false, words: 'error correction'});
  assert.match(emptyLine('brief-only'), /only the tutor's brief\. Ask something about it or spend a minute in the source, then run \/test\.$/);
  assert.equal(emptyLine('recent'), 'Nothing to ask right now: everything here was answered recently. It comes back on its own.');
  assert.equal(emptyLine('no-match', 'zeno'), 'Nothing you have met matches "zeno" yet.');
  assert.match(emptyLine('nothing'), /^Nothing to check here yet\./);
});
