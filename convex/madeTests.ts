// Tests he makes and keeps (src/proto/shell/madeTest.ts). A test is made from where he is: in a channel, that source;
// on a main session, every line of the map he has finished (a ticked line counts), and nothing else. Its questions are
// a check's run (checks.ts plan, checkWrite.ts write), written while he reads the start page. He answers one at a time
// and nothing is marked until he finishes: then each tap and "I don't know" is graded here against the stored key and
// goes to the ledger (checks.ts answerItem), and the page sends each typed answer to the grader (/check/grade).
import {v} from 'convex/values';
import {internalQuery, mutation, query, type QueryCtx} from './_generated/server';
import type {Doc, Id} from './_generated/dataModel';
import {me, mine} from './lib';
import {roleOf, rowOf} from './maps';
import {answerItem, ledgerOf, planOf, scopeOf, type Answer, type Planned, type Seat} from './checks';
import {standingOf} from './memory/checks';
import {ideaMark, type IdeaMark} from './memory/ideaMark';
import {SAME_SITTING} from './memory/mastery';
import {walk} from '../src/proto/shell/map';
import {withHelp} from './ai/practice';
import {taughtOn} from './practice';
import {answers as answered, missed, scoreOf, TEST_QUESTIONS, titleOf, workOf, xpOf, type Score, type TestScope} from '../src/proto/shell/madeTest';

type Db = QueryCtx['db'];
const FACT_SEAT = 3;
type Here = {session: Id<'whiteboards'>; writeOn: Id<'whiteboards'>; scope: Doc<'madeTests'>['scope']} | {empty: string};

/** What a test made from this whiteboard covers. */
async function hereOf(db: Db, board: Doc<'whiteboards'>): Promise<Here> {
  const where = await roleOf(db, board);
  if (where.role === 'none') return {empty: 'A test here is made from your sources. Open a map or a source first.'};
  if (where.role === 'channel') return {session: where.head._id, writeOn: board._id, scope: {kind: 'source', boardId: board._id, title: board.title}};
  const map = (await rowOf(db, board._id))?.map;
  if (!map) return {session: board._id, writeOn: board._id, scope: {kind: 'source', boardId: board._id, title: board.title}};
  const lines = walk(map.nodes).filter(p => p.node.state === 'done' && !p.node.children?.length && p.path.every(a => a.state !== 'cut'))
    .map(p => ({id: p.node.id, text: p.node.text, ...(p.node.boardId && db.normalizeId('whiteboards', p.node.boardId) && {boardId: p.node.boardId as Id<'whiteboards'>})}));
  if (!lines.length) return {empty: 'Nothing on your map is finished yet. A test only covers what you have done: finish a line first.'};
  return {session: board._id, writeOn: board._id, scope: {kind: 'map', lines}};
}
const boardsOf = (s: Doc<'madeTests'>['scope']): Id<'whiteboards'>[] => (s.kind === 'source' ? [s.boardId] : s.lines.flatMap(l => (l.boardId ? [l.boardId] : [])));

function emptyOf(p: Planned, s: Doc<'madeTests'>['scope']): string {
  if (p.empty === 'recent') return 'Everything here was answered in the last day. It comes back on its own.';
  if (s.kind === 'map') return 'Nothing in the lines you finished has a passage I can ask a fair question from yet.';
  if (p.empty === 'brief-only') return 'So far this holds only the tutor’s brief. Spend a minute in the source or ask something about it first.';
  return 'Nothing to ask about here yet. Ideas are saved as you read, watch and ask.';
}

