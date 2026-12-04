import {getAuthUserId} from '@convex-dev/auth/server';
import {v} from 'convex/values';
import {action} from './_generated/server';
import {readConnectors, type ConnectorsAnswer} from '../src/proto/shell/connect';

// Local only: the learner's own Claude connectors a chat may read, as the companion on this Mac detects them
// (local/connectors.mjs). null wherever no companion is configured (every hosted deployment): the page says so.
const ask = async (ctx: {auth: unknown}, init?: RequestInit): Promise<ConnectorsAnswer> => {
  const {CLAUDE_BRIDGE_URL: url, CLAUDE_BRIDGE_TOKEN: token} = process.env;
  if (!url || !token || !await getAuthUserId(ctx as Parameters<typeof getAuthUserId>[0])) return null;
  try {
    const r = await fetch(`${url}/connectors`, {...init, headers: {Authorization: `Bearer ${token}`, ...(init && {'Content-Type': 'application/json'})}});
    return r.ok ? readConnectors(await r.json()) ?? 'failed' : 'failed';
  } catch { return 'failed'; }
};

export const list = action({args: {}, handler: (ctx): Promise<ConnectorsAnswer> => ask(ctx)});

/** Turns one known connector on or off for this Mac's chats. The companion refuses an id it does not know. */
export const set = action({
  args: {id: v.string(), on: v.boolean()},
  handler: (ctx, {id, on}): Promise<ConnectorsAnswer> => ask(ctx, {method: 'POST', body: JSON.stringify({id, on})}),
});
