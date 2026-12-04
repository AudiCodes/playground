import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanGroupName, joining, leaving, planHolder, MAX_GROUP_NAME} from './groups';

const plan = {steps: ['Read', 'Train', 'Write'], at: 1};
const other = {steps: ['Outline', 'Draft'], at: 0};

// the row after a patch, the way a database applies one: an undefined field is removed
const apply = <T extends object>(row: T, patch: object): T => Object.fromEntries(Object.entries({...row, ...patch}).filter(([, v]) => v !== undefined)) as T;

test('a whiteboard that joins a group stops being a pin of its own and is in the mode of its group', () => {
  const w = joining({}, {category: 'school'}, 'g1');
  assert.deepEqual(apply({id: 'w1', tier: 'project', category: 'work'}, w.board), {id: 'w1', category: 'school', groupId: 'g1'});
  assert.deepEqual(w.group, {});
});

test('a group with no plan takes the plan of the whiteboard that joins', () => {
  const w = joining({plan}, {category: 'work'}, 'g1');
  assert.deepEqual(apply({id: 'w1', plan}, w.board), {id: 'w1', category: 'work', groupId: 'g1'});
  assert.deepEqual(w.group, {plan});
});

test('a group that has a plan keeps it, and the plan of the joiner goes', () => {
  const w = joining({plan: other}, {category: 'work', plan}, 'g1');
  assert.deepEqual(apply({id: 'w2', plan: other}, w.board), {id: 'w2', category: 'work', groupId: 'g1'});
  assert.deepEqual(w.group, {});
});

test('a member that leaves while others stay is an ordinary whiteboard again and the group lives on', () => {
  const w = leaving({plan}, 2);
  assert.deepEqual(apply({id: 'w1', groupId: 'g1'}, w.board), {id: 'w1'});
  assert.equal(w.dropGroup, false);
});

test('when the last member leaves the group goes, and its plan leaves with that whiteboard', () => {
  const w = leaving({plan}, 0);
  assert.deepEqual(apply({id: 'w1', groupId: 'g1'}, w.board), {id: 'w1', plan});
  assert.equal(w.dropGroup, true);
});

test('a joiner with a plan of its own leaves with the plan the group ended on, not its old one', () => {
  const j = joining({plan: other}, {category: 'work', plan}, 'g1');
  const board = apply({id: 'w2', plan: other}, j.board), moved = {...plan, at: plan.at + 1};
  assert.deepEqual(apply(board, leaving({plan: moved}, 0).board), {id: 'w2', category: 'work', plan: moved});
});

test('merge then leave gives a whiteboard its plan back', () => {
  let board: {id: string; plan?: typeof plan; groupId?: string; tier?: string; category?: string} = {id: 'w1', plan, tier: 'project', category: 'work'};
  let group: {category: string; plan?: typeof plan} = {category: 'work'};
  const j = joining(board, group, 'g1');
  board = apply(board, j.board); group = apply(group, j.group);
  assert.equal(board.plan, undefined);
  assert.deepEqual(group.plan, plan);
  board = apply(board, leaving(group, 0).board);
  assert.deepEqual(board, {id: 'w1', plan, category: 'work'});
});

test('the plan of a grouped whiteboard is held by its group, of an ungrouped one by itself', () => {
  const group = {name: 'World models', plan};
  assert.equal(planHolder({groupId: 'g1', plan: other}, group), group);
  const alone: {groupId?: string; plan: typeof other} = {plan: other};
  assert.equal(planHolder(alone, null), alone);
  assert.equal(planHolder(alone, group), alone);  // no groupId: a group passed by mistake is not used
});

test('a group name is tidied and cut to length', () => {
  assert.equal(cleanGroupName('  World \n models  '), 'World models');
  assert.equal(cleanGroupName('x'.repeat(100)).length, MAX_GROUP_NAME);
  assert.equal(cleanGroupName('   '), '');
});