// Makes a test from where he is (or again, with new questions, on an earlier test's scope) and returns it; or the one
// line that says why there is nothing to ask. Its questions are written by the page that opens it.
export const make = mutation({
  args: {boardId: v.optional(v.id('whiteboards')), again: v.optional(v.id('madeTests')), due: v.optional(v.boolean())},
  handler: async (ctx, {boardId, again, due}): Promise<{id: Id<'madeTests'>} | {empty: string}> => {
    const userId = await me(ctx), was = again ? await mine(ctx, again) : null;
    // due: the offer card's short test, on only the ideas of this map that have come round again (five at most)
    const dueOf = due && boardId && !was ? await dueHere(ctx.db, userId, await mine(ctx, boardId)) : null;
    if (dueOf && 'empty' in dueOf) return dueOf;
    const here: Here = was ? {session: was.session, writeOn: was.writeOn, scope: was.scope} : dueOf ? dueOf.here : boardId ? await hereOf(ctx.db, await mine(ctx, boardId)) : {empty: 'Open a map or a source first.'};
    if ('empty' in here) return here;
    const board = await mine(ctx, here.writeOn), boards = boardsOf(here.scope);
    if (!boards.length) return {empty: 'The lines you finished were ticked without being opened here, so there is nothing of yours to ask from yet.'};
    // what the chat explained or corrected here since it was last asked comes first (practice.ts)
    const taught = await taughtOn(ctx.db, userId, [...boards, here.session]);
    const ask = {kind: 'test' as const, n: dueOf ? Math.min(TEST_QUESTIONS, dueOf.ids.length) : TEST_QUESTIONS, boards, taps: true, ...(dueOf ? {only: dueOf.ids} : {taught: [...taught.keys()]})};
    let plan = await planOf(ctx.db, userId, board, ask, Date.now());
    // a retake right after a test: what he just answered is asked again, as tomorrow's check would ask it
    if (!plan.seats.length && was && plan.empty === 'recent') plan = await planOf(ctx.db, userId, board, ask, Date.now() + SAME_SITTING);
    if (!plan.seats.length) return {empty: emptyOf(plan, here.scope)};
    // the fourth seat may be a typed fact, when the passage fixes one (research/round6/02-grading.md A2)
    // (a wrong idea the chat corrected is a choice of its question, so that seat stays a pick-one)
    const seats = plan.seats.map((s, k) => { const wrong = taught.get(s.idea)?.wrong; return wrong ? {...s, wrong} : k === FACT_SEAT ? {...s, fact: true} : s; });
    const run = crypto.randomUUID();
    const id = await ctx.db.insert('madeTests', {userId, ...here, run, seats, spares: plan.spares, names: plan.names, answers: {}, ...(was && {again: was._id}), at: Date.now()});
    for (const s of seats) for (const row of taught.get(s.idea)?.rows ?? []) await ctx.db.patch(row, {usedRun: run});
    return {id};
  },
});

/** The ideas of this map that have come round again (due, or back after a miss), oldest first, at most five, and the
 *  lines they came up on. */
async function dueHere(db: Db, userId: Id<'users'>, board: Doc<'whiteboards'>): Promise<{here: Here & {session: Id<'whiteboards'>}; ids: string[]} | {empty: string}> {
  const where = await roleOf(db, board), head = where.role === 'channel' ? where.head : board, map = (await rowOf(db, head._id))?.map;
  if (where.role === 'none' || !map) return {empty: 'Open a map first.'};
  const {ideas, mastery, sat} = await ledgerOf(db, userId, await scopeOf(db, head)), now = Date.now();
  const due = ideas.filter(i => !i.retired && i.boards.some(b => sat.has(b)) && mastery.get(i.id) && ['due', 'missed'].includes(standingOf(mastery.get(i.id)!, now) ?? '') && !(now - (mastery.get(i.id)!.askedAt ?? 0) < SAME_SITTING))
    .sort((a, b) => mastery.get(a.id)!.dueAt - mastery.get(b.id)!.dueAt).slice(0, TEST_QUESTIONS);
  if (!due.length) return {empty: 'Nothing has come round again yet.'};
  const on = new Set(due.flatMap(i => i.boards));
  const lines = walk(map.nodes).filter(p => !p.node.children?.length && p.node.boardId && on.has(p.node.boardId))
    .map(p => ({id: p.node.id, text: p.node.text, boardId: p.node.boardId as Id<'whiteboards'>}));
  if (!lines.length) return {empty: 'Nothing has come round again yet.'};
  return {here: {session: head._id, writeOn: head._id, scope: {kind: 'map', lines, due: true}}, ids: due.map(i => i.id)};
}

