import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BANK, names, nextOffer, quiet, reasked, standing, wantsOnlyAnswer, type BankIdea, type Gate, type Offer, type Ledger, type Moment, type Shown} from './autoSkills';

const D = 86_400_000, NOW = Date.now(), DAY0 = NOW - (NOW % D);
const idea = (id: string, name: string, board: string, over: Partial<BankIdea> = {}): BankIdea => ({id, name, aliases: [], boards: [board], hold: 'seen', used: false, due: false, at: NOW - 3 * D, ...over});
const ledger = (ideas: BankIdea[], over: Partial<Ledger> = {}): Ledger => ({ideas, sat: ['A', 'B'], map: 'M', ...over});
// (the older bank cards, at level 2 with the test cards off so a finished line reaches them)
const gate = (often: 'on' | 'fewer' | 'off' = 'on', over: Partial<Gate> = {}): Gate => ({level: 2, profile: {often, recommendTest: false}, sessionStart: DAY0, ...over});
const offer = (m: Moment, l: Ledger, shown: Shown[] = [], mode: 'on' | 'fewer' | 'off' = 'on', over: Partial<Gate> = {}) => nextOffer(m, l, shown, NOW, DAY0, gate(mode, over));
const L = ledger([idea('i1', 'decoherence', 'A'), idea('i2', 'atom loss', 'B'), idea('i3', 'error threshold', 'B', {hold: 'yours', used: true})]);

test('the bank is one registry: the trigger table rows and the older cards, and neither /test nor /brief is one of them', () => {
  assert.deepEqual([...new Set(BANK.map(s => s.id))].sort(), ['another-way', 'before-you-build', 'guess-first', 'lesson-asked', 'lesson-done', 'lesson-missed', 'lesson-open', 'quick-check', 'say-back', 'step-back', 'tell-apart', 'test-line', 'test-xp']);
  for (const s of BANK) assert.ok(s.header.length <= 13, s.id);
});

test('say it back: a finished line in a channel he sat in that still holds an idea he only saw', () => {
  const done: Moment = {kind: 'line-done', nodeId: 'n1', boardId: 'A', text: 'Lukin: neutral atoms', next: 'QuEra roadmap'};
  const got = offer(done, L)!;
  assert.equal(got.skill, 'say-back'); assert.equal(got.key, 'say-back:n1');
  assert.equal(got.prompt, 'Say the main idea of this one back, in a sentence or two?');
  assert.deepEqual(got.act, {do: 'check', ask: {kind: 'sayback', next: 'QuEra roadmap', only: ['i1']}});
  assert.equal(offer({...done, boardId: 'Z'}, L), null, 'a channel he opened and left');
  assert.equal(offer({...done, boardId: 'B'}, ledger([idea('i3', 'x', 'B', {hold: 'yours', used: true})])), null, 'nothing there is only seen');
  assert.equal(offer(done, L, [{key: 'say-back:n1', skill: 'say-back', at: NOW - D, end: 'declined'}]), null, 'once per line');
});

test('come due: the first open of a day with two ideas due or coming back offers a short test on just those; no count, once a day per map', () => {
  const due = ledger([idea('i1', 'a', 'A', {due: true}), idea('i2', 'b', 'B', {due: true}), idea('i3', 'c', 'B', {due: true}), idea('i4', 'd', 'Z', {due: true})]);
  const open: Moment = {kind: 'sitting-start', boardId: 'M', awayDays: 0};
  const got = offer(open, due)!;
  assert.equal(got.skill, 'quick-check'); assert.equal(got.prompt, 'Some ideas have come round again. A short test on just those?');
  assert.deepEqual(got.act, {do: 'due-test', mapId: 'M'});
  assert.equal(offer(open, ledger([idea('i1', 'a', 'A', {due: true}), idea('i4', 'd', 'Z', {due: true})])), null, 'one due idea he met is not enough');
  assert.equal(offer(open, ledger([idea('i1', 'a', 'A', {never: true}), idea('i2', 'b', 'B', {never: true})])), null, 'ideas never asked are not due: no card on return');
  assert.equal(offer({...open, awayDays: 40}, ledger(Array.from({length: 40}, (_, k) => idea(`m${k}`, `idea ${k}`, 'A', {due: true}))))!.prompt, got.prompt, 'the same card after a month: no count of what is waiting');
  assert.equal(offer(open, due, [{key: got.key, skill: 'quick-check', at: NOW - 3 * 3_600_000, end: 'declined'}]), null, 'not again that day');
  const yesterday = nextOffer(open, due, [{key: got.key, skill: 'quick-check', at: NOW - 3 * 3_600_000, end: 'declined'}], NOW + D, DAY0 + D, gate('on', {sessionStart: DAY0 + D}));
  assert.equal(yesterday?.skill, 'quick-check', 'the next day it may be offered again');
});

