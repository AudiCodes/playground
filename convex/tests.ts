// Tests made on a whiteboard: each is a subject row marked forBoard, with tasks whose lessons were written from what the
// learner studied there (ai/quiz.ts). Everything that serves a subject's tasks (the drill, grading, reviews, memory) serves
// these too; this file only lists, starts and removes them.
import {v} from 'convex/values';
import {internalMutation, internalQuery, mutation, query, type MutationCtx} from './_generated/server';
import type {Id} from './_generated/dataModel';
import {internal} from './_generated/api';
import {me, mine} from './lib';
import {refreshLearner, syncMastery} from './memory/sync';
import {underWay} from './gatherRules';

const STALE_MS = 30 * 60 * 1000;  // a test still "building" after this was cut off (the tab closed mid-write): shown as failed

// every test of the signed-in learner, in the shape subjects.list gives a subject (no atoms), with the whiteboard it sits under
export const list = query({
  args: {},
  handler: async ctx => {
    const userId = await me(ctx);
    const tests = (await ctx.db.query('subjects').withIndex('by_user', q => q.eq('userId', userId)).collect()).filter(s => s.forBoard);
    return Promise.all(tests.map(async s => {
      const stale = s.build.state === 'building' && Date.now() - s.createdAt > STALE_MS;
      return {
        ...s, forBoard: s.forBoard!,
        // the whiteboards made from this test's lessons ("Explain it on a board"): they sit under it
        boards: (await ctx.db.query('whiteboards').withIndex('by_subject', q => q.eq('subjectId', s._id)).collect())
          .map(({_id, title, archived, updatedAt, named, createdAt}) => ({_id, title, archived, updatedAt, named, createdAt})),
        build: stale ? {...s.build, state: 'failed' as const, reason: 'Writing this test was cut off. Delete it and make it again.'} : s.build,
        tasks: (await ctx.db.query('tasks').withIndex('by_subject', q => q.eq('subjectId', s._id)).collect())
          .map(({_id, order, title, question, state}) => ({_id, order, title, question, state})),
      };
    }));
  },
});

export const remove = mutation({
  args: {id: v.id('subjects')},
  handler: async (ctx, {id}) => {
    const s = await mine(ctx, id);
    if (!s.forBoard) throw new Error('That is a course, not a test.');
    await ctx.db.delete(id);
    await ctx.scheduler.runAfter(0, internal.subjects.purgeSubject, {userId: s.userId, id});
  },
});

// easy or normal, changed at any time: it only decides how the written questions are asked from here on
export const setMode = mutation({
  args: {id: v.id('subjects'), mode: v.union(v.literal('easy'), v.literal('normal'))},
  handler: async (ctx, {id, mode}) => {
    const s = await mine(ctx, id);
    if (!s.forBoard) throw new Error('That is a course, not a test.');
    await ctx.db.patch(id, {mode});
  },
});

const TESTS_PER_DAY = 12;

