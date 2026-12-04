// Videos the tutor made for a chat (ai/madeVideo.ts, http.ts /video/make): read by the player, saved by the route.
import {v} from 'convex/values';
import {internalMutation, query, type MutationCtx} from './_generated/server';
import type {Id} from './_generated/dataModel';
import {me} from './lib';

export const VIDEOS_PER_DAY = 12;

// one video with the address of each beat's audio; null when it is not this learner's (or was removed)
export const get = query({
  args: {id: v.string()},
  handler: async (ctx, {id}) => {
    const userId = await me(ctx), cid = ctx.db.normalizeId('clips', id), clip = cid && await ctx.db.get(cid);
    if (!clip || clip.userId !== userId) return null;
    return {title: clip.title, beats: await Promise.all(clip.beats.map(async b => ({say: b.say, show: b.show as unknown, ms: b.ms, src: await ctx.storage.getUrl(b.audio)})))};
  },
});

// Takes one of today's places for a video before any line is spoken (each line costs money to voice): counted when asked,
// in one mutation, so calls made together cannot all slip under the limit and a failed video still counts.
export const reserve = internalMutation({
  args: {userId: v.id('users')},
  handler: async (ctx, {userId}) => {
    const day = new Date().toISOString().slice(0, 10);
    const lim = await ctx.db.query('limits').withIndex('by_user_day', q => q.eq('userId', userId).eq('day', day)).unique();
    const used = lim?.videos ?? 0;
    if (used >= VIDEOS_PER_DAY) return false;
    if (lim) await ctx.db.patch(lim._id, {videos: used + 1});
    else await ctx.db.insert('limits', {userId, day, builds: 0, uploadsBytes: 0, videos: 1});
    return true;
  },
});

/** Removes every video made on a whiteboard, with its stored audio: called when that whiteboard goes. */
export async function dropBoardClips(ctx: MutationCtx, boardId: Id<'whiteboards'>) {
  for (const clip of await ctx.db.query('clips').withIndex('by_board', q => q.eq('boardId', boardId)).collect()) {
    for (const b of clip.beats) {
      const row = await ctx.db.query('files').withIndex('by_storage', q => q.eq('storageId', b.audio)).first();
      if (row) await ctx.db.delete(row._id);
      await ctx.storage.delete(b.audio).catch(() => undefined);
    }
    await ctx.db.delete(clip._id);
  }
}

// the finished video; each beat's audio is claimed as a file of the learner's, so the hourly sweep of unclaimed blobs keeps it
export const save = internalMutation({
  args: {userId: v.id('users'), boardId: v.string(), title: v.string(), beats: v.array(v.object({say: v.string(), show: v.any(), audio: v.id('_storage'), ms: v.number()}))},
  handler: async (ctx, {userId, boardId, title, beats}) => {
    const board = ctx.db.normalizeId('whiteboards', boardId);
    for (const b of beats) {
      const meta = await ctx.db.system.get(b.audio);
      await ctx.db.insert('files', {userId, storageId: b.audio, name: 'video narration', bytes: meta?.size ?? 0, at: Date.now()});
    }
    return ctx.db.insert('clips', {userId, ...(board && {boardId: board}), title: title.slice(0, 120), beats, createdAt: Date.now()});
  },
});
