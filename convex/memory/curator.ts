import {v} from 'convex/values';
import {internalAction, internalMutation, internalQuery, mutation, query} from '../_generated/server';
import {internal} from '../_generated/api';
import type {Doc, Id} from '../_generated/dataModel';
import type {MutationCtx, QueryCtx} from '../_generated/server';
import {me, mine} from '../lib';
import {modelFor, type Creds} from '../ai/core';
import {authoredOf, blockOf, withAuthored} from './markdown';
import {applyLine, curatorLinesOf, planEdits, undoLine, type LineEdit} from './edits';
import {proposeEdits} from './llm';

const EVIDENCE_WINDOW = 40;
const creds = {provider: v.union(v.literal('anthropic'), v.literal('openai'), v.literal('openrouter'), v.literal('claude')), key: v.string(), model: v.string()};

const profileOf = (ctx: MutationCtx, userId: Id<'users'>) => ctx.db.query('profiles').withIndex('by_user', (q) => q.eq('userId', userId)).unique();
const learnerChanges = async (ctx: MutationCtx, userId: Id<'users'>) =>
  (await ctx.db.query('changelog').withIndex('by_user', (q) => q.eq('userId', userId)).collect()).filter((c) => c.file === 'learner');
const isApplied = (c: Doc<'changelog'>) => (c.status ?? 'applied') === 'applied';

// What the curator reads: the profile's two halves and the newest evidence.
async function readInput(ctx: QueryCtx, userId: Id<'users'>) {
  const profile = await ctx.db.query('profiles').withIndex('by_user', (q) => q.eq('userId', userId)).unique();
  const evidence = await ctx.db.query('evidence').withIndex('by_user', (q) => q.eq('userId', userId)).order('desc').take(EVIDENCE_WINDOW);
  const md = profile?.learnerMd ?? '';
  return {
    authored: authoredOf(md, 'generated'),
    generated: blockOf(md, 'generated'),
    evidence: evidence.filter((e) => e.result !== 'skip').map((e) => ({id: e._id as string, source: e.source, result: e.result, confidence: e.confidence, item: e.item, thinking: e.thinking})),
  };
}

