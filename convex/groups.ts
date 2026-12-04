// Groups: several loose whiteboards merged under one name. The group is the pin (listed under Pins, or in Past when
// marked complete) and its whiteboards sit beneath it. What joining and leaving write is src/proto/shell/groups.ts.
import {v} from 'convex/values';
import {mutation, query} from './_generated/server';
import type {MutationCtx} from './_generated/server';
import type {Doc, Id} from './_generated/dataModel';
import {me, mine} from './lib';
import {cleanGroupName, joining, leaving} from '../src/proto/shell/groups';
import {DEFAULT_MODES} from '../src/proto/shell/modes';

export const list = query({
  args: {},
  handler: async ctx => {
    const userId = await me(ctx);
    return ctx.db.query('groups').withIndex('by_user', q => q.eq('userId', userId)).collect();
  },
});

const membersOf = (ctx: MutationCtx, id: Id<'groups'>) => ctx.db.query('whiteboards').withIndex('by_group', q => q.eq('groupId', id)).collect();

const named = (name: string) => { const n = cleanGroupName(name); if (!n) throw new Error('Give the group a name.'); return n; };

// only a whiteboard outside any test can be grouped; one whose chat makes a test is listed with the tests
function loose(b: Doc<'whiteboards'>) {
  if (b.subjectId || b.purpose === 'test') throw new Error('Only a whiteboard outside a test can be merged.');
  return b;
}

/** Takes a whiteboard out of its group; the group goes with its last member. Also run when a member is deleted.
 *  A main session never leaves the group of its channels: deleting it takes the group with it. Its channels are
 *  deleted first (whiteboards.ts removeWhole); any still there would go back to being ordinary whiteboards. */
export async function leave(ctx: MutationCtx, board: Doc<'whiteboards'>, deleted = false) {
  const group = board.groupId && await ctx.db.get(board.groupId);
  if (!group) return;
  if (group.head === board._id) {
    if (!deleted) throw new Error('A main session keeps its channels. Move a channel out instead.');
    for (const b of await membersOf(ctx, group._id)) if (b._id !== board._id) await ctx.db.patch(b._id, {groupId: undefined});
    await ctx.db.delete(group._id);
    return;
  }
  const others = (await membersOf(ctx, group._id)).filter(b => b._id !== board._id).length;
  const w = leaving(group, others);
  if (!deleted) await ctx.db.patch(board._id, w.board);
  if (w.dropGroup) await ctx.db.delete(group._id);
}

async function join(ctx: MutationCtx, board: Doc<'whiteboards'>, group: Doc<'groups'>) {
  if (board.groupId === group._id) return;
  // a whiteboard that holds a Map is a main session: put in a group it would become a channel of another
  if (await ctx.db.query('maps').withIndex('by_board', q => q.eq('boardId', board._id)).first()) throw new Error('This whiteboard holds a map, so it keeps its own channels and cannot join a group.');
  await leave(ctx, board);
  const w = joining((await ctx.db.get(board._id))!, group, group._id);
  await ctx.db.patch(board._id, w.board);
  await ctx.db.patch(group._id, w.group);
}

// Merge: a new group holding this one whiteboard, pinned
export const create = mutation({
  args: {boardId: v.id('whiteboards'), name: v.string()},
  handler: async (ctx, {boardId, name}) => {
    const board = loose(await mine(ctx, boardId));
    const id = await ctx.db.insert('groups', {userId: board.userId, name: named(name), tier: 'project', category: board.category ?? DEFAULT_MODES[0].id, createdAt: Date.now()});
    await join(ctx, board, (await ctx.db.get(id))!);
    return id;
  },
});

export const add = mutation({
  args: {id: v.id('groups'), boardId: v.id('whiteboards')},
  handler: async (ctx, {id, boardId}) => { await join(ctx, loose(await mine(ctx, boardId)), await mine(ctx, id)); },
});

export const removeMember = mutation({
  args: {boardId: v.id('whiteboards')},
  handler: async (ctx, {boardId}) => { await leave(ctx, await mine(ctx, boardId)); },
});

export const update = mutation({
  args: {id: v.id('groups'), name: v.optional(v.string()), tier: v.optional(v.union(v.literal('project'), v.literal('done')))},
  handler: async (ctx, {id, name, tier}) => {
    await mine(ctx, id);
    await ctx.db.patch(id, {...(name !== undefined && {name: named(name)}), ...(tier && {tier})});
  },
});

// Ungroup: every member goes back to Whiteboards. The oldest leaves last, so it is the one the group's plan goes with.
// A main session's channels are not a group to undo: each channel can be moved out on its own.
export const remove = mutation({
  args: {id: v.id('groups')},
  handler: async (ctx, {id}) => {
    if ((await mine(ctx, id)).head) throw new Error('A main session keeps its channels. Move a channel out instead.');
    const members = (await membersOf(ctx, id)).sort((a, b) => b.createdAt - a.createdAt);
    for (const b of members) await leave(ctx, b);
    if (!members.length) await ctx.db.delete(id);
  },
});
