// Fields of knowledge on ideas (fields.ts): the backfill that sorts ideas made before fields existed, and the learner's
// own rename and merge. The backfill has no job row: an idea with no `fieldIds` is unsorted, a call sorts the oldest
// SORT_BATCH of them after a cursor, and the shell calls again from where that call ended until none are left past it.
// So it can stop anywhere and be started again, and an idea the model could not place is tried once per run.
import {v} from 'convex/values';
import {internalAction, internalMutation, internalQuery, mutation, type MutationCtx} from '../_generated/server';
import {internal} from '../_generated/api';
import type {Doc, Id} from '../_generated/dataModel';
import {modelFor, type Creds} from '../ai/core';
import {me} from '../lib';
import {cleanField, foldField, nextBatch, planSort, sameField} from './fields';
import {sortIdeas} from './llm';

const creds = {provider: v.union(v.literal('anthropic'), v.literal('openai'), v.literal('openrouter'), v.literal('claude')), key: v.string(), model: v.string()};
const STATEMENT = 220;  // characters of an idea's statement a batch shows the model

/** Carries out a plan from planSort: makes the new fields, then gives each idea its fields. */
export async function sortInto(ctx: MutationCtx, userId: Id<'users'>, nodes: Doc<'nodes'>[], wants: {id: string; names: string[]}[]) {
  const fields = await ctx.db.query('fields').withIndex('by_user', (q) => q.eq('userId', userId)).collect();
  const plan = planSort(fields.map((f) => ({id: f._id, name: f.name})), nodes.map((n) => ({id: n._id as string, fieldIds: n.fieldIds})), wants);
  const made: Id<'fields'>[] = [];
  for (const name of plan.create) made.push(await ctx.db.insert('fields', {userId, name}));
  for (const s of plan.set) await ctx.db.patch(s.id as Id<'nodes'>, {fieldIds: s.fields.map((f) => (typeof f === 'number' ? made[f] : f))});
  return plan.set.length;
}

export const batch = internalQuery({
  args: {userId: v.id('users'), after: v.optional(v.string())},
  handler: async (ctx, {userId, after}) => {
    const nodes = await ctx.db.query('nodes').withIndex('by_user', (q) => q.eq('userId', userId)).collect();
    const fields = await ctx.db.query('fields').withIndex('by_user', (q) => q.eq('userId', userId)).collect();
    const count = new Map<string, number>();
    for (const n of nodes) for (const f of n.fieldIds ?? []) count.set(f, (count.get(f) ?? 0) + 1);
    const {ideas, more} = nextBatch(nodes.map((n) => ({id: n._id as string, fieldIds: n.fieldIds, name: n.name, statement: n.statement})), after);
    return {
      fields: fields.map((f) => ({name: f.name, count: count.get(f._id) ?? 0})).sort((a, b) => b.count - a.count),
      ideas: ideas.map((n) => ({id: n.id, name: n.name, statement: n.statement.slice(0, STATEMENT)})),
      more,
      left: nodes.filter((n) => n.fieldIds === undefined).length,
    };
  },
});

export const apply = internalMutation({
  args: {userId: v.id('users'), wants: v.array(v.object({id: v.string(), names: v.array(v.string())}))},
  handler: async (ctx, {userId, wants}) => {
    const nodes = await ctx.db.query('nodes').withIndex('by_user', (q) => q.eq('userId', userId)).collect();
    return await sortInto(ctx, userId, nodes, wants);
  },
});

// One batch on the provider's small model. sorted: ideas this call gave a field. left: ideas still without one.
// next: where the call after this one starts, absent when no unsorted idea lies past this batch.
export const run = internalAction({
  args: {userId: v.id('users'), after: v.optional(v.string()), ...creds},
  handler: async (ctx, {userId, after, ...c}): Promise<{sorted: number; left: number; next?: string}> => {
    const a = await ctx.runQuery(internal.memory.sorter.batch, {userId, after});
    if (!a.ideas.length) return {sorted: 0, left: a.left};
    const wants = await sortIdeas(modelFor(c as Creds, 'fast'), a);
    const sorted: number = await ctx.runMutation(internal.memory.sorter.apply, {userId, wants});
    return {sorted, left: a.left - sorted, ...(a.more && {next: a.ideas[a.ideas.length - 1].id})};
  },
});

async function fold(ctx: MutationCtx, userId: Id<'users'>, from: Id<'fields'>, into: Id<'fields'>) {
  for (const n of await ctx.db.query('nodes').withIndex('by_user', (q) => q.eq('userId', userId)).collect()) {
    const next = foldField(n.fieldIds, from, into);
    if (next) await ctx.db.patch(n._id, {fieldIds: next});
  }
  await ctx.db.delete(from);
}

const owned = async (ctx: MutationCtx, userId: Id<'users'>, id: Id<'fields'>) => {
  const f = await ctx.db.get(id);
  if (!f || f.userId !== userId) throw new Error('Not found');
  return f;
};

// A new name for a field. A name another field already has means the two are one: this one is folded into that one.
export const rename = mutation({
  args: {id: v.id('fields'), name: v.string()},
  handler: async (ctx, {id, name}): Promise<{id: Id<'fields'>}> => {
    const userId = await me(ctx);
    await owned(ctx, userId, id);
    const clean = cleanField(name);
    if (!clean) throw new Error('A subject needs a name');
    const fields = await ctx.db.query('fields').withIndex('by_user', (q) => q.eq('userId', userId)).collect();
    const twin = sameField(fields.map((f) => ({id: f._id, name: f.name})), clean, id);
    if (twin) {
      await fold(ctx, userId, id, twin.id);
      return {id: twin.id};
    }
    await ctx.db.patch(id, {name: clean});
    return {id};
  },
});

// Every idea of `from` becomes an idea of `into`, and `from` is gone.
export const merge = mutation({
  args: {from: v.id('fields'), into: v.id('fields')},
  handler: async (ctx, {from, into}) => {
    const userId = await me(ctx);
    if (from === into) return;
    await owned(ctx, userId, from);
    await owned(ctx, userId, into);
    await fold(ctx, userId, from, into);
  },
});
