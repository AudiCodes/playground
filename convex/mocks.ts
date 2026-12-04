// The mock test of a test (a subject): the last thing in it, after its tasks. Each row is one sitting: questions written
// across every lesson (ai/mock.ts), answered with no hints, graded only when it is handed in (ai/routes.ts /ai/mock/grade).
// Sittings are kept, so the learner can see each past score and what was missed.
import {v} from 'convex/values';
import {internalMutation, internalQuery, mutation, query} from './_generated/server';
import type {Doc, Id} from './_generated/dataModel';
import {me, mine} from './lib';
import {mockEvidence, type MockLesson} from './ai/mock';
import {weightFor} from './memory/mastery';
import {refreshLearner, refreshPlan, syncMastery} from './memory/sync';
import type {Atom} from '../src/drill/engine';

const STALE_MS = 10 * 60 * 1000;  // a sitting still "writing" after this was cut off (the tab closed mid-write): shown as failed
const MOCKS_PER_DAY = 20;
const CUT_OFF = 'Writing this mock test was cut off. Try again.';

const stale = (m: Doc<'mocks'>) => m.state === 'writing' && Date.now() - m.createdAt > STALE_MS;
const question = v.object({q: v.string(), options: v.array(v.string()), points: v.array(v.string()), why: v.string(), rule: v.string(), taskId: v.optional(v.string())});
const mode = v.union(v.literal('easy'), v.literal('normal'));

// every sitting of the signed-in learner, without its questions: what the sidebar and a test's list of past sittings read
export const list = query({
  args: {},
  handler: async ctx => {
    const userId = await me(ctx);
    return (await ctx.db.query('mocks').withIndex('by_user', q => q.eq('userId', userId)).collect()).map(m => ({
      _id: m._id, subjectId: m.subjectId, state: stale(m) ? 'failed' as const : m.state, reason: stale(m) ? CUT_OFF : m.reason,
      createdAt: m.createdAt, startedAt: m.startedAt, finishedAt: m.finishedAt, mode: m.mode,
      total: m.questions.length, right: m.marks?.filter(k => k.right).length,
    }));
  },
});

// one sitting. Until it is graded the keys stay on the server: the learner sees only the questions and the verdicts to choose from.
export const get = query({
  args: {id: v.id('mocks')},
  handler: async (ctx, {id}) => {
    const userId = await me(ctx), m = await ctx.db.get(id);
    if (!m || m.userId !== userId) return null;
    const done = m.state === 'done';
    return {
      _id: m._id, subjectId: m.subjectId, state: m.state, answers: m.answers, startedAt: m.startedAt, finishedAt: m.finishedAt, mode: m.mode,
      questions: m.questions.map(x => (done ? {q: x.q, options: x.options, points: x.points, why: x.why} : {q: x.q, options: x.options})),
      marks: done ? m.marks : undefined,
    };
  },
});

async function sitting(ctx: Parameters<typeof mine>[0], id: Id<'mocks'>) {
  const m = await mine(ctx, id);
  if (m.state !== 'ready') throw new Error('This mock test is not open.');
  return m;
}

export const start = mutation({
  args: {id: v.id('mocks')},
  handler: async (ctx, {id}) => { const m = await sitting(ctx, id); if (!m.startedAt) await ctx.db.patch(id, {startedAt: Date.now()}); },
});

// the answers so far, kept as the learner moves through the sitting, so a reload does not lose them
export const save = mutation({
  args: {id: v.id('mocks'), answers: v.array(v.string())},
  handler: async (ctx, {id, answers}) => {
    const m = await sitting(ctx, id);
    if (answers.length !== m.questions.length) throw new Error('Those answers do not fit this mock test.');
    await ctx.db.patch(id, {answers: answers.map(a => a.slice(0, 8000)), ...(!m.startedAt && {startedAt: Date.now()})});
  },
});

// Past-paper text added to a test that exists: the mock test's writer reads these before anything else. (A test made in a
// builder chat gets its gathered past papers as it is made: tests.begin.)
export const addPastPaper = mutation({
  args: {subjectId: v.id('subjects'), title: v.string(), text: v.string(), url: v.optional(v.string())},
  handler: async (ctx, {subjectId, title, text, url}) => {
    const s = await mine(ctx, subjectId);
    return ctx.db.insert('pastPapers', {userId: s.userId, subjectId, title: title.slice(0, 200), text: text.slice(0, 200_000), addedAt: Date.now(), ...(url && {url: url.slice(0, 2000)})});
  },
});