/** How each idea of a test stands now, by the one read the map and the Graph use. */
async function marksOf(db: Db, userId: Id<'users'>, ideas: string[]): Promise<Record<string, IdeaMark>> {
  const rows = await db.query('mastery').withIndex('by_user', q => q.eq('userId', userId)).collect(), now = Date.now();
  return Object.fromEntries(ideas.map(id => [id, ideaMark(rows.find(r => r.nodeId === id), now)]));
}
const itemsOf = async (db: Db, t: Doc<'madeTests'>) => (await db.query('checkItems').withIndex('by_run', q => q.eq('run', t.run)).collect()).filter(i => i.userId === t.userId);
const seatedOf = (t: Doc<'madeTests'>, items: Doc<'checkItems'>[]) => t.seats.map((_, k) => items.find(i => i.seat === k && i.state !== 'rejected')).filter((i): i is Doc<'checkItems'> => !!i && i.state !== 'dropped');
/** Every question of an unfinished test was given up on by the writer: there was nothing fair to ask. */
export const nothingAsked = (t: Pick<Doc<'madeTests'>, 'finishedAt' | 'seats'>, items: Pick<Doc<'checkItems'>, 'seat' | 'state'>[]) =>
  !t.finishedAt && t.seats.length > 0 && t.seats.every((_, k) => items.some(i => i.seat === k && i.state === 'dropped') && !items.some(i => i.seat === k && i.state !== 'rejected' && i.state !== 'dropped'));
const scoreFor = (t: Doc<'madeTests'>, items: Doc<'checkItems'>[]): Score => scoreOf(seatedOf(t, items).map(i => i.answer as Answer | undefined));

export const get = query({
  args: {id: v.id('madeTests')},
  handler: async (ctx, {id}) => {
    const t = await mine(ctx, id), items = await itemsOf(ctx.db, t), seated = seatedOf(t, items);
    const missedIdeas = t.finishedAt ? [...new Set(seated.filter(i => missed(i.answer as Answer | undefined)).map(i => i.nodeId as string))] : [];
    return {...t, title: titleOf(t.scope as TestScope), score: scoreFor(t, items), xp: xpOf(t.work ?? workOf(t.answers)),
      marks: t.finishedAt ? await marksOf(ctx.db, t.userId, seated.map(i => i.nodeId)) : {}, missed: missedIdeas,
      // still being written: seats the writer has not answered for, so the page knows to ask for them
      unwritten: t.seats.map((_, k) => k).filter(k => !items.some(i => i.seat === k && i.state !== 'rejected'))};
  },
});

// Every test of one main session, newest first, each with its score and date.
export const list = query({
  args: {session: v.id('whiteboards')},
  handler: async (ctx, {session}) => {
    const userId = await me(ctx);
    const tests = (await ctx.db.query('madeTests').withIndex('by_session', q => q.eq('session', session)).order('desc').collect()).filter(t => t.userId === userId);
    // (a test none of whose questions could be written was never a test: it is not listed, and its page says why)
    return (await Promise.all(tests.map(async t => {
      const items = await itemsOf(ctx.db, t);
      if (nothingAsked(t, items)) return null;
      return {_id: t._id, title: titleOf(t.scope as TestScope), kind: t.scope.kind, ...(t.scope.kind === 'source' && {on: t.scope.boardId as string}), at: t.at, startedAt: t.startedAt, finishedAt: t.finishedAt, n: t.seats.length,
        answered: Object.keys(t.answers).length, ...(t.finishedAt && {score: scoreFor(t, items), xp: xpOf(t.work ?? 0)})};
    }))).filter(t => t !== null);
  },
});

