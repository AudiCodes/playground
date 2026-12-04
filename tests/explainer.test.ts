import {test} from 'node:test';
import assert from 'node:assert/strict';
import {explainerSpec} from '../src/proto/shell/explainer';
import {PROSE_LIMITS, parseSpec} from '../src/proto/shell/sketchSpec';

const E = {
  title: 'Sort training data into its stage', stuck: 'You are sorting by how much data there is. The stage depends on who was recorded and what for.',
  picture: 'A cook first watches 1,000 hours of cooking shows. Then she cooks 50 hours beside a chef in the same kitchen. Then she practises tonight\'s dish 4 times.',
  steps: [{ask: 'Was a robot recorded at all?', then: 'No robot means human pretraining.'}, {ask: 'Is it the exact task that will be scored?', then: 'Yes means task post-training. No means aligned mid-training.'}],
  cases: [{case: '829 hours of people doing 194 tabletop tasks, no robot recordings.', verdict: 'human pretraining', because: 'only people were recorded'},
          {case: '50 hours of people plus 4 hours of robot recordings in the same setup.', verdict: 'aligned mid-training', because: 'people and robot are matched'}],
  differs: 'whether matching robot recordings come with it', rule: 'Ask who was recorded and whether it is the scored task.', check: 'A team records 30 robot runs of shirt rolling, the task it will be scored on. Which stage?', where: 'page 4, Stage II',
};

test('every part of the lesson is a box, in reading order, and none of its words are cut', () => {
  const spec = explainerSpec(E);
  const HEADS = ['Where it goes wrong', 'Picture it', 'Ask 1', 'Ask 2', 'So the rule is', 'Now you try', 'Two cases', 'Reread'];
  assert.deepEqual(HEADS.map(h => spec.nodes.filter(n => n.label.startsWith(h)).length), HEADS.map(() => 1));
  assert.deepEqual(spec.nodes.slice(0, 4).map(n => n.id), ['stuck', 'picture', 'ask1', 'ask2']);
  assert.equal(spec.title, E.title);
  for (const words of [E.stuck, E.picture, E.steps[1].then, E.cases[0].case, E.cases[1].because, E.rule, E.check, E.where]) assert.ok(spec.nodes.some(n => n.label.includes(words)), words);
  assert.deepEqual(parseSpec(spec, PROSE_LIMITS), {spec, problems: []}, 'the layout takes it as it is');
});
test('a part several sentences long is drawn whole, and one too long to draw is reported as cut', () => {
  const long = 'A cook watches a thousand hours of cooking shows before she ever lifts a pan. '.repeat(8).trim();
  const kept = parseSpec(explainerSpec({...E, picture: long}), PROSE_LIMITS);
  assert.ok(long.length > 600 && kept.spec!.nodes.some(n => n.label.endsWith(long)));
  assert.deepEqual(kept.problems, []);
  const cut = parseSpec(explainerSpec({...E, picture: long.repeat(2)}), PROSE_LIMITS);
  assert.match(cut.problems.join(' '), /The label of "picture" was cut to 900 characters/);
});
test('each part has the role that draws it: the mistake a warning, the rule the idea to keep', () => {
  const role = Object.fromEntries(explainerSpec(E).nodes.map(n => [n.id, n.role]));
  assert.deepEqual([role.stuck, role.ask1, role.rule, role.verdictA], ['warn', 'process', 'key', 'output']);
});
test('the two cases are two groups, each a case and its verdict, both leading to the rule', () => {
  const spec = explainerSpec(E);
  assert.deepEqual(spec.groups, [{id: 'a', label: 'Case A', nodes: ['caseA', 'verdictA']}, {id: 'b', label: 'Case B', nodes: ['caseB', 'verdictB']}]);
  const has = (from: string, to: string) => spec.edges.some(e => e.from === from && e.to === to);
  assert.ok(has('ask2', 'differs') && has('differs', 'caseA') && has('differs', 'caseB') && has('verdictA', 'rule') && has('verdictB', 'rule') && has('rule', 'check') && has('check', 'where'));
});
test('a lesson with nothing named as the difference, and no place to reread, leaves those boxes out', () => {
  const spec = explainerSpec({...E, differs: '', where: ' '});
  assert.ok(!spec.nodes.some(n => n.id === 'differs' || n.id === 'where'));
  assert.ok(spec.edges.some(e => e.from === 'ask2' && e.to === 'caseA') && spec.edges.some(e => e.from === 'ask2' && e.to === 'caseB'));
});