// the test's rows, made once its lessons are planned: every task waits as "building" until its lesson is written.
// parts: unset is tasks then a mock test; 'tasks' leaves the mock test out; 'test' is a mock test alone, with no lessons.
export const begin = internalMutation({
  args: {userId: v.id('users'), boardId: v.string(), title: v.string(), goal: v.string(), mode: v.optional(v.union(v.literal('easy'), v.literal('normal'))), parts: v.optional(v.union(v.literal('test'), v.literal('tasks'))), source: v.optional(v.string()), lessons: v.array(v.object({title: v.string(), question: v.string()})),
    // past papers gathered for it (gathered.ts): what its mock test is modelled on first
    papers: v.optional(v.array(v.object({title: v.string(), text: v.string(), url: v.optional(v.string())}))),
    // refuse while another test on this whiteboard is still being written (a second press of Make in a builder chat)
    alone: v.optional(v.boolean())},
  handler: async (ctx, {userId, boardId, title, goal, mode, parts, source, lessons, papers, alone}) => {
    const id = ctx.db.normalizeId('whiteboards', boardId), board = id && await ctx.db.get(id);
    if (!board || board.userId !== userId) return {error: 'That whiteboard is not yours.'};
    if (alone) {
      const here = await ctx.db.query('subjects').withIndex('by_board', q => q.eq('forBoard', board._id)).collect(), writing = [];
      for (const s of here) {
        writing.push({writing: s.build.state === 'building', since: s.createdAt, giveUpMs: STALE_MS});
        for (const m of await ctx.db.query('mocks').withIndex('by_subject', q => q.eq('subjectId', s._id)).collect()) writing.push({writing: m.state === 'writing', since: m.createdAt, giveUpMs: 10 * 60 * 1000});
      }
      if (underWay(writing, Date.now())) return {error: 'A test is already being written here. It appears under this chat in the sidebar when it is ready.'};
    }
    const today = Date.now() - 24 * 60 * 60 * 1000;
    const recent = (await ctx.db.query('subjects').withIndex('by_user', q => q.eq('userId', userId)).collect()).filter(s => s.forBoard && s.createdAt > today);
    if (recent.length >= TESTS_PER_DAY) return {error: `You have made ${TESTS_PER_DAY} tests in the last day. Try again tomorrow.`};
    // a test is in its whiteboard's mode; a whiteboard inside a test has none of its own, so that test's
    const owner = board.subjectId ? await ctx.db.get(board.subjectId) : null;
    const subjectId = await ctx.db.insert('subjects', {
      userId, title: title.slice(0, 120), goal: goal.slice(0, 600), category: owner?.category ?? board.category ?? 'work', archived: false, planMd: '',
      // (a test with no lessons, a mock test alone, has nothing to build)
      build: {state: lessons.length ? 'building' : 'ready', done: 0, total: lessons.length}, createdAt: Date.now(), forBoard: board._id, ...(mode && {mode}), ...(parts && {parts}),
    });
    if (source) await ctx.db.insert('testSources', {userId, subjectId, text: source});
    for (const p of papers ?? []) await ctx.db.insert('pastPapers', {userId, subjectId, title: p.title.slice(0, 200), text: p.text.slice(0, 200_000), addedAt: Date.now(), ...(p.url && {url: p.url.slice(0, 2000)})});
    const taskIds = [];
    for (const [order, l] of lessons.entries())
      taskIds.push(await ctx.db.insert('tasks', {userId, subjectId, order, title: l.title.slice(0, 160), question: l.question.slice(0, 400), atom: null, state: 'building'}));
    return {subjectId, taskIds};
  },
});

// a test that could not be made at all (a mock test alone whose questions failed) leaves nothing behind
export const drop = internalMutation({
  args: {subjectId: v.id('subjects')},
  handler: async (ctx, {subjectId}) => {
    const s = await ctx.db.get(subjectId);
    if (!s?.forBoard) return;
    await ctx.db.delete(subjectId);
    await ctx.scheduler.runAfter(0, internal.subjects.purgeSubject, {userId: s.userId, id: subjectId});
  },
});

// After any lesson settles: the first written lesson with nothing unsettled before it is served, and the test's own line
// (writing, ready, failed) follows its tasks. Shared by a lesson landing and by a write that was cut off.
async function settle(ctx: MutationCtx, subjectId: Id<'subjects'>) {
  const all = await ctx.db.query('tasks').withIndex('by_subject', q => q.eq('subjectId', subjectId)).collect();
  const done = all.filter(t => t.state !== 'building').length, ready = all.filter(t => t.atom);
  if (!all.some(t => t.state === 'now' || t.state === 'split') && ready.length) {
    const first = ready.filter(t => t.state === 'locked').sort((a, b) => a.order - b.order)[0];
    if (first && all.every(t => t.order >= first.order || t.state !== 'building')) await ctx.db.patch(first._id, {state: 'now'});
  }
  const finished = done === all.length, failed = all.filter(t => t.state === 'failed').length;
  await ctx.db.patch(subjectId, {build: {
    state: !finished ? 'building' : ready.length ? 'ready' : 'failed', done, total: all.length,
    ...(finished && !ready.length && {reason: 'None of this test\'s lessons could be written. Delete it and try again, perhaps with fewer pages.'}),
    ...(finished && ready.length > 0 && failed > 0 && {reason: `${failed} of its ${all.length} lessons could not be written; the rest are ready.`}),
  }});
}

