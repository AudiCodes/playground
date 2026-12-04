import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chaptersOf, chapterLines, cuesOf, fmtTime, pageInfo, parseTime, pickStart, chapterSpan, nearChapter} from './videoAt';

// the description of youtu.be/j0z4FweCy4M (Tesla AI Day 2021), as YouTube serves it
const AI_DAY = `Join us to build the future of AI → https://www.tesla.com/ai
0:00 - Pre-event
46:54 - AI Day Begins
48:44 - Tesla Vision
1:13:12 - Planning and Control
1:24:35 - Manual Labeling
1:28:11 - Auto Labeling
1:35:15 - Simulation
1:42:10 - Hardware Integration 
1:45:40 - Dojo
2:05:14 - Tesla Bot
2:12:59 - Q&A`;
// its automatic captions around the speaker changes, as heard ("andre" for Andrej)
const CUES = [
  {t: 2814, text: 'welcome to tesla ai day'}, {t: 2900, text: "so let's see we'll start off with andre"}, {t: 2926, text: 'my name is andre and um i am'},
  {t: 2930, text: 'the director of ai at tesla'}, {t: 4391, text: 'thank you andre hi everyone my name is'}, {t: 4394, text: 'ashok i lead the planning and controls'},
  {t: 5777, text: 'andre can name a new task that he wants'}, {t: 6340, text: 'my name is ganesh'},
];

test('parseTime and fmtTime read and write YouTube timestamps', () => {
  assert.equal(parseTime('12:34'), 754);
  assert.equal(parseTime('1:02:03'), 3723);
  assert.equal(parseTime('0:00'), 0);
  assert.equal(parseTime('12:74'), null);
  assert.equal(parseTime('noon'), null);
  assert.equal(fmtTime(754), '12:34');
  assert.equal(fmtTime(3723), '1:02:03');
  assert.equal(fmtTime(2924), '48:44');
});

test('chaptersOf reads the timestamp lines of a description', () => {
  const ch = chaptersOf(AI_DAY, 11000);
  assert.equal(ch.length, 11);
  assert.deepEqual(ch[2], {t: 2924, title: 'Tesla Vision'});
  assert.deepEqual(ch[10], {t: 7979, title: 'Q&A'});
  assert.deepEqual(chaptersOf('Intro (0:00)\nThe data engine [4:10]\nQuestions - 31:02'), [{t: 0, title: 'Intro'}, {t: 250, title: 'The data engine'}, {t: 1862, title: 'Questions'}]);
  assert.deepEqual(chaptersOf('Recorded at 10:30 on a Tuesday.\nNo chapters here.'), [], 'one time in prose is not a chapter list');
  assert.deepEqual(chaptersOf('0:00 Start\n9:59:59 Past the end', 600), [], 'a time past the end of the video is dropped');
  assert.equal(chapterLines(ch, 2), '0:00 Pre-event; 46:54 AI Day Begins');
});

test('pickStart takes a chapter that names the part', () => {
  const ch = chaptersOf(AI_DAY);
  assert.deepEqual(pickStart({topic: 'Dojo'}, ch), {t: 6340, by: 'chapter', chapter: 'Dojo'});
  assert.deepEqual(pickStart({topic: 'auto labeling'}, ch), {t: 5291, by: 'chapter', chapter: 'Auto Labeling'});
  assert.deepEqual(pickStart({topic: 'the Tesla Bot section'}, ch), {t: 7514, by: 'chapter', chapter: 'Tesla Bot'});
  assert.equal(pickStart({topic: 'labeling'}, ch), null, 'two chapters fit equally: no guess');
  assert.deepEqual(pickStart({speaker: 'Grant Sanderson'}, [{t: 0, title: 'Intro'}, {t: 300, title: 'Grant Sanderson on eigenvectors'}]), {t: 300, by: 'chapter', chapter: 'Grant Sanderson on eigenvectors'});
});

