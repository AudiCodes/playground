'use node';
// Course builds: starting the runner on a host and polling it. The key is an argument of `start` only, which is never
// persisted (unlike scheduled args); `poll` carries just the host handle.
import {v} from 'convex/values';
import {internalAction} from './_generated/server';
import {internal} from './_generated/api';
import {hostForHandle, hostForJob, SANDBOX_TIMEOUT_MS, type Handle} from '../build/hosts';
import {redact} from './ai/core';

const POLL_MS = 10_000;
const handle = v.union(
  v.object({kind: v.literal('vercel'), name: v.string()}),
  v.object({kind: v.literal('local'), dir: v.string(), pid: v.number()}),
);
const slugOf = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'course';

export const start = internalAction({
  args: {
    userId: v.id('users'), subjectId: v.id('subjects'),
    provider: v.union(v.literal('anthropic'), v.literal('openai'), v.literal('openrouter'), v.literal('claude')), model: v.string(), key: v.string(),
  },
  handler: async (ctx, {userId, subjectId, provider, model, key}): Promise<{ok: true} | {ok: false; error: string}> => {
    const r = await ctx.runMutation(internal.builds.reserve, {userId, subjectId});
    if ('error' in r) return {ok: false, error: r.error};
    let h: Handle;
    try {
      h = await hostForJob(provider, process.env).start({slug: slugOf(r.title), title: r.title, goal: r.goal, planMd: r.planMd, provider, model}, key);
    } catch (e) {
      const reason = `Couldn't start writing the course: ${redact((e as Error).message, key)}`;
      await ctx.runMutation(internal.builds.fail, {userId, subjectId, reason});
      await ctx.runMutation(internal.builds.release, {hold: r.hold});
      return {ok: false, error: reason};
    }
    await ctx.scheduler.runAfter(POLL_MS, internal.builds_node.poll, {userId, subjectId, handle: h, startedAt: Date.now()});
    await ctx.runMutation(internal.builds.release, {hold: r.hold});
    return {ok: true};
  },
});

export const poll = internalAction({
  args: {userId: v.id('users'), subjectId: v.id('subjects'), handle, startedAt: v.number()},
  handler: async (ctx, args) => {
    const {userId, subjectId, handle: h, startedAt} = args;
    const host = hostForHandle(h, process.env);
    const late = Date.now() - startedAt > SANDBOX_TIMEOUT_MS + 60_000;
    let ended = false, running = true;
    try {
      const p = await host.progress(h);
      running = p.running;
      ended = await ctx.runMutation(internal.builds.apply, {userId, subjectId, events: p.events});
      if (!ended && (!running || late)) {
        await ctx.runMutation(internal.builds.fail, {userId, subjectId,
          reason: 'Writing took too long and stopped. Try again.'});
      }
    } catch (e) {
      // a read that fails mid-build is retried on the next poll; only a late build gives up
      if (late) { console.error('build stopped responding', (e as Error).message); await ctx.runMutation(internal.builds.fail, {userId, subjectId, reason: 'Writing stopped partway. Try again.'}).catch(() => undefined); }
    }
    if (ended || !running || late) return await host.stop(h).catch(() => undefined);
    await ctx.scheduler.runAfter(POLL_MS, internal.builds_node.poll, args);
  },
});
