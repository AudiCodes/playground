import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lineIdeas, mapIdeas, markOf, memoryOf, outlineOf, shownOf, depthsOf, shortSource} from './ideas';
import {plannedOf} from '../../../convex/memory/planned';
import type {GraphData} from './graphView';
import type {LearnMap} from './map';

const DAY = 86_400_000, now = 100 * DAY;
const ans = (days: number, last: 'right' | 'wrong' | 'dontknow' | 'partial' | null, due = now + DAY) => ({days, last, due});

test('a mark is read from answers alone: nothing, one right, right again on a later day', () => {
  assert.deepEqual(markOf(undefined, now), {mark: 'not'});
  assert.deepEqual(markOf(ans(0, 'partial'), now), {mark: 'not'});
  assert.deepEqual(markOf(ans(1, 'right'), now), {mark: 'once'});
  assert.deepEqual(markOf(ans(2, 'right'), now), {mark: 'holding'});
  assert.deepEqual(markOf(ans(2, 'right', now - 1), now), {mark: 'holding', due: true}, 'time alone never drops it');
  assert.deepEqual(markOf(ans(2, 'wrong'), now), {mark: 'once', back: true}, 'a miss is one step down');
  assert.deepEqual(markOf(ans(1, 'dontknow'), now), {mark: 'not', back: true});
  assert.deepEqual(markOf(ans(1, 'wrong', now - 1), now), {mark: 'not'}, 'back tomorrow only until tomorrow');
});

const data: GraphData = {nodes: [
  {id: 'q', name: 'Qubit versus bit', statement: '', aliases: ['Qubits'], boards: ['c1']},
  {id: 'q1', name: 'Say why a qubit gives one answer', statement: '', aliases: [], boards: ['c1'], parent: 'q', ans: ans(1, 'right')},
  {id: 'q2', name: 'Work out how many amplitudes n qubits hold', statement: '', aliases: [], boards: ['c1'], parent: 'q'},
  {id: 's', name: 'Superposition', statement: '', aliases: [], boards: []},
  {id: 'x', name: 'Bloch sphere', statement: 'A qubit as a point on a sphere.', aliases: [], boards: ['c1'], ans: ans(2, 'right')},
  {id: 'w', name: 'World models', statement: 'Learned simulators.', aliases: [], boards: ['w1']},
  {id: 'gone', name: 'Dropped from the map', statement: '', aliases: [], boards: []},
], edges: [{from: 'q', to: 's', kind: 'requires'}]};

const map: LearnMap = {goal: 'quantum', seq: 3, at: 0, nodes: [
  {id: 'n1', text: 'Kurzgesagt', state: 'done', boardId: 'c1', ideas: [{name: 'Superposition', can: []}, {name: 'qubits', can: ['Say why a qubit gives one answer', 'Work out how many amplitudes n qubits hold']}]},
  {id: 'n2', text: 'TED talk', state: 'open', ideas: [{name: 'Qubit versus bit', can: ['Say why a qubit gives one answer']}, {name: 'Grover search', can: ['Name the job Grover speeds up']}]},
  {id: 'n3', text: 'Cut one', state: 'cut', ideas: [{name: 'Cut idea', can: []}]},
]};

test('a line\'s ideas carry their things\' marks; an idea is matched by name or alias, and the memory\'s other ideas from its channel follow', () => {
  const rows = lineIdeas(map.nodes[0], memoryOf(data, now));
  assert.deepEqual(rows.map(r => r.key), ['s', 'q', 'x']);
  assert.deepEqual(rows[1].things.map(t => t.s.mark), ['once', 'not']);
  assert.equal(shownOf(rows[1]), 1);
  assert.equal(rows[1].own, undefined, 'an idea with things has a count, not a mark of its own');
  assert.deepEqual(rows[2].own, {mark: 'holding'});
  assert.equal(rows[2].gist, 'A qubit as a point on a sphere.');
  assert.deepEqual(lineIdeas(map.nodes[1], memoryOf(data, now))[1], {key: 'name:grover search', name: 'Grover search', things: [{text: 'Name the job Grover speeds up', s: {mark: 'not'}}], from: [{line: 'n2', text: 'TED talk'}]});
});

test('the Ideas tab lists each idea once, in learning order, with every line it comes from; cut lines teach nothing', () => {
  const rows = mapIdeas(map, memoryOf(data, now), data.edges);
  assert.deepEqual(rows.map(r => r.key), ['q', 's', 'x', 'name:grover search'], 'superposition leans on the qubit, so it comes after it');
  assert.deepEqual(rows[0].from.map(f => f.line), ['n1', 'n2']);
});

test('the Graph outline: each source with its ideas, each idea once, then whiteboards off any map', () => {
  const s = outlineOf([{boardId: 'm', map}], data, [{id: 'c1', title: 'Kurzgesagt', kind: 'whiteboard'}, {id: 'w1', title: 'World models chat', kind: 'whiteboard'}], now);
  assert.deepEqual(s.map(x => [x.title, x.ideas.map(i => i.key), x.also.map(i => i.key)]), [
    ['Kurzgesagt', ['s', 'q', 'x'], []], ['TED talk', ['name:grover search'], ['q']], ['World models chat', ['w'], []]]);
  assert.deepEqual(outlineOf([], undefined, [], now), [], 'an empty memory has an empty outline');
});

test('a picture row sits one below the deepest idea it leans on', () => {
  assert.deepEqual([...depthsOf(['a', 'b', 'c', 'd'], [{from: 'a', to: 'b'}, {from: 'b', to: 'c'}, {from: 'a', to: 'c'}])], [['a', 0], ['b', 1], ['c', 2], ['d', 0]]);
});

test('a map\'s ideas become memory rows once: an idea by name or alias, a thing by its words under its idea', () => {
  const have = [{id: 'q', name: 'Qubit versus bit', aliases: ['Qubits']}, {id: 'q1', name: 'Say why a qubit gives one answer', aliases: [], parentId: 'q'}, {id: 'z', name: 'Grover search', aliases: [], parentId: 'q'}];
  assert.deepEqual(plannedOf(map, have), [
    {name: 'Superposition', things: []},
    {name: 'qubits', id: 'q', things: [{text: 'Say why a qubit gives one answer', id: 'q1'}, {text: 'Work out how many amplitudes n qubits hold'}]},
    {name: 'Grover search', things: [{text: 'Name the job Grover speeds up'}]},
  ], 'the TED talk\'s "Qubit versus bit" is the same idea as "qubits", and a cut line writes nothing');
});

test('shortSource keeps the name before the first comma or colon, and never cuts a title with none', () => {
  assert.equal(shortSource('Kurzgesagt, Quantum Computers Explained'), 'Kurzgesagt');
  assert.equal(shortSource('Yann LeCun: World Models, enabling the next AI revolution'), 'Yann LeCun');
  assert.equal(shortSource('i want to build a mock quantum computer'), 'i want to build a mock quantum computer');
  assert.equal(shortSource('Ha worldmodels.github.io blog post'), 'Ha worldmodels.github.io blog post');
  assert.equal(shortSource('Q, rest'), 'Q, rest');
  assert.equal(shortSource("LLMs aren't world models (a skeptic's take)"), "LLMs aren't world models");
});
