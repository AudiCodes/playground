// Local only: signing in to an existing account with a one-time code made on this Mac.
// Why it exists: a dev account's password is random and never kept, so a lost session cannot be signed back into; and the
// desktop app needs a session of its own (two clients sharing one session's rotating refresh token log each other out).
// A code can only be made from this Mac's terminal (`mint` is internal: `npm run local:signin-code`, or the desktop app
// running that same command for its owner). No public function makes one, so a web page cannot.
// It is off unless LOCAL_SIGNIN_CODES is set AND this deployment is the local backend (see `localCodes`), so a hosted
// deployment can never offer it. A code is kept only as an HMAC under a secret of this deployment's own
// (LOCAL_SIGNIN_SECRET, never logged), lasts a few minutes, works once, and its row is deleted when used or expired.
// What keeps a code from being guessed is its size (about 49 bits against a five minute life), not a lockout: a right
// code is never refused, so nothing that floods wrong codes at the backend can keep the owner out.
import {v} from 'convex/values';
import {internalAction, internalMutation} from './_generated/server';
import {internal} from './_generated/api';
import type {Id} from './_generated/dataModel';

const LOCAL_HOST = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/;

/** True only on the owner's own local backend: the switch is set and the deployment's own address is this machine. */
export const localCodes = (env: Record<string, string | undefined> = process.env) =>
  env.LOCAL_SIGNIN_CODES === '1' && (env.LOCAL_SIGNIN_SECRET?.length ?? 0) >= 32
  && LOCAL_HOST.test(env.CONVEX_SITE_URL ?? '') && LOCAL_HOST.test(env.CONVEX_CLOUD_URL ?? '');  // both addresses, each named and each this machine

export const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';  // no I, L, O, U, 0 or 1: nothing that reads two ways
export const CODE_LENGTH = 10;                              // about 49 bits
export const CODE_MINUTES = 5, MAX_MINUTES = 30;
export const MAX_WRONG = 200, WRONG_WINDOW_MS = 10 * 60_000;  // wrong tries kept on record in a window: a bound on the record, never a lockout

/** A typed code as stored: upper case, without spaces or dashes; null when it is not one. */
export function normalizeCode(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 40) return null;
  const s = raw.toUpperCase().replace(/[\s-]/g, '');
  return s.length === CODE_LENGTH && [...s].every(c => ALPHABET.includes(c)) ? s : null;
}

export function newCode(): string {
  const out: string[] = [];
  while (out.length < CODE_LENGTH) {
    for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 240 && out.length < CODE_LENGTH) out.push(ALPHABET[b % ALPHABET.length]);  // 240 = 8 * 30: no bias
  }
  return out.join('');
}

export const shown = (code: string) => `${code.slice(0, 5)}-${code.slice(5)}`;

/** How a code is stored: HMAC-SHA256 under this deployment's secret, so a copy of the table alone cannot be searched for it. */
export async function hashCode(code: string, secret: string = process.env.LOCAL_SIGNIN_SECRET ?? ''): Promise<string> {
  if (secret.length < 32) throw new Error('Not available');
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  const d = await crypto.subtle.sign('HMAC', key, enc.encode(`pg-signin-code:${code}`));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

const same = (a: string, b: string) => { let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; };

/** What redeeming decides, apart from the database: which stored code (if any) this hash may use right now. A right,
 *  unexpired code is always usable, however many wrong tries came before it. */
export function usable<C extends {hash: string; expires: number; used?: number}>(rows: C[], hash: string, now: number): C | null {
  let hit: C | null = null;
  for (const r of rows) if (same(r.hash, hash) && r.used === undefined && r.expires > now) hit = r;  // every row is compared
  return hit;
}

/** Whether a wrong try goes on record: only while some code could still be guessed, and only up to the bound. */
export const recordsWrong = (liveCodes: number, recentWrong: number) => liveCodes > 0 && recentWrong < MAX_WRONG;

export const store = internalMutation({
  args: {hash: v.string(), userId: v.id('users'), minutes: v.number()},
  handler: async (ctx, a) => {
    if (!localCodes()) throw new Error('Not available');
    const now = Date.now();
    for (const old of await ctx.db.query('signinCodes').collect()) if (old.expires <= now || old.used !== undefined) await ctx.db.delete(old._id);
    await ctx.db.insert('signinCodes', {hash: a.hash, userId: a.userId, expires: now + Math.min(Math.max(a.minutes, 1), MAX_MINUTES) * 60_000});
  },
});

/** Uses up a code and names its user; null for anything else. Never throws, so what it records and deletes stays. */
export const redeem = internalMutation({
  args: {hash: v.string()},
  handler: async (ctx, {hash}): Promise<Id<'users'> | null> => {
    if (!localCodes()) return null;
    const now = Date.now();
    const codes = await ctx.db.query('signinCodes').collect();
    const hit = usable(codes, hash, now);
    for (const c of codes) if (c !== hit && (c.expires <= now || c.used !== undefined)) await ctx.db.delete(c._id);  // spent and expired codes are not kept
    const tries = await ctx.db.query('signinCodeTries').collect();
    for (const t of tries) if (t.at <= now - WRONG_WINDOW_MS) await ctx.db.delete(t._id);
    if (!hit) {
      const live = codes.filter(c => c.used === undefined && c.expires > now).length;
      if (recordsWrong(live, tries.filter(t => t.at > now - WRONG_WINDOW_MS).length)) await ctx.db.insert('signinCodeTries', {at: now});
      return null;
    }
    await ctx.db.delete(hit._id);  // once: two redeems of one code touch the same row, and the second finds it gone
    return (await ctx.db.get(hit.userId)) ? hit.userId : null;
  },
});

export const whoFor = internalMutation({
  args: {email: v.optional(v.string()), userId: v.optional(v.string())},
  handler: async (ctx, a): Promise<{userId: Id<'users'>; label: string} | null> => {
    if (a.userId) { const id = ctx.db.normalizeId('users', a.userId), u = id && await ctx.db.get(id); return u ? {userId: u._id, label: u.email ?? u._id} : null; }
    if (a.email) { const u = await ctx.db.query('users').withIndex('email', q => q.eq('email', a.email)).first(); return u ? {userId: u._id, label: a.email} : null; }
    return null;  // nobody named: no guessing whose account is meant
  },
});

/** `npx convex run localSignIn:mint` on this Mac: a code for an account, named by email or user id. */
export const mint = internalAction({
  args: {email: v.optional(v.string()), userId: v.optional(v.string()), minutes: v.optional(v.number())},
  handler: async (ctx, a): Promise<{code: string; for: string; minutes: number}> => {
    if (!localCodes()) throw new Error('Sign-in codes are off on this deployment (local backend with LOCAL_SIGNIN_CODES=1 only).');
    const who = await ctx.runMutation(internal.localSignIn.whoFor, {email: a.email, userId: a.userId});
    if (!who) throw new Error('No such account. Name one by email or userId.');
    const code = newCode(), minutes = Math.min(Math.max(a.minutes ?? CODE_MINUTES, 1), MAX_MINUTES);
    await ctx.runMutation(internal.localSignIn.store, {hash: await hashCode(code), userId: who.userId, minutes});
    return {code: shown(code), for: who.label, minutes};
  },
});
