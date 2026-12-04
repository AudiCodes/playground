import {getAuthSessionId, getAuthUserId} from '@convex-dev/auth/server';
import {v} from 'convex/values';
import {internal} from './_generated/api';
import {internalMutation} from './_generated/server';
import type {MutationCtx, QueryCtx} from './_generated/server';
import type {Doc, Id, TableNames} from './_generated/dataModel';

// a token outlives its session by up to an hour, so a deleted account's token must not still write rows
export async function me(ctx: QueryCtx) {
  const [id, session] = await Promise.all([getAuthUserId(ctx), getAuthSessionId(ctx)]);
  if (!id || !session || !await ctx.db.get(session)) throw new Error('Not signed in');
  return id;
}

// a row by id, only if it belongs to this user
export async function mine<T extends TableNames>(ctx: QueryCtx, id: Id<T>) {
  const userId = await me(ctx);
  const row = await ctx.db.get(id);
  if (!row || (row as {userId?: Id<'users'>}).userId !== userId) throw new Error('Not found');
  return row;
}

// the id whiteboards.get hands the client for a chat row: its client id, or the row id for a row the server wrote
export const msgId = (m: Doc<'messages'>): string => (m.meta as {cid?: string} | undefined)?.cid ?? m._id;

export const MAX_UPLOAD = 20 * 1024 * 1024;
export const UPLOADS_PER_DAY = 100 * 1024 * 1024;

// binds an uploaded blob to this user (files row) and counts it against today's limit; a blob another user claimed is Not found.
// A rejected blob is left for sweepUploads: a delete here would roll back with the throw.
export async function claimUpload(ctx: MutationCtx, userId: Id<'users'>, storageId: Id<'_storage'>, name: string) {
  const meta = await ctx.db.system.get(storageId);
  if (!meta) throw new Error('Not found');
  const row = await ctx.db.query('files').withIndex('by_storage', q => q.eq('storageId', storageId)).unique();
  if (row) { if (row.userId !== userId) throw new Error('Not found'); return; }
  const day = new Date().toISOString().slice(0, 10);
  const lim = await ctx.db.query('limits').withIndex('by_user_day', q => q.eq('userId', userId).eq('day', day)).unique();
  const used = lim?.uploadsBytes ?? 0;
  if (meta.size > MAX_UPLOAD) throw new Error('Files can be at most 20 MB.');
  if (used + meta.size > UPLOADS_PER_DAY) throw new Error('You have reached today\'s upload limit. Try again tomorrow.');
  if (lim) await ctx.db.patch(lim._id, {uploadsBytes: used + meta.size});
  else await ctx.db.insert('limits', {userId, day, builds: 0, uploadsBytes: meta.size});
  await ctx.db.insert('files', {userId, storageId, name, bytes: meta.size, at: Date.now()});
}

// every blob is claimed into a files row right after upload, so one with no row past minAgeMs was rejected or abandoned.
// The hourly cron looks back a day, so a few missed runs still catch every blob. One run reads one page of SWEEP_PAGE blobs
// and, while a full page came back, schedules the next from where it stopped; end is fixed across the chain.
const SWEEP_PAGE = 256;
export const sweepUploads = internalMutation({
  args: {minAgeMs: v.optional(v.number()), end: v.optional(v.number()), after: v.optional(v.number())},
  handler: async (ctx, {minAgeMs = 60 * 60 * 1000, end = Date.now() - minAgeMs, after = end - 24 * 60 * 60 * 1000}) => {
    const page = await ctx.db.system.query('_storage').withIndex('by_creation_time', q => q.gt('_creationTime', after).lt('_creationTime', end)).take(SWEEP_PAGE);
    let deleted = 0;
    for (const b of page) {
      if (await ctx.db.query('files').withIndex('by_storage', q => q.eq('storageId', b._id)).first()) continue;
      await ctx.storage.delete(b._id);
      deleted++;
    }
    if (page.length === SWEEP_PAGE) await ctx.scheduler.runAfter(0, internal.lib.sweepUploads, {end, after: page[page.length - 1]._creationTime});
    return deleted;
  },
});