test('a line with no source, such as a code step, is never offered a lesson when it opens: there is nothing to teach it from', () => {
  const step: Moment = {kind: 'line-opened', nodeId: 'n9', boardId: 'C', fresh: true, briefed: true, text: 'Store a qubit as a length-2 array', learn: []};
  assert.equal(offer(step, L), null);
  assert.equal(offer({...step, source: true}, L)?.skill, 'lesson-open', 'the same line with a source is');
});

test('a second miss on one idea, in a test, a check or a lesson, offers a talk in its chat; once per miss count', () => {
  const twice = ledger([idea('i1', 'decoherence', 'A'), idea('i2', 'atom loss', 'B', {misses: 2, missedAt: NOW - 3_600_000})]);
  const open: Moment = {kind: 'sitting-start', boardId: 'M', awayDays: 0};
  const got = offer(open, twice)!;
  assert.equal(got.skill, 'lesson-missed'); assert.equal(got.prompt, 'Atom loss: missed twice. Talk this one through?');
  assert.deepEqual(got.act, {do: 'talk', ideaId: 'i2'}); assert.equal(got.key, 'talk:i2:2');
  assert.equal(offer(open, ledger([idea('i2', 'atom loss', 'B', {misses: 2, missedAt: NOW - 2 * D})])), null, 'a miss of days ago is not this moment');
  assert.equal(offer(open, ledger([idea('i2', 'atom loss', 'B', {misses: 2})])), null, 'a right answer came after the miss');
  assert.equal(offer(open, twice, [{key: 'talk:i2:2', skill: 'lesson-missed', at: NOW - 60 * 60_000 * 2, end: 'declined'}]), null, 'a no holds');
  assert.equal(offer(open, ledger([idea('i2', 'atom loss', 'B', {misses: 1, missedAt: NOW - 3_600_000})])), null, 'one miss is not two');
});

test('before you build on it: a fresh line that leans on an idea never asked or coming back; guess first otherwise', () => {
  const open: Moment = {kind: 'line-opened', nodeId: 'n5', boardId: 'C', fresh: true, video: true, text: 'Error correction under decoherence', learn: ['what limits how many qubits you can pack in']};
  const got = offer(open, L)!;
  assert.equal(got.skill, 'before-you-build'); assert.equal(got.prompt, 'This one leans on decoherence. One question on it first?');
  assert.deepEqual(got.act, {do: 'check', ask: {kind: 'one', only: ['i1']}});
  const back = ledger([idea('i1', 'decoherence', 'A', {used: true, asked: 2, missed: true})]);
  assert.equal(offer(open, back)!.skill, 'before-you-build', 'an idea coming back after a miss counts too');
  assert.equal(offer(open, ledger([idea('i1', 'decoherence', 'A', {used: true, asked: 2})]))!.skill, 'guess-first', 'one he has answered and not missed does not');
  assert.equal(offer({...open, fresh: false}, L), null, 'only before he has started');
  // one offer at a time: the line that leans on an idea gets that offer, never both
  assert.equal(offer(open, L, [{key: 'before:n5', skill: 'before-you-build', at: NOW - D, end: 'answered'}])!.skill, 'guess-first');
});

test('guess first: one guess before the source, never once he was briefed and never on an idea he holds a wrong picture of', () => {
  const open: Moment = {kind: 'line-opened', nodeId: 'n5', boardId: 'C', fresh: true, video: true, text: 'A talk on packing qubits', learn: ['what limits how many qubits you can pack in.']};
  const guess = offer(open, L)!;
  assert.equal(guess.skill, 'guess-first'); assert.equal(guess.prompt, 'Before you start: a guess at what limits how many qubits you can pack in?');
  assert.deepEqual([guess.act.do, guess.act.do === 'guess' && guess.act.about], ['guess', 'what limits how many qubits you can pack in'], 'a guess is a message and a row that weighs nothing, never a check');
  assert.equal(offer({...open, briefed: true}, L), null, 'the tutor already told him what it holds');
  assert.equal(offer({...open, learn: []}, L), null);
  assert.equal(offer({...open, learn: ['why atom loss matters']}, ledger([idea('i2', 'atom loss', 'C', {wrong: true})])), null, 'a wrong guess could be remembered over its correction');
});

