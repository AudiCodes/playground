import {test} from 'node:test';
import assert from 'node:assert/strict';
import {formatFor, lintItem, overlap, quoted, toItem, type Draft} from '../../convex/memory/items';
import {ctx, F, TAP, WORDS} from '../../convex/memory/fixtureF';

const rules = (d: Draft, over = {}) => [...new Set(lintItem(d, ctx(over)).map((f) => f.rule))];

test('a good tap item and a good typed item pass every rule', () => {
  assert.deepEqual(lintItem(TAP, ctx()), []);
  assert.deepEqual(lintItem(WORDS, ctx({form: 'words', format: 'explain'})), []);
});

// ---- eval cases 1 to 7 (learning-design-v2.md 6.1)

test('case 1: the key is the longest choice by 40%: fails L3', () => {
  const longest = Math.max(...TAP.wrong!.map((w) => w.text.length));
  const key = 'About 100, since everything must end before phase is lost, give or take a handful either way';
  assert.ok(key.length >= longest * 1.4);
  assert.ok(rules({...TAP, key}).includes('L3'));
});

test('case 2: the stem says "errors" and only the right choice says "error": fails L5', () => {
  const d: Draft = {...TAP, stem: 'A device keeps phase for 100 microseconds, each operation lasts 1 microsecond, and errors appear late. Roughly how many operations fit?',
    key: 'About 100, since an error appears once phase is lost'};
  assert.deepEqual(rules(d), ['L5']);
});

test('case 3: one choice is "All of the above": fails L4', () => {
  assert.ok(rules({...TAP, wrong: [TAP.wrong![0], {text: 'All of the above', because: 'every statement were true'}]}).includes('L4'));
});

test('case 4: the stem is "What does T2 measure?" and the key is the passage\'s own sentence: fails L7', () => {
  const d: Draft = {...TAP, stem: 'What does T2 measure?', key: 'How long a superposition keeps a definite phase', quote: 'T2 is how long a superposition keeps a definite phase.',
    wrong: [{text: 'How long an excited qubit takes to relax', because: 'T2 were T1'}, {text: 'How long one gate takes to finish', because: 'T2 were the gate time'}]};
  assert.ok(rules(d).includes('L7'));
});

test('case 5: the quote is "T2 is always shorter than T1", which the passage does not say: fails L1', () => {
  assert.deepEqual(rules({...TAP, quote: 'T2 is always shorter than T1'}), ['L1']);
});

test('case 6: "As the speaker shows on the slide, which limit applies?": fails L8', () => {
  assert.ok(rules({...TAP, stem: 'As the speaker shows on the slide, which limit applies?'}).includes('L8'));
});

test('case 7: the stem for the idea contains "circuit depth": fails L6', () => {
  const d = {...TAP, stem: 'A device keeps phase for 100 microseconds and each operation lasts 1 microsecond. What circuit depth can one run reach, roughly?'};
  assert.deepEqual(rules(d), ['L6']);
  assert.deepEqual(rules(d, {format: 'apart'}), [], 'a tell-apart question may name its two ideas');
});

// ---- the rest of the rules

test('L2: three choices, one right, no two alike, each wrong one with its wrong idea', () => {
  assert.deepEqual(rules({...TAP, wrong: [TAP.wrong![0]]}), ['L2']);
  assert.deepEqual(rules({...TAP, wrong: [TAP.wrong![0], {...TAP.wrong![0]}]}), ['L2']);
  assert.deepEqual(rules({...TAP, wrong: [TAP.wrong![0], {text: TAP.wrong![1].text, because: ''}]}), ['L2']);
});

test('L4: NOT and EXCEPT questions, and "never" on one side of the key only', () => {
  assert.ok(rules({...TAP, stem: `${TAP.stem} Which is NOT a limit?`}).includes('L4'));
  assert.deepEqual(rules({...TAP, wrong: [TAP.wrong![0], {text: 'It never matters, since each operation is very short', because: 'short operations had no limit'}]}), ['L4']);
});

test('L9: a stem too close to one already asked on this idea or in this run', () => {
  assert.deepEqual(rules(TAP, {earlier: ['A device keeps phase for 200 microseconds and each operation lasts 2 microseconds. How many operations can one run hold?']}), ['L9']);
  assert.deepEqual(rules(TAP, {earlier: ['Two labs argue about whether relaxation or dephasing ended their experiment first. What would settle it?']}), []);
  assert.deepEqual([overlap('alpha beta gamma', 'alpha beta gamma'), overlap('alpha beta gamma', 'alpha beta gamma delta'), overlap('alpha beta', 'gamma delta')], [1, 0.75, 0]);
});

