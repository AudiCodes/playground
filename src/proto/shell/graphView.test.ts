import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bridgesOf, fieldsIn, filtersOf, ideasFrom, listOf, SLOTS, subjectLine, toggleField, unsortedIn, viewOf, yoursLine, ideasSaved, type GraphData, type Place} from './graphView';

const node = (id: string, boards: string[]) => ({id, name: id, statement: `${id}.`, aliases: [], boards});
const places: Place[] = [
  {id: 'p1', title: 'Fusion startup', kind: 'project'},
  {id: 'w1', title: 'Scratch', kind: 'whiteboard'},
  {id: 't1a', title: 'Whiteboard', kind: 'whiteboard', test: {id: 'T1', title: 'World models'}},
  {id: 't1b', title: 'Second look', kind: 'whiteboard', test: {id: 'T1', title: 'World models'}},
];
const data: GraphData = {
  nodes: [node('a', ['p1']), node('b', ['p1', 't1a']), node('c', ['t1a']), node('d', ['t1b']), node('e', ['gone']), node('f', ['gone', 'w1'])],
  edges: [{from: 'a', to: 'b', kind: 'requires'}, {from: 'b', to: 'c', kind: 'supports'}, {from: 'c', to: 'd', kind: 'requires'}, {from: 'e', to: 'a', kind: 'requires'}, {from: 'a', to: 'zz', kind: 'requires'}],
};
const names = (v: {nodes: {id: string}[]}) => v.nodes.map(n => n.id).join('');

test('everything: every node, each in the cluster of the first whiteboard it came from that still exists', () => {
  const v = viewOf(data, places);
  assert.equal(names(v), 'abcdef');
  assert.deepEqual(v.nodes.map(n => n.cluster), ['b:p1', 'b:p1', 's:T1', 's:T1', undefined, 'b:w1']);
  assert.deepEqual(v.clusters.map(c => [c.id, c.title, c.kind]), [['b:p1', 'Fusion startup', 'project'], ['s:T1', 'World models', 'test'], ['b:w1', 'Scratch', 'whiteboard']]);
  assert.equal(v.edges.length, 4, 'a link to a node that is not there is dropped');
});

test('a node lists the whiteboards it came from that still exist, as its sessions', () => {
  const v = viewOf(data, places);
  assert.deepEqual(v.nodes.map(n => n.sessions.map(p => p.id)), [['p1'], ['p1', 't1a'], ['t1a'], ['t1b'], [], ['w1']]);
});

test('one whiteboard: only what came from it, the links among those, one cluster named for the whiteboard', () => {
  const v = viewOf(data, places, 'b:t1a');
  assert.equal(names(v), 'bc');
  assert.deepEqual(v.edges, [{from: 'b', to: 'c', kind: 'supports'}]);
  assert.deepEqual(v.clusters.map(c => [c.id, c.title]), [['b:t1a', 'Whiteboard']]);
  assert.deepEqual(v.nodes.map(n => n.cluster), ['b:t1a', 'b:t1a'], 'a node from two places sits with the one asked for');
});

test('one test: what came from any of its whiteboards', () => {
  const v = viewOf(data, places, 's:T1');
  assert.equal(names(v), 'bcd');
  assert.deepEqual(v.clusters.map(c => c.title), ['World models']);
});

test('a filter on something deleted or unknown shows nothing', () => {
  assert.deepEqual(viewOf(data, places, 'b:gone'), {nodes: [], edges: [], clusters: []});
});

test('the filter offers only things the graph holds ideas from, grouped, a test before its whiteboards', () => {
  assert.deepEqual(filtersOf(data, places), [
    {label: 'Projects', options: [{id: 'b:p1', title: 'Fusion startup', count: 2}]},
    {label: 'Tests', options: [{id: 's:T1', title: 'World models', count: 3}, {id: 'b:t1b', title: 'World models: Second look', count: 1}, {id: 'b:t1a', title: 'World models: Whiteboard', count: 2}]},
    {label: 'Whiteboards', options: [{id: 'b:w1', title: 'Scratch', count: 1}]},
  ]);
});

test('ideas on a whiteboard are counted from the same data, and are 0 before it loads', () => {
  assert.deepEqual([ideasFrom(data, 'p1').length, ideasFrom(data, 'nope').length, ideasFrom(undefined, 'p1').length], [2, 0, 0]);
});

test('a cluster keeps its colour whatever the filter, and a whiteboard filter wears its test\'s colour', () => {
  const all = viewOf(data, places).clusters;
  assert.deepEqual(all.map(c => c.slot), [0, 1, 2], 'handed out in the order clusters first appear');
  assert.equal(viewOf(data, places, 's:T1').clusters[0].slot, 1);
  assert.equal(viewOf(data, places, 'b:t1b').clusters[0].slot, 1);
  assert.equal(viewOf(data, places, 'b:w1').clusters[0].slot, 2);
});