// Past papers put in from this Mac (npx convex run mocks:setPastPaper), for material the learner already has on disk.
// Keyed by test and title: running it again replaces that paper, so a re-run never doubles it.
export const setPastPaper = internalMutation({
  args: {subjectId: v.id('subjects'), title: v.string(), text: v.string(), url: v.optional(v.string())},
  handler: async (ctx, {subjectId, title, text, url}) => {
    const s = await ctx.db.get(subjectId);
    if (!s) throw new Error('No such test.');
    const name = title.slice(0, 200);
    for (const p of await ctx.db.query('pastPapers').withIndex('by_subject', q => q.eq('subjectId', subjectId)).collect()) if (p.title === name) await ctx.db.delete(p._id);
    return ctx.db.insert('pastPapers', {userId: s.userId, subjectId, title: name, text: text.slice(0, 200_000), addedAt: Date.now(), ...(url && {url: url.slice(0, 2000)})});
  },
});

// ---- writing a sitting (ai/routes.ts /ai/mock)

// what the writer is given: past papers, the lessons that are written, the material they came from, and the learner's notes
// on this test (memory nodes tagged with it, or taken on the whiteboard a test was made on). Or why there is nothing to write from.
export const material = internalQuery({
  args: {userId: v.id('users'), subjectId: v.string()},
  handler: async (ctx, {userId, subjectId}) => {
    const id = ctx.db.normalizeId('subjects', subjectId), s = id && await ctx.db.get(id);
    if (!id || !s || s.userId !== userId) return null;
    const tasks = (await ctx.db.query('tasks').withIndex('by_subject', q => q.eq('subjectId', id)).collect()).sort((a, b) => a.order - b.order);
    const lessons: MockLesson[] = tasks.filter(t => t.atom).map(t => ({taskId: t._id, title: t.title, question: t.question, atom: t.atom as Atom}));
    const source = (await ctx.db.query('testSources').withIndex('by_subject', q => q.eq('subjectId', id)).first())?.text ?? '';
    const papers = (await ctx.db.query('pastPapers').withIndex('by_subject', q => q.eq('subjectId', id)).collect())
      .sort((a, b) => a.addedAt - b.addedAt).map(p => `${p.title}\n\n${p.text}`).join('\n\n---\n\n');
    if (tasks.length && !lessons.length) return {error: s.build.state === 'building' ? 'This test\'s lessons are still being written. Start the mock test when they are ready.' : 'None of this test\'s lessons could be written, so there is nothing to write a mock test from.'};
    if (!lessons.length && !source.trim() && !papers.trim()) return {error: 'This test has no lessons and no material yet, so there is nothing to write a mock test from.'};
    const nodes = (await ctx.db.query('nodes').withIndex('by_user', q => q.eq('userId', userId)).collect())
      .filter(n => n.subjectIds.includes(id) || (!!s.forBoard && n.provenance.some((p: {boardId?: string} | null) => p?.boardId === s.forBoard)))
      .slice(0, 60).map(n => `${n.name}: ${n.statement}`.slice(0, 300));
    return {title: s.title, lessons, source, papers, nodes};
  },
});

// A new sitting, waiting for its questions. One that is written and not yet handed in is given back instead of a second
// one, and failed ones go, so asking twice (a retry, a double click) leaves one sitting.
export const begin = internalMutation({
  args: {userId: v.id('users'), subjectId: v.string()},
  handler: async (ctx, {userId, subjectId}): Promise<{error: string} | {mockId: Id<'mocks'>; existing: boolean}> => {
    const id = ctx.db.normalizeId('subjects', subjectId), s = id && await ctx.db.get(id);
    if (!id || !s || s.userId !== userId) return {error: 'That test is not yours.'};
    const here = await ctx.db.query('mocks').withIndex('by_subject', q => q.eq('subjectId', id)).collect();
    if (here.some(m => m.state === 'writing' && !stale(m))) return {error: 'A mock test is already being written for this test.'};
    const open = here.find(m => m.state === 'ready');
    if (open) return {mockId: open._id, existing: true};
    for (const m of here) if (m.state === 'failed' || stale(m)) await ctx.db.delete(m._id);
    const day = Date.now() - 24 * 60 * 60 * 1000;
    const recent = (await ctx.db.query('mocks').withIndex('by_user', q => q.eq('userId', userId)).collect()).filter(m => m.createdAt > day);
    if (recent.length >= MOCKS_PER_DAY) return {error: `You have started ${MOCKS_PER_DAY} mock tests in the last day. Try again tomorrow.`};
    return {mockId: await ctx.db.insert('mocks', {userId, subjectId: id, state: 'writing', questions: [], answers: [], createdAt: Date.now()}), existing: false};
  },
});

