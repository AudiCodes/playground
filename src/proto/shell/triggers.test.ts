import test from 'node:test';
import assert from 'node:assert/strict';
import {blocked, wordsFor, capsFor, held, levelAfter, onAt, PROFILE, quietKinds, TRIGGERS, withdrawn, xpDue, type Raised, type TriggerId} from './triggers';

const MIN = 60_000, DAY = 86_400_000, NOW = Date.UTC(2026, 11, 3, 15), DAY0 = Date.UTC(2026, 11, 3);
const on = {often: 'on' as const, recommendTest: true};
const gate = (id: TriggerId, shown: Raised[], over: Partial<Parameters<typeof blocked>[0]> = {}) =>
  blocked({trigger: TRIGGERS[id], words: TRIGGERS[id].words, level: 2, profile: on, shown, now: NOW, dayStart: DAY0, sessionStart: NOW - 60 * MIN, ...over});
const row = (mins: number, over: Partial<Raised> = {}): Raised => ({key: `k${mins}`, skill: 'test-line', at: NOW - mins * MIN, end: 'answered', ...over});

test('the table: level 1 offers only the test when a line is finished; level 2 the seven rows and the older cards; level 0 nothing', () => {
  const at = (level: 0 | 1 | 2) => (Object.keys(TRIGGERS) as TriggerId[]).filter(id => onAt(TRIGGERS[id], level, PROFILE));
  assert.deepEqual(at(1), ['test-line']);
  assert.deepEqual(at(2).sort(), ['another-way', 'before-you-build', 'guess-first', 'lesson-asked', 'lesson-done', 'lesson-missed', 'lesson-open', 'quick-check', 'say-back', 'step-back', 'tell-apart', 'test-line', 'test-xp']);
  assert.deepEqual(at(0), []);
  assert.deepEqual(at(2).filter(id => !onAt(TRIGGERS[id], 2, {recommendTest: false})).sort(), ['test-line', 'test-xp'], '"Recommend a test" off takes the test cards away');
});

test('the caps are data: per sitting, per day, the gap, and "fewer" halves them, never under one', () => {
  assert.deepEqual(capsFor(2, 'on'), {perSession: 3, perDay: 4, gapMs: 15 * MIN});
  assert.deepEqual(capsFor(1, 'on'), {perSession: 1, perDay: 2, gapMs: 30 * MIN});
  assert.deepEqual(capsFor(2, 'fewer'), {perSession: 1, perDay: 2, gapMs: 15 * MIN});
  assert.deepEqual(capsFor(1, 'fewer'), {perSession: 1, perDay: 1, gapMs: 30 * MIN});
});

test('the per-sitting cap holds: one at level 1, three at level 2; a new sitting starts the count again', () => {
  assert.equal(gate('test-line', [row(40)], {level: 1}), 'session', 'one this sitting already');
  assert.equal(gate('test-line', [row(40)], {level: 1, sessionStart: NOW - 5 * MIN}), null, 'a new sitting');
  assert.equal(gate('lesson-open', [row(50), row(35)]), null, 'two of three');
  assert.equal(gate('lesson-open', [row(55), row(40), row(20)]), 'session', 'three of three');
  assert.equal(gate('lesson-open', [row(55, {end: 'stale'}), row(40), row(20)]), null, 'a card withdrawn unseen does not count');
});

test('the day cap and the gap', () => {
  const day = [row(300), row(200), row(100), row(70)];
  assert.equal(gate('lesson-open', day, {sessionStart: NOW - 10 * MIN}), 'day');
  assert.equal(gate('lesson-open', [row(10)], {sessionStart: NOW}), 'gap', 'ten minutes ago, gap is fifteen');
  assert.equal(gate('lesson-open', [row(16)], {sessionStart: NOW}), null);
  assert.equal(gate('test-line', [row(20)], {level: 1, sessionStart: NOW}), 'gap', 'level 1 waits thirty minutes');
});

test('a "Not now" closes every card for thirty minutes; a run of them quiets that kind for three days, then seven', () => {
  const no = (mins: number, skill = 'lesson-open'): Raised => ({key: `n${mins}`, skill, at: NOW - mins * MIN, end: 'declined'});
  assert.equal(gate('test-line', [no(20)], {sessionStart: NOW}), 'declined', 'any kind, for half an hour');
  assert.equal(gate('test-line', [no(31)], {sessionStart: NOW}), null);
  assert.deepEqual(quietKinds([no(60 * 30), no(60 * 40)], NOW), ['lesson'], 'two in a row: quiet');
  assert.deepEqual(quietKinds([no(60 * 30), no(60 * 40)], NOW + 3 * DAY), [], 'for three days');
  assert.deepEqual(quietKinds([no(60 * 30), no(60 * 40), no(60 * 50)], NOW + 5 * DAY), ['lesson'], 'three in a row: a week');
  assert.deepEqual(quietKinds([no(60 * 30), {...no(60 * 35), end: 'answered'}, no(60 * 40)], NOW), [], 'a yes breaks the run');
  assert.deepEqual(quietKinds([no(60 * 30), {...no(60 * 35), end: 'typed-past'}, no(60 * 40)], NOW), [], 'typing past one is not a no');
  assert.equal(gate('lesson-open', [no(60 * 30), no(60 * 40)], {sessionStart: NOW}), 'quiet');
  assert.equal(gate('test-line', [no(60 * 30), no(60 * 40)], {sessionStart: NOW}), null, 'another kind is not quieted');
});

