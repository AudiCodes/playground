import {dropBoardClips} from './clips';
import {v} from 'convex/values';
import {internal} from './_generated/api';
import {internalMutation, mutation, query} from './_generated/server';
import type {MutationCtx} from './_generated/server';
import type {Id} from './_generated/dataModel';
import {me, mine} from './lib';
import {modeFor} from './modes';
import {removeBoard} from './whiteboards';
import {refreshLearner, syncMastery} from './memory/sync';

const category = v.string();  // a mode id; one that does not exist lands in the learner's current mode
const build = v.object({
  state: v.union(v.literal('none'), v.literal('building'), v.literal('ready'), v.literal('failed')),
  done: v.number(), total: v.number(), reason: v.optional(v.string()),
});

// every subject with its tasks (no atoms) and its whiteboards (no contents): what the sidebar and the subject pages read
export const list = query({
  args: {},
  handler: async ctx => {
    const userId = await me(ctx);
    const subjects = (await ctx.db.query('subjects').withIndex('by_user', q => q.eq('userId', userId)).collect()).filter(s => !s.forBoard);  // a whiteboard's tests are listed by tests.list
    return Promise.all(subjects.map(async s => ({
      ...s,
      tasks: (await ctx.db.query('tasks').withIndex('by_subject', q => q.eq('subjectId', s._id)).collect())
        .map(({_id, order, title, question, state}) => ({_id, order, title, question, state})),
      boards: (await ctx.db.query('whiteboards').withIndex('by_subject', q => q.eq('subjectId', s._id)).collect())
        .map(({_id, title, archived, updatedAt, named, createdAt}) => ({_id, title, archived, updatedAt, named, createdAt})),
    })));
  },
});

export const get = query({args: {id: v.id('subjects')}, handler: (ctx, {id}) => mine(ctx, id)});

// an approved plan becomes a subject; started from a loose whiteboard, that whiteboard moves in with its contents
export const create = mutation({
  args: {
    title: v.string(), goal: v.string(), category: v.optional(category),
    plan: v.optional(v.any()), planMd: v.optional(v.string()),
    tasks: v.optional(v.array(v.object({title: v.string(), question: v.string()}))),
    fromBoard: v.optional(v.id('whiteboards')),
  },
  handler: async (ctx, {tasks = [], fromBoard, planMd = '', category: asked, ...s}) => {
    const userId = await me(ctx);
    const now = Date.now();
    const subjectId = await ctx.db.insert('subjects', {
      ...s, category: await modeFor(ctx, userId, asked), userId, planMd, archived: false, createdAt: now,
      build: {state: tasks.length ? 'building' : 'none', done: 0, total: tasks.length},
    });
    for (const [order, t] of tasks.entries()) await ctx.db.insert('tasks', {userId, subjectId, order, ...t, atom: null, state: 'building'});
    let boardId: Id<'whiteboards'>;
    if (fromBoard) {
      const b = await mine(ctx, fromBoard);
      await ctx.db.patch(b._id, {subjectId, category: undefined});
      boardId = b._id;
    } else {
      boardId = await ctx.db.insert('whiteboards', {userId, subjectId, title: 'Whiteboard', kind: 'wander', archived: false, layout: null, digestMd: '', createdAt: now, updatedAt: now});
    }
    return {subjectId, boardId};
  },
});

export const update = mutation({
  args: {
    id: v.id('subjects'), title: v.optional(v.string()), goal: v.optional(v.string()), category: v.optional(category),
    archived: v.optional(v.boolean()), planMd: v.optional(v.string()), plan: v.optional(v.any()), build: v.optional(build),
  },
  handler: async (ctx, {id, category: asked, ...patch}) => {
    const s = await mine(ctx, id);
    await ctx.db.patch(id, {...patch, ...(asked !== undefined && {category: await modeFor(ctx, s.userId, asked)})});
  },
});

// the subject row goes now, so every list hides it; its rows follow in purgeSubject batches, then mastery is rederived once
export async function removeSubject(ctx: MutationCtx, id: Id<'subjects'>) {
  const {userId} = (await ctx.db.get(id))!;
  await ctx.db.delete(id);
  await ctx.scheduler.runAfter(0, internal.subjects.purgeSubject, {userId, id});
}

const BATCH = 256;

