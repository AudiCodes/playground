import {getAuthUserId} from '@convex-dev/auth/server';
import {v} from 'convex/values';
import {internal} from './_generated/api';
import {action, internalMutation} from './_generated/server';
import {claimUpload, MAX_UPLOAD} from './lib';

// A document panel's web address, kept as this app's own PDF so the reader can draw it (highlights, questions, tests) the same
// way it draws an arXiv paper. A PDF is copied as it is. A web page is printed to a PDF by the local Claude bridge, which only
// the owner's own Mac has, so on a hosted deployment a page stays framed. Null whenever no copy could be made.
const PRIVATE = /^(localhost|.*\.local|.*\.localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i;
const isPdf = (b: ArrayBuffer) => new TextDecoder().decode(b.slice(0, 5)) === '%PDF-';

// a response's body, or null once it passes the upload limit (it is never held whole past that)
async function capped(r: Response): Promise<ArrayBuffer | null> {
  const reader = r.body?.getReader();
  if (!reader) return null;
  const parts: Uint8Array[] = []; let n = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > MAX_UPLOAD) { await reader.cancel().catch(() => null); return null; }
    parts.push(value);
  }
  const out = new Uint8Array(n); let at = 0;
  for (const p of parts) { out.set(p, at); at += p.byteLength; }
  return out.buffer;
}

export const claim = internalMutation({
  args: {userId: v.id('users'), storageId: v.id('_storage'), name: v.string()},
  handler: async (ctx, {userId, storageId, name}) => { await claimUpload(ctx, userId, storageId, name); },
});

export const pull = action({
  args: {url: v.string()},
  handler: async (ctx, {url}): Promise<string | null> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error('Not signed in');
    const ok = (s: string) => { try { const x = new URL(s); return /^https?:$/.test(x.protocol) && x.hostname.includes('.') && !x.hostname.endsWith('.') && !PRIVATE.test(x.hostname) ? x : null; } catch { return null; } };
    const u = ok(url);
    if (!u) return null;
    let bytes: ArrayBuffer | null = null;
    try {
      // each hop is checked: an address that passes may still redirect somewhere private
      let at: URL | null = u, r: Response | null = null;
      for (let hop = 0; hop < 6 && at; hop++) {
        r = await fetch(at.href, {redirect: 'manual', signal: AbortSignal.timeout(25_000), headers: {'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36', Accept: 'application/pdf,text/html;q=0.9,*/*;q=0.8'}});
        const to = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
        if (!to) break;
        at = ok(new URL(to, at).href); r = null;
      }
      if (r?.ok) { const b = await capped(r); if (b && isPdf(b)) bytes = b; }
    } catch { /* unreachable from here: the bridge may still print it */ }
    const {CLAUDE_BRIDGE_URL: bridge, CLAUDE_BRIDGE_TOKEN: token} = process.env;
    if (!bytes && bridge && token) {
      try {
        const r = await fetch(`${bridge.replace(/\/$/, '')}/print`, {method: 'POST', signal: AbortSignal.timeout(70_000), headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`}, body: JSON.stringify({url: u.href})});
        const b = r.ok ? await capped(r) : null;
        if (b && isPdf(b)) bytes = b;
      } catch { /* stays framed */ }
    }
    if (!bytes) return null;
    const storageId = await ctx.storage.store(new Blob([bytes], {type: 'application/pdf'}));
    try { await ctx.runMutation(internal.docs.claim, {userId, storageId, name: (u.hostname + u.pathname).slice(0, 200)}); }
    catch { await ctx.storage.delete(storageId); return null; }
    return ctx.storage.getUrl(storageId);
  },
});
