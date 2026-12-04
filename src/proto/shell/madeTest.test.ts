import {test} from 'node:test';
import assert from 'node:assert/strict';
import {askOrder, asksForTest, justFinished, missed, OFFER_FOR, phaseOf, scoreLine, scoreOf, titleOf, workOf, xpOf, WORK_CAP} from './madeTest';
import type {LearnMap} from './map';

test('a test is started, taken and finished by its two times alone', () => {
  assert.equal(phaseOf({}), 'start');
  assert.equal(phaseOf({startedAt: 1}), 'taking');
  assert.equal(phaseOf({startedAt: 1, finishedAt: 2}), 'done');
});

test('XP is one point per whole minute of work, and a question left open counts five minutes at most', () => {
  assert.equal(xpOf(workOf({a: {pick: 0, ms: 59_000}})), 0);
  assert.equal(xpOf(workOf({a: {pick: 0, ms: 70_000}, b: {dontknow: true, ms: 60_000}})), 2);
  assert.equal(workOf({a: {pick: 0, ms: 3_600_000}}), WORK_CAP);
});

test('the score counts what was marked: "I had it" is right, a bad question and an unreadable answer leave the count', () => {
  const s = scoreOf([{result: 'right'}, {result: 'wrong', remark: 'self'}, {result: 'wrong', remark: 'bad'}, {result: 'dontknow'}, {result: 'cant'}, undefined]);
  assert.deepEqual(s, {right: 2, partly: 0, helped: 0, of: 3});
  assert.equal(scoreLine(s), '2 of 3 right');
  assert.ok(missed({result: 'dontknow'}) && missed({result: 'wrong'}) && !missed({result: 'wrong', remark: 'self'}) && !missed({result: 'right'}));
});

test('the heading says what happened: a right answer with help is counted as right with help, and nothing reads as zero when one was right', () => {
  const line = (...a: Parameters<typeof scoreOf>[0]) => scoreLine(scoreOf(a));
  assert.equal(line({result: 'right'}, {result: 'right'}), '2 of 2 right');
  assert.equal(line({result: 'right', remark: 'aided'}, {result: 'dontknow'}), '1 of 2 right, with help');
  assert.equal(line({result: 'right', remark: 'aided'}, {result: 'right'}, {result: 'wrong'}), '2 of 3 right, 1 of them with help');
  assert.equal(line({result: 'dontknow'}, {result: 'wrong'}), 'None of 2 right yet');
  assert.equal(line({result: 'dontknow'}), 'Not right yet');
  assert.equal(line({result: 'partial'}, {result: 'wrong'}), 'None of 2 right yet, 1 partly');
  assert.ok(!missed({result: 'right', remark: 'aided'}), 'with help is no miss: no lesson lined up for it');
});

test('a map test is named by what it covers', () => {
  assert.equal(titleOf({kind: 'source', boardId: 'b', title: 'Preskill'}), 'Preskill');
  assert.equal(titleOf({kind: 'map', lines: [{id: 'n1', text: 'A'}, {id: 'n2', text: 'B'}]}), 'What you finished on the map (2 lines)');
});

test('"Test me" in the chat makes a test; a question about tests is a message', () => {
  for (const t of ['test me', 'Test me.', 'quiz me now', 'test me on this', 'please test me', '/test']) assert.ok(asksForTest(t), t);
  for (const t of ['how do tests work?', 'test me on quantum error correction and also explain', 'can you test my code']) assert.ok(!asksForTest(t), t);
});

test('a line just finished with a channel is offered a test once; an old one, one without a channel, or one tested is not', () => {
  const now = 10 * OFFER_FOR;
  const map: LearnMap = {goal: 'g', seq: 4, at: 0, nodes: [
    {id: 'n1', text: 'Old', state: 'done', boardId: 'b1', hand: now - 2 * OFFER_FOR},
    {id: 'n2', text: 'Ticked', state: 'done', hand: now - 1000},
    {id: 'n3', text: 'Fresh', state: 'done', boardId: 'b3', hand: now - 1000},
    {id: 'n4', text: 'Open', state: 'open', boardId: 'b4', hand: now}]};
  assert.equal(justFinished(map, {main: true}, now, () => false)?.id, 'n3');
  assert.equal(justFinished(map, {channel: 'b3'}, now, () => false)?.id, 'n3');
  assert.equal(justFinished(map, {channel: 'b1'}, now, () => false), null);
  assert.equal(justFinished(map, {main: true}, now, b => b === 'b3'), null);
});

test('a test asks its questions in the order they were written, then waits on the seats still being written', () => {
  const it = (seat: number, at: number, state = 'ready') => ({seat, at, state});
  assert.deepEqual(askOrder(4, []), [undefined, undefined, undefined, undefined], 'nothing written: four gaps');
  assert.deepEqual(askOrder(4, [it(2, 10)]).map(i => i?.seat), [2, undefined, undefined, undefined], 'the quickest seat is question 1');
  assert.deepEqual(askOrder(4, [it(2, 10), it(0, 30), it(3, 0, 'dropped')]).map(i => i?.seat), [2, 0, undefined], 'a dropped seat leaves the count');
  assert.deepEqual(askOrder(3, [it(1, 5, 'answered'), it(0, 20), it(2, 40)]).map(i => i?.seat), [1, 0, 2], 'an answered question keeps its place');
  assert.deepEqual(askOrder(3, [it(2, 1), it(1, 2), it(0, 150)], 100).map(i => i?.seat), [1, 2, 0], 'written before the test was made: the plan\'s order, so a taught idea in seat 1 comes first');
});
