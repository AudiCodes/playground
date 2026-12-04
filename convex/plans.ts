// The plan under a pin: the big steps of a long piece of work and where the learner is (src/proto/shell/steps.ts).
// The tutor writes it with its set_plan tool through /plan/set (http.ts); the sidebar and the tutor read it.
// It is written only when the learner asks for a plan: pinning a whiteboard writes nothing.
import {v} from 'convex/values';
import {internalMutation} from './_generated/server';
import type {Doc, Id} from './_generated/dataModel';
import {cleanPlan, planDone, type StepPlan} from '../src/proto/shell/steps';
import {planHolder} from '../src/proto/shell/groups';

type Reader = {get: (id: Id<'groups'>) => Promise<Doc<'groups'> | null>};

/** The row that holds a whiteboard's plan: its group when it is in one, else the whiteboard itself. Every read and
 *  write of a plan goes through here, so no caller asks whether a whiteboard is grouped. */
export async function planHome(db: Reader, board: Doc<'whiteboards'>): Promise<Doc<'whiteboards'> | Doc<'groups'>> {
  return planHolder(board, board.groupId ? await db.get(board.groupId) : null);
}

export const planOf = async (db: Reader, board: Doc<'whiteboards'>): Promise<StepPlan | undefined> => (await planHome(db, board)).plan;

// from the tutor's set_plan tool: the caller is the local bridge acting for the board's owner
export const set = internalMutation({
  args: {userId: v.id('users'), boardId: v.string(), plan: v.any()},
  handler: async (ctx, {userId, boardId, plan: raw}) => {
    const id = ctx.db.normalizeId('whiteboards', boardId), board = id && await ctx.db.get(id);
    if (!board || board.userId !== userId) return {error: 'That whiteboard is not yours.'};
    if (board.purpose === 'test') return {error: 'This chat makes a test. Nothing was recorded.'};
    if (board.subjectId) return {error: 'This whiteboard is part of a test, which has its own plan. Nothing was recorded.'};
    const plan = cleanPlan(raw);
    if ('error' in plan) return plan;
    const home = await planHome(ctx.db, board);
    await ctx.db.patch(home._id, {plan});
    return {steps: plan.steps.length, at: plan.at, ...(!planDone(plan) && {now: plan.steps[plan.at]})};
  },
});
