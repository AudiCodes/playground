import {test} from 'node:test';
import assert from 'node:assert/strict';
import {GRADING, gatheredLine, madeFrom, mergeAsk, PARTS, type BuildAsk} from './gather';

test('the card counts what is saved, in words', () => {
  assert.equal(gatheredLine([]), 'No material yet');
  assert.equal(gatheredLine([{kind: 'material', words: 1200}]), '1 file');
  assert.equal(gatheredLine([{kind: 'material', words: 3000}, {kind: 'paper', words: 1210}, {kind: 'material', words: 1}]), '3 files, 1 old exam');
});

test('a finished test says what it was written from and whether anything was shortened', () => {
  assert.equal(madeFrom({sources: 3, papers: 1, cut: 0}), 'Written from 3 files and 1 old exam.');
  assert.equal(madeFrom({sources: 0, papers: 2, cut: 0}), 'Written from 2 old exams.');
  assert.equal(madeFrom({sources: 6, papers: 0, cut: 2}), 'Written from 6 files. 2 long files were shortened to fit.');
  assert.equal(madeFrom({sources: 1, papers: 0, cut: 1}), 'Written from 1 file. 1 long file was shortened to fit.');
});

test('a test can be tasks and a mock test, a mock test alone, or tasks alone', () => {
  assert.deepEqual(PARTS.map(p => p[0]), ['both', 'test', 'tasks']);
  assert.deepEqual(PARTS.map(p => p[1]), ['Lessons + mock test', 'Mock test only', 'Lessons only']);
  // each grading choice is named for what is graded and carries its own line: no word the learner has to know already
  assert.deepEqual(GRADING.map(g => [g[0], g[1]]), [['easy', 'Answer only'], ['normal', 'Answer and reason']]);
  for (const [, name, line] of GRADING) { assert.ok(line.length > 0); assert.doesNotMatch(`${name} ${line}`, /verdict|the why|easy|normal/i); }
});

test('a new request from the tutor keeps what the learner changed on the card by hand', () => {
  const shown: BuildAsk = {title: 'My IB midterm', goal: 'Friday', parts: 'test', mode: 'easy'};
  const asked: BuildAsk = {title: 'International Business midterm', goal: 'Midterm on Friday, weeks 1 to 5', parts: 'both', mode: 'normal', count: 4};
  assert.deepEqual(mergeAsk(shown, asked, new Set(['title', 'parts'])), {title: 'My IB midterm', goal: 'Midterm on Friday, weeks 1 to 5', parts: 'test', mode: 'normal', count: 4});
  assert.deepEqual(mergeAsk(shown, asked, new Set()), asked);  // nothing touched: the tutor's request as it is
  assert.deepEqual(mergeAsk(null, asked, new Set(['title'])), asked);  // no card was asking: nothing to keep
});