test('past the palette the colours repeat instead of inventing new ones', () => {
  const many: Place[] = Array.from({length: SLOTS + 2}, (_, i) => ({id: `w${i}`, title: `W${i}`, kind: 'whiteboard'}));
  const v = viewOf({nodes: many.map((p, i) => node(`n${i}`, [p.id])), edges: []}, many);
  assert.deepEqual(v.clusters.map(c => c.slot), [0, 1, 2, 3, 4, 5, 6, 7, 0, 1]);
});

test('the list groups ideas by where they came from, newest group and newest idea first, deleted sources last', () => {
  const groups = listOf(viewOf(data, places));
  assert.deepEqual(groups.map(g => [g.cluster?.title, g.ideas.map(n => n.id).join('')]), [['Scratch', 'f'], ['World models', 'dc'], ['Fusion startup', 'ba'], [undefined, 'e']]);
});

test('searching the list keeps ideas that hold every word, in the name, the statement or another phrasing', () => {
  const v = viewOf({nodes: [
    {id: 'a', name: 'Lawson criterion', statement: 'Fusion needs density times time.', aliases: ['ignition threshold'], boards: ['p1']},
    {id: 'b', name: 'Triple product', statement: 'Density, temperature and time multiplied.', aliases: [], boards: ['w1']},
  ], edges: []}, places);
  const ids = (q: string) => listOf(v, q).flatMap(g => g.ideas.map(n => n.id)).join('');
  assert.deepEqual([ids('density'), ids('DENSITY fusion'), ids('ignition'), ids('  '), ids('tokamak')], ['ba', 'a', 'a', 'ba', '']);
  assert.equal(listOf(v, 'triple').length, 1, 'a group with no match is not listed');
});

test('a whiteboard in a group is named with its group in the filter, under Pins while the group is a live pin', async () => {
  const {loosePlace} = await import('./graphView');
  assert.deepEqual(loosePlace({id: 'w1', title: 'Tariffs'}), {id: 'w1', title: 'Tariffs', kind: 'whiteboard'});
  assert.deepEqual(loosePlace({id: 'w2', title: 'GPT', tier: 'project'}), {id: 'w2', title: 'GPT', kind: 'project'});
  const member = loosePlace({id: 'w3', title: 'Dreamer'}, {name: 'World models', tier: 'project'});
  assert.deepEqual(member, {id: 'w3', title: 'World models: Dreamer', kind: 'project'});
  assert.equal(loosePlace({id: 'w4', title: 'Old'}, {name: 'Finished', tier: 'done'}).kind, 'whiteboard');
  const filters = filtersOf({nodes: [node('a', ['w3']), node('b', ['w1'])], edges: []}, [member, loosePlace({id: 'w1', title: 'Tariffs'})]);
  assert.deepEqual(filters, [
    {label: 'Projects', options: [{id: 'b:w3', title: 'World models: Dreamer', count: 1}]},
    {label: 'Whiteboards', options: [{id: 'b:w1', title: 'Tariffs', count: 1}]},
  ]);
});

// subjects: fields of knowledge that cut across whiteboards. wm is learned on a pin, in a test and on a deleted whiteboard.
const FIELDS = [{id: 'wm', name: 'World models'}, {id: 'ro', name: 'Robotics'}, {id: 'ec', name: 'Microeconomics'}, {id: 'no', name: 'Nothing in it'}];
const idea = (id: string, boards: string[], fields?: string[]) => ({...node(id, boards), ...(fields && {fields})});
const bySubject: GraphData = {
  fields: FIELDS,
  nodes: [idea('a', ['p1'], ['wm']), idea('b', ['t1a'], ['wm']), idea('c', ['gone'], ['wm', 'ro']), idea('d', ['w1'], ['ro']), idea('e', ['w1'], ['ro', 'wm']), idea('f', ['t1b'], ['ec']), idea('g', ['p1'])],
  edges: [{from: 'a', to: 'b', kind: 'requires'}, {from: 'b', to: 'd', kind: 'supports'}, {from: 'd', to: 'f', kind: 'requires'}, {from: 'a', to: 'f', kind: 'supports'}, {from: 'a', to: 'd', kind: 'requires'}, {from: 'g', to: 'a', kind: 'requires'}],
};

test('one subject: every idea of it wherever it was learned, and nothing else', () => {
  const v = viewOf(bySubject, places, 'f:wm');
  assert.equal(names(v), 'abce', 'from a pin, a test, a deleted whiteboard and a loose whiteboard');
  assert.deepEqual(v.clusters.map(c => [c.id, c.title, c.kind]), [['f:wm', 'World models', 'field']]);
  assert.deepEqual(v.edges.map(e => e.from + e.to), ['ab'], 'only the links between ideas that are showing');
  assert.equal(subjectLine(bySubject, v, 'f:wm'), '4 ideas in World models, from 3 whiteboards');
});