/** A short hash of everything the curator's prompt is made of (cyrb53), to tell an unchanged input from a changed one. */
export function inputKey(a: Awaited<ReturnType<typeof readInput>>): string {
  const text = JSON.stringify([a.authored, a.generated, a.evidence]);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${text.length}:${(h2 >>> 0).toString(36)}${(h1 >>> 0).toString(36)}`;
}

export const input = internalQuery({
  args: {userId: v.id('users')},
  handler: async (ctx, {userId}) => {
    const a = await readInput(ctx, userId);
    const profile = await ctx.db.query('profiles').withIndex('by_user', (q) => q.eq('userId', userId)).unique();
    // the curator read exactly this after its last run (its own edits included): asking again would ask the same question
    const key = inputKey(a);
    return {...a, key, unchanged: !!profile?.curatedKey && profile.curatedKey === key};
  },
});

export const apply = internalMutation({
  // read: the key of the input the edits were proposed from (input's key)
  args: {userId: v.id('users'), edits: v.array(v.any()), read: v.optional(v.string())},
  handler: async (ctx, {userId, edits, read}) => {
    const profile = await profileOf(ctx, userId);
    if (!profile) return [];
    // evidence that came in while the model was answering was never read: then no key is kept, so the next run reads it
    const readAll = read !== undefined && inputKey(await readInput(ctx, userId)) === read;
    const evidence = await ctx.db.query('evidence').withIndex('by_user', (q) => q.eq('userId', userId)).collect();
    const rows = await learnerChanges(ctx, userId);
    const {authored, changes} = planEdits(authoredOf(profile.learnerMd, 'generated'), edits as LineEdit[], {
      knownEvidence: new Set(evidence.map((e) => e._id as string)),
      curatorLines: curatorLinesOf(rows),
      pending: rows.filter((c) => c.status === 'pending'),
    });
    await ctx.db.patch(profile._id, {learnerMd: withAuthored(profile.learnerMd, 'generated', authored)});
    const at = Date.now();
    for (const c of changes) await ctx.db.insert('changelog', {userId, file: 'learner', ...c, evidenceIds: c.evidenceIds as Id<'evidence'>[], at});
    // what the next run would read if nothing new came in: its own edits are part of it
    await ctx.db.patch(profile._id, {curatedKey: readAll ? inputKey(await readInput(ctx, userId)) : undefined});
    return changes;
  },
});

export const run = internalAction({
  args: {userId: v.id('users'), ...creds},
  handler: async (ctx, {userId, ...c}): Promise<{applied: number; pending: number}> => {
    const a = await ctx.runQuery(internal.memory.curator.input, {userId});
    if (!a.evidence.length || a.unchanged) return {applied: 0, pending: 0};
    const edits = await proposeEdits(modelFor(c as Creds), a);
    const changes: {status: string}[] = await ctx.runMutation(internal.memory.curator.apply, {userId, edits, read: a.key});
    return {applied: changes.filter((x) => x.status === 'applied').length, pending: changes.filter((x) => x.status === 'pending').length};
  },
});

// "What I learned about you": the curator's changes, newest first.
export const changes = query({
  args: {file: v.optional(v.union(v.literal('learner'), v.literal('plan'), v.literal('digest')))},
  handler: async (ctx, {file}) => {
    const userId = await me(ctx);
    const all = await ctx.db.query('changelog').withIndex('by_user', (q) => q.eq('userId', userId)).order('desc').take(200);
    return all.filter((c) => !file || c.file === file).map((c) => ({...c, status: c.status ?? 'applied'}));
  },
});

async function rewriteLearner(ctx: MutationCtx, userId: Id<'users'>, change: (authored: string) => string | null) {
  const profile = (await profileOf(ctx, userId))!;
  const next = change(authoredOf(profile.learnerMd, 'generated'));
  if (next === null) throw new Error('That line has changed since. Edit it by hand.');
  await ctx.db.patch(profile._id, {learnerMd: withAuthored(profile.learnerMd, 'generated', next)});
}

// Restores 'before'. Learner rows are one line; digest rows are the whole note.
export const undoChange = mutation({
  args: {id: v.id('changelog')},
  handler: async (ctx, {id}) => {
    const userId = await me(ctx);
    const c = await mine(ctx, id);
    if (!isApplied(c)) throw new Error('Only an applied change can be undone.');
    if (c.file === 'learner') await rewriteLearner(ctx, userId, (md) => undoLine(md, c));
    else if (c.file === 'digest' && c.boardId) {
      const board = await mine(ctx, c.boardId);
      if (board.digestMd !== c.after) throw new Error('The note has changed since.');
      await ctx.db.patch(board._id, {digestMd: c.before});
    } else throw new Error('This change cannot be undone here.');
    await ctx.db.patch(id, {status: 'undone'});
  },
});

// The Yes for a curator edit that removes or rewrites a line the user wrote.
export const approveChange = mutation({
  args: {id: v.id('changelog')},
  handler: async (ctx, {id}) => {
    const userId = await me(ctx);
    const c = await mine(ctx, id);
    if (c.status !== 'pending') throw new Error('Nothing to approve.');
    await rewriteLearner(ctx, userId, (md) => applyLine(md, c.before, c.after));
    await ctx.db.patch(id, {status: 'applied', at: Date.now()});
  },
});

export const rejectChange = mutation({
  args: {id: v.id('changelog')},
  handler: async (ctx, {id}) => {
    const c = await mine(ctx, id);
    if (c.status !== 'pending') throw new Error('Nothing to reject.');
    await ctx.db.patch(id, {status: 'rejected'});
  },
});
