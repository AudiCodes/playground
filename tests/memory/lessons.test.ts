import {test} from 'node:test';
import assert from 'node:assert/strict';
import {apply, computeMastery, DAY, factsOf, fresh, ownedBy, reviewsDoneToday, weightFor, type EvidenceIn} from '../../convex/memory/mastery';
import {backStage, BACK_MAX, captionPassages, cleanBack, factOf, freshPlace, pickPassages, readWritten, scopeKey, step, type Place} from '../../convex/memory/lessons';

const T = 1_800_000_000_000;
let n = 0;
const ev = (p: Partial<EvidenceIn>): EvidenceIn => ({_id: `e${n++}`, nodeId: 'N', weight: 1, result: 'right', at: T, source: 'check', form: 'tap', ...p});
const lesson = (p: Partial<EvidenceIn> = {}) => ev({source: 'lesson', weight: weightFor('lesson'), ...p});

test('a right answer in a lesson shows the idea once and moves nothing else', () => {
  const s = apply(fresh(T - DAY), lesson({at: T}));
  assert.equal(s.coldRight, 1);
  assert.equal(factsOf(s), 'Right once');
  assert.equal(s.rung, 0);
  assert.equal(s.dueAt, fresh(T - DAY).dueAt);
  assert.equal(s.rightDays, 0);
  assert.equal(s.last, null);
  assert.equal(ownedBy(s), false);
});

test('more lesson answers, on any day, never count past once', () => {
  const rows = [lesson({at: T}), lesson({at: T + 1000}), lesson({at: T + 3 * DAY}), lesson({at: T + 9 * DAY})];
  const [row] = computeMastery(rows);
  assert.equal(row.coldRight, 1);
  assert.equal(row.rightDays, 0);
  assert.equal(ownedBy(row), false);
});

test('a lesson answer after a right check answer adds nothing; a miss in a lesson is not a miss', () => {
  const after = computeMastery([ev({at: T}), lesson({at: T + DAY})])[0];
  const alone = computeMastery([ev({at: T})])[0];
  assert.deepEqual({...after, asked: after.asked}, alone);
  const missed = computeMastery([lesson({at: T, result: 'wrong'})])[0];
  assert.equal(missed.coldWrong, 0);
  assert.equal(missed.coldRight, 0);
});

test('a lesson answer is not a review', () => {
  const scope = new Set(['node:N']);
  assert.equal(reviewsDoneToday([ev({at: T - 2 * DAY}), lesson({at: T})], T - 1000, scope), 0);
});

const cues = Array.from({length: 40}, (_, i) => ({t: i * 5, text: `line ${i} about qubits and amplitudes and measuring the state ${i}`}));
test('captions become ordered passages labelled with their time', () => {
  const ps = captionPassages({title: 'Kurzgesagt', cues, videoId: 'v', auto: true});
  assert.ok(ps.length >= 2);
  assert.match(ps[0].label, /^0:00 in Kurzgesagt$/);
  assert.ok(ps.every(p => p.fuzzy && p.videoId === 'v'));
  const picked = pickPassages(ps, {kind: 'material'});
  assert.deepEqual(picked.map(p => p.id), ps.map((_, i) => `P${i + 1}`));
});

test('an idea lesson is written from the passages that share its words, kept in source order', () => {
  const ps = [{id: '', text: 'cats and dogs', label: 'a', kind: 'captions' as const}, {id: '', text: 'a qubit holds amplitudes for zero and one', label: 'b', kind: 'captions' as const}, {id: '', text: 'measuring a qubit gives one answer', label: 'c', kind: 'captions' as const}];
  const got = pickPassages(ps, {kind: 'idea', idea: 'qubit amplitudes'}, 'qubit amplitudes');
  assert.deepEqual(got.map(p => p.label), ['b', 'c']);
  assert.equal(scopeKey({kind: 'idea', idea: '  Qubit   Amplitudes'}), 'idea:qubit amplitudes');
});

