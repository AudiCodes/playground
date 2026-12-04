import {v} from 'convex/values';
import {mutation, query} from './_generated/server';
import {mine} from './lib';

const state = v.union(v.literal('building'), v.literal('locked'), v.literal('now'), v.literal('firm'), v.literal('split'));

export const list = query({
  args: {subjectId: v.id('subjects')},
  handler: async (ctx, {subjectId}) => {
    await mine(ctx, subjectId);
    return ctx.db.query('tasks').withIndex('by_subject', q => q.eq('subjectId', subjectId)).collect();
  },
});

export const get = query({args: {id: v.id('tasks')}, handler: (ctx, {id}) => mine(ctx, id)});

export const update = mutation({
  args: {id: v.id('tasks'), title: v.optional(v.string()), question: v.optional(v.string()), atom: v.optional(v.any()), state: v.optional(state)},
  handler: async (ctx, {id, ...patch}) => { await mine(ctx, id); await ctx.db.patch(id, patch); },
});

// redo a task: it becomes the one served now, and the task that was Now waits again
export const redo = mutation({
  args: {id: v.id('tasks')},
  handler: async (ctx, {id}) => {
    const t = await mine(ctx, id);
    for (const x of await ctx.db.query('tasks').withIndex('by_subject', q => q.eq('subjectId', t.subjectId)).collect())
      if (x.state === 'now' && x._id !== id) await ctx.db.patch(x._id, {state: 'locked'});
    await ctx.db.patch(id, {state: 'now'});
  },
});

// Skip the current task: it waits again, and the next waiting task is served (an earlier skip comes back once the later ones are done).
// Nothing moves when no other task is waiting, so the last task left can't be skipped into nothing.
export function skipMoves(tasks: {_id: string; order: number; state: string}[], id: string): {id: string; state: 'locked' | 'now'}[] {
  const ordered = [...tasks].sort((a, b) => a.order - b.order), t = ordered.find(x => x._id === id);
  if (!t || t.state !== 'now') return [];
  const next = ordered.find(x => x.order > t.order && x.state === 'locked') ?? ordered.find(x => x.state === 'locked');
  return next ? [{id: t._id, state: 'locked'}, {id: next._id, state: 'now'}] : [];
}

export const skip = mutation({
  args: {id: v.id('tasks')},
  handler: async (ctx, {id}) => {
    const t = await mine(ctx, id);
    const all = await ctx.db.query('tasks').withIndex('by_subject', q => q.eq('subjectId', t.subjectId)).collect();
    const moves = skipMoves(all, id);
    for (const m of moves) await ctx.db.patch(m.id as typeof id, {state: m.state});
    return moves.length > 0;
  },
});