test('stopping a video for questions is not a suggestion: the video\'s first card asks (asks.ts watchOffer), and one left standing from before is not put back', () => {
  assert.ok(!BANK.some(s => (s.id as string) === 'chapter-stops'));
  assert.deepEqual(standing([{key: 'chapters:yt1', skill: 'chapter-stops', at: NOW - 60_000}, {key: 'guess:n5', skill: 'guess-first', at: NOW - 60_000}]).map(r => r.key), ['guess:n5']);
});

test('asking about an idea again is not an offer: the idea he named just comes back, silently', () => {
  assert.equal(reasked('wait what was Atom Loss again?', L, NOW), 'i2');
  assert.equal(reasked('what is a qubit', L, NOW), null);
  assert.equal(reasked('atom loss?', ledger([idea('i2', 'atom loss', 'B', {at: NOW - 3_600_000})]), NOW), null, 'met today: not a re-ask');
  assert.equal(reasked('atom loss?', ledger([idea('i2', 'atom loss', 'Z')]), NOW), null, 'from a whiteboard he never sat in');
  assert.ok(names('so the lost atoms get refilled', {name: 'atom loss', aliases: ['lost atoms']}));
  assert.ok(!names('the cat sat', {name: 'at', aliases: []}), 'a very short name never matches');
});

test('after a miss: tell them apart when his pick belongs to another idea, one step back after two misses, else asked another way', () => {
  const miss: Moment = {kind: 'missed', ideaId: 'i2'};
  const again = offer(miss, L)!;
  assert.equal(again.skill, 'another-way'); assert.equal(again.prompt, 'The one you missed, asked another way?');
  assert.deepEqual(again.act, {do: 'check', ask: {kind: 'retest', only: ['i2']}});
  assert.equal(offer({kind: 'missed', ideaId: 'nope'}, L), null);
  const apart = offer({...miss, confuses: 'i1'}, L)!;
  assert.equal(apart.skill, 'tell-apart'); assert.equal(apart.key, 'apart:i1:i2');
  assert.equal(apart.prompt, 'Atom loss and decoherence are easy to mix up. One case to sort?');
  assert.deepEqual(apart.act, {do: 'check', ask: {kind: 'apart', only: ['i2', 'i1']}});
  assert.equal(offer({...miss, confuses: 'i1'}, L, [{key: 'apart:i1:i2', skill: 'tell-apart', at: NOW - D, end: 'answered'}])!.skill, 'another-way', 'once per pair');
  assert.equal(offer({...miss, confuses: 'gone'}, L)!.skill, 'another-way', 'a pick that names no idea of his');
  const twice = ledger([idea('i1', 'decoherence', 'A'), idea('i2', 'atom loss', 'B', {misses: 2, missed: true, asked: 2, used: true, needs: ['i1']})]);
  assert.equal(offer(miss, twice)!.skill, 'lesson-missed', 'two misses: the talk leads');
  assert.deepEqual(offer(miss, twice)!.act, {do: 'talk', ideaId: 'i2'});
  const back = offer(miss, twice, [{key: 'talk:i2:2', skill: 'lesson-missed', at: NOW - D, end: 'answered'}])!;
  assert.equal(back.skill, 'step-back'); assert.equal(back.prompt, 'Atom loss leans on decoherence. One question on that first?');
  assert.deepEqual(back.act, {do: 'check', ask: {kind: 'one', only: ['i1']}});
  assert.equal(offer(miss, ledger([idea('i1', 'decoherence', 'A', {asked: 2, used: true}), idea('i2', 'atom loss', 'B', {misses: 2, needs: ['i1']})]), [{key: 'talk:i2:2', skill: 'lesson-missed', at: NOW - D, end: 'answered'}])!.skill, 'another-way', 'what it leans on is not shaky');
  assert.equal(offer(miss, ledger([idea('i1', 'decoherence', 'A'), idea('i2', 'atom loss', 'B', {misses: 1, needs: ['i1']})]))!.skill, 'another-way', 'one miss is not two');
});

