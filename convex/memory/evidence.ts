import {v} from 'convex/values';
import {mutation} from '../_generated/server';
import {me, mine} from '../lib';
import {weightFor} from './mastery';
import {refreshLearner, refreshPlan, syncMastery} from './sync';

// Weight comes from the source (memory/mastery.ts weightFor): a lesson's rows weigh 0 on a Wander board, and a reask or
// a guess weighs 0 anywhere.
export const append = mutation({
  args: {
    item: v.string(),
    // A built test's own rows, he asked about an idea again, or a guess before the source. An answer to a check is never
    // written from here: it is graded on the server against a stored key (checks.ts answer, saveGrade), so no page can
    // record a right answer to a question that was never asked.
    source: v.union(v.literal('drill'), v.literal('guided'), v.literal('onboarding'), v.literal('reask'), v.literal('guess')),
    result: v.union(v.literal('right'), v.literal('wrong'), v.literal('skip')),
    subjectId: v.optional(v.id('subjects')),
    taskId: v.optional(v.id('tasks')),
    nodeId: v.optional(v.id('nodes')),
    boardId: v.optional(v.id('whiteboards')),
    confidence: v.optional(v.number()),
    thinking: v.optional(v.string()),
    ms: v.optional(v.number()),
  },
  handler: async (ctx, {boardId, ...a}) => {
    const userId = await me(ctx);
    if (a.confidence !== undefined && !(a.confidence >= 0 && a.confidence <= 1)) throw new Error('confidence is 0 to 1');
    const task = a.taskId ? await mine(ctx, a.taskId) : null;
    const board = boardId ? await mine(ctx, boardId) : null;
    if (a.nodeId) await mine(ctx, a.nodeId);
    const subjectId = a.subjectId ?? task?.subjectId ?? board?.subjectId;
    if (subjectId) await mine(ctx, subjectId);
    const id = await ctx.db.insert('evidence', {...a, userId, subjectId, weight: weightFor(a.source, board?.kind), at: Date.now()});
    await syncMastery(ctx, userId);
    await refreshLearner(ctx, userId);
    if (subjectId) await refreshPlan(ctx, userId, subjectId);
    return id;
  },
});

// Rebuilds every derived row and generated half from evidence. Safe to run any number of times.
export const recompute = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await me(ctx);
    await syncMastery(ctx, userId);
    await refreshLearner(ctx, userId);
    const subjects = await ctx.db.query('subjects').withIndex('by_user', (q) => q.eq('userId', userId)).collect();
    for (const s of subjects) await refreshPlan(ctx, userId, s._id);
  },
});
