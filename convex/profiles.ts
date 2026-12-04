import {v} from 'convex/values';
import {mutation, query} from './_generated/server';
import {me} from './lib';
import type {MutationCtx, QueryCtx} from './_generated/server';
import {modesOf} from '../src/proto/shell/modes';
import {serviceOf} from '../src/proto/shell/connect';
import {schoolAddress} from './gatherRules';

const byUser = (ctx: QueryCtx, userId: Awaited<ReturnType<typeof me>>) =>
  ctx.db.query('profiles').withIndex('by_user', q => q.eq('userId', userId)).unique();

export const get = query({
  args: {},
  handler: async ctx => {
    const userId = await me(ctx);
    const user = await ctx.db.get(userId);
    return {profile: await byUser(ctx, userId), email: user?.email ?? null};
  },
});

export async function ensureProfile(ctx: MutationCtx) {
  const userId = await me(ctx);
  const have = await byUser(ctx, userId);
  if (have) return have;
  const user = await ctx.db.get(userId);
  const id = await ctx.db.insert('profiles', {
    userId, name: user?.name ?? user?.email?.split('@')[0] ?? '', learnerMd: '',
    onboarding: {step: 0, done: false}, mode: 'work', createdAt: Date.now(),
  });
  return (await ctx.db.get(id))!;
}

// called once after sign-in; a no-op when the profile exists
export const ensure = mutation({args: {}, handler: async ctx => (await ensureProfile(ctx))._id});

export const update = mutation({
  args: {
    name: v.optional(v.string()),
    learnerMd: v.optional(v.string()),
    onboarding: v.optional(v.object({step: v.number(), done: v.boolean()})),
    mode: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const p = await ensureProfile(ctx);
    if (args.mode !== undefined && !modesOf(p.modes).some(m => m.id === args.mode)) throw new Error('That mode no longer exists.');
    await ctx.db.patch(p._id, args);
  },
});

// The account's school site (the Connections page): its address and which service it is; null disconnects it. One for
// every mode. A disconnect leaves an empty set behind, so an address saved per mode before this is not read again.
export const connectSchool = mutation({
  args: {address: v.union(v.string(), v.null()), service: v.optional(v.string())},
  handler: async (ctx, {address, service}) => {
    const p = await ensureProfile(ctx);
    const school = address === null ? undefined : schoolAddress(address);
    if (school === null) throw new Error('That is not a web address. Type it like canvas.yourschool.edu.');
    await ctx.db.patch(p._id, {connected: school ? {school, service: serviceOf(school, service)} : {}});
    return school ?? null;
  },
});

// draft null clears it: an approved plan is a subject now
export const saveDraft = mutation({
  args: {key: v.string(), draft: v.any()},
  handler: async (ctx, {key, draft}) => {
    const p = await ensureProfile(ctx);
    const {[key]: _, ...rest} = p.drafts ?? {};
    await ctx.db.patch(p._id, {drafts: draft === null ? rest : {...rest, [key]: draft}});
  },
});
