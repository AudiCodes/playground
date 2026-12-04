import {getAuthUserId} from '@convex-dev/auth/server';
import {action} from './_generated/server';

// Local only: the Claude Code sessions on this Mac that a whiteboard could continue, from the Claude bridge.
// Empty wherever the bridge is not configured (every hosted deployment), so the picker never shows there.
export const list = action({
  args: {},
  handler: async (ctx): Promise<{id: string; title: string; at: number}[]> => {
    const {CLAUDE_BRIDGE_URL: url, CLAUDE_BRIDGE_TOKEN: token} = process.env;
    if (!url || !token || !await getAuthUserId(ctx)) return [];
    try {
      const r = await fetch(`${url}/sessions`, {headers: {Authorization: `Bearer ${token}`}});
      return r.ok ? ((await r.json()) as {sessions: {id: string; title: string; at: number}[]}).sessions : [];
    } catch { return []; }
  },
});
