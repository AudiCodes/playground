import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planHome, planOf} from './plans';
import type {Doc, Id} from './_generated/dataModel';

const plan = {steps: ['Read', 'Train', 'Write'], at: 1};
const own = {steps: ['Outline', 'Draft'], at: 0};
const group = {_id: 'g1' as Id<'groups'>, name: 'World models', plan} as Doc<'groups'>;
const db = {asked: [] as string[], async get(id: Id<'groups'>) { this.asked.push(id); return id === group._id ? group : null; }};
const board = (more: object) => ({_id: 'w1', title: 'A whiteboard', ...more}) as unknown as Doc<'whiteboards'>;

test('an ungrouped whiteboard holds its own plan, and no group is looked up', async () => {
  db.asked = [];
  const b = board({plan: own});
  assert.equal(await planHome(db, b), b);
  assert.deepEqual(await planOf(db, b), own);
  assert.deepEqual(db.asked, []);
});

test('the plan of a grouped whiteboard is the plan of its group, even when its own row still carries one', async () => {
  const b = board({groupId: 'g1', plan: own});
  assert.equal(await planHome(db, b), group);
  assert.deepEqual(await planOf(db, b), plan);
});

test('a grouped whiteboard has no plan while its group has none', async () => {
  const bare = {...group, plan: undefined} as Doc<'groups'>;
  assert.equal(await planOf({get: async () => bare}, board({groupId: 'g1', plan: own})), undefined);
});

test('a whiteboard whose group is gone falls back to itself', async () => {
  const b = board({groupId: 'gone', plan: own});
  assert.equal(await planHome(db, b), b);
});
