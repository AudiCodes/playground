import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sourceLine, spanFor} from '../../convex/memory/span';
import {F, I1} from '../../convex/memory/fixtureF';

const idea = {name: I1.name, statement: 'The number of gates that fit in a computation is roughly T2 divided by the time one gate takes.', aliases: I1.aliases};
const filler = (n: number, word: string) => Array.from({length: n}, (_, k) => ({t: k * 5, text: `${word} number ${k} about lasers and vacuum chambers`}));

test('a passage he highlighted that the idea came from is used first', () => {
  const got = spanFor(idea, {highlights: [{quote: F, where: 'Evered 2023', panelId: 'p1'}], captions: [{videoId: 'v', title: 'A talk', cues: [{t: 0, text: F}], auto: false}], chat: [{id: 'm1', text: F}]})!;
  assert.deepEqual([got.kind, got.label, got.panelId, got.text], ['highlight', 'your highlight in Evered 2023', 'p1', F]);
  assert.equal(spanFor(idea, {highlights: [{quote: 'T2 over gate time', where: 'x'}], chat: [{id: 'm1', text: F}]})!.kind, 'chat', 'a highlight of a few words cannot carry a question');
});

test('captions: the stretch of the video that says the idea, with the second it starts at', () => {
  const said = [{t: 760, text: 'so a computation only works if all of its gates finish well inside T2'}, {t: 765, text: 'which means the number of gates that fit is roughly T2 divided by the time one gate takes'}];
  const cues = [...filler(150, 'intro'), ...said, ...filler(150, 'outro').map(c => ({...c, t: c.t + 800}))];
  const got = spanFor(idea, {captions: [{videoId: 'vid1', title: "Lukin's talk", cues, auto: true}], chat: [{id: 'm1', text: F}]})!;
  assert.equal(got.kind, 'captions');
  assert.ok(got.text.includes('gates finish well inside T2') && got.text.includes('divided by the time one gate takes'));
  assert.ok(got.text.length <= 1500);
  assert.equal(got.fuzzy, true, 'automatic captions are matched loosely');
  assert.equal(got.videoId, 'vid1');
  assert.ok(got.t! <= 760 && got.t! >= 600, `starts near where it is said: ${got.t}`);
  assert.match(got.label, /^\d+:\d\d in Lukin's talk$/);
  assert.equal(spanFor(idea, {captions: [{videoId: 'v', title: 'Other', cues: filler(50, 'nothing'), auto: false}]}), null, 'a video that never says it gives nothing');
});

test('page text: the paragraphs of the paper that say the idea', () => {
  const text = `${Array.from({length: 30}, (_, k) => `Paragraph ${k} describes the vacuum system and the lasers in detail.`).join('\n\n')}\n\n${F}\n\nAcknowledgements follow here.`;
  const got = spanFor(idea, {pages: [{title: 'Evered et al.', text, page: 3}]})!;
  assert.deepEqual([got.kind, got.label, got.page], ['page', 'page 3 of Evered et al.', 3]);
  assert.ok(got.text.includes('roughly T2 divided by the time one gate takes'));
});

test('page text: the page that says it best, not the first page that mentions it', () => {
  const abstract = 'Abstract. The number of gates matters, and the time a computation takes matters too.';
  assert.equal(spanFor(idea, {pages: [{title: 'Evered et al.', text: abstract, page: 1}]})?.page, 1, 'the abstract alone does say it');
  const got = spanFor(idea, {pages: [{title: 'Evered et al.', text: abstract, page: 1}, {title: 'Evered et al.', text: F, page: 3}]})!;
  assert.equal(got.page, 3);
});

test('the tutor\'s own message that taught it is the last resort, marked as from the chat', () => {
  const got = spanFor(idea, {chat: [{id: 'm7', text: `**Coherence**\n\n${F}`, boardId: 'b1'}]})!;
  assert.deepEqual([got.kind, got.label, got.messageId, got.boardId], ['chat', 'the chat', 'm7', 'b1']);
  assert.ok(!got.text.includes('**'));
  assert.equal(sourceLine(got, 'T2 can never be  longer than twice T1.'), 'From the chat: "T2 can never be longer than twice T1."');
});

test('a tutor message that never says the idea is no passage for it', () => {
  const other = {name: 'Neutral atom array', statement: 'Single atoms held in optical tweezers form an array of qubits.', aliases: []};
  assert.equal(spanFor(other, {chat: [{id: 'm1', text: F}]}), null);
});

test('no passage, not asked', () => {
  assert.equal(spanFor(idea, {}), null);
  assert.equal(spanFor(idea, {chat: [{id: 'm1', text: 'Sure.'}], highlights: [], captions: [], pages: []}), null);
});

test('an idea a lesson taught is asked from the lines the lesson taught it from, even when its wording matches no caption', async () => {
  const {spanFor} = await import('../../convex/memory/span');
  const idea = {name: 'Name what quantum computers are good for', statement: 'They are good at some tasks.', aliases: []};
  const captions = [{videoId: 'v1', title: 'Kurzgesagt', auto: false, cues: [{t: 300, text: 'By cleverly exploiting superposition, a quantum computer can search a database in the square root of the time.'}]}];
  assert.equal(spanFor(idea, {captions}), null, 'the wording alone finds nothing');
  const got = spanFor(idea, {captions, taught: [{text: 'By cleverly exploiting superposition, a quantum computer can search a database in the square root of the time.', kind: 'captions', label: '5:09 in Kurzgesagt', videoId: 'v1', t: 309}]});
  assert.equal(got?.label, '5:09 in Kurzgesagt');
  assert.equal(got?.t, 309);
});

test('each point of a whole-source lesson is tied to its own idea: the writer\'s pick once, then the closest planned idea left', async () => {
  const {pointIdeas} = await import('../../convex/memory/lineNodes');
  const planned = [{_id: 'good', name: 'Name what quantum computers are good for', statement: 'Searching, breaking encryption and simulating nature.'}, {_id: 'bits', name: 'Say how qubits differ from ordinary bits', statement: 'A qubit can be in superposition.'}, {_id: 'what', name: 'What quantum computers are', statement: 'Machines that use qubits.'}];
  const points = [
    {title: 'Shrinking transistors hit a quantum limit', intro: ['Transistors are so small electrons tunnel through.']},
    {title: 'Superposition lets qubits hold many values', intro: ['Unlike bits, qubits can be in superposition.'], idea: 'what'},
    {title: 'Quantum computers excel at searching and simulating nature', intro: ['They are good at searching databases.'], idea: 'what'},
    {title: 'A fourth point with nothing left', intro: ['More.']},
  ];
  assert.deepEqual(pointIdeas(points, planned, planned), ['bits', 'what', 'good', null]);
});
