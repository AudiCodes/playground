import {v} from 'convex/values';
import {internalMutation, internalQuery} from './_generated/server';
import type {MutationCtx, QueryCtx} from './_generated/server';
import {refreshLearner, refreshPlan, syncMastery} from './memory/sync';

// One-off import of the owner's own subjects. Called by scripts/import-aditya.ts through `npx convex run`.
// Each subject is keyed by a source slug stored in plan.source.slug, so re-running converges.

const category = v.union(v.literal('work'), v.literal('school'));

async function userByEmail(ctx: QueryCtx, email: string) {
  const user = await ctx.db.query('users').withIndex('email', q => q.eq('email', email)).unique();
  if (!user) throw new Error(`No account with email ${email}. Sign up first.`);
  return user._id;
}

async function subjectBySlug(ctx: QueryCtx, email: string, slug: string) {
  const userId = await userByEmail(ctx, email);
  const subjects = await ctx.db.query('subjects').withIndex('by_user', q => q.eq('userId', userId)).collect();
  const subject = subjects.find(s => s.plan?.source?.slug === slug);
  if (!subject) throw new Error(`Subject ${slug} is not imported yet`);
  return {userId, subject};
}

async function ensureBoard(ctx: MutationCtx, userId: Awaited<ReturnType<typeof userByEmail>>, subjectId: Awaited<ReturnType<typeof subjectBySlug>>['subject']['_id'], title: string, archived: boolean, panel: 'empty' | 'chat') {
  const boards = await ctx.db.query('whiteboards').withIndex('by_subject', q => q.eq('subjectId', subjectId)).collect();
  const found = boards.find(b => b.title === title);
  if (found) return found._id;
  const now = Date.now();
  const boardId = await ctx.db.insert('whiteboards', {
    userId, subjectId, title, kind: 'guided', archived, layout: null, digestMd: '', createdAt: now, updatedAt: now, named: true,
  });
  await ctx.db.insert('panels', {userId, boardId, type: panel, state: {}, order: 0});
  return boardId;
}

export const subject = internalMutation({
  args: {
    email: v.string(), slug: v.string(), title: v.string(), goal: v.string(), category,
    archived: v.boolean(), planMd: v.string(), plan: v.any(),
    taskCount: v.number(), hasAtoms: v.boolean(),
    boards: v.array(v.object({title: v.string(), archived: v.boolean()})),
  },
  handler: async (ctx, {email, slug, boards, taskCount, hasAtoms, plan, ...s}) => {
    const userId = await userByEmail(ctx, email);
    const subjects = await ctx.db.query('subjects').withIndex('by_user', q => q.eq('userId', userId)).collect();
    const fields = {
      ...s, plan: {...plan, source: {slug}},
      build: hasAtoms ? {state: 'ready' as const, done: taskCount, total: taskCount} : {state: 'none' as const, done: 0, total: taskCount},
    };
    const existing = subjects.find(x => x.plan?.source?.slug === slug);
    const subjectId = existing?._id ?? await ctx.db.insert('subjects', {...fields, userId, createdAt: Date.now()});
    if (existing) await ctx.db.patch(existing._id, {...fields, archived: existing.archived});
    for (const b of boards) await ensureBoard(ctx, userId, subjectId, b.title, b.archived, 'empty');
    return subjectId;
  },
});

// A task that already exists keeps its live state; only its content is refreshed.
export const tasks = internalMutation({
  args: {
    email: v.string(), slug: v.string(),
    tasks: v.array(v.object({order: v.number(), title: v.string(), question: v.string(), atom: v.any(), state: v.union(v.literal('locked'), v.literal('now'), v.literal('firm'), v.literal('split'))})),
  },
  handler: async (ctx, {email, slug, tasks}) => {
    const {userId, subject} = await subjectBySlug(ctx, email, slug);
    const have = await ctx.db.query('tasks').withIndex('by_subject', q => q.eq('subjectId', subject._id)).collect();
    for (const t of tasks) {
      const old = have.find(x => x.order === t.order);
      if (old) await ctx.db.patch(old._id, {title: t.title, question: t.question, atom: t.atom});
      else await ctx.db.insert('tasks', {userId, subjectId: subject._id, ...t});
    }
  },
});

