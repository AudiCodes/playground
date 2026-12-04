import {v} from 'convex/values';
import {mutation} from './_generated/server';
import {claimUpload, me} from './lib';
import {IMAGE_TYPES, MAX_IMAGE} from './ai/imageBytes';

export const uploadUrl = mutation({args: {}, handler: async ctx => { await me(ctx); return ctx.storage.generateUploadUrl(); }});

// claims a PDF the browser just uploaded (the hourly sweep deletes unclaimed blobs) and returns its lasting URL
export const claimPdf = mutation({
  args: {storageId: v.id('_storage'), name: v.string()},
  handler: async (ctx, {storageId, name}) => {
    const userId = await me(ctx);
    const meta = await ctx.db.system.get(storageId);
    if (meta?.contentType && meta.contentType !== 'application/pdf') {
      // only a fresh, unclaimed blob is ours to delete; a claimed one belongs to its files row
      if (!await ctx.db.query('files').withIndex('by_storage', q => q.eq('storageId', storageId)).first()) await ctx.storage.delete(storageId);
      throw new Error('Only PDFs can be opened here.');
    }
    await claimUpload(ctx, userId, storageId, name);
    return (await ctx.storage.getUrl(storageId))!;
  },
});

export {IMAGE_TYPES, MAX_IMAGE};

// claims an image the browser just uploaded for a chat message: its storage id (what the chat sends back) and its lasting URL
export const claimImage = mutation({
  args: {storageId: v.id('_storage'), name: v.string()},
  handler: async (ctx, {storageId, name}) => {
    const userId = await me(ctx);
    const meta = await ctx.db.system.get(storageId);
    if (!meta || !IMAGE_TYPES.includes(meta.contentType ?? '') || meta.size > MAX_IMAGE) {
      if (meta && !await ctx.db.query('files').withIndex('by_storage', q => q.eq('storageId', storageId)).first()) await ctx.storage.delete(storageId);
      throw new Error(meta && meta.size > MAX_IMAGE ? 'That image is too large.' : 'Only PNG, JPEG, WebP and GIF images can go in a message.');
    }
    await claimUpload(ctx, userId, storageId, name.slice(0, 200));
    return {id: storageId, src: (await ctx.storage.getUrl(storageId))!};
  },
});

// gives back an image the learner took off a message before sending it: their own upload only, an image only, and only
// soon after it was claimed (a picture that was sent is in a thread by then and stays). The blob, its row and its share of
// today's upload allowance all go.
const RELEASE_MS = 60 * 60 * 1000;
export const releaseImage = mutation({
  args: {storageId: v.id('_storage')},
  handler: async (ctx, {storageId}) => {
    const userId = await me(ctx);
    const row = await ctx.db.query('files').withIndex('by_storage', q => q.eq('storageId', storageId)).unique();
    if (!row || row.userId !== userId || Date.now() - row.at > RELEASE_MS) return false;
    const meta = await ctx.db.system.get(storageId);
    if (meta && !IMAGE_TYPES.includes(meta.contentType ?? '')) return false;
    const day = new Date(row.at).toISOString().slice(0, 10);
    const lim = await ctx.db.query('limits').withIndex('by_user_day', q => q.eq('userId', userId).eq('day', day)).unique();
    if (lim) await ctx.db.patch(lim._id, {uploadsBytes: Math.max(0, (lim.uploadsBytes ?? 0) - row.bytes)});
    await ctx.db.delete(row._id);
    if (meta) await ctx.storage.delete(storageId);
    return true;
  },
});