// deletes up to BATCH of the removed subject's rows and reschedules itself while any remain; a rerun after a crash finds fewer rows.
// A misconception loses the evidence deleted here and goes with its last one, or with its task.
export const purgeSubject = internalMutation({
  args: {userId: v.id('users'), id: v.id('subjects')},
  handler: async (ctx, {userId, id}) => {
    let left = BATCH;
    const gone = new Set<Id<'evidence'>>();
    const drop = async (rows: {_id: Id<'evidence'>}[]) => { for (const r of rows) { gone.add(r._id); await ctx.db.delete(r._id); } left -= rows.length; };
    const trim = async () => {
      if (!gone.size) return;
      for (const m of await ctx.db.query('misconceptions').withIndex('by_user', q => q.eq('userId', userId)).collect()) {
        const keep = m.evidenceIds.filter(e => !gone.has(e));
        if (keep.length === m.evidenceIds.length) continue;
        if (keep.length) await ctx.db.patch(m._id, {evidenceIds: keep}); else await ctx.db.delete(m._id);
      }
    };
    const more = async () => { await trim(); await ctx.scheduler.runAfter(0, internal.subjects.purgeSubject, {userId, id}); };

    for (const t of await ctx.db.query('tasks').withIndex('by_subject', q => q.eq('subjectId', id)).take(BATCH)) {
      if (left <= 0) return more();
      const ev = await ctx.db.query('evidence').withIndex('by_task', q => q.eq('taskId', t._id)).take(left);
      await drop(ev);
      if (left <= 0) return more();
      for (const m of await ctx.db.query('misconceptions').withIndex('by_task', q => q.eq('taskId', t._id)).take(left)) { await ctx.db.delete(m._id); left--; }
      if (left <= 0) return more();
      await ctx.db.delete(t._id);
      left--;
    }
    for (const src of await ctx.db.query('testSources').withIndex('by_subject', q => q.eq('subjectId', id)).collect()) await ctx.db.delete(src._id);
    // its mock test sittings and past papers: a handful of rows each
    for (const table of ['mocks', 'pastPapers'] as const) for (const r of await ctx.db.query(table).withIndex('by_subject', q => q.eq('subjectId', id)).collect()) await ctx.db.delete(r._id);
    if (left > 0) await drop(await ctx.db.query('evidence').withIndex('by_subject', q => q.eq('subjectId', id)).take(left));
    if (left > 0) for (const r of await ctx.db.query('changelog').withIndex('by_subject', q => q.eq('subjectId', id)).take(left)) { await ctx.db.delete(r._id); left--; }
    if (left > 0) {
      for (const b of await ctx.db.query('whiteboards').withIndex('by_subject', q => q.eq('subjectId', id)).take(left)) {
        await dropBoardClips(ctx, b._id);
        // tests made on this whiteboard are task sets of their own (tests.ts): each goes the way a removed subject does
        for (const t of await ctx.db.query('subjects').withIndex('by_board', q => q.eq('forBoard', b._id)).collect()) { await ctx.db.delete(t._id); await ctx.scheduler.runAfter(0, internal.subjects.purgeSubject, {userId, id: t._id}); }
        for (const p of await ctx.db.query('panels').withIndex('by_board', q => q.eq('boardId', b._id)).take(left)) {
          for (const m of await ctx.db.query('messages').withIndex('by_panel', q => q.eq('panelId', p._id)).take(left)) { await ctx.db.delete(m._id); left--; }
          if (left <= 0) break;
          await ctx.db.delete(p._id);
          left--;
        }
        if (left <= 0) break;
        if (!await ctx.db.query('panels').withIndex('by_board', q => q.eq('boardId', b._id)).first()) { await ctx.db.delete(b._id); left--; }
      }
    }
    await trim();
    if (left > 0 && !await subjectRowsLeft(ctx, id)) return void await ctx.scheduler.runAfter(0, internal.subjects.finishRemoval, {userId});
    await ctx.scheduler.runAfter(0, internal.subjects.purgeSubject, {userId, id});
  },
});

async function subjectRowsLeft(ctx: MutationCtx, id: Id<'subjects'>) {
  return !!(await ctx.db.query('tasks').withIndex('by_subject', q => q.eq('subjectId', id)).first()
    || await ctx.db.query('evidence').withIndex('by_subject', q => q.eq('subjectId', id)).first()
    || await ctx.db.query('changelog').withIndex('by_subject', q => q.eq('subjectId', id)).first()
    || await ctx.db.query('whiteboards').withIndex('by_subject', q => q.eq('subjectId', id)).first());
}

// mastery is rederived from the evidence left, so a node's row survives only on another subject's evidence
export const finishRemoval = internalMutation({
  args: {userId: v.id('users')},
  handler: async (ctx, {userId}) => { await syncMastery(ctx, userId); await refreshLearner(ctx, userId); },
});

export const remove = mutation({
  args: {id: v.id('subjects')},
  handler: async (ctx, {id}) => { await mine(ctx, id); await removeSubject(ctx, id); },
});