// The test this whiteboard's Tests tab belongs to: its main session (a channel's head).
export const sessionOf = query({
  args: {boardId: v.id('whiteboards')},
  handler: async (ctx, {boardId}) => { const h = await hereOf(ctx.db, await mine(ctx, boardId)); return 'empty' in h ? null : h.session; },
});

// Whether a test made here now would have something to ask: an offer of one is made only then (lesson/TestAfter.tsx).
export const can = query({
  args: {boardId: v.id('whiteboards')},
  handler: async (ctx, {boardId}) => {
    const userId = await me(ctx), board = await mine(ctx, boardId), here = await hereOf(ctx.db, board);
    if ('empty' in here) return false;
    const boards = boardsOf(here.scope);
    return boards.length > 0 && (await planOf(ctx.db, userId, await ctx.db.get(here.writeOn) ?? board, {kind: 'test', n: TEST_QUESTIONS, boards, taps: true}, Date.now())).seats.length > 0;
  },
});

// He began: the start page's one press.
export const start = mutation({
  args: {id: v.id('madeTests')},
  handler: async (ctx, {id}) => { const t = await mine(ctx, id); if (!t.startedAt) await ctx.db.patch(id, {startedAt: Date.now()}); },
});

// His answer to one question, kept as he gave it and not marked. He can go back and change it until he finishes.
export const draft = mutation({
  args: {id: v.id('madeTests'), item: v.id('checkItems'), pick: v.optional(v.number()), text: v.optional(v.string()), dontknow: v.optional(v.boolean()), ms: v.number()},
  handler: async (ctx, {id, item, pick, text, dontknow, ms}) => {
    const t = await mine(ctx, id), row = await ctx.db.get(item);
    if (t.finishedAt || !row || row.run !== t.run || row.userId !== t.userId) return false;
    const was = t.answers[item], given = dontknow ? {dontknow: true} : pick !== undefined ? {pick} : {text: (text ?? '').slice(0, 4000)};
    // (the same answer pressed again keeps when it was first given: going Back and Next is not a new answer)
    const same = !!was && was.dontknow === given.dontknow && was.pick === given.pick && (was.text ?? undefined) === (given.text ?? undefined);
    const d = {...given, ms: Math.max(0, ms) + (was?.ms ?? 0), at: same && was.at ? was.at : Date.now()};
    await ctx.db.patch(id, {answers: {...t.answers, [item]: d}, ...(!t.startedAt && {startedAt: Date.now()})});
    return true;
  },
});

// He finished: every question has an answer. Taps and "I don't know" are graded against the stored keys and written to
// the ledger now; typed answers are left for the grader, which the page calls next. A second call changes nothing.
export const finish = mutation({
  args: {id: v.id('madeTests')},
  handler: async (ctx, {id}) => {
    const userId = await me(ctx), t = await mine(ctx, id);
    if (t.finishedAt) return {typed: [] as {item: string; text: string; ms: number}[]};
    const items = await itemsOf(ctx.db, t), seated = seatedOf(t, items);
    // (every seat written or dropped, and every written one answered: a test is never closed short)
    const unwritten = t.seats.some((_, k) => !items.some(i => i.seat === k && i.state !== 'rejected'));
    if (unwritten || !seated.length || seated.some(i => !answered(t.answers[i._id]))) return null;
    const marked = (a: Answer | null) => { if (!a) throw new Error('An answer could not be marked. Nothing was recorded.'); };
    const typed: {item: string; text: string; ms: number}[] = [];
    for (const i of seated) {
      const d = t.answers[i._id], aided = withHelp(t.helped?.[i._id], d.at);
      if (d.dontknow) marked(await answerItem(ctx, userId, {id: i._id, dontknow: true, ms: d.ms, open: false}));
      else if (d.pick !== undefined) marked(await answerItem(ctx, userId, {id: i._id, pick: d.pick, ms: d.ms, open: false, aided}));
      else if ((i.item as {fact?: unknown} | undefined)?.fact) marked(await answerItem(ctx, userId, {id: i._id, text: d.text, ms: d.ms, open: false, aided}));
      else typed.push({item: i._id, text: d.text!, ms: d.ms});
    }
    await ctx.db.patch(id, {finishedAt: Date.now(), work: workOf(t.answers)});
    return {typed};
  },
});

