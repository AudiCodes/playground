import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cuesIn, linesWanting, partOf, withIdeas, youtubeId, arxivId} from './lineIdeas';
import type {LearnMap} from './map';

const map = (): LearnMap => ({goal: 'Understand quantum computing', nodes: [
  {id: 'n1', text: 'Kurzgesagt, Quantum Computers Explained', url: 'https://youtu.be/JhHMJCUmq28', state: 'open'},
  {id: 'n2', text: 'Preskill, NISQ', url: 'https://arxiv.org/abs/1801.00862', state: 'open', ideas: [{name: 'Noise and NISQ devices', can: ['Say why noise limits circuit size']}]},
  {id: 'n3', text: 'Which problems do quantum computers beat?', state: 'open'},
  {id: 'n4', text: 'Cut video', url: 'https://youtu.be/aqz-KE-bpKQ', state: 'cut'},
  {id: 'h', text: 'Later', state: 'open', children: [{id: 'n5', text: 'Quantum Country', url: 'https://quantum.country/', state: 'open'}]},
]} as LearnMap);

test('a fresh map wants ideas for its video and page lines that have none, and only those', () => {
  assert.deepEqual(linesWanting(map(), []).map(w => w.id), ['n1', 'n5']);
});

test('a line already tried is not asked again from the map, but is when its own source is opened', () => {
  const tried = linesWanting(map(), []).map(w => w.key);
  assert.deepEqual(linesWanting(map(), tried), []);
  assert.deepEqual(linesWanting(map(), tried, 'n1').map(w => w.id), ['n1']);
});

test('ideas land on the line they were written for, never over ideas a line already has or on a line whose source changed', () => {
  const ideas = [{name: 'Qubits and superposition', can: ['Say what a qubit holds before it is measured']}];
  const m = withIdeas(map(), [{id: 'n1', url: 'https://youtu.be/JhHMJCUmq28', ideas}, {id: 'n2', url: 'https://arxiv.org/abs/1801.00862', ideas}, {id: 'n5', url: 'https://other.example/', ideas}]);
  assert.deepEqual(m.nodes[0].ideas, ideas);
  assert.equal(m.nodes[1].ideas![0].name, 'Noise and NISQ devices');
  assert.equal(m.nodes[4].children![0].ideas, undefined);
});

test('a source is known by its address', () => {
  assert.equal(youtubeId('https://youtu.be/JhHMJCUmq28'), 'JhHMJCUmq28');
  assert.equal(youtubeId('https://www.youtube.com/watch?v=RQWpF2Gb-gU&t=3'), 'RQWpF2Gb-gU');
  assert.equal(youtubeId('https://quantum.country/'), null);
  assert.equal(arxivId('https://arxiv.org/abs/1801.00862'), '1801.00862');
  assert.equal(arxivId('https://arxiv.org/pdf/2510.19928v2.pdf'), '2510.19928');
});

import {lessonIdeas} from '../../../convex/memory/lineNodes';
test('a finished lesson leaves its ideas: known ones by id or name, and a new one only for a point that teaches none', () => {
  const known = [{_id: 'a', name: 'Grover\'s search algorithm', aliases: []}, {_id: 'b', name: 'State vectors and qubits', aliases: []}, {_id: 't', name: 'Explain how a qubit is represented', aliases: [], parentId: 'b'}];
  const r = lessonIdeas([{idea: 'b', title: 'What a state vector holds', intro: ['x']}, {title: "Grover's search algorithm", intro: ['y']}, {title: 'Amplitude amplification', intro: ['It grows the right answer.']}, {title: 'Explain how a qubit is represented', intro: ['z']}], known);
  assert.deepEqual(r.ids, ['b', 'a']);
  assert.deepEqual(r.fresh.map(f => f.name), ['Amplitude amplification', 'Explain how a qubit is represented']);
});

import {thingFor} from '../../../convex/memory/lineNodes';
test('a right answer in a lesson lands on the thing its point teaches (walk: "Classical search runtime")', () => {
  const things = [{name: 'Say how many guesses classical search needs on average'}, {name: 'Read big O notation as a measure of how runtime scales'}];
  assert.equal(thingFor('Classical search takes about n/2 guesses, written O of n. Searching a list of n possibilities for a secret key', things), things[0]);
  assert.equal(thingFor('Qubits hold amplitudes', things), undefined);
});

test('a line that is only part of a video names that part: its start and its minutes', () => {
  const v = 'https://youtu.be/JhHMJCUmq28';
  assert.deepEqual(partOf({text: '3Blue1Brown, quantum search: first part', url: v, mins: 15}), {from: 0, to: 900});
  assert.deepEqual(partOf({text: 'Watch the first 20 minutes', url: v, mins: 25}), {from: 0, to: 1200});
  assert.deepEqual(partOf({text: 'The error correction section', url: `${v}?t=600`, mins: 10}), {from: 600, to: 1200});
  assert.deepEqual(partOf({text: 'Lecture 3, 12:30 to 31:00', url: v}), {from: 750, to: 1860});
  assert.equal(partOf({text: '3Blue1Brown, quantum search', url: v, mins: 36}), null, 'the whole video');
  assert.equal(partOf({text: 'first part of the paper', url: 'https://arxiv.org/abs/1801.00862', mins: 10}), null, 'only a video has a timed part');
});

test('the words of a part are only what is said inside it', () => {
  const cues = [{t: 0, text: 'Welcome.'}, {t: 400, text: 'Search needs N tries.'}, {t: 899, text: 'Last line of the part.'}, {t: 1080, text: 'Grover finds it in root N.'}];
  assert.equal(cuesIn(cues, {from: 0, to: 900}), 'Welcome. Search needs N tries. Last line of the part.');
  assert.equal(cuesIn(cues, null), 'Welcome. Search needs N tries. Last line of the part. Grover finds it in root N.');
});
