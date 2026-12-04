import {v} from 'convex/values';
import {mutation, query} from './_generated/server';
import {mine} from './lib';

export const list = query({
  args: {boardId: v.id('whiteboards')},
  handler: async (ctx, {boardId}) => {
    await mine(ctx, boardId);
    return ctx.db.query('panels').withIndex('by_board', q => q.eq('boardId', boardId)).collect();
  },
});

// server-owned panel state (video time, page) lives under state.live, which whiteboards.save keeps as is
export const patchState = mutation({
  args: {id: v.id('panels'), state: v.any()},
  handler: async (ctx, {id, state}) => {
    const p = await mine(ctx, id);
    const cur = p.state as {live?: Record<string, unknown>};
    await ctx.db.patch(id, {state: {...cur, live: {...cur.live, ...state}}});
  },
});