// "No lessons for these", and its undo.
export const lessons = mutation({
  args: {id: v.id('madeTests'), off: v.boolean()},
  handler: async (ctx, {id, off}) => { await mine(ctx, id); await ctx.db.patch(id, {noLessons: off || undefined}); },
});

// The lessons lined up in a session: an idea he missed on a finished test he did not opt out of, and has not answered
// right since. For the lessons builder to read; one row per idea, from its latest test.
export const linedUp = query({
  args: {session: v.id('whiteboards')},
  handler: async (ctx, {session}) => {
    const userId = await me(ctx), rows = await ctx.db.query('mastery').withIndex('by_user', q => q.eq('userId', userId)).collect();
    const out = new Map<string, {idea: string; name: string; test: Id<'madeTests'>}>(), seen = new Set<string>();
    for (const t of await ctx.db.query('madeTests').withIndex('by_session', q => q.eq('session', session)).order('desc').collect()) {
      if (t.userId !== userId || !t.finishedAt || t.noLessons) continue;
      for (const i of seatedOf(t, await itemsOf(ctx.db, t))) {
        const r = rows.find(x => x.nodeId === i.nodeId), since = Math.max(r?.lastRightAt ?? 0, r?.lessonRightAt ?? 0);
        if (seen.has(i.nodeId)) continue;
        seen.add(i.nodeId);
        if (missed(i.answer as Answer | undefined) && since < t.finishedAt) out.set(i.nodeId, {idea: i.nodeId, name: t.names[i.nodeId] ?? '', test: t._id});
      }
    }
    return [...out.values()];
  },
});

// Written ahead: the questions a test made here now would ask, so they can be written and checked while the offer card
// is up or the Tests tab is open, and the test opens with every question ready. Only seats with no checked question
// already waiting for them (checkWrite.ts write, chamber); none when there is nothing to ask.
export const nextSeats = internalQuery({
  args: {userId: v.id('users'), boardId: v.id('whiteboards')},
  handler: async (ctx, {userId, boardId}): Promise<Seat[]> => {
    const board = await ctx.db.get(boardId);
    if (!board || board.userId !== userId) return [];
    const here = await hereOf(ctx.db, board);
    if ('empty' in here) return [];
    // (planned as make plans it, taught ideas first; a seat that must offer a corrected wrong idea is written with the test)
    const boards = boardsOf(here.scope), taught = await taughtOn(ctx.db, userId, [...boards, here.session]);
    const seats = (await planOf(ctx.db, userId, await ctx.db.get(here.writeOn) ?? board, {kind: 'test', n: TEST_QUESTIONS, boards, taps: true, taught: [...taught.keys()]}, Date.now())).seats;
    const out: Seat[] = [];
    for (const seat of seats.filter(s => !taught.get(s.idea)?.wrong)) {
      const id = ctx.db.normalizeId('nodes', seat.idea);
      if (!id) continue;
      const waiting = (await ctx.db.query('checkItems').withIndex('by_node', q => q.eq('nodeId', id)).order('desc').take(20)).some(i => i.state === 'ready' && !i.run && !i.answer && (i.item as {form?: string; format?: string} | undefined)?.format === seat.format && (i.item as {form?: string}).form === seat.form);
      if (!waiting) out.push(seat);
    }
    return out;
  },
});
