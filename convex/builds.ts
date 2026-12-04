// Course builds: the database side. The Node side (sandbox, polling) is builds_node.ts.
// A build's progress is the runner's whole event list, re-applied on every poll, so applying it twice changes nothing.
import {getAuthUserId} from '@convex-dev/auth/server';
import {v} from 'convex/values';
import {action, internalMutation, internalQuery} from './_generated/server';
import {internal} from './_generated/api';
import type {Doc, Id} from './_generated/dataModel';
import type {MutationCtx} from './_generated/server';
import type {BuildEvent} from '../build/types';
import {estimateCost, fetchPrice, type Estimate} from '../build/cost';

export const BUILDS_PER_DAY = 3;
const today = () => new Date().toISOString().slice(0, 10);
const provider = v.union(v.literal('anthropic'), v.literal('openai'), v.literal('openrouter'), v.literal('claude'));

async function owned(ctx: MutationCtx, userId: Id<'users'>, subjectId: Id<'subjects'>) {
  const s = await ctx.db.get(subjectId);
  if (!s || s.userId !== userId) throw new Error('Not found');
  return s;
}

const tasksOf = (ctx: MutationCtx, subjectId: Id<'subjects'>) =>
  ctx.db.query('tasks').withIndex('by_subject', q => q.eq('subjectId', subjectId)).collect();

// The only lock: a pending or running `hold` or poll for this subject means a build is in flight. reserve schedules the
// hold in the same transaction as its check, so two starts cannot both pass; start cancels the hold once the poll exists.
const HOLD_MS = 5 * 60_000;
async function inFlight(ctx: MutationCtx, subjectId: Id<'subjects'>) {
  const jobs = await ctx.db.system.query('_scheduled_functions')
    .filter(q => q.or(q.eq(q.field('state.kind'), 'pending'), q.eq(q.field('state.kind'), 'inProgress'))).collect();
  return jobs.some(j => /^builds(_node)?(\.js)?:(hold|poll)$/.test(j.name) && (j.args[0] as {subjectId?: string})?.subjectId === subjectId);
}

export const hold = internalMutation({args: {subjectId: v.id('subjects')}, handler: async () => {}});
export const release = internalMutation({
  args: {hold: v.id('_scheduled_functions')},
  handler: async (ctx, {hold}) => ctx.scheduler.cancel(hold),
});

// Counts the build against today's limit and marks the subject building. Returns what the runner needs, or why not.
export const reserve = internalMutation({
  args: {userId: v.id('users'), subjectId: v.id('subjects')},
  handler: async (ctx, {userId, subjectId}): Promise<{error: string} | {title: string; goal: string; planMd: string; hold: Id<'_scheduled_functions'>}> => {
    const s = await owned(ctx, userId, subjectId);
    if (s.forBoard) return {error: 'Delete this test and make it again.'};
    if (await inFlight(ctx, subjectId)) return {error: 'This course is already being written.'};
    const day = today();
    const lim = await ctx.db.query('limits').withIndex('by_user_day', q => q.eq('userId', userId).eq('day', day)).unique();
    if ((lim?.builds ?? 0) >= BUILDS_PER_DAY) return {error: `You have made ${BUILDS_PER_DAY} courses today. Try again tomorrow.`};
    if (lim) await ctx.db.patch(lim._id, {builds: lim.builds + 1});
    else await ctx.db.insert('limits', {userId, day, builds: 1, uploadsBytes: 0});
    await ctx.db.patch(subjectId, {build: {state: 'building', done: 0, total: s.build.total}});
    // a retry rebuilds the lessons the last build skipped; live lessons keep the learner's progress
    for (const t of await tasksOf(ctx, subjectId)) {
      if (t.state === 'failed') await ctx.db.patch(t._id, {state: 'building', reason: undefined, lint: undefined});
    }
    const hold = await ctx.scheduler.runAfter(HOLD_MS, internal.builds.hold, {subjectId});
    return {title: s.title, goal: s.goal, planMd: s.planMd, hold};
  },
});

// The lesson that becomes 'now': the first one that is not failed or firm, once it is written. Decided from every task on
// each apply, so a lesson that went live 'locked' while an earlier one was still in fix rounds is promoted when that one
// fails. A lesson the learner already holds (now, or split and being reworked) keeps the place.
export function nowOrder(tasks: {order: number; state: string}[]): number | undefined {
  const sorted = [...tasks].sort((a, b) => a.order - b.order);
  if (sorted.some(t => t.state === 'now' || t.state === 'split')) return undefined;
  const next = sorted.find(t => t.state !== 'failed' && t.state !== 'firm');
  return next?.state === 'locked' ? next.order : undefined;
}

