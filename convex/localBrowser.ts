import {getAuthUserId} from '@convex-dev/auth/server';
import {v} from 'convex/values';
import {action} from './_generated/server';
import {readReal, type RealAnswer} from '../src/proto/shell/yourBrowser';

// Local only: the learner's own browser, connected to the companion on this Mac through the Playground extension
// (local/real-browser.mjs). null wherever no companion is configured (every hosted deployment): the page says so.
// Nothing a page said passes through here: only which browser is paired, its Playground tabs, and the action log.
const ask = async (ctx: {auth: unknown}, path = '', post = false): Promise<RealAnswer> => {
  const {CLAUDE_BRIDGE_URL: url, CLAUDE_BRIDGE_TOKEN: token} = process.env;
  if (!url || !token || !await getAuthUserId(ctx as Parameters<typeof getAuthUserId>[0])) return null;
  try {
    const r = await fetch(`${url}/real-browser${path}`, {method: post ? 'POST' : 'GET', headers: {Authorization: `Bearer ${token}`}});
    return r.ok ? readReal(await r.json()) ?? 'failed' : 'failed';
  } catch { return 'failed'; }
};

export const state = action({args: {}, handler: (ctx): Promise<RealAnswer> => ask(ctx)});

/** pair: a new one-time code to type into the extension. unpair: forget the browser. stop and resume: the app's own pause. */
export const act = action({
  args: {do: v.union(v.literal('pair'), v.literal('unpair'), v.literal('stop'), v.literal('resume'))},
  handler: (ctx, args): Promise<RealAnswer> => ask(ctx, `/${args.do}`, true),
});