const P = [{id: 'P1', text: 'A qubit can be in any proportion of both states at once. This is called superposition.', label: '2:10 in K', kind: 'captions' as const, videoId: 'v', t: 130}];
const good = {passage: 'P1', quote: 'A qubit can be in any proportion of both states at once.', title: 'A qubit is a blend', intro: ['A bit is 0 or 1. A qubit can hold both at once.'], example: {setup: 'Take 0.6 |0> + 0.8 |1>.', steps: ['Both amplitudes belong to one qubit.']},
  draw: {intro: {direction: 'right', nodes: [{id: 'a', label: 'Bit: 0 or 1', role: 'input'}, {id: 'b', label: 'Qubit: both', role: 'key'}], edges: [{from: 'a', to: 'b'}]}, example: {nodes: 'nope'}}, idea: 'n1'};
test('the writer\'s points are kept only when their quote is in the passage they name', () => {
  const r = readWritten({title: 'Superposition', points: [good, {...good, quote: 'Something the video never said at all.'}, {...good, passage: 'P9'}]}, P, [{id: 'n1'}]);
  assert.equal(r.points.length, 1);
  assert.equal(r.problems.length, 2);
  assert.equal(r.points[0].idea, 'n1');
  assert.ok(r.points[0].draw?.intro && !r.points[0].draw.example, 'a drawing that does not parse is left off, the point stays');
  assert.equal(r.points[0].from.t, 130);
  assert.equal(readWritten({points: [{...good, idea: 'made-up'}]}, P).points[0].idea, undefined);
});

const run = (acts: Parameters<typeof step>[1][], qs = [2, 2], s: Place = freshPlace(2)) => acts.reduce((p, a) => step(p, a, qs), s);
test('introduction, Continue, worked example, Continue, a question; right moves on', () => {
  const s = run([{t: 'go'}, {t: 'go'}]);
  assert.equal(s.stage, 'ask');
  const r = step(s, {t: 'pick', i: 1, right: true}, [2, 2]);
  assert.deepEqual([r.at, r.stage, r.right, r.kps[0].status], [1, 'intro', true, 'done']);
  assert.equal(factOf(r.kps[0]), 'Right first time');
});

test('wrong gets the explanation, then one more question on the same point; a second miss moves on, left open', () => {
  const w = run([{t: 'go'}, {t: 'go'}, {t: 'pick', i: 2, right: false}]);
  assert.deepEqual([w.stage, w.pick, w.kps[0].misses], ['explain', 2, 1]);
  const again = step(w, {t: 'another'}, [2, 2]);
  assert.deepEqual([again.stage, again.asked, again.at], ['ask', 1, 0]);
  const right = step(again, {t: 'pick', i: 0, right: true}, [2, 2]);
  assert.equal(factOf(right.kps[0]), 'Right after one explanation');
  const twice = run([{t: 'pick', i: 0, right: false}, {t: 'another'}], [2, 2], again);
  assert.deepEqual([twice.at, twice.stage, twice.kps[0].status], [1, 'intro', 'left']);
});

test('leaving loses nothing: a place is plain data, and jumping or knowing never gates', () => {
  const mid = run([{t: 'go'}, {t: 'go'}, {t: 'pick', i: 2, right: false}]);
  assert.deepEqual(JSON.parse(JSON.stringify(mid)), mid);
  const jumped = step(mid, {t: 'jump', k: 1}, [2, 2]);
  assert.deepEqual([jumped.at, jumped.stage], [1, 'intro']);
  const end = run([{t: 'known'}, {t: 'known'}]);
  assert.equal(end.done, true);
  assert.equal(factOf(end.kps[0]), 'You said you know this. Not checked.');
  assert.deepEqual(step(end, {t: 'reset'}, [2, 2]), freshPlace(2));
});

test('a point read again after its questions were answered never sticks: Continue moves on', () => {
  const done = run([{t: 'go'}, {t: 'go'}, {t: 'pick', i: 0, right: true}], [1, 2]);
  const back = run([{t: 'jump', k: 0}, {t: 'go'}, {t: 'go'}], [1, 2], done);
  assert.equal(back.at, 1);
  assert.equal(back.stage, 'intro');
});

test('leaving a missed question\'s explanation and coming back asks the next question, not the answered one', () => {
  const missed = run([{t: 'go'}, {t: 'go'}, {t: 'pick', i: 0, right: false}, {t: 'jump', k: 1}, {t: 'jump', k: 0}, {t: 'go'}, {t: 'go'}]);
  assert.deepEqual([missed.at, missed.stage, missed.asked], [0, 'ask', 1]);
  assert.equal(step(freshPlace(2), {t: 'jump', k: 0.5}, [2, 2]).at, 0);
});