test('pickStart finds a speaker in the captions and snaps to the chapter that just began', () => {
  const ch = chaptersOf(AI_DAY);
  assert.equal(pickStart({speaker: 'Andrej Karpathy'}, ch), null, 'no chapter names him and no captions were given');
  assert.deepEqual(pickStart({speaker: 'Andrej Karpathy'}, ch, CUES), {t: 2924, by: 'captions', chapter: 'Tesla Vision'});
  assert.deepEqual(pickStart({speaker: 'Andrej Karpathy', topic: 'data engine'}, ch, CUES), {t: 2924, by: 'captions', chapter: 'Tesla Vision'}, 'the topic is never said: his start stands');
  assert.deepEqual(pickStart({speaker: 'Ashok Elluswamy'}, ch, CUES), {t: 4392, by: 'captions', chapter: 'Planning and Control'});
  assert.deepEqual(pickStart({speaker: 'Andrej Karpathy'}, [], CUES), {t: 2897, by: 'captions', chapter: undefined}, 'no chapters: a few seconds before he is introduced');
});

test('pickStart never invents a time', () => {
  const ch = chaptersOf(AI_DAY);
  assert.equal(pickStart({}, ch, CUES), null);
  assert.equal(pickStart({speaker: 'Lex Fridman'}, ch, CUES), null);
  assert.equal(pickStart({topic: 'quantum error correction'}, ch, CUES), null);
  assert.equal(pickStart({speaker: 'Lex Fridman', topic: 'Dojo'}, ch, [{t: 10, text: 'dojo dojo'}, {t: 20, text: 'dojo'}])?.by, 'chapter', 'a chapter that names the topic still counts');
});

test('pickStart finds a topic said close together in the captions', () => {
  const cues = [{t: 100, text: 'today we cover the data'}, {t: 900, text: 'so the data engine is how'}, {t: 905, text: 'we close the loop'}];
  assert.deepEqual(pickStart({topic: 'data engine'}, [], cues), {t: 897, by: 'captions', chapter: undefined});
  assert.equal(pickStart({topic: 'engine'}, [], cues), null, 'one word said once is not a section');
  assert.equal(pickStart({topic: 'data engine'}, [], [{t: 50, text: 'the engine team looked at'}, {t: 55, text: 'all of the data'}]), null, 'the words apart are not the phrase');
  assert.deepEqual(pickStart({topic: 'data engines'}, [], [{t: 50, text: 'and that is the data'}, {t: 53, text: 'engine we built'}]), {t: 47, by: 'captions', chapter: undefined}, 'a phrase split over two caption lines');
});

test('cuesOf and pageInfo read what YouTube serves', () => {
  assert.deepEqual(cuesOf({events: [{tStartMs: 2926500, segs: [{utf8: 'my name '}, {utf8: 'is andre'}]}, {tStartMs: 3000, segs: [{utf8: '\n'}]}, {tStartMs: 1}]}), [{t: 2926, text: 'my name is andre'}]);
  assert.deepEqual(cuesOf(null), []);
  assert.deepEqual(pageInfo('x"shortDescription":"0:00 A\\n1:00 B \\"q\\"","lengthSeconds":"120"y'), {description: '0:00 A\n1:00 B "q"', length: 120});
  assert.deepEqual(pageInfo('<html>consent</html>'), {description: '', length: 0});
});

test('a second falls in the chapter that started last before it, which runs to the next one', () => {
  const ch = [{t: 0, title: 'Intro'}, {t: 720, title: 'Qubits'}, {t: 950, title: 'Gates'}];
  assert.deepEqual(chapterSpan(ch, 720), {title: 'Qubits', from: 720, to: 950});
  assert.deepEqual(chapterSpan(ch, 5000), {title: 'Gates', from: 950});
  assert.equal(chapterSpan([{t: 30, title: 'Late start'}], 10), null);
  assert.equal(chapterSpan([], 10), null);
});

test('a topic no chapter holds whole still finds the one chapter that names a word of it, and never guesses between two', () => {
  const ch = [{t: 0, title: 'Misconceptions'}, {t: 363, title: 'The state vector'}, {t: 720, title: 'Qubits'}, {t: 952, title: 'The vibe of quantum algorithms'}];
  assert.equal(pickStart({topic: 'qubits and amplitudes'}, ch), null);
  assert.deepEqual(nearChapter({topic: 'qubits and amplitudes'}, ch), {t: 720, by: 'chapter', chapter: 'Qubits'});
  assert.equal(nearChapter({topic: 'qubit state vector'}, ch), null);
  assert.equal(nearChapter({topic: 'entanglement'}, ch), null);
  assert.equal(nearChapter({topic: 'the gap'}, [{t: 0, title: 'Gap'}, {t: 9, title: 'End'}]), null);
  assert.equal(nearChapter({}, ch), null);
});
