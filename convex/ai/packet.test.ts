import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ideaLine, packetLines, type Attempt, type Packet, type PacketIdea} from './packet';

const D = 86_400_000, NOV28 = Date.UTC(2026, 10, 28, 12);
const idea = (over: Partial<PacketIdea> = {}): PacketIdea => ({name: 'Decoherence', met: NOV28, asked: 0, right: 0, typed: 0, last: null, ...over});
const packet = (over: Partial<Packet> = {}): Packet => ({ideas: [], attempts: [], wrong: [], quiet: [], ...over});

test('block 3: an idea reads in exactly one of four states, and "never asked" is its own', () => {
  assert.equal(ideaLine(idea()), '- Decoherence: you explained it on 28 Nov. They have not used it.');
  assert.equal(ideaLine(idea({words: 'the qubit  leaks into the room'})), '- Decoherence, in their words: "the qubit leaks into the room"');
  assert.equal(ideaLine(idea({asked: 2, right: 2, typed: 1, last: 'right', lastAt: NOV28 + D})), '- Decoherence: asked twice, right twice, last 29 Nov, once in their own words');
  assert.equal(ideaLine(idea({asked: 1, right: 1, last: 'right', lastAt: NOV28 + D})), '- Decoherence: asked once, right once, last 29 Nov, by choosing an answer only');
  assert.equal(ideaLine(idea({asked: 1, last: 'wrong', lastAt: NOV28 + 2 * D, picked: 'It relaxes to the ground state', mixed: 'dephasing'})),
    '- Decoherence: asked 30 Nov, missed. They picked: "It relaxes to the ground state". Mixed up with dephasing.');
  assert.equal(ideaLine(idea({asked: 3, right: 2, last: 'dontknow', lastAt: NOV28 + 2 * D, words: 'x'})), '- Decoherence: asked 30 Nov, said they did not know.', 'a miss outranks earlier right answers and their own words');
  for (const line of [ideaLine(idea()), ideaLine(idea({words: 'x'}))]) assert.ok(!/right|missed|wrong/.test(line), 'never asked is never folded into right or wrong');
  assert.match(ideaLine(idea({needed: true})), /Decoherence \(an idea of this line builds on it\)/);
});

test('block 3 holds at most eight ideas of the line and four they build on', () => {
  const p = packet({ideas: [...Array.from({length: 12}, (_, k) => idea({name: `Idea ${k}`})), ...Array.from({length: 6}, (_, k) => idea({name: `Needed ${k}`, needed: true}))]});
  const lines = packetLines(p).split('\n').filter(l => l.startsWith('- '));
  assert.deepEqual([lines.filter(l => l.includes('Idea ')).length, lines.filter(l => l.includes('Needed ')).length], [8, 4]);
});

test('block 4: their last five check answers, newest first, each with the question in a few words and what they said', () => {
  const a = (k: number, over: Partial<Attempt> = {}): Attempt => ({at: NOV28 + k * D, idea: 'Atom loss', stem: `Question ${k} about a long run with many atoms missing from the array?`, result: 'right', form: 'tap', ...over});
  const text = packetLines(packet({attempts: [a(6, {result: 'wrong', said: 'Raise the laser power'}), a(5, {result: 'partial', form: 'words', said: 'they vanish'}), a(4, {result: 'dontknow'}), a(3, {self: true, form: 'words', said: 'x'}), a(2), a(1)]}));
  const lines = text.split('\n').filter(l => l.startsWith('- '));
  assert.equal(lines.length, 5);
  assert.match(lines[0], /^- 4 Dec, on Atom loss: "Question 6 .*" missed\. They picked: "Raise the laser power"$/);
  assert.match(lines[1], /partly right\. They wrote: "they vanish"$/);
  assert.match(lines[2], /did not know$/);
  assert.match(lines[3], /counted right at their own call/);
  assert.match(text, /the app asked and graded these, you did not see them/);
});

test('blocks 5, 6 and 7: open wrong pictures, what is coming back on this line, and what they waved off', () => {
  const text = packetLines(packet({
    ideas: [idea({name: 'Atom loss', due: true, asked: 1, last: 'wrong', lastAt: NOV28}), idea({name: 'Threshold'}), idea({name: 'Blockade', due: true}), idea({name: 'A', due: true}), idea({name: 'B', due: true})],
    wrong: [{idea: 'Atom loss', text: 'Picked "an empty site is a 0", which would be right if a missing atom were a qubit in state 0.'}, {idea: 'x', text: 'a'}, {idea: 'y', text: 'b'}, {idea: 'z', text: 'c'}],
    quiet: ['Say it back', 'Quick check'],
  }));
  assert.match(text, /Wrong pictures still open:\n- Atom loss: Picked 'an empty site is a 0'/);
  assert.equal(text.split('Wrong pictures still open:\n')[1].split('\n\n')[0].split('\n').length, 3);
  assert.match(text, /Coming back here \(due for a check; use one in passing if the answer leans on it, never as a round of questions\): Atom loss; Blockade; A$/m);
  assert.match(text, /Suggestions they keep declining, so do not make them: Say it back, Quick check\.$/);
  assert.match(packetLines(packet({mode: 'off', quiet: ['Say it back']})), /^They turned suggestions off/);
});

test('nothing to say is nothing at all, and nothing in it can close the memory block', () => {
  assert.equal(packetLines(packet()), '');
  assert.ok(!packetLines(packet({ideas: [idea({words: 'he said "quote" here'})]})).includes('"quote"'));
});
