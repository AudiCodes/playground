// The offers a learner said no to (src/proto/shell/asks.ts Docked.key). The docked prompt asks here before it shows an
// offer, and writes here on a no, so a declined offer stays closed on every device.
import {v} from 'convex/values';
import {mutation, query} from './_generated/server';
import {me} from './lib';

export const list = query({
  args: {},
  handler: async ctx => {
    const userId = await me(ctx);
    return (await ctx.db.query('declines').withIndex('by_user', q => q.eq('userId', userId)).collect()).map(({key, at}) => ({key, at}));
  },
});

// Saying no twice is one no: the row keeps the newest time.
export const add = mutation({
  args: {key: v.string()},
  handler: async (ctx, {key}) => {
    const userId = await me(ctx), k = key.slice(0, 400);
    const had = await ctx.db.query('declines').withIndex('by_user', q => q.eq('userId', userId).eq('key', k)).first();
    if (had) await ctx.db.patch(had._id, {at: Date.now()}); else await ctx.db.insert('declines', {userId, key: k, at: Date.now()});
  },
});
