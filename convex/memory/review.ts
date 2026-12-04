import {v} from 'convex/values';
import {mutation, query} from '../_generated/server';
import {me, mine} from '../lib';
import {subjectDue} from './sync';

// What is due for review on a subject. Nothing is ever held back for it: `gated` is always false, and a surface only
// offers these (round 4: a due idea waits, it never blocks the lesson he came for).
// Time and the day boundary come from the server and the profile's timezone, never from the client.
export const dueChecks = query({
  args: {
    subjectId: v.id('subjects'),
    surface: v.union(v.literal('tasks'), v.literal('guided'), v.literal('wander')),
  },
  handler: async (ctx, {subjectId, surface}) => {
    const userId = await me(ctx);
    await mine(ctx, subjectId);
    if (surface === 'wander') return {gated: false, checks: [], doneToday: 0};
    const {checks, doneToday} = await subjectDue(ctx, userId, subjectId);
    return {gated: false, checks, doneToday};
  },
});

// The browser's IANA zone (Intl.DateTimeFormat().resolvedOptions().timeZone), so "today" ends at local midnight.
export const setTimezone = mutation({
  args: {timezone: v.string()},
  handler: async (ctx, {timezone}) => {
    const userId = await me(ctx);
    try {
      new Intl.DateTimeFormat('en-US', {timeZone: timezone});
    } catch {
      throw new Error(`Unknown timezone ${timezone}`);
    }
    const profile = await ctx.db.query('profiles').withIndex('by_user', (q) => q.eq('userId', userId)).unique();
    if (profile && profile.timezone !== timezone) await ctx.db.patch(profile._id, {timezone});
  },
});