// one lesson written (or not): the task takes its atom and waits its turn
export const written = internalMutation({
  args: {taskId: v.id('tasks'), atom: v.optional(v.any()), reason: v.optional(v.string())},
  handler: async (ctx, {taskId, atom, reason}) => {
    const task = await ctx.db.get(taskId), subject = task && await ctx.db.get(task.subjectId);
    if (!task || !subject || task.state !== 'building') return;  // the test was removed, or this lesson was already given up on
    await ctx.db.patch(taskId, atom ? {atom, state: 'locked'} : {state: 'failed', reason: (reason ?? 'This lesson could not be written.').slice(0, 300)});
    await settle(ctx, task.subjectId);
  },
});

// the writing was cut off: every lesson still waiting is given up on, and what was written stays usable
export const abandon = internalMutation({
  args: {subjectId: v.id('subjects'), reason: v.string()},
  handler: async (ctx, {subjectId, reason}) => {
    if (!await ctx.db.get(subjectId)) return;
    for (const t of await ctx.db.query('tasks').withIndex('by_subject', q => q.eq('subjectId', subjectId)).collect())
      if (t.state === 'building') await ctx.db.patch(t._id, {state: 'failed', reason: reason.slice(0, 300)});
    await settle(ctx, subjectId);
  },
});

// ---- rewriting lessons the learner rejected ("task 2 is badly made")

// what a rewrite needs: the test, its lessons in order, and the material it was written from (absent on a test made before this was kept)
export const forFix = internalQuery({
  args: {userId: v.id('users'), subjectId: v.string()},
  handler: async (ctx, {userId, subjectId}) => {
    const id = ctx.db.normalizeId('subjects', subjectId), s = id && await ctx.db.get(id);
    if (!id || !s || s.userId !== userId || !s.forBoard) return null;
    const tasks = (await ctx.db.query('tasks').withIndex('by_subject', q => q.eq('subjectId', id)).collect()).sort((a, b) => a.order - b.order);
    const source = await ctx.db.query('testSources').withIndex('by_subject', q => q.eq('subjectId', id)).first();
    return {title: s.title, source: source?.text ?? null, tasks: tasks.map(t => ({_id: t._id, title: t.title, question: t.question, atomId: (t.atom as {id?: string} | null)?.id ?? null}))};
  },
});

// the new lesson takes the old one's place. Its atom has a new id, so answers given to the old lesson no longer count for it.
export const rewritten = internalMutation({
  args: {taskId: v.id('tasks'), title: v.string(), question: v.string(), atom: v.any()},
  handler: async (ctx, {taskId, title, question, atom}) => {
    const task = await ctx.db.get(taskId);
    if (!task || !await ctx.db.get(task.subjectId)) return;  // the test was removed while the lesson was being written
    // the old lesson's answers go, with the misconceptions drawn from them, so mastery and reviews start clean for the new one.
    // One lesson holds at most a few hundred answers.
    const old = await ctx.db.query('evidence').withIndex('by_task', q => q.eq('taskId', taskId)).collect(), gone = new Set(old.map(e => e._id));
    for (const e of old) await ctx.db.delete(e._id);
    for (const m of await ctx.db.query('misconceptions').withIndex('by_task', q => q.eq('taskId', taskId)).collect()) await ctx.db.delete(m._id);
    if (gone.size) for (const m of await ctx.db.query('misconceptions').withIndex('by_user', q => q.eq('userId', task.userId)).collect()) {
      const keep = m.evidenceIds.filter(e => !gone.has(e));
      if (keep.length === m.evidenceIds.length) continue;
      if (keep.length) await ctx.db.patch(m._id, {evidenceIds: keep}); else await ctx.db.delete(m._id);
    }
    // a mock test sitting written and not yet handed in still asks about the old lesson: its questions stay, and no longer count for this task
    for (const m of await ctx.db.query('mocks').withIndex('by_subject', q => q.eq('subjectId', task.subjectId)).collect())
      if (m.state === 'ready' && m.questions.some(x => x.taskId === taskId)) await ctx.db.patch(m._id, {questions: m.questions.map(x => (x.taskId === taskId ? {...x, taskId: undefined} : x))});
    // a lesson that was being served stays served; any other waits, and settle serves the first waiting one when none is live
    await ctx.db.patch(taskId, {title: title.slice(0, 160), question: question.slice(0, 400), atom, state: task.state === 'now' ? 'now' : 'locked', reason: undefined});
    await settle(ctx, task.subjectId);
    await syncMastery(ctx, task.userId);
    await refreshLearner(ctx, task.userId);
  },
});