test('never the same words twice in a day, and "Only when I ask" means nothing', () => {
  assert.equal(gate('test-line', [row(120, {words: TRIGGERS['test-line'].words})], {sessionStart: NOW}), 'words');
  assert.notEqual(wordsFor(TRIGGERS['test-line'], 'Line A'), wordsFor(TRIGGERS['test-line'], 'Line B'), 'a card names its line, so two lines are two wordings');
  assert.equal(gate('test-line', [row(60 * 20, {words: TRIGGERS['test-line'].words})], {sessionStart: NOW, dayStart: NOW - 60 * MIN}), null, 'yesterday is fine');
  assert.equal(gate('test-line', [], {profile: {...on, often: 'off'}}), 'off');
  assert.equal(gate('test-line', [], {level: 0}), 'level');
});

test('a card held behind the never list is let go unseen: ten minutes, fifteen for a line test, never for the XP test', () => {
  assert.equal(withdrawn(TRIGGERS['lesson-missed'], NOW - 11 * MIN, NOW), true);
  assert.equal(withdrawn(TRIGGERS['test-line'], NOW - 11 * MIN, NOW), false);
  assert.equal(withdrawn(TRIGGERS['test-line'], NOW - 16 * MIN, NOW), true);
  assert.equal(withdrawn(TRIGGERS['test-xp'], NOW - 9 * DAY, NOW), false);
});

test('never interrupt: typing, scrolling, a playing video, the first minute of a source (the opening card excepted)', () => {
  const t = TRIGGERS['test-line'];
  assert.equal(held({trigger: t, now: NOW, lastTyped: NOW - 3000}), true);
  assert.equal(held({trigger: t, now: NOW, lastTyped: NOW - 6000}), false);
  assert.equal(held({trigger: t, now: NOW, lastScrolled: NOW - 8000}), true);
  assert.equal(held({trigger: t, now: NOW, playing: true}), true);
  assert.equal(held({trigger: t, now: NOW, openedAt: NOW - 30_000}), true);
  assert.equal(held({trigger: TRIGGERS['lesson-open'], now: NOW, openedAt: NOW - 30_000}), false);
});

test('the XP test: 120 XP since the last test and 3 ideas met 2+ days ago; declined, it comes back at +60, then +120', () => {
  const ideas = [NOW - 3 * DAY, NOW - 2.5 * DAY, NOW - 2 * DAY, NOW - 1000];
  assert.equal(xpDue({xpSinceTest: 119, ideasMetAt: ideas, now: NOW, declinedAtXp: []}), null);
  assert.equal(xpDue({xpSinceTest: 130, ideasMetAt: ideas, now: NOW, declinedAtXp: []}), 130);
  assert.equal(xpDue({xpSinceTest: 130, ideasMetAt: ideas.slice(1), now: NOW, declinedAtXp: []}), null, 'only two ideas old enough');
  assert.equal(xpDue({xpSinceTest: 170, ideasMetAt: ideas, now: NOW, declinedAtXp: [125]}), null, 'declined at 125: next at 185');
  assert.equal(xpDue({xpSinceTest: 185, ideasMetAt: ideas, now: NOW, declinedAtXp: [125]}), 185);
  assert.equal(xpDue({xpSinceTest: 300, ideasMetAt: ideas, now: NOW, declinedAtXp: [125, 185]}), null, 'then +120: 305');
  assert.equal(xpDue({xpSinceTest: 430, ideasMetAt: ideas, now: NOW, declinedAtXp: [125, 185, 305]}), 430, 'then every 120');
  assert.equal(xpDue({xpSinceTest: 400, ideasMetAt: ideas, now: NOW, declinedAtXp: [], lastShown: NOW - 2 * DAY}), null, 'never two in three days');
});

test('the hidden level moves with what he does, never to 0 by itself', () => {
  assert.equal(levelAfter(1, {lessonTaken: true}), 2);
  assert.equal(levelAfter(2, {lessonDeclineRun: 3}), 1);
  assert.equal(levelAfter(2, {lessonDeclineRun: 2}), 2);
  assert.equal(levelAfter(1, {lessonPresses: 3}), 2);
  assert.equal(levelAfter(1, {lessonDeclineRun: 9}), 1);
  assert.equal(levelAfter(0, {lessonTaken: true}), 0, 'the map tutor set nothing: that stands');
});

test('the profile defaults: no briefs, normal, tests recommended; no word "deep" or "shallow" in any card', () => {
  assert.deepEqual(PROFILE, {briefs: false, often: 'on', recommendTest: true});
  assert.doesNotMatch(Object.values(TRIGGERS).map(t => t.words).join(' '), /deep|shallow|math academy/i);
  assert.ok(Object.values(TRIGGERS).every(t => t.words.split(/[.?]/).filter(Boolean).length <= 2), 'short cards');
});

test('the half hour after a "Not now" counts from the press, not from when the card went up', () => {
  const sat: Raised = {key: 'k', skill: 'lesson-open', at: NOW - 40 * MIN, end: 'declined', endedAt: NOW - 5 * MIN};
  assert.equal(gate('test-line', [sat], {sessionStart: NOW}), 'declined', 'up for 35 minutes, declined 5 minutes ago');
});