test('the say-it-back card comes only after the last point, and the lesson is done without it', () => {
  let s = freshPlace(2);
  const qs = [1, 1];
  assert.equal(backStage(s.done, {}, false), 'none');
  s = step(step(step(s, {t: 'go'}, qs), {t: 'go'}, qs), {t: 'pick', i: 0, right: true}, qs);
  assert.equal(s.done, false);
  assert.equal(backStage(s.done, {}, false), 'none');
  s = step(step(step(s, {t: 'go'}, qs), {t: 'go'}, qs), {t: 'pick', i: 0, right: true}, qs);
  assert.equal(s.done, true);
  assert.equal(backStage(s.done, {}, false), 'ask');
});

test('skipping hides the card for that lesson for good; the off choice hides it for every lesson; his words always show', () => {
  assert.equal(backStage(true, {skipped: true}, false), 'none');
  assert.equal(backStage(true, {}, true), 'none');
  assert.equal(backStage(true, {said: {text: 'x', at: 1}}, true), 'saved');
  assert.equal(backStage(true, {said: {text: 'x', at: 1}, skipped: true}, false), 'saved');
  assert.equal(backStage(false, {skipped: true}, false), 'none');
});

test('his words are kept trimmed and capped; nothing is kept for nothing', () => {
  assert.equal(cleanBack('  a qubit holds both  \n'), 'a qubit holds both');
  assert.equal(cleanBack('   '), null);
  assert.equal(cleanBack(42), null);
  assert.equal(cleanBack('x'.repeat(BACK_MAX + 500))?.length, BACK_MAX);
});

test('a point left behind says why in plain words: no question was written for it, or he missed and it was explained', () => {
  assert.equal(factOf({status: 'left', misses: 0, asked: 0}), 'Read. No question could be written for it');
  assert.equal(factOf({status: 'left', misses: 2, asked: 2}), 'Missed twice, explained');
  assert.equal(factOf({status: 'left', misses: 1, asked: 1}), 'Missed once, explained');
});

import {ideaMark} from '../../convex/memory/ideaMark';
test('a right answer in a lesson shows the thing as Once on every page (research 03, row 23)', () => {
  assert.equal(ideaMark(computeMastery([lesson({at: T})])[0], T).mark, 'once');
  assert.equal(ideaMark(computeMastery([lesson({at: T, result: 'wrong'})])[0], T).mark, 'not');
});

test('the lesson lined up for a test miss: a right answer there shows Once at once, and Holding still needs a right answer 20 hours on', () => {
  const missed = [ev({at: T, result: 'wrong'})];
  assert.deepEqual(ideaMark(computeMastery(missed)[0], T + 60_000), {mark: 'not', back: true}, 'the miss, before the lesson');
  const taught = computeMastery([...missed, lesson({at: T + 10 * 60_000})])[0];
  assert.deepEqual(ideaMark(taught, T + 11 * 60_000), {mark: 'once'}, 'right in the lesson ten minutes later');
  assert.equal(taught.dueAt, computeMastery(missed)[0].dueAt, 'it still comes back when the miss said');
  assert.equal(ideaMark(computeMastery([...missed, lesson({at: T + 60_000, result: 'wrong'})])[0], T + 2 * 60_000).mark, 'not', 'a miss in the lesson changes nothing');
  assert.equal(ideaMark(computeMastery([...missed, lesson({at: T + 60_000}), ev({at: T + 2 * 60_000, result: 'wrong'})])[0], T + 3 * 60_000).mark, 'not', 'a later miss stands');
  const next = computeMastery([...missed, lesson({at: T + 60_000}), ev({at: T + DAY})])[0];
  assert.equal(ideaMark(next, T + DAY).mark, 'once', 'one cold right is Once, not Holding');
  assert.equal(ideaMark(computeMastery([...missed, lesson({at: T + 60_000}), ev({at: T + DAY}), ev({at: T + DAY + 20 * 3_600_000})])[0], T + 2 * DAY).mark, 'holding', 'right again 20 hours later');
});
