import {v} from 'convex/values';
import {mutation} from './_generated/server';
import {claimUpload, me, mine} from './lib';

export const uploadUrl = mutation({args: {}, handler: async ctx => { await me(ctx); return ctx.storage.generateUploadUrl(); }});

export const submit = mutation({
  args: {path: v.string(), boardId: v.optional(v.id('whiteboards')), note: v.string(), screenshot: v.optional(v.id('_storage'))},
  handler: async (ctx, args) => {
    const userId = await me(ctx);
    if (args.boardId) await mine(ctx, args.boardId);
    if (args.screenshot) await claimUpload(ctx, userId, args.screenshot, 'feedback screenshot');
    return ctx.db.insert('feedback', {...args, userId, at: Date.now()});
  },
});
