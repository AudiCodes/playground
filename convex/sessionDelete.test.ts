// Deleting a main session takes its channels with it (whiteboards.ts removeWhole), run here against a small in-memory
// stand-in for the database: only what the delete path reads and writes.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {MutationCtx} from './_generated/server';
import type {Id} from './_generated/dataModel';
import {removeWhole} from './whiteboards';

type Row = {_id: string} & Record<string, unknown>;
function fakeDb(tables: Record<string, Row[]>) {
  const all = () => Object.values(tables).flat();
  const query = (table: string) => {
    let rows = [...(tables[table] ?? [])];
    const chain = {
      withIndex: (_: string, f: (q: {eq: (k: string, v: unknown) => unknown}) => unknown) => { const q = {eq: (k: string, v: unknown) => { rows = rows.filter(r => r[k] === v); return q; }}; f(q); return chain; },
      order: () => chain,
      collect: async () => rows, first: async () => rows[0] ?? null, take: async (n: number) => rows.slice(0, n),
    };
    return chain;
  };
  return {
    tables,
    ctx: {
      db: {
        get: async (id: string) => all().find(r => r._id === id) ?? null,
        query,
        delete: async (id: string) => { for (const t of Object.keys(tables)) tables[t] = tables[t].filter(r => r._id !== id); },
        patch: async (id: string, p: Record<string, unknown>) => { Object.assign(all().find(r => r._id === id)!, p); },
      },
      scheduler: {runAfter: async () => undefined},
      storage: {delete: async () => undefined},
    } as unknown as MutationCtx,
  };
}
const board = (id: string, groupId?: string): Row => ({_id: id, userId: 'u1', title: id, ...(groupId && {groupId})});
const panel = (id: string, boardId: string, type = 'chat'): Row => ({_id: id, userId: 'u1', boardId, type, state: {key: 1}});
const world = () => fakeDb({
  groups: [{_id: 'g1', userId: 'u1', head: 'main'}, {_id: 'g2', userId: 'u1'}],
  whiteboards: [board('main', 'g1'), board('chan1', 'g1'), board('chan2', 'g1'), board('plain'), board('other-main', 'g3'), board('merged1', 'g2'), board('merged2', 'g2')],
  panels: [panel('p-main', 'main'), panel('p-map', 'main', 'map'), panel('p-c1', 'chan1'), panel('p-c1v', 'chan1', 'youtube'), panel('p-c2', 'chan2'), panel('p-plain', 'plain')],
  messages: [{_id: 'm1', panelId: 'p-main'}, {_id: 'm2', panelId: 'p-c1'}, {_id: 'm3', panelId: 'p-c1'}, {_id: 'm4', panelId: 'p-c2'}, {_id: 'm5', panelId: 'p-plain'}],
  maps: [{_id: 'map1', boardId: 'main'}],
  briefs: [{_id: 'b1', boardId: 'chan1'}], gathered: [{_id: 'ga1', boardId: 'chan2'}],
  subjects: [{_id: 't1', userId: 'u1', forBoard: 'chan1'}], clips: [], files: [],
});
const ids = (rows: Row[]) => rows.map(r => r._id).sort();

test('deleting a main session removes its map and every channel with their chats, sources, notes, tests and briefs', async () => {
  const w = world();
  await removeWhole(w.ctx, 'main' as Id<'whiteboards'>);
  // nothing of the session is left: no channel stays behind as a whiteboard of its own
  assert.deepEqual(ids(w.tables.whiteboards), ['merged1', 'merged2', 'other-main', 'plain']);
  assert.deepEqual(ids(w.tables.panels), ['p-plain']);
  assert.deepEqual(ids(w.tables.messages), ['m5']);
  assert.deepEqual([w.tables.maps, w.tables.briefs, w.tables.gathered, w.tables.subjects].map(t => t.length), [0, 0, 0, 0]);
  assert.deepEqual(ids(w.tables.groups), ['g2']);
});

test('deleting one channel removes only that channel: the main session, its map and its other channels stay', async () => {
  const w = world();
  await removeWhole(w.ctx, 'chan1' as Id<'whiteboards'>);
  assert.deepEqual(ids(w.tables.whiteboards), ['chan2', 'main', 'merged1', 'merged2', 'other-main', 'plain']);
  assert.deepEqual(ids(w.tables.messages), ['m1', 'm4', 'm5']);
  assert.equal(w.tables.maps.length, 1);
  assert.deepEqual(ids(w.tables.groups), ['g1', 'g2']);
});

test('deleting a plain whiteboard, or a member of a group made by hand, takes nothing else with it', async () => {
  const w = world();
  await removeWhole(w.ctx, 'plain' as Id<'whiteboards'>);
  assert.deepEqual(ids(w.tables.whiteboards), ['chan1', 'chan2', 'main', 'merged1', 'merged2', 'other-main']);
  await removeWhole(w.ctx, 'merged1' as Id<'whiteboards'>);
  assert.deepEqual(ids(w.tables.whiteboards), ['chan1', 'chan2', 'main', 'merged2', 'other-main']);
  assert.equal(w.tables.maps.length, 1);
});

test('another account\'s whiteboard in the same group is never taken along', async () => {
  const w = world();
  w.tables.whiteboards.push({_id: 'theirs', userId: 'u2', title: 'theirs', groupId: 'g1'});
  await removeWhole(w.ctx, 'main' as Id<'whiteboards'>);
  assert.equal(w.tables.whiteboards.some(b => b._id === 'theirs'), true);
});
