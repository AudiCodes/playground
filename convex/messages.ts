import {v} from 'convex/values';
import {mutation, query} from './_generated/server';
import {mine, msgId} from './lib';

export const list = query({
  args: {panelId: v.id('panels')},
  handler: async (ctx, {panelId}) => {
    await mine(ctx, panelId);
    return ctx.db.query('messages').withIndex('by_panel', q => q.eq('panelId', panelId)).collect();
  },
});

// `at` is the server clock so rows order the same for every writer; a client's stable id goes in meta.cid
export const add = mutation({
  args: {panelId: v.id('panels'), who: v.union(v.literal('me'), v.literal('ai')), text: v.string(),
    plan: v.optional(v.string()), model: v.optional(v.string()), meta: v.optional(v.any())},
  handler: async (ctx, {panelId, ...m}) => {
    const p = await mine(ctx, panelId);
    return ctx.db.insert('messages', {...m, userId: p.userId, panelId, at: Date.now()});
  },
});

export const update = mutation({
  args: {id: v.id('messages'), text: v.optional(v.string()), plan: v.optional(v.string()), model: v.optional(v.string()), meta: v.optional(v.any())},
  handler: async (ctx, {id, ...patch}) => { await mine(ctx, id); await ctx.db.patch(id, patch); },
});

// delete thread rows by the ids whiteboards.get hands out (client cid, or row id); a save never deletes rows.
// The ids stay on the panel as tombstones so a save from a tab that still holds them skips them.
export const remove = mutation({
  args: {panelId: v.id('panels'), ids: v.array(v.string())},
  handler: async (ctx, {panelId, ids}) => {
    const p = await mine(ctx, panelId);
    const drop = new Set(ids);
    await ctx.db.patch(panelId, {deletedCids: [...new Set([...(p.deletedCids ?? []), ...ids])]});
    for (const m of await ctx.db.query('messages').withIndex('by_panel', q => q.eq('panelId', panelId)).collect())
      if (drop.has(msgId(m))) await ctx.db.delete(m._id);
  },
});

// Stop, pressed on an answer under way: the server halts the model when it sees this (ai/core.ts chatStream). The browser
// letting go of the request is not enough to tell, since a reload does the same.
export const stop = mutation({
  args: {panelId: v.id('panels')},
  handler: async (ctx, {panelId}) => {
    await mine(ctx, panelId);
    for (const t of await ctx.db.query('turns').withIndex('by_panel', q => q.eq('panelId', panelId)).collect()) if (!t.stopAt) await ctx.db.patch(t._id, {stopAt: Date.now()});
  },
});

// When the answer now on its way to this chat was asked for, or null with none (or one the learner stopped). A chat opened
// again mid-answer (a reload, a tab closed and reopened) waits for it instead of showing a question with no answer.
export const answering = query({
  args: {panelId: v.id('panels')},
  handler: async (ctx, {panelId}) => {
    await mine(ctx, panelId);
    const t = (await ctx.db.query('turns').withIndex('by_panel', q => q.eq('panelId', panelId)).collect()).find(t => !t.stopAt);
    return t ? t.startedAt : null;
  },
});