// Reconciles tasks and subjects.build with the event list. Returns true once the build has ended.
export const apply = internalMutation({
  args: {userId: v.id('users'), subjectId: v.id('subjects'), events: v.array(v.any())},
  handler: async (ctx, {userId, subjectId, events}) => {
    await owned(ctx, userId, subjectId);
    const evs = events as BuildEvent[];
    const plan = evs.find(e => e.type === 'plan');
    const atoms = evs.filter(e => e.type === 'atom');
    const end = evs.find(e => e.type === 'done' || e.type === 'failed');
    if (plan) {
      const byOrder = new Map((await tasksOf(ctx, subjectId)).map(t => [t.order, t]));
      for (const [order, title] of plan.titles.entries()) {
        const t = byOrder.get(order);
        if (!t) await ctx.db.insert('tasks', {userId, subjectId, order, title, question: '', atom: null, state: 'building'});
        else if (t.title !== title) await ctx.db.patch(t._id, {title});
      }
      for (const [order, t] of byOrder) if (order >= plan.order.length && t.atom === null) await ctx.db.delete(t._id);
    }
    const byOrder = new Map((await tasksOf(ctx, subjectId)).map(t => [t.order, t]));
    for (const e of atoms) {
      const t = byOrder.get(e.index) as Doc<'tasks'>;
      const atom = e.atom as {title?: string; questions?: {q: string}[]};
      if (JSON.stringify(t.atom) === JSON.stringify(atom) && t.state !== 'building') continue;
      await ctx.db.patch(t._id, {
        atom, title: atom.title ?? t.title, question: t.question || atom.questions?.[0]?.q || '',
        state: t.state === 'building' ? 'locked' : t.state,
      });
    }
    const skipped = evs.filter(e => e.type === 'atom_failed');
    for (const e of skipped) {
      const t = byOrder.get(e.index) as Doc<'tasks'>;
      if (t.state === 'building') await ctx.db.patch(t._id, {state: 'failed', reason: e.reason, lint: e.lint.join('\n')});
    }
    const after = await tasksOf(ctx, subjectId);
    const now = nowOrder(after);
    const promote = after.find(t => t.order === now);
    if (promote) await ctx.db.patch(promote._id, {state: 'now'});
    const total = plan?.order.length ?? byOrder.size;
    const state = !end ? 'building' : end.type === 'done' ? 'ready' : 'failed';
    const reason = end?.type === 'failed' ? end.reason
      : skipped.length ? `${atoms.length} of ${total} lessons are ready. ${skipped.length === 1 ? '1 lesson was' : `${skipped.length} lessons were`} skipped; each says why.` : undefined;
    const lint = end?.lint?.length ? end.lint.join('\n') : undefined;
    await ctx.db.patch(subjectId, {build: {state, done: atoms.length, total, ...(reason ? {reason} : {}), ...(lint ? {lint} : {})}});
    return !!end;
  },
});

export const fail = internalMutation({
  args: {userId: v.id('users'), subjectId: v.id('subjects'), reason: v.string()},
  handler: async (ctx, {userId, subjectId, reason}) => {
    const s = await owned(ctx, userId, subjectId);
    await ctx.db.patch(subjectId, {build: {...s.build, state: 'failed', reason}});
  },
});

export const planSize = internalQuery({
  args: {userId: v.id('users'), subjectId: v.id('subjects')},
  handler: async (ctx, {userId, subjectId}) => {
    const s = await ctx.db.get(subjectId);
    if (!s || s.userId !== userId) throw new Error('Not found');
    const tasks = await ctx.db.query('tasks').withIndex('by_subject', q => q.eq('subjectId', subjectId)).collect();
    return tasks.length;
  },
});

// The range shown on Approve. Price comes from OpenRouter's public model list; null when the model is not listed there.
export const estimate = action({
  args: {subjectId: v.id('subjects'), provider, model: v.string()},
  handler: async (ctx, {subjectId, provider, model}): Promise<(Estimate & {atoms: number}) | null> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error('Not signed in');
    const atoms: number = await ctx.runQuery(internal.builds.planSize, {userId, subjectId});
    const price = await fetchPrice(provider, model);
    return price ? {atoms, ...estimateCost(Math.max(atoms, 1), price)} : null;
  },
});