test('L10: a typed key is one to three single facts, the first on this idea, with one full, one partial and one wrong example', () => {
  const c = {form: 'words' as const, format: 'explain' as const};
  assert.deepEqual(rules({...WORDS, points: []}, c), ['L10']);
  assert.deepEqual(rules({...WORDS, points: [{text: 'the first'}, {text: 'a'}, {text: 'b'}, {text: 'c'}]}, c), ['L10']);
  assert.deepEqual(rules({...WORDS, points: [{text: 'the first, because more gates fit inside its T2 than inside the T2 of the second device that was listed here'}, WORDS.points![1]]}, c), ['L10']);
  assert.deepEqual(rules({...WORDS, points: [{text: 'the first', idea: 'i2'}, WORDS.points![1]]}, c), ['L10']);
  assert.deepEqual(rules({...WORDS, examples: WORDS.examples!.slice(0, 2)}, c), ['L10']);
  assert.deepEqual(rules({...WORDS, examples: WORDS.examples!.map((e) => ({...e, hits: [true, true]}))}, c), ['L10']);
});

test('L11: the length limits', () => {
  assert.deepEqual(rules({...TAP, why: Array.from({length: 36}, () => 'word').join(' ')}), ['L11']);
  assert.ok(rules({...TAP, stem: `${TAP.stem} ${Array.from({length: 40}, (_, k) => `extra${k}`).join(' ')}`}).includes('L11'));
});

test('a quote is matched word for word, whatever its case and punctuation; automatic captions get nine words in ten', () => {
  assert.ok(quoted('t2 can never be longer than twice t1', F));
  assert.ok(!quoted('T2 can never be longer than T1', F));
  assert.ok(!quoted('T2', F), 'a quote of a word or two proves nothing');
  const heard = 'a computation only works if all of its gates finish well inside tea two so the number of gates that fit is roughly tea two divided by the time one gate takes';
  assert.ok(!quoted(heard, F));
  assert.ok(!quoted('the number of gates that fit is roughly T2 divided by the time each gate takes', F));
  assert.ok(quoted('the number of gates that fit is roughly T2 divided by the time each gate takes', F, true), 'one word in fifteen misheard still matches');
});

test('the format follows the idea\'s history, and a stored tap keeps its choices in a fixed shuffled order', () => {
  assert.equal(formatFor('tap', {asked: 0, last: null, wordsRights: 0, rung: 0}), 'apply');
  assert.equal(formatFor('words', {asked: 1, last: 'right', wordsRights: 0, rung: 0.5}), 'apply');
  assert.equal(formatFor('words', {asked: 3, last: 'right', wordsRights: 1, rung: 2}), 'explain');
  assert.equal(formatFor('tap', {asked: 2, last: 'wrong', wordsRights: 0, rung: 0}), 'plain');
  const item = toItem(TAP, 'tap', 'apply', [2, 0, 1]);
  assert.deepEqual([item.right, item.choices!.map((c) => c.text)], [2, [TAP.wrong![0].text, TAP.wrong![1].text, TAP.key]]);
  assert.equal(item.choices![0].confuses, 'i2');
  assert.equal(toItem(WORDS, 'words', 'explain').points!.length, 2);
});

import {foundUnfair} from '../../convex/memory/items';

test('an idea the writer found no fair question for is not picked again for a week, unless a question was written for it since', () => {
  // (live: one idea took the first seat of a say-back and two /tests in a row, and each time cost a writer call to hear "no fair question" again)
  const D = 86_400_000, now = 100 * D;
  const skip = (ago: number) => ({state: 'rejected', fails: ['skip', 'the writer found no fair question'], at: now - ago * D});
  assert.equal(foundUnfair([{state: 'dropped', at: now}, skip(0)], now), true);
  assert.equal(foundUnfair([skip(8)], now), false, 'after a week it is tried again');
  assert.equal(foundUnfair([{state: 'ready', at: now}, skip(1)], now), false, 'a question written since stands');
  assert.equal(foundUnfair([{state: 'rejected', fails: ['L1', 'the quote is not in the passage'], at: now}], now), false, 'a draft that broke a rule says nothing about the idea');
  assert.equal(foundUnfair([], now), false);
});
