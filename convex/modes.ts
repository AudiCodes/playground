import {v} from 'convex/values';
import {mutation, query} from './_generated/server';
import type {MutationCtx, QueryCtx} from './_generated/server';
import type {Id} from './_generated/dataModel';
import {me} from './lib';
import {ensureProfile} from './profiles';
import {addMode, contentsByMode, modesOf, moveMode, removeMode, renameMode, resolveMode, type Mode} from '../src/proto/shell/modes';

const profileOf = (ctx: QueryCtx, userId: Id<'users'>) => ctx.db.query('profiles').withIndex('by_user', q => q.eq('userId', userId)).unique();

/** The mode a new row goes in: the one asked for when it exists, else the mode the learner is in. */
export async function modeFor(ctx: QueryCtx, userId: Id<'users'>, asked?: string) {
  const p = await profileOf(ctx, userId);
  const modes = modesOf(p?.modes);
  return resolveMode(modes, asked && modes.some(m => m.id === asked) ? asked : p?.mode);
}

async function contents(ctx: QueryCtx, userId: Id<'users'>, modes: Mode[]) {
  const subjects = await ctx.db.query('subjects').withIndex('by_user', q => q.eq('userId', userId)).collect();
  const boards = await ctx.db.query('whiteboards').withIndex('by_user', q => q.eq('userId', userId)).collect();
  return contentsByMode(modes,
    subjects.map(s => ({id: s._id, category: s.category, forBoard: s.forBoard})),
    boards.map(b => ({id: b._id, category: b.category, subjectId: b.subjectId, tier: b.tier, groupId: b.groupId})),
    (await ctx.db.query('groups').withIndex('by_user', q => q.eq('userId', userId)).collect()).map(g => ({id: g._id, category: g.category})));
}

// the learner's modes in order, each with what it holds (Settings shows it, and a mode is deleted only when it holds nothing)
export const list = query({
  args: {},
  handler: async ctx => {
    const userId = await me(ctx);
    const p = await profileOf(ctx, userId);
    const modes = modesOf(p?.modes);
    const held = await contents(ctx, userId, modes);
    return {current: resolveMode(modes, p?.mode), modes: modes.map(m => ({...m, contents: held[m.id]}))};
  },
});

const edit = async (ctx: MutationCtx, f: (modes: Mode[], userId: Id<'users'>) => Mode[] | Promise<Mode[]>) => {
  const p = await ensureProfile(ctx);
  const modes = await f(modesOf(p.modes), p.userId);
  // the mode the learner is in was deleted: they land in the first one
  await ctx.db.patch(p._id, {modes, mode: resolveMode(modes, p.mode)});
};

export const add = mutation({
  args: {name: v.string()},
  handler: async (ctx, {name}) => {
    const id = `m${Date.now().toString(36)}`;
    await edit(ctx, modes => addMode(modes, id, name));
    return id;
  },
});

export const rename = mutation({
  args: {id: v.string(), name: v.string()},
  handler: (ctx, {id, name}) => edit(ctx, modes => renameMode(modes, id, name)),
});

export const move = mutation({
  args: {id: v.string(), to: v.number()},
  handler: (ctx, {id, to}) => edit(ctx, modes => moveMode(modes, id, to)),
});

export const remove = mutation({
  args: {id: v.string()},
  handler: (ctx, {id}) => edit(ctx, async (modes, userId) => {
    const held = (await contents(ctx, userId, modes))[id];
    if (!held) throw new Error('That mode no longer exists.');
    return removeMode(modes, id, held);
  }),
});