export const evidence = internalMutation({
  args: {
    email: v.string(), slug: v.string(),
    rows: v.array(v.object({order: v.optional(v.number()), item: v.string(), result: v.union(v.literal('right'), v.literal('wrong')), at: v.number()})),
  },
  handler: async (ctx, {email, slug, rows}) => {
    const {userId, subject} = await subjectBySlug(ctx, email, slug);
    const tasks = await ctx.db.query('tasks').withIndex('by_subject', q => q.eq('subjectId', subject._id)).collect();
    const taskAt = new Map(tasks.map(t => [t.order, t._id]));
    const mine = await ctx.db.query('evidence').withIndex('by_user', q => q.eq('userId', userId)).collect();
    const seen = new Set(mine.filter(e => e.subjectId === subject._id).map(e => `${e.item}|${e.at}`));
    let added = 0;
    for (const r of rows) {
      if (seen.has(`${r.item}|${r.at}`)) continue;
      const taskId = r.order === undefined ? undefined : taskAt.get(r.order);
      await ctx.db.insert('evidence', {userId, subjectId: subject._id, taskId, item: r.item, source: 'drill', weight: 1, result: r.result, at: r.at});
      added++;
    }
    return added;
  },
});

// Questions he asked while drilling: a chat on a board of that subject.
export const asks = internalMutation({
  args: {
    email: v.string(), slug: v.string(), boardTitle: v.string(),
    rows: v.array(v.object({question: v.string(), answer: v.string(), at: v.number()})),
  },
  handler: async (ctx, {email, slug, boardTitle, rows}) => {
    const {userId, subject} = await subjectBySlug(ctx, email, slug);
    const boardId = await ensureBoard(ctx, userId, subject._id, boardTitle, false, 'chat');
    const panel = (await ctx.db.query('panels').withIndex('by_board', q => q.eq('boardId', boardId)).first())!;
    const have = await ctx.db.query('messages').withIndex('by_panel', q => q.eq('panelId', panel._id)).collect();
    const seen = new Set(have.map(m => `${m.who}|${m.at}`));
    let added = 0;
    for (const r of rows) {
      if (seen.has(`me|${r.at}`)) continue;
      await ctx.db.insert('messages', {userId, panelId: panel._id, who: 'me', text: r.question, at: r.at});
      await ctx.db.insert('messages', {userId, panelId: panel._id, who: 'ai', text: r.answer, at: r.at + 1});
      added++;
    }
    return added;
  },
});

export const counts = internalQuery({
  args: {email: v.string()},
  handler: async (ctx, {email}) => {
    const userId = await userByEmail(ctx, email);
    const subjects = await ctx.db.query('subjects').withIndex('by_user', q => q.eq('userId', userId)).collect();
    const evidence = await ctx.db.query('evidence').withIndex('by_user', q => q.eq('userId', userId)).collect();
    const out = [];
    for (const s of subjects) {
      const tasks = await ctx.db.query('tasks').withIndex('by_subject', q => q.eq('subjectId', s._id)).collect();
      const boards = await ctx.db.query('whiteboards').withIndex('by_subject', q => q.eq('subjectId', s._id)).collect();
      let messages = 0;
      for (const b of boards) for (const p of await ctx.db.query('panels').withIndex('by_board', q => q.eq('boardId', b._id)).collect())
        messages += (await ctx.db.query('messages').withIndex('by_panel', q => q.eq('panelId', p._id)).collect()).length;
      out.push({
        slug: s.plan?.source?.slug, title: s.title, category: s.category, archived: s.archived, tasks: tasks.length,
        firm: tasks.filter(t => t.state === 'firm').length, evidence: evidence.filter(e => e.subjectId === s._id).length,
        boards: boards.length, messages,
      });
    }
    return out;
  },
});

// Mastery, learner.md and plan.md are derived from evidence, so they are rebuilt once after the rows land.
export const finish = internalMutation({
  args: {email: v.string(), finishOnboarding: v.boolean()},
  handler: async (ctx, {email, finishOnboarding}) => {
    const userId = await userByEmail(ctx, email);
    await syncMastery(ctx, userId);
    await refreshLearner(ctx, userId);
    for (const s of await ctx.db.query('subjects').withIndex('by_user', q => q.eq('userId', userId)).collect()) await refreshPlan(ctx, userId, s._id);
    if (!finishOnboarding) return;
    const profile = await ctx.db.query('profiles').withIndex('by_user', q => q.eq('userId', userId)).unique();
    if (profile) await ctx.db.patch(profile._id, {onboarding: {...profile.onboarding, done: true}});
  },
});
