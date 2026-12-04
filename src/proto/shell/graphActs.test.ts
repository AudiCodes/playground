import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connectAsk, targetOf, testAsk} from './graphActs';
import {viewOf, type GraphData, type Place} from './graphView';

const places: Place[] = [{id: 'w1', title: 'Pong in Python', kind: 'whiteboard'}, {id: 'w2', title: 'Reading', kind: 'whiteboard'}];
const idea = (id: string, name: string, board: string, fields: string[]) => ({id, name, statement: `${name} is true.`, aliases: [], boards: [board], fields});
const data: GraphData = {
  fields: [{id: 'wm', name: 'World models'}, {id: 'ro', name: 'Robotics'}],
  nodes: [idea('a', 'Latent state', 'w1', ['wm']), idea('b', 'Rollouts', 'w2', ['wm']), idea('c', 'Sim to real', 'w2', ['ro']), idea('d', 'Learned simulator', 'w2', ['wm', 'ro'])],
  edges: [{from: 'a', to: 'b', kind: 'requires'}, {from: 'd', to: 'c', kind: 'supports'}, {from: 'b', to: 'c', kind: 'requires'}],
};
const none = {keep: null, picks: new Set<string>()};
const ids = (t: {ideas: {id: string}[]} | null) => t?.ideas.map(n => n.id).join('');
// the ideas a message names: one "- name: statement" line each
const listed = (tell: string) => tell.split('\n').filter(l => /^- .+: .+ is true\.$/.test(l)).map(l => l.slice(2).split(':')[0]);

test('with a subject showing, "Test me on this" is handed exactly the ideas of that subject', () => {
  const only = 'f:wm', t = targetOf(data, viewOf(data, places, only), {...none, only});
  assert.equal(ids(t), 'abd');
  const ask = testAsk(t!);
  assert.deepEqual(listed(ask.tell), ['Latent state', 'Rollouts', 'Learned simulator'], 'every idea of the subject, wherever it was learned, and no other');
  assert.ok(!ask.tell.includes('Sim to real'));
  assert.equal(ask.say, 'Test me on World models (3 ideas from my graph).');
  assert.ok(!ask.say.includes('Latent state'), 'the learner is shown one line, not the list');
  assert.match(ask.tell, /exactly the 3 ideas below/);
});

test('ideas picked by hand win over the filter, and a search wins over the filter too', () => {
  const only = 'f:wm,ro', seen = viewOf(data, places, only);
  const picked = targetOf(data, seen, {only, keep: new Set(['a', 'b', 'c']), picks: new Set(['c', 'a'])});
  assert.equal(ids(picked), 'ac');
  assert.equal(picked!.what, '2 picked ideas');
  assert.deepEqual(listed(testAsk(picked!).tell), ['Latent state', 'Sim to real']);
  assert.equal(testAsk(picked!).say, 'Test me on these 2 ideas from my graph.');
  assert.equal(testAsk(picked!).title, 'Test: Latent state and 1 more');
  const found = targetOf(data, seen, {only, query: ' sim ', keep: new Set(['c', 'd']), picks: new Set()});
  assert.equal(ids(found), 'cd');
  assert.equal(found!.what, 'ideas matching “sim”');
});

test('a whiteboard filter is a target by its title; everything with nothing picked is not one', () => {
  const t = targetOf(data, viewOf(data, places, 'b:w2'), {...none, only: 'b:w2', title: 'Reading'});
  assert.equal(ids(t), 'bcd');
  assert.equal(testAsk(t!).title, 'Test: Reading');
  assert.equal(targetOf(data, viewOf(data, places), none), null);
  assert.equal(targetOf(data, viewOf(data, places), {keep: new Set(), picks: new Set(), query: 'zzz'}), null, 'a search that found nothing');
  assert.equal(ids(targetOf(data, viewOf(data, places), {keep: null, picks: new Set(['d'])})), 'd', 'a pick needs no filter');
});

test('"Explain how these connect" carries the ideas and only the links between them', () => {
  const only = 'f:wm', seen = viewOf(data, places, only), ask = connectAsk(targetOf(data, seen, {...none, only})!, seen.edges);
  assert.deepEqual(listed(ask.tell), ['Latent state', 'Rollouts', 'Learned simulator']);
  assert.ok(ask.tell.includes('- Latent state is needed for Rollouts'));
  assert.ok(!ask.tell.includes('Sim to real'), 'a link to an idea outside the set is left out');
  assert.equal(ask.say, 'Explain how these connect: World models (3 ideas from my graph).');
});
