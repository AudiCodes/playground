import {v} from 'convex/values';
import {internalQuery} from '../_generated/server';
import {internal} from '../_generated/api';
import type {ActionCtx} from '../_generated/server';
import type {Id} from '../_generated/dataModel';
import {factsOf} from './mastery';
import {DEFAULT_CONTEXT_TOKENS, fitSections, keywordScore, renderSections} from './budget';

const MAX_NODES = 6;

export const parts = internalQuery({
  args: {userId: v.id('users'), subjectId: v.optional(v.id('subjects')), boardId: v.optional(v.id('whiteboards')), question: v.string()},
  handler: async (ctx, {userId, subjectId, boardId, question}) => {
    const own = <T extends {userId: Id<'users'>}>(row: T | null) => (row && row.userId === userId ? row : null);
    const profile = await ctx.db.query('profiles').withIndex('by_user', (q) => q.eq('userId', userId)).unique();
    const subject = subjectId ? own(await ctx.db.get(subjectId)) : null;
    const board = boardId ? own(await ctx.db.get(boardId)) : null;
    const all = await ctx.db.query('nodes').withIndex('by_user', (q) => q.eq('userId', userId)).collect();
    const ranked = all
      .filter((n) => !subjectId || n.subjectIds.includes(subjectId))
      .map((n) => ({n, score: keywordScore(question, n)}))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_NODES);
    const misconceptions = (await ctx.db.query('misconceptions').withIndex('by_user', (q) => q.eq('userId', userId)).collect()).filter((m) => !m.resolved);
    const lines: string[] = [];
    for (const {n} of ranked) {
      const m = await ctx.db.query('mastery').withIndex('by_node', (q) => q.eq('nodeId', n._id)).unique();
      const state = !m || !(m.coldRight + m.coldWrong) ? 'never asked' : !m.asked ? 'right once in a lesson, never asked on its own' : m.streak === 0 ? `asked, missed last time (${m.coldWrong} of ${m.coldRight + m.coldWrong} missed)` : `asked: ${factsOf(m).toLowerCase()}`;
      lines.push(`- ${n.name} (${state}): ${n.statement}`);
      for (const x of misconceptions.filter((x) => x.nodeId === n._id)) lines.push(`  - Past mistake: ${x.text}`);
    }
    return {learnerMd: profile?.learnerMd ?? '', planMd: subject?.planMd ?? '', digestMd: board?.digestMd ?? '', nodesMd: lines.join('\n')};
  },
});

export type MemoryContext = {learnerMd: string; planMd: string; nodesMd: string; digestMd: string; block: string};

// For the chat route. Priority when the budget is tight: learner.md, plan.md, relevant nodes, digest.
export async function assembleContext(
  ctx: Pick<ActionCtx, 'runQuery'>,
  a: {userId: Id<'users'>; subjectId?: Id<'subjects'>; boardId?: Id<'whiteboards'>; question: string; budgetTokens?: number},
): Promise<MemoryContext> {
  const {budgetTokens = DEFAULT_CONTEXT_TOKENS, ...args} = a;
  const p = await ctx.runQuery(internal.memory.context.parts, args);
  const fitted = fitSections(
    [
      {title: 'learner.md', body: p.learnerMd},
      {title: 'plan.md', body: p.planMd},
      {title: 'What they have met before', body: p.nodesMd},
      {title: 'Where this board left off', body: p.digestMd},
    ],
    budgetTokens,
  );
  const body = (title: string) => fitted.find((s) => s.title === title)?.body ?? '';
  return {
    learnerMd: body('learner.md'),
    planMd: body('plan.md'),
    nodesMd: body('What they have met before'),
    digestMd: body('Where this board left off'),
    block: renderSections(fitted),
  };
}
