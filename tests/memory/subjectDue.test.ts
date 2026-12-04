import {test} from 'node:test';
import assert from 'node:assert/strict';
import {subjectDue} from '../../convex/memory/sync';
import {DAY, keyString, reviewsDoneToday, selectDue, type EvidenceIn, type MasteryRow} from '../../convex/memory/mastery';

// subjectDue reads a node only when the queue needs it. This checks it gives what the queue gave when it read every
// node: the reference below is that earlier version, over random learners, against a small in-memory database.
type Row = Record<string, any> & {_id: string};
function fakeCtx(tables: Record<string, Row[]>) {
  const all = new Map(Object.values(tables).flat().map((r) => [r._id, r]));
  let reads = 0;
  const query = (t: string) => ({
    withIndex: (_: string, f: (q: any) => any) => {
      const eq: [string, unknown][] = [];
      const q = {eq: (k: string, v: unknown) => (eq.push([k, v]), q)};
      f(q);
      const rows = () => tables[t].filter((r) => eq.every(([k, v]) => r[k] === v));
      return {collect: async () => (reads += rows().length, rows()), unique: async () => (reads += rows().length, rows()[0] ?? null)};
    },
  });
  return {ctx: {db: {query, get: async (id: string) => (reads++, all.get(id) ?? null)}} as any, reads: () => reads};
}

async function reference(ctx: any, userId: string, subjectId: string, now: number, dayStart: number) {
  const tasks: Row[] = await ctx.db.query('tasks').withIndex('by_subject', (q: any) => q.eq('subjectId', subjectId)).collect();
  const nodes = (await ctx.db.query('nodes').withIndex('by_user', (q: any) => q.eq('userId', userId)).collect()).filter((n: Row) => n.subjectIds.includes(subjectId));
  const byTask = new Map(tasks.map((t) => [t._id, t]));
  const byNode = new Map(nodes.map((n: Row) => [n._id, n]));
  const candidates: (MasteryRow & {check: object})[] = [];
  for (const r of await ctx.db.query('mastery').withIndex('by_user', (q: any) => q.eq('userId', userId)).collect()) {
    if (r.dueAt > now) continue;
    const t = r.taskId && byTask.get(r.taskId), n = r.nodeId && byNode.get(r.nodeId);
    if (t) candidates.push({...r, taskId: r.taskId, check: {taskId: t._id, label: t.title, question: t.question, dueAt: r.dueAt}});
    else if (n) candidates.push({...r, nodeId: r.nodeId, check: {nodeId: n._id, label: n.name, question: n.statement, dueAt: r.dueAt}});
  }
  const scope = new Set([...tasks.map((t) => keyString({taskId: t._id})), ...nodes.map((n: Row) => keyString({nodeId: n._id}))]);
  const evidence: EvidenceIn[] = await ctx.db.query('evidence').withIndex('by_user', (q: any) => q.eq('userId', userId)).collect();
  const doneToday = reviewsDoneToday(evidence, dayStart, scope);
  return {checks: selectDue(candidates, now, doneToday).map((c) => c.check), doneToday, tasks};
}

test('the review queue is the same when it reads only the nodes it needs', async () => {
  let seed = 11;
  const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
  const realNow = Date.now(), now = Math.ceil(realNow / 60_000) * 60_000, dayStart = new Date(now).setUTCHours(0, 0, 0, 0);
  let fewer = 0;
  for (let round = 0; round < 300; round++) {
    const U = 'u1', S = 's1';
    const tasks = Array.from({length: rnd(4)}, (_, i) => ({_id: `t${i}`, subjectId: rnd(4) ? S : 's2', title: `T${i}`, question: 'q', order: i}));
    const nodes = Array.from({length: 1 + rnd(30)}, (_, i) => ({_id: `n${i}`, userId: rnd(10) ? U : 'u2', subjectIds: rnd(3) ? [S] : rnd(2) ? ['s2'] : [], name: `N${i}`, statement: 's'}));
    const keyOf = () => (tasks.length && !rnd(4) ? {taskId: `t${rnd(tasks.length)}`} : {nodeId: `n${rnd(nodes.length + 2)}`});  // some ids are of deleted nodes
    const mastery = Array.from({length: rnd(40)}, (_, i) => ({_id: `m${i}`, userId: U, ...keyOf(), coldRight: 0, coldWrong: 0, streak: 0, lastAt: 0,
      dueAt: now + (rnd(3) - 2) * DAY + rnd(3) * 60_000}));  // ties on dueAt are common
    const evidence = Array.from({length: rnd(40)}, (_, i) => ({_id: `e${i}`, userId: U, ...keyOf(), weight: [1, 1, 0.5, 0][rnd(4)], result: ['right', 'wrong', 'skip'][rnd(3)],
      at: dayStart + (rnd(2) ? -rnd(3) * DAY - 1 : rnd(1000))}));
    const tables = {profiles: [{_id: 'p', userId: U}], tasks, nodes, mastery, evidence};
    const a = fakeCtx(tables), b = fakeCtx(tables);
    const want = await reference(a.ctx, U, S, now, dayStart);
    const got = await subjectDue(b.ctx, U as any, S as any);
    assert.deepEqual(got, want);
    if (b.reads() < a.reads()) fewer++;
  }
  assert.ok(fewer > 150, `fewer reads in ${fewer} of 300`);
});