test('several subjects: shown together, each idea coloured by the first chosen subject it names', () => {
  const v = viewOf(bySubject, places, 'f:wm,ro');
  assert.equal(names(v), 'abcde');
  assert.deepEqual(v.nodes.map(n => n.cluster), ['f:wm', 'f:wm', 'f:wm', 'f:ro', 'f:ro'], 'c names World models first, e names Robotics first');
  assert.deepEqual(v.edges.map(e => e.from + e.to), ['ab', 'bd', 'ad'], 'the links across the two subjects are there to see');
  assert.equal(subjectLine(bySubject, v, 'f:wm,ro'), '5 ideas in World models and Robotics, from 3 whiteboards');
  assert.equal(subjectLine(bySubject, viewOf(bySubject, places, 'f:wm,ro,ec'), 'f:wm,ro,ec'), '6 ideas in 3 subjects, from 4 whiteboards');
});

test('a subject keeps its colour whatever else is chosen', () => {
  const slot = (only: string, id: string) => viewOf(bySubject, places, only).clusters.find(c => c.id === id)?.slot;
  assert.equal(slot('f:ro', 'f:ro'), 1);
  assert.equal(slot('f:wm,ro,ec', 'f:ro'), 1);
  assert.equal(slot('f:ec,ro', 'f:ec'), 2);
});

test('the filter leads with the subjects that hold something, the biggest first, and keeps where things were learned', () => {
  const groups = filtersOf(bySubject, places);
  assert.deepEqual(groups.map(g => g.label), ['Subjects', 'Projects', 'Tests', 'Whiteboards']);
  assert.deepEqual(groups[0].options.map(o => [o.id, o.title, o.count]), [['f:wm', 'World models', 4], ['f:ro', 'Robotics', 3], ['f:ec', 'Microeconomics', 1]]);
  assert.deepEqual(filtersOf(data, places).map(g => g.label), ['Projects', 'Tests', 'Whiteboards'], 'no Subjects group before anything is sorted');
  assert.equal(unsortedIn(bySubject), 1);
});

test('choosing subjects: one is added to the others, chosen again it is taken out, and the last one out is everything', () => {
  assert.equal(toggleField(undefined, 'wm'), 'f:wm');
  assert.equal(toggleField('f:wm', 'ro'), 'f:wm,ro');
  assert.equal(toggleField('f:wm,ro', 'wm'), 'f:ro');
  assert.equal(toggleField('f:ro', 'ro'), undefined);
  assert.equal(toggleField('b:p1', 'wm'), 'f:wm', 'a subject takes the place of a whiteboard filter');
  assert.deepEqual(fieldsIn('s:T1'), []);
});

test('bridges: ideas whose links cross two subjects, and ideas that belong to two, the most linked first', () => {
  const all = bridgesOf(bySubject, viewOf(bySubject, places));
  const row = (b: {id: string; between: {id: string}[]; links: number}) => `${b.id} ${b.between.map(f => f.id).join('+')} ${b.links}`;
  assert.deepEqual(all.map(row), ['d wm+ro 2', 'a wm+ro 1', 'b wm+ro 1', 'c wm+ro 1', 'e wm+ro 1', 'f wm+ec 1'], 'd is linked from two World models ideas; g has no subject and bridges nothing; a tie goes to the earlier subjects');
  const two = bridgesOf(bySubject, viewOf(bySubject, places, 'f:wm,ec'), 'f:wm,ec');
  assert.deepEqual(two.map(row), ['a wm+ec 1', 'f wm+ec 1'], 'with two subjects chosen, only what joins those two');
  const one = bridgesOf(bySubject, viewOf(bySubject, places, 'f:ec'), 'f:ec');
  assert.deepEqual(one.map(row), ['f wm+ec 1'], 'with one chosen, its ideas that reach another subject, whose far end is not on the picture');
});

test('the count says how many ideas are the learner\'s own, of all that were saved', () => {
  assert.equal(yoursLine([{hold: 'yours'}, {hold: 'seen'}, {}, {hold: 'yours'}]), '2 of 4 yours');
  assert.equal(yoursLine([{hold: 'seen'}]), '0 of 1 yours');
  // the title bar's count sits beside the sidebar's "2 of 7" lines done, so it is never in that form: ideas first, yours only once there are some
  assert.equal(ideasSaved([{hold: 'seen'}]), '1 idea');
  assert.equal(ideasSaved([{hold: 'yours'}, {hold: 'seen'}, {}, {hold: 'yours'}]), '4 ideas · 2 yours');
  assert.doesNotMatch(ideasSaved([{hold: 'yours'}, {hold: 'seen'}]), /\d of \d/);
});
