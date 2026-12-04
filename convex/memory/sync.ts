// Derived state: mastery rows from evidence, and the code-owned halves of learner.md and plan.md.
import type {MutationCtx, QueryCtx} from '../_generated/server';
import type {Doc, Id} from '../_generated/dataModel';
import {computeMastery, ownedBy, DAILY_REVIEW_LIMIT, keyString, localDayStart, reviewsDoneToday, selectDue, type EvidenceIn, type MasteryKey, type MasteryRow} from './mastery';
import {labelLearnerRows, renderLearnerGenerated, renderPlanStatus, withBlock} from './markdown';

type UserId = Id<'users'>;

export const toEvidenceIn = (e: Doc<'evidence'>): EvidenceIn => ({_id: e._id, nodeId: e.nodeId, taskId: e.taskId, weight: e.weight, result: e.result, at: e.at, source: e.source, form: e.form, graded: e.graded, tag: e.tag, contra: e.contra});

/** When an idea first came up: the earliest whiteboard it was saved from. The schedule's clock for it starts there. */
export const metOf = (n: Doc<'nodes'>) => Math.min(n._creationTime, ...(n.provenance as {at?: number}[]).map((p) => p?.at ?? Infinity));

const rowKey = (r: Doc<'mastery'>) => keyString(r.nodeId ? {nodeId: r.nodeId} : {taskId: r.taskId!});

export const userEvidence = (ctx: QueryCtx, userId: UserId) => ctx.db.query('evidence').withIndex('by_user', (q) => q.eq('userId', userId)).collect();
export const userMastery = (ctx: QueryCtx, userId: UserId) => ctx.db.query('mastery').withIndex('by_user', (q) => q.eq('userId', userId)).collect();

// Idempotent: the stored rows converge to computeMastery(all evidence), whatever was there before.
export async function syncMastery(ctx: MutationCtx, userId: UserId) {
  const evidence = await userEvidence(ctx, userId), met = new Map<string, number>();
  for (const id of new Set(evidence.flatMap((e) => (e.nodeId ? [e.nodeId] : [])))) { const n = await ctx.db.get(id); if (n) met.set(keyString({nodeId: id}), metOf(n)); }
  const want = computeMastery(evidence.map(toEvidenceIn), met);
  const have = new Map((await userMastery(ctx, userId)).map((r) => [rowKey(r), r]));
  for (const w of want) {
    const h = have.get(keyString(w));
    have.delete(keyString(w));
    const {nodeId: _n, taskId: _t, ...fields} = w as MasteryRow & {nodeId?: string; taskId?: string};
    const ids = 'nodeId' in w ? {nodeId: w.nodeId as Id<'nodes'>} : {taskId: w.taskId as Id<'tasks'>};
    if (!h) await ctx.db.insert('mastery', {userId, ...ids, ...fields});
    else if (Object.entries(fields).some(([k, v]) => h[k as keyof typeof fields] !== v)) await ctx.db.replace(h._id, {userId, ...ids, ...fields});
  }
  for (const stale of have.values()) await ctx.db.delete(stale._id);
}

async function labelOf(ctx: QueryCtx, r: Doc<'mastery'>) {
  if (r.taskId) return (await ctx.db.get(r.taskId))?.title;
  return r.nodeId ? (await ctx.db.get(r.nodeId))?.name : undefined;
}

export async function refreshLearner(ctx: MutationCtx, userId: UserId) {
  const profile = await ctx.db.query('profiles').withIndex('by_user', (q) => q.eq('userId', userId)).unique();
  if (!profile) return;
  // an idea is listed as a strength only once he has done something with it himself: one right tap is not one
  const rows = await labelLearnerRows((await userMastery(ctx, userId)).filter((r) => r.taskId || r.streak === 0 || ownedBy(r)), r => labelOf(ctx, r));
  const misconceptions = await ctx.db.query('misconceptions').withIndex('by_user', (q) => q.eq('userId', userId)).collect();
  const md = withBlock(profile.learnerMd, 'generated', renderLearnerGenerated(rows, misconceptions));
  if (md !== profile.learnerMd) await ctx.db.patch(profile._id, {learnerMd: md});
}