test('nothing is offered after the answer to a quick question, or once he says "just tell me"', () => {
  const done: Moment = {kind: 'line-done', nodeId: 'n1', boardId: 'A', text: 'Lukin: neutral atoms'};
  assert.equal(offer(done, L)!.skill, 'say-back');
  assert.equal(offer({...done, quick: true}, L), null);
  assert.deepEqual(['what is T2 again?', 'just tell me the answer please, I have read a lot about this already today', 'ok', 'explain how the surface code works', 'walk me through why the threshold exists and what happens above it and below it in a real machine'].map(wantsOnlyAnswer), [true, true, false, false, false]);
});

test('a suggestion still on the box is standing: a reload brings it back instead of losing it', () => {
  const rows: Shown[] = [{key: 'a', skill: 'say-back', at: NOW - 60_000}, {key: 'b', skill: 'another-way', at: NOW - 120_000, end: 'declined'}];
  assert.deepEqual(standing(rows).map(r => r.key), ['a']);
});

test('the caps come from triggers.ts: the gap, the day, the sitting, off; the older cards are off at level 1', () => {
  const v = (line: string, video = false): Moment => ({kind: 'line-opened', nodeId: line, boardId: 'C', fresh: true, video, source: true, text: 'A talk on packing qubits', learn: ['what limits how many qubits you can pack in.']});
  const at = (mins: number, over: Partial<Shown> = {}): Shown => ({key: `k${mins}`, skill: 'guess-first', at: NOW - mins * 60_000, end: 'answered', ...over});
  const fresh = {sessionStart: NOW};
  assert.equal(offer(v('a'), L, [at(3)], 'on', fresh), null, 'something was offered three minutes ago');
  assert.equal(offer(v('a'), L, [at(16)], 'on', fresh)?.skill, 'lesson-open', 'past the fifteen minute gap, the lesson card leads at level 2');
  assert.equal(offer(v('a'), L, [], 'off'), null);
  assert.equal(offer(v('a'), L, [], 'on', {level: 1}), null, 'level 1: no lesson and no bank card on an opening');
  assert.equal(offer(v('a'), L, [], 'on', {level: 0}), null);
  const no = (h: number): Shown => ({key: `c${h}`, skill: 'guess-first', at: NOW - h * 3_600_000 - D, end: 'declined'});
  assert.deepEqual(quiet([no(1), no(2), no(3)], NOW), ['guess-first']);
  assert.equal(offer(v('a', true), L, [no(1), no(2), no(3)], 'on', fresh), null, 'the check kind is quiet: nothing else stands in on a video opening');
});

test('the new rows: a finished line offers a test with Tomorrow, at both levels; a missed idea twice offers a lesson at level 2', () => {
  const done: Moment = {kind: 'line-done', nodeId: 'n1', boardId: 'A', text: 'Lukin: neutral atoms'};
  for (const level of [1, 2] as const) {
    const got: Offer = offer(done, L, [], 'on', {level, profile: {often: 'on', recommendTest: true}})!;
    assert.equal(got.skill, 'test-line'); assert.equal(got.prompt, 'Line done: "Lukin: neutral atoms". Test yourself on it?');
    assert.deepEqual([got.yes, got.also?.label], ['Test me now', 'Tomorrow']);
  }
  assert.equal(offer({...done, minutes: 4}, L, [], 'on', {level: 1, profile: {often: 'on', recommendTest: true}}), null, 'a tick under ten minutes is a skim');
  assert.equal(offer({...done, boardId: 'C'}, ledger([idea('i1', 'decoherence', 'A')], {sat: ['A', 'C']}), [], 'on', {level: 1, profile: {often: 'on', recommendTest: true}}), null, 'nothing saved from its channel: nothing to test, no card');
  assert.equal(offer({...done, boardId: 'C'}, ledger([idea('i1', 'decoherence', 'C')], {sat: ['A']}), [], 'on', {level: 1, profile: {often: 'on', recommendTest: true}}), null, 'never sat in its channel: no card');
  const twice = ledger([idea('i1', 'decoherence', 'A', {misses: 2, missed: true})]);
  assert.equal(offer({kind: 'missed', ideaId: 'i1'}, twice, [], 'on', {sessionStart: NOW})?.skill, 'lesson-missed');
  assert.equal(offer({kind: 'missed', ideaId: 'i1'}, twice, [], 'on', {level: 1}), null);
  const tomorrow = nextOffer({kind: 'sitting-start', boardId: 'M', awayDays: 1}, L, [], NOW + D, DAY0 + D, gate('on', {level: 1, profile: {often: 'on', recommendTest: true}, sessionStart: NOW + D, later: [{nodeId: 'n1', text: 'Lukin: neutral atoms', day: new Date(DAY0).toISOString().slice(0, 10)}]}));
  assert.equal(tomorrow?.key, 'test-later:n1', 'the test he put off comes at the next day\'s first sitting');
});

