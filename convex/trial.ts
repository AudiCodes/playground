// The free trial: one capped, expiring OpenRouter key per user, minted on Aditya's account through the management API
// and handed to the browser once, where it lives like any user key. The server keeps only OpenRouter's hash of it.
import {getAuthUserId} from '@convex-dev/auth/server';
import {ConvexError, v} from 'convex/values';
import {action, internalAction, internalMutation, query} from './_generated/server';
import {internal} from './_generated/api';

export const TRIAL_MODEL = 'deepseek/deepseek-v4-flash';
const KEYS_URL = 'https://openrouter.ai/api/v1/keys';
const DAY = 86_400_000;
// a claim that crashed between reserving and recording would otherwise block its user forever
const MINTING_STALE_MS = 5 * 60_000;

const maxUsers = () => Number(process.env.TRIAL_MAX_USERS) || 25;
const limitUsd = () => Number(process.env.TRIAL_LIMIT_USD) || 1;

export type Verdict = 'ok' | 'claimed' | 'full';
export type TrialErrorCode = 'trial_unavailable' | 'trial_claimed' | 'trial_full';
export type Trial = {key: string; provider: 'openrouter'; model: string};

export function verdict(a: {mine: {hash?: string; at: number} | null; count: number; max: number; now: number}): Verdict {
  if (a.mine) return a.mine.hash || a.now - a.mine.at < MINTING_STALE_MS ? 'claimed' : 'ok';
  return a.count >= a.max ? 'full' : 'ok';
}

const fail = (code: TrialErrorCode, message: string) => new ConvexError({code, message});

export async function mint(mgmtKey: string, userId: string, now: number, f: typeof fetch = fetch) {
  const res = await f(KEYS_URL, {
    method: 'POST',
    headers: {Authorization: `Bearer ${mgmtKey}`, 'Content-Type': 'application/json'},
    // OpenRouter rejects expires_at without whole seconds, and milliseconds are not documented
    body: JSON.stringify({name: `Playground trial ${userId.slice(-6)}`, limit: limitUsd(), expires_at: new Date(now + 30 * DAY).toISOString().replace(/\.\d+Z$/, 'Z')}),
    signal: AbortSignal.timeout(20_000),
  });
  const out = await res.json().catch(() => null) as {key?: string; data?: {hash?: string}} | null;
  if (!res.ok) throw new MintRejected(`OpenRouter did not mint a trial key (${res.status}).`);
  if (!out?.key || !out.data?.hash) throw new Error('OpenRouter sent an unreadable trial key reply.');
  return {key: out.key, hash: out.data.hash};
}

// OpenRouter answered and made no key. Any other failure (timeout, cut connection) may have made one, so the claim stays held.
class MintRejected extends Error {}

export async function revokeKey(mgmtKey: string, hash: string, f: typeof fetch = fetch) {
  const res = await f(`${KEYS_URL}/${encodeURIComponent(hash)}`, {method: 'DELETE', headers: {Authorization: `Bearer ${mgmtKey}`}});
  if (!res.ok) throw new Error(`OpenRouter did not revoke the key (${res.status}).`);
}

export type Store = {reserve: () => Promise<Verdict>; record: (hash: string) => Promise<unknown>; release: () => Promise<unknown>};

// reserve is one serializable mutation, so of two concurrent claims only one reaches the mint
export async function claimWith(userId: string, store: Store, mgmtKey: string | undefined, now: number, f: typeof fetch = fetch): Promise<Trial> {
  if (!mgmtKey) throw fail('trial_unavailable', 'The free trial is not available. Use your own API key or sign in with OpenRouter.');
  const v = await store.reserve();
  if (v === 'claimed') throw fail('trial_claimed', 'You have already used your free trial. Use your own API key or sign in with OpenRouter.');
  if (v === 'full') throw fail('trial_full', 'The free trial is full. Use your own API key or sign in with OpenRouter.');
  let minted: {key: string; hash: string};
  try {
    minted = await mint(mgmtKey, userId, now, f);
  } catch (e) {
    if (e instanceof MintRejected) await store.release();
    throw e;
  }
  try {
    await store.record(minted.hash);
  } catch (e) {
    // an unrecorded key could never be revoked, and the user would mint a second one
    await revokeKey(mgmtKey, minted.hash, f).catch(() => undefined);
    throw e;
  }
  return {key: minted.key, provider: 'openrouter', model: TRIAL_MODEL};
}

export const claim = action({
  args: {},
  handler: async (ctx): Promise<Trial> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError({code: 'signed_out', message: 'Sign in again.'});
    return claimWith(userId, {
      reserve: () => ctx.runMutation(internal.trial.reserve, {userId}),
      record: hash => ctx.runMutation(internal.trial.record, {userId, hash}),
      release: () => ctx.runMutation(internal.trial.release, {userId}),
    }, process.env.OPENROUTER_MANAGEMENT_KEY, Date.now());
  },
});

export const status = query({
  args: {},
  handler: async (ctx): Promise<{available: boolean; claimed: boolean}> => {
    const userId = await getAuthUserId(ctx);
    const mine = userId ? await ctx.db.query('trials').withIndex('by_user', q => q.eq('userId', userId)).unique() : null;
    const out = verdict({mine, count: (await ctx.db.query('trials').take(maxUsers())).length, max: maxUsers(), now: Date.now()});
    return {available: !!process.env.OPENROUTER_MANAGEMENT_KEY && !!userId && out === 'ok', claimed: out === 'claimed'};
  },
});

export const reserve = internalMutation({
  args: {userId: v.id('users')},
  handler: async (ctx, {userId}): Promise<Verdict> => {
    const mine = await ctx.db.query('trials').withIndex('by_user', q => q.eq('userId', userId)).unique();
    const out = verdict({mine, count: (await ctx.db.query('trials').take(maxUsers())).length, max: maxUsers(), now: Date.now()});
    if (out === 'ok') {
      if (mine) await ctx.db.patch(mine._id, {at: Date.now()});
      else await ctx.db.insert('trials', {userId, at: Date.now()});
    }
    return out;
  },
});

export const record = internalMutation({
  args: {userId: v.id('users'), hash: v.string()},
  handler: async (ctx, {userId, hash}) => {
    const mine = await ctx.db.query('trials').withIndex('by_user', q => q.eq('userId', userId)).unique();
    if (mine) await ctx.db.patch(mine._id, {hash});
    else await ctx.db.insert('trials', {userId, hash, at: Date.now()});
  },
});

export const release = internalMutation({
  args: {userId: v.id('users')},
  handler: async (ctx, {userId}) => {
    const mine = await ctx.db.query('trials').withIndex('by_user', q => q.eq('userId', userId)).unique();
    if (mine && !mine.hash) await ctx.db.delete(mine._id);
  },
});

// `npx convex run trial:revoke '{"hash":"..."}'`: deletes a minted key on OpenRouter. The row stays, so the user stays claimed.
export const revoke = internalAction({
  args: {hash: v.string()},
  handler: (_, {hash}) => revokeKey(process.env.OPENROUTER_MANAGEMENT_KEY ?? '', hash),
});