export type DueCheck = {taskId?: Id<'tasks'>; nodeId?: Id<'nodes'>; label: string; question: string; dueAt: number};

// Today, for the review cap, starts at local midnight in the profile's timezone. `now` is server time rounded up to the minute, so a check due this minute shows.
export async function serverDay(ctx: QueryCtx, userId: UserId) {
  const now = Math.ceil(Date.now() / 60_000) * 60_000;
  const profile = await ctx.db.query('profiles').withIndex('by_user', (q) => q.eq('userId', userId)).unique();
  return {now, dayStart: localDayStart(now, profile?.timezone)};
}

// The review queue of one subject: its tasks and the nodes tagged with it, capped at 5 checks a day.
export async function subjectDue(ctx: QueryCtx, userId: UserId, subjectId: Id<'subjects'>) {
  const {now, dayStart} = await serverDay(ctx, userId);
  const tasks = await ctx.db.query('tasks').withIndex('by_subject', (q) => q.eq('subjectId', subjectId)).collect();
  // a node is read only when the queue needs it, a due row's or one answered today (tags are an array, which no index
  // covers, so this was every node the learner has, each with its embedding)
  const tagged = new Map<string, Doc<'nodes'> | null>();
  const nodeOf = async (id: Id<'nodes'>) => {
    if (!tagged.has(id)) {
      const n = await ctx.db.get(id);
      tagged.set(id, n && n.userId === userId && n.subjectIds.includes(subjectId) ? n : null);
    }
    return tagged.get(id) ?? undefined;
  };
  // the count of today's reviews looks up only the keys answered today, so those are the nodes its scope needs
  const evidence = await userEvidence(ctx, userId);
  const today = [...new Set(evidence.flatMap((e) => (e.at >= dayStart && e.nodeId ? [e.nodeId] : [])))];
  const scope = new Set([...tasks.map((t) => keyString({taskId: t._id})), ...(await Promise.all(today.map(nodeOf))).flatMap((n) => (n ? [keyString({nodeId: n._id})] : []))]);
  const doneToday = reviewsDoneToday(evidence.map(toEvidenceIn), dayStart, scope);
  // the due rows in selectDue's own order, kept while they are this subject's, until the day's checks are filled
  const byTask = new Map(tasks.map((t) => [t._id as string, t]));
  const want = Math.max(0, DAILY_REVIEW_LIMIT - doneToday), candidates: (MasteryKey & {dueAt: number; check: DueCheck})[] = [];
  const due = (await userMastery(ctx, userId)).filter((r) => r.dueAt <= now).sort((a, b) => a.dueAt - b.dueAt || (rowKey(a) < rowKey(b) ? -1 : 1));  // selectDue's order
  for (const r of due) {
    if (candidates.length >= want) break;
    const t = r.taskId && byTask.get(r.taskId);
    const n = !t && r.nodeId ? await nodeOf(r.nodeId) : undefined;
    if (t) candidates.push({...r, taskId: r.taskId!, check: {taskId: t._id, label: t.title, question: t.question, dueAt: r.dueAt}});
    else if (n) candidates.push({...r, nodeId: r.nodeId!, check: {nodeId: n._id, label: n.name, question: n.statement, dueAt: r.dueAt}});
  }
  return {checks: selectDue(candidates, now, doneToday).map((c) => c.check), doneToday, tasks};
}

export async function refreshPlan(ctx: MutationCtx, userId: UserId, subjectId: Id<'subjects'>) {
  const subject = await ctx.db.get(subjectId);
  if (!subject || subject.userId !== userId) return;
  const {checks, tasks} = await subjectDue(ctx, userId, subjectId);
  const md = withBlock(subject.planMd, 'status', renderPlanStatus(tasks, checks));
  if (md !== subject.planMd) await ctx.db.patch(subjectId, {planMd: md});
}