test('a suggestion still standing when the page went away is offered again, outside the gap and the daily count', () => {
  const opened: Moment = {kind: 'line-opened', nodeId: 'n2', boardId: 'A', fresh: true, video: true, text: 'Lukin talk', learn: ['how atoms are trapped']};
  const stood: Shown = {key: 'guess:n2', skill: 'guess-first', at: NOW - 60_000};
  assert.equal(offer(opened, L, [stood])?.key, 'guess:n2', 'never answered, declined or typed past: it comes back');
  const full: Shown[] = [stood, ...[1, 2, 3].map(i => ({key: `k${i}`, skill: 'say-back', at: NOW - i * 1000, end: 'answered' as const}))];
  assert.equal(offer(opened, L, full)?.key, 'guess:n2', 'it was already counted once today');
  for (const end of ['answered', 'declined', 'typed-past', 'stale'] as const) assert.equal(offer(opened, L, [{...stood, end}]), null, end);
});

test('before you build: an idea met only in the planning chat is not something the line leans on', () => {
  const opened: Moment = {kind: 'line-opened', nodeId: 'n1', boardId: 'A', fresh: true, video: true, text: 'Kurzgesagt, Quantum computing explained', learn: []};
  const planning = ledger([idea('i9', 'Quantum computing', 'M')], {sat: ['A', 'M'], map: 'M'});
  assert.equal(offer(opened, planning), null, 'the tutor named the topic while orienting him: he has not studied it');
  const elsewhere = ledger([idea('i9', 'Quantum computing', 'B')], {sat: ['A', 'B'], map: 'M'});
  assert.equal(offer(opened, elsewhere)?.skill, 'before-you-build');
});

test('a run of "Not now" quiets a kind on its own map only', () => {
  const done: Moment = {kind: 'line-done', nodeId: 'n1', boardId: 'A', text: 'Lukin: neutral atoms'};
  const no = (h: number, boardId: string): Shown => ({key: `t${h}${boardId}`, skill: 'test-line', at: NOW - h * 3_600_000 - D, end: 'declined', boardId});
  const here = ledger(L.ideas, {boards: ['M', 'A', 'B']}), lv = {level: 1 as const, profile: {often: 'on' as const, recommendTest: true}};
  assert.equal(offer(done, here, [no(1, 'A'), no(2, 'A'), no(3, 'B')], 'on', lv), null, 'three on this map: quiet');
  assert.equal(offer(done, here, [no(1, 'X'), no(2, 'X'), no(3, 'X')], 'on', lv)?.skill, 'test-line', 'three on another map do not count here');
});

test('the XP test card, through the clock seam (Bank.ts pg.bankShiftDays): 120 minutes answered and three ideas met two days back raise it at the next sitting', () => {
  const shift = 3 * D, now = NOW + shift, day0 = DAY0 + shift;
  const met = ledger([idea('i1', 'a', 'A', {at: NOW - D}), idea('i2', 'b', 'B', {at: NOW - D}), idea('i3', 'c', 'B', {at: NOW - D})]);
  const open: Moment = {kind: 'sitting-start', boardId: 'M', awayDays: 0};
  const card = nextOffer(open, met, [], now, day0, {...gate('on', {sessionStart: day0}), profile: {often: 'on', recommendTest: true}, xp: 120});
  assert.equal(card?.skill, 'test-xp');
  assert.equal(card?.prompt, '120 XP done. A test shows what stuck.');
  assert.equal(nextOffer(open, met, [], now, day0, {...gate('on', {sessionStart: day0}), profile: {often: 'on', recommendTest: true}, xp: 119})?.skill === 'test-xp', false, 'not at 119');
});
