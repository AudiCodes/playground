import {v} from 'convex/values';
import {getAuthUserId} from '@convex-dev/auth/server';
import {action, internalMutation, internalQuery, mutation} from './_generated/server';
import type {MutationCtx, QueryCtx} from './_generated/server';
import type {Id} from './_generated/dataModel';
import {internal} from './_generated/api';
import {me} from './lib';

// every table that carries userId, in the order an export reads them
const OWNED = ['declines', 'profiles', 'subjects', 'tasks', 'whiteboards', 'panels', 'messages', 'evidence', 'nodes', 'edges', 'mastery',
  'misconceptions', 'changelog', 'feedback', 'limits', 'clips', 'files', 'groups', 'briefs'] as const;
type Owned = (typeof OWNED)[number];

// rows per mutation: a node carries a 1536-float embedding (~12 KB), so 256 stays well under the 8 MB read cap
const BATCH = 256;

type Row = {_id: Id<Owned>; storageId?: Id<'_storage'>; screenshot?: Id<'_storage'>; embedding?: number[]};
// every owned table has an index whose first field is userId; the union of their index types is too wide for TS to follow
const byUser = (ctx: QueryCtx, t: Owned, userId: Id<'users'>) =>
  (ctx.db.query(t) as any).withIndex(t === 'limits' ? 'by_user_day' : 'by_user', (q: any) => q.eq('userId', userId));

// one page of one owned table, embeddings left out
export const exportPage = internalQuery({
  args: {userId: v.id('users'), table: v.union(...OWNED.map(t => v.literal(t))), cursor: v.union(v.string(), v.null())},
  handler: async (ctx, {userId, table, cursor}) => {
    const {page, isDone, continueCursor} = await byUser(ctx, table, userId).paginate({numItems: BATCH, cursor});
    return {page: (page as Row[]).map(({embedding: _, ...r}) => r), isDone: isDone as boolean, continueCursor: continueCursor as string};
  },
});

// everything this user owns, for the client to write into a zip (markdown files + evidence JSON); paged so no read cap applies
export const exportAll = action({
  args: {},
  handler: async (ctx): Promise<{email: string | null; exportedAt: number; tables: Record<string, unknown[]>}> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error('Not signed in');
    const tables: Record<string, unknown[]> = {};
    for (const table of OWNED) {
      tables[table] = [];
      for (let cursor: string | null = null, done = false; !done;) {
        const r: {page: unknown[]; isDone: boolean; continueCursor: string} = await ctx.runQuery(internal.account.exportPage, {userId, table, cursor});
        tables[table].push(...r.page);
        ({isDone: done, continueCursor: cursor} = r);
      }
    }
    const email: string | null = await ctx.runQuery(internal.account.email, {userId});
    return {email, exportedAt: Date.now(), tables};
  },
});

export const email = internalQuery({args: {userId: v.id('users')}, handler: async (ctx, {userId}) => (await ctx.db.get(userId))?.email ?? null});

async function dropStorage(ctx: MutationCtx, id: Id<'_storage'> | undefined) {
  if (id && await ctx.db.system.get(id)) await ctx.storage.delete(id);
}

// sign-in goes first, in one small mutation, so the account is gone for the user at once; the rows follow in batches
export const deleteAccount = mutation({
  args: {},
  handler: async ctx => {
    const userId = await me(ctx);
    for (const s of await ctx.db.query('authSessions').withIndex('userId', q => q.eq('userId', userId)).collect()) {
      for (const tk of await ctx.db.query('authRefreshTokens').withIndex('sessionId', q => q.eq('sessionId', s._id)).collect()) await ctx.db.delete(tk._id);
      for (const vf of await ctx.db.query('authVerifiers').withIndex('sessionId', q => q.eq('sessionId', s._id)).collect()) await ctx.db.delete(vf._id);
      await ctx.db.delete(s._id);
    }
    for (const a of await ctx.db.query('authAccounts').withIndex('userIdAndProvider', q => q.eq('userId', userId)).collect()) {
      for (const c of await ctx.db.query('authVerificationCodes').withIndex('accountId', q => q.eq('accountId', a._id)).collect()) await ctx.db.delete(c._id);
      await ctx.db.delete(a._id);
    }
    await ctx.scheduler.runAfter(0, internal.account.purge, {userId});
  },
});

// deletes up to BATCH owned rows and reschedules itself; a rerun after a crash just finds fewer rows
export const purge = internalMutation({
  args: {userId: v.id('users')},
  handler: async (ctx, {userId}) => {
    let left = BATCH;
    for (const t of OWNED) {
      for (const r of await byUser(ctx, t, userId).take(left) as Row[]) {
        await dropStorage(ctx, r.storageId);
        await dropStorage(ctx, r.screenshot);
        await ctx.db.delete(r._id);
        left--;
      }
      if (!left) return void await ctx.scheduler.runAfter(0, internal.account.purge, {userId});
    }
    if (await ctx.db.get(userId)) await ctx.db.delete(userId);
  },
});