// the questions are written (or not). The first sitting of a test with no lessons also names the test, from its material.
export const written = internalMutation({
  args: {mockId: v.id('mocks'), questions: v.optional(v.array(question)), title: v.optional(v.string()), reason: v.optional(v.string())},
  handler: async (ctx, {mockId, questions, title, reason}) => {
    const m = await ctx.db.get(mockId), s = m && await ctx.db.get(m.subjectId);
    if (!m || !s || m.state !== 'writing') return;  // the test was removed, or this sitting was already given up on
    if (!questions?.length) return void await ctx.db.patch(mockId, {state: 'failed', reason: (reason ?? 'The questions could not be written.').slice(0, 300)});
    await ctx.db.patch(mockId, {state: 'ready', questions: questions.map(x => ({...x, taskId: x.taskId ? ctx.db.normalizeId('tasks', x.taskId) ?? undefined : undefined})), answers: questions.map(() => '')});
    const first = !(await ctx.db.query('mocks').withIndex('by_subject', q => q.eq('subjectId', s._id)).collect()).some(x => x._id !== mockId && x.state !== 'failed');
    if (title && s.parts === 'test' && first) await ctx.db.patch(s._id, {title: title.slice(0, 120)});
  },
});

// ---- grading a sitting (ai/routes.ts /ai/mock/grade)

export const forGrade = internalQuery({
  args: {userId: v.id('users'), mockId: v.string()},
  handler: async (ctx, {userId, mockId}) => {
    const id = ctx.db.normalizeId('mocks', mockId), m = id && await ctx.db.get(id), s = m && await ctx.db.get(m.subjectId);
    if (!id || !m || !s || m.userId !== userId || m.state !== 'ready') return null;
    // a test made on a whiteboard reads as easy when unset; a subject built from a plan was always graded in full
    return {id, title: s.title, mode: s.mode ?? (s.forBoard ? 'easy' as const : 'normal' as const), questions: m.questions};
  },
});

// The sitting is graded: its marks are kept, and each answer to a lesson's question counts toward what the learner knows
// the way a cold drill answer does (source drill, full weight, on that lesson's task). Handing in twice changes nothing.
export const finish = internalMutation({
  args: {mockId: v.id('mocks'), mode, answers: v.array(v.string()), marks: v.array(v.object({right: v.boolean(), hits: v.array(v.boolean()), note: v.optional(v.string())}))},
  handler: async (ctx, {mockId, mode, answers, marks}) => {
    const m = await ctx.db.get(mockId);
    if (!m || m.state !== 'ready' || marks.length !== m.questions.length || answers.length !== m.questions.length) return false;
    const now = Date.now();
    await ctx.db.patch(mockId, {state: 'done', mode, answers: answers.map(a => a.slice(0, 8000)), marks, finishedAt: now, ...(!m.startedAt && {startedAt: now})});
    let added = 0;
    for (const e of mockEvidence(mockId, m.questions, marks, answers)) {
      const task = await ctx.db.get(e.taskId as Id<'tasks'>);
      if (!task || task.subjectId !== m.subjectId) continue;  // the lesson was removed since the sitting was written
      await ctx.db.insert('evidence', {userId: m.userId, subjectId: m.subjectId, taskId: task._id, item: e.item, source: 'drill', weight: weightFor('drill'), result: e.result, at: now + added++});
    }
    if (added) {
      await syncMastery(ctx, m.userId);
      await refreshLearner(ctx, m.userId);
      await refreshPlan(ctx, m.userId, m.subjectId);
    }
    return true;
  },
});
