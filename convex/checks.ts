// A check's server half (learning-design-v2.md section 3): which ideas it asks (plan), the stored questions with their
// keys (checkItems), grading a tap against the stored key (answer), and his own call on an answer (remark). The
// questions are written and checked in checkWrite.ts. A check has no table and no status of its own: it is the items
// sharing a `run` and the evidence rows their answers wrote.
import {v} from 'convex/values';
import {internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx} from './_generated/server';
import type {Doc, Id} from './_generated/dataModel';
import {me, mine, msgId} from './lib';
import {roleOf, rowOf, satIn} from './maps';
import {papersOn} from './paperText';
import {pickChecks, poolOf, saybackOrder, type Cand, type Idea, type Picked} from './memory/checks';
import {boardsOf, holdOf} from './memory/graph';
import {checkFact, formatFor, foundUnfair, type Format, type Item} from './memory/items';
import {fresh, ownedBy, weightFor, type Form, type IdeaState} from './memory/mastery';
import {spanFor, type Passage, type Sources} from './memory/span';
import type {Point} from './memory/lessons';
import {metOf, refreshLearner, refreshPlan, syncMastery, toEvidenceIn} from './memory/sync';
import {shadowLog, unaidedNext} from './memory/shadow';
import type {Graded} from './memory/grade';

type Db = QueryCtx['db'];
const MAX_N = 10, SPARES = 4, SAID = 2, EARLIER = 3, NEAR = 3, CUT = 240, READY_DAYS = 30;
const cut = (s: string, n = CUT) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** The whiteboards a check on this one draws from: a main session and its channels, or a channel alone. */
export async function scopeOf(db: Db, board: Doc<'whiteboards'>): Promise<Id<'whiteboards'>[]> {
  if ((await roleOf(db, board)).role !== 'main' || !board.groupId) return [board._id];
  return [board._id, ...(await db.query('whiteboards').withIndex('by_group', q => q.eq('groupId', board.groupId)).collect()).filter(b => b._id !== board._id && b.userId === board.userId).map(b => b._id)];
}

/** Everything pickChecks needs about one learner, read once: his ideas, how each stands, and where he sat. */
export async function ledgerOf(db: Db, userId: Id<'users'>, boards: Id<'whiteboards'>[] | 'all') {
  const nodes = await db.query('nodes').withIndex('by_user', q => q.eq('userId', userId)).collect();
  const rows = (await db.query('mastery').withIndex('by_user', q => q.eq('userId', userId)).collect()).filter(r => r.nodeId);
  const metAt = new Map(nodes.map(n => [n._id as string, metOf(n)]));
  // (a row written before the fractional schedule lacks its newer fields: they read as a fresh idea's until the next answer rewrites it)
  const mastery = new Map<string, IdeaState>(rows.map(r => { const {_id, _creationTime, userId: _u, nodeId, taskId: _t, ...s} = r; return [nodeId as string, {...fresh(metAt.get(nodeId as string) ?? r.lastAt), ...s}]; }));
  const within = boards === 'all' ? null : new Set<string>(boards);
  const from = [...new Set(nodes.flatMap(n => boardsOf(n.provenance)))].filter(b => !within || within.has(b));
  const sat = new Set<string>();
  for (const b of from) { const id = db.normalizeId('whiteboards', b); if (id && await satIn(db, id)) sat.add(b); }
  // an idea with things under it (memory/planned.ts) is asked through its things, one at a time, never as a whole
  const parents = new Set(nodes.flatMap(n => (n.parentId ? [n.parentId as string] : [])));
  const ideas: Idea[] = nodes.filter(n => !parents.has(n._id)).map(n => {
    const prov = n.provenance as {at?: number; said?: string[]; messageIds?: string[]}[], own = prov.filter(p => p.said?.length).map(p => p.at ?? 0);
    return {id: n._id, name: n.name, statement: n.statement, aliases: n.aliases, boards: boardsOf(n.provenance), hold: holdOf(n.provenance, ownedBy(mastery.get(n._id))),
      at: metAt.get(n._id)!, ...(own.length && {touched: Math.max(...own)}), ...(n.retired && {retired: true}), ...(n.parentId && {parent: n.parentId as string}),
      // nothing it was saved from: no message and no highlight, so no passage a question could be written from
      ...(!prov.some(p => p.messageIds?.length) && {bare: true})};
  });
  return {nodes, ideas, mastery, sat, scope: within ?? ('all' as const), from};
}

/** One seat of a check: the idea, how it is asked, and for a tell-apart the idea it is told apart from. */
const seatV = v.object({idea: v.string(), form: v.union(v.literal('tap'), v.literal('words')), format: v.string(), other: v.optional(v.string())});
export type Seat = {idea: string; form: Form; format: Format; other?: string};
/** Why a check has nothing to ask: nothing saved here yet, only the tutor's brief (he has not sat here), everything was
 *  answered in the last day, or no idea matches his words. */
export type Empty = 'nothing' | 'brief-only' | 'recent' | 'no-match';

// What a check here asks, best first (memory/checks.ts pickChecks), with up to two spare ideas for a seat no fair
// question can be written for. Read once when he runs /test or takes an offer, never subscribed to: `now` moves.
//   test, quick: the picker's rules. sayback: one typed question on an idea of the line he just finished, the one the
//   next line builds on. one: one question on a named idea. retest: the idea he just missed, asked another way (it
//   moves nothing). apart: one case that turns on the difference between two named ideas.
export const plan = query({
  args: {boardId: v.id('whiteboards'), kind: v.union(v.literal('test'), v.literal('quick'), v.literal('sayback'), v.literal('one'), v.literal('retest'), v.literal('apart')),
    n: v.optional(v.number()), all: v.optional(v.boolean()), words: v.optional(v.string()), only: v.optional(v.array(v.string())), next: v.optional(v.string())},
  handler: async (ctx, {boardId, ...a}): Promise<Planned> => planOf(ctx.db, await me(ctx), await mine(ctx, boardId), a, Date.now()),
});
export type Planned = {seats: Seat[]; spares: Seat[]; names: Record<string, string>; empty?: Empty};
type PlanAsk = {kind: 'test' | 'quick' | 'sayback' | 'one' | 'retest' | 'apart'; n?: number; all?: boolean; words?: string; only?: string[]; next?: string;
  /** these whiteboards only, in place of the board's own scope: a kept test on the lines of a map he finished (madeTests.ts) */
  boards?: Id<'whiteboards'>[];
  /** every seat a pick-one, marked by code: a kept test has no model-marked question (research/round6/02-grading.md) */
  taps?: boolean;
  /** ideas the chat taught since they were last asked (practice.ts taughtOn): a test asks them first */
  taught?: string[]};
/** The plan of a check on this whiteboard as of `now`. Pure reads: the same call a day ahead says what comes first next time. */
export async function planOf(db: Db, userId: Id<'users'>, board: Doc<'whiteboards'>, {kind, n = 5, all, words, only, next, boards, taps, taught}: PlanAsk, now: number): Promise<Planned> {
  {
    const ctx = {db};
    const {nodes, ideas, mastery, sat, scope, from} = await ledgerOf(ctx.db, userId, boards ?? (all ? 'all' : await scopeOf(ctx.db, board)));
    // An idea is asked only when a passage of his own source says it (memory/span.ts). That is read for the ideas a
    // pick lands on, not for all of them: one with no passage leaves the pool and the pick is made again.
    const seen = seenNothing(), has = new Map<string, boolean>(), satOn = async (b: Id<'whiteboards'>) => sat.has(b);
    const span = new Map<string, string>();
    const askable = async (id: string) => { if (!has.has(id)) { const n = nodes.find(x => x._id === id), at = n && !foundUnfair(await ctx.db.query('checkItems').withIndex('by_node', q => q.eq('nodeId', n._id)).order('desc').take(10), now) ? spanFor(n, await sourcesOf(ctx.db, n, satOn, seen)) : null; has.set(id, !!at); if (at) span.set(id, at.text.toLowerCase().replace(/\s+/g, ' ').slice(0, 160)); } return has.get(id)!; };
    // two ideas that rest on the same passage would be asked the same question twice in other words: one question per passage
    const twin = (id: string, before: string[]) => before.some(b => span.get(b) === span.get(id));
    const settle = async (pick: (pool: Cand[]) => Picked[], pool: Cand[], taken: string[] = []): Promise<Picked[]> => {
      for (let round = 0; ; round++) {
        const picked = pick(pool), bare: string[] = [], kept: string[] = [...taken];
        for (const p of picked) { if (!await askable(p.id) || twin(p.id, kept)) bare.push(p.id); else kept.push(p.id); }
        if (!bare.length || round === 4) return picked.filter(p => !bare.includes(p.id));
        pool = pool.filter(c => !bare.includes(c.id));
      }
    };
    const names = (seats: Seat[]) => Object.fromEntries(seats.flatMap(s => [s.idea, ...(s.other ? [s.other] : [])]).map(id => [id, ideas.find(i => i.id === id)?.name ?? '']));
    const stateOf = (id: string) => mastery.get(id) ?? fresh(ideas.find(i => i.id === id)?.at ?? now);
    const pool = poolOf(only ? ideas.filter(i => only.includes(i.id)) : ideas, mastery, sat, {boards: scope, ...(words?.trim() && {words: words.trim().slice(0, 80)})});
    const seatOf = (p: Picked): Seat => { const form = taps ? 'tap' as const : p.form; return {idea: p.id, form, format: formatFor(form, stateOf(p.id))}; };
    // asked by name, whatever its dates: the idea he just missed, or two he mixed up
    if (kind === 'retest' || kind === 'apart') {
      const [a, b] = (only ?? []).filter(id => pool.some(c => c.id === id));
      if (a && !await askable(a)) return {seats: [], spares: [], names: {}, empty: 'nothing'};
      const seats: Seat[] = !a || (kind === 'apart' && !b) ? [] : [kind === 'apart' ? {idea: a, form: 'tap', format: 'apart', other: b} : {idea: a, form: 'tap', format: 'recall'}];
      return {seats, spares: [], names: names(seats), ...(!seats.length && {empty: 'nothing' as const})};
    }
    const want = kind === 'sayback' || kind === 'one' ? 1 : Math.min(MAX_N, Math.max(1, Math.floor(n)));
    let picked = await settle(c => pickChecks(c, now, kind === 'sayback' ? c.length : want, {test: kind !== 'quick', ...(kind === 'test' && taught && {taught})}), pool);
    let standby: Picked[] = [];
    if (kind === 'sayback') {
      const order = saybackOrder(picked.map(p => p.id), ideas, next), all = picked;
      picked = all.filter(p => p.id === order?.ask).map(p => ({...p, form: 'words' as const}));
      standby = (order?.spares ?? []).map(id => ({...all.find(p => p.id === id)!, form: 'words' as const}));
    }
    const seats = picked.map(seatOf).map(s => (kind === 'sayback' ? {...s, format: 'explain' as const} : s));
    const spares = kind === 'test' || kind === 'quick' ? (await settle(c => pickChecks(c, now, want + SPARES, {test: kind === 'test'}), pool.filter(c => has.get(c.id) !== false), picked.map(p => p.id))).filter(p => !picked.some(x => x.id === p.id)).slice(0, SPARES).map(p => seatOf({...p, form: 'tap'})) : standby.map(p => ({...seatOf(p), format: 'explain' as const}));
    const empty: Empty | undefined = seats.length ? undefined : pool.some(c => has.get(c.id) !== false) ? 'recent' : words?.trim() ? 'no-match' : from.length && !sat.size ? 'brief-only' : 'nothing';
    return {seats, spares, names: names(seats), ...(empty && {empty})};
  }
}

// One in the chamber: the idea the next /test here would ask first (now, or with nothing left to ask today, a day on),
// so its question can be written and checked now, while he reads the end line, and the next check starts at once. Null when there is none,
// or when a checked question for it is already waiting.
export const nextUp = internalQuery({
  args: {userId: v.id('users'), boardId: v.id('whiteboards')},
  handler: async (ctx, {userId, boardId}): Promise<Seat | null> => {
    const board = await ctx.db.get(boardId);
    if (!board || board.userId !== userId) return null;
    // (what a /test right now would open on, for the second check of a sitting; with nothing left today, tomorrow's first)
    const first = async (at: number) => (await planOf(ctx.db, userId, board, {kind: 'test', n: 5}, at)).seats.filter(s => s.form === 'tap')[0];
    const seat = await first(Date.now()) ?? await first(Date.now() + 86_400_000);
    const id = seat && ctx.db.normalizeId('nodes', seat.idea);
    if (!id) return null;
    const waiting = (await ctx.db.query('checkItems').withIndex('by_node', q => q.eq('nodeId', id)).order('desc').take(20)).some(i => i.state === 'ready' && !i.run && !i.answer && (i.item as Item | undefined)?.form === seat.form && Date.now() - i.at < READY_DAYS * 86_400_000);
    return waiting ? null : seat;
  },
});

// "Stop bringing this back", his to press on any idea, and "Bring it back" to undo it. A retired idea is never picked
// for a check, asked for or offered; it stays on the Graph, greyed.
export const retire = mutation({
  args: {nodeId: v.string(), on: v.boolean()},
  handler: async (ctx, {nodeId, on}) => {
    const userId = await me(ctx), id = ctx.db.normalizeId('nodes', nodeId), node = id && await ctx.db.get(id);
    if (!node || node.userId !== userId) return false;
    await ctx.db.patch(node._id, {retired: on || undefined});
    return true;
  },
});

// ---- what the question writer is given

/** A message of a whiteboard's chats by the id an idea's provenance holds (its own, or the page's stable one). */
async function threadOf(db: Db, boardId: Id<'whiteboards'>) {
  const byId = new Map<string, Doc<'messages'>>();
  for (const p of await db.query('panels').withIndex('by_board', q => q.eq('boardId', boardId)).collect()) {
    if (p.type !== 'chat') continue;
    for (const m of await db.query('messages').withIndex('by_panel', q => q.eq('panelId', p._id)).collect()) { byId.set(m._id, m); byId.set(msgId(m), m); }
  }
  return byId;
}

/** One read's memo of the threads and captions it has loaded, so ten ideas of one whiteboard load them once. */
type Seen = {threads: Map<string, Promise<Map<string, Doc<'messages'>>>>; videos: Map<string, Promise<NonNullable<Sources['captions']>>>; papers: Map<string, Promise<NonNullable<Sources['pages']>>>};
const seenNothing = (): Seen => ({threads: new Map(), videos: new Map(), papers: new Map()});
/** A paper open on the whiteboard, a page at a time (paperText.ts): what the app read from it when it was opened. */
async function papersOf(db: Db, boardId: Id<'whiteboards'>): Promise<NonNullable<Sources['pages']>> {
  return (await papersOn(db, boardId)).flatMap(p => p.pages.map(g => ({title: p.title || 'the paper', text: g.text, page: g.page, boardId, ...(p.panelId && {panelId: p.panelId as string})})));
}
async function videosOf(db: Db, boardId: Id<'whiteboards'>): Promise<NonNullable<Sources['captions']>> {
  const out: NonNullable<Sources['captions']> = [];
  for (const p of await db.query('panels').withIndex('by_board', q => q.eq('boardId', boardId)).collect()) {
    const st = p.state as {src?: string; title?: string} | undefined;
    if (p.type !== 'youtube' || !st?.src) continue;
    const kept = await db.query('captions').withIndex('by_video', q => q.eq('videoId', st.src!)).first();
    if (kept && !kept.none && kept.cues.length) out.push({videoId: st.src, title: st.title || 'the video', cues: kept.cues, auto: kept.auto, boardId});
  }
  return out;
}

/** Everything of his own source an idea was saved from, on the whiteboards he sat in (memory/span.ts Sources). */
async function sourcesOf(db: Db, node: Doc<'nodes'>, sat: (b: Id<'whiteboards'>) => Promise<boolean>, seen: Seen): Promise<Sources> {
  const s: Required<Sources> = {highlights: [], captions: [], pages: [], chat: [], taught: []};
  const boards = new Set<string>();
  for (const prov of node.provenance as {boardId?: string; messageIds?: string[]}[]) {
    const boardId = prov.boardId && db.normalizeId('whiteboards', prov.boardId);
    if (!boardId || !await sat(boardId)) continue;
    let thread: Map<string, Doc<'messages'>> | undefined;
    for (const id of prov.messageIds ?? []) {
      const mark = /^h:([^:]+):([^:]+):/.exec(id);
      if (mark) {
        const pid = db.normalizeId('panels', mark[1]), panel = pid && await db.get(pid), st = panel?.state as {title?: string; marks?: {id?: unknown; quote?: string}[]} | undefined;
        const quote = st?.marks?.find(m => String(m.id) === mark[2])?.quote;
        if (panel && panel.userId === node.userId && quote) s.highlights.push({quote, where: st?.title || 'your source', panelId: panel._id, boardId});
        continue;
      }
      const taught = /^l:(.+)$/.exec(id), lid = taught && db.normalizeId('lessons', taught[1]), lesson = lid && await db.get(lid);
      if (taught) {
        for (const p of (lesson && lesson.userId === node.userId ? lesson.points ?? [] : []) as Point[]) if (p.idea === node._id && p.passage) s.taught.push({text: p.passage, ...p.from, boardId});
        continue;
      }
      thread ??= await (seen.threads.get(boardId) ?? seen.threads.set(boardId, threadOf(db, boardId)).get(boardId)!);
      const m = thread.get(id);
      if (m && m.who === 'ai' && m.text.trim()) s.chat.push({id: msgId(m), text: m.text, boardId});
    }
    if (boards.has(boardId)) continue;
    boards.add(boardId);
    s.captions.push(...await (seen.videos.get(boardId) ?? seen.videos.set(boardId, videosOf(db, boardId)).get(boardId)!));
    s.pages.push(...await (seen.papers.get(boardId) ?? seen.papers.set(boardId, papersOf(db, boardId)).get(boardId)!));
  }
  return s;
}

export type Job = {
  seat: number; spare?: true; form: Form; format: Format;
  /** a tap seat that may be written as a typed fact when the passage fixes one (madeTests.ts) */
  fact?: true;
  idea: {id: string; name: string; statement: string; aliases: string[]};
  other?: {id: string; name: string; statement: string};
  passage: Passage | null;
  goal?: string; said: string[]; earlier: string[]; wrongModel?: string;
  /** a wrong idea the chat corrected (practice.ts): one of the wrong choices is it */
  mustWrong?: string;
  near: {id: string; name: string; statement: string}[];
  /** a checked item kept ready for this idea in this form: it takes the seat with no call */
  ready?: string;
};

// What the writer needs for each seat (and each spare): the idea, the passage of his own source, his words on it, the
// stems already asked, a wrong picture on record, and neighbouring ideas as raw material for wrong choices.
export const jobs = internalQuery({
  args: {userId: v.id('users'), boardId: v.id('whiteboards'), run: v.optional(v.string()), seats: v.array(v.object({seat: v.number(), spare: v.optional(v.boolean()), idea: v.string(), form: v.union(v.literal('tap'), v.literal('words')), format: v.string(), other: v.optional(v.string()), fact: v.optional(v.boolean()), wrong: v.optional(v.string())}))},
  handler: async (ctx, {userId, boardId, run, seats}): Promise<Job[]> => {
    const board = await ctx.db.get(boardId);
    if (!board || board.userId !== userId) return [];
    const where = await roleOf(ctx.db, board), head = where.role === 'channel' ? where.head : board;
    const goal = (await rowOf(ctx.db, head._id))?.map?.goal as string | undefined;
    const satMemo = new Map<string, Promise<boolean>>(), sat = (b: Id<'whiteboards'>) => satMemo.get(b) ?? satMemo.set(b, satIn(ctx.db, b)).get(b)!;
    const all = await ctx.db.query('nodes').withIndex('by_user', q => q.eq('userId', userId)).collect();
    const mis = (await ctx.db.query('misconceptions').withIndex('by_user', q => q.eq('userId', userId)).collect()).filter(m => !m.resolved);
    const out: Job[] = [], seen = seenNothing();
    for (const s of seats) {
      const node = all.find(n => n._id === s.idea), other = s.other ? all.find(n => n._id === s.other) : undefined;
      if (!node) continue;
      const said: string[] = [];
      for (const prov of node.provenance as {said?: string[]}[]) for (const raw of prov.said ?? []) {
        const id = ctx.db.normalizeId('messages', raw), m = id && await ctx.db.get(id);
        if (m && m.userId === userId && m.who === 'me' && m.text.trim() && said.length < SAID) said.push(cut(m.text.trim()));
      }
      const items = await ctx.db.query('checkItems').withIndex('by_node', q => q.eq('nodeId', node._id)).order('desc').take(40);
      // (only questions he saw: one written for a check he left before reaching it is not a repeat, it is still unasked)
      const earlier = items.filter(i => (i.state === 'answered' || i.state === 'retired') && i.item).slice(0, EARLIER).map(i => (i.item as Item).stem);
      // (kept ready for next time, or released by a check he stopped before reaching it: checks.release)
      const ready = !s.wrong && items.find(i => i.state === 'ready' && !i.answer && !i.run && (i.item as Item | undefined)?.form === s.form && (i.item as Item).format === s.format && Date.now() - i.at < READY_DAYS * 86_400_000);
      const mine = new Set(boardsOf(node.provenance));
      const near = [...(other ? [other] : []), ...all.filter(n => n._id !== node._id && n._id !== other?._id && boardsOf(n.provenance).some(b => mine.has(b)))].slice(0, NEAR).map(n => ({id: n._id as string, name: n.name, statement: cut(n.statement)}));
      out.push({seat: s.seat, ...(s.spare && {spare: true as const}), ...(s.fact && s.form === 'tap' && {fact: true as const}), form: s.form, format: s.format as Format,
        idea: {id: node._id, name: node.name, statement: node.statement, aliases: node.aliases}, ...(other && {other: {id: other._id, name: other.name, statement: other.statement}}),
        passage: spanFor(node, await sourcesOf(ctx.db, node, sat, seen)), ...(goal && {goal}), said, earlier, near,
        ...(mis.find(m => m.nodeId === node._id) && {wrongModel: cut(mis.find(m => m.nodeId === node._id)!.text)}), ...(ready && {ready: ready._id}), ...(s.wrong && s.form === 'tap' && {mustWrong: s.wrong})});
    }
    return out;
  },
});

const callsV = v.object({writer: v.number(), reader: v.number(), grade: v.number()});

// What one writing pass came to, stored in one go: the items that passed take their seats, a ready item is claimed for
// its seat, each rejected draft is kept for the reject share, and a seat nothing fair could be written for is dropped.
export const putItems = internalMutation({
  args: {userId: v.id('users'), boardId: v.id('whiteboards'), run: v.optional(v.string()), source: v.union(v.literal('check'), v.literal('sayback'), v.literal('chapter')), tag: v.optional(v.literal('retest')),
    calls: callsV, ms: v.number(), t: v.optional(callsV),
    rows: v.array(v.object({seat: v.number(), nodeId: v.string(), state: v.union(v.literal('ready'), v.literal('rejected'), v.literal('dropped')), item: v.optional(v.any()), passage: v.optional(v.any()), fails: v.optional(v.array(v.string())), claim: v.optional(v.string())}))},
  handler: async (ctx, {userId, boardId, run, source, tag, calls, ms, t, rows}) => {
    const board = await ctx.db.get(boardId);
    if (!board || board.userId !== userId) return;
    // (the whole pass's calls ride on the first row it writes, so a run's rows sum to what it cost)
    let cost: {calls?: typeof calls; ms?: number; t?: typeof calls} = {calls, ms, ...(t && {t})};
    for (const r of rows) {
      const nodeId = ctx.db.normalizeId('nodes', r.nodeId), claimed = r.claim ? ctx.db.normalizeId('checkItems', r.claim) : null;
      if (!nodeId) continue;
      const node = await ctx.db.get(nodeId);
      if (!node || node.userId !== userId) continue;
      // one item to a seat: a second pass for a seat already filled (a reload, a retry) changes nothing
      if (run && r.state !== 'rejected' && (await ctx.db.query('checkItems').withIndex('by_run', q => q.eq('run', run).eq('seat', r.seat)).collect()).some(i => i.state !== 'rejected')) continue;
      // (only an item no check holds is claimed: one kept ready, or released by a check he stopped)
      if (claimed) { const had = await ctx.db.get(claimed); if (had && had.userId === userId && had.state === 'ready' && !had.answer && !had.run) { await ctx.db.patch(claimed, {run, seat: r.seat, source, tag, boardId}); continue; } }
      await ctx.db.insert('checkItems', {userId, nodeId, boardId, ...(run && {run, seat: r.seat}), source, ...(tag && {tag}), state: r.state, ...(r.item && {item: r.item}), ...(r.passage && {passage: r.passage}), ...(r.fails && {fails: r.fails}), ...cost, at: Date.now()});
      cost = {};
    }
  },
});

// ---- a run as the page sees it

/** What he did with one question, stored on its item. */
export type Answer = {result: 'right' | 'partial' | 'wrong' | 'dontknow' | 'skip' | 'cant'; at: number; pick?: number; said?: string; row?: Id<'evidence'>; remark?: 'bad' | 'slip' | 'aided' | 'self'; graded?: Graded};
/** One seat of a run. Before he answers: the question and its choices, never the key. After: the key, the reason, the
 *  wrong idea behind his pick, and the line of his source it rests on. */
export type RunItem = {
  /** at: when it was written, so a test asks the first one written first (madeTest.ts askOrder) */
  id: string; seat: number; at?: number; idea: string; state: 'ready' | 'answered' | 'retired' | 'dropped';
  /** he said to stop bringing this idea back */
  gone?: true; form?: Form;
  /** a typed fact: no choices, he types a short answer */
  fact?: true; format?: Format; stem?: string; choices?: string[];
  answer?: Answer & {right?: number; accept?: string[]; why: string; model: string; because?: string; confuses?: string; quote: string; from: Pick<Passage, 'kind' | 'label' | 'videoId' | 't' | 'panelId' | 'messageId' | 'boardId' | 'page'>; points?: string[]};
};

export const run = query({
  args: {run: v.string()},
  handler: async (ctx, a): Promise<RunItem[]> => {
    const userId = await me(ctx);
    const rows = (await ctx.db.query('checkItems').withIndex('by_run', q => q.eq('run', a.run)).collect()).filter(r => r.userId === userId && r.state !== 'rejected');
    const gone = new Set<string>();
    for (const id of new Set(rows.map(r => r.nodeId))) if ((await ctx.db.get(id))?.retired) gone.add(id);
    return rows.map(r => {
      const item = r.item as Item | undefined, ans = r.answer as Answer | undefined, {text: _t, fuzzy: _f, ...from} = (r.passage ?? {kind: 'chat', label: 'the chat', text: ''}) as Passage;
      if (!item) return {id: r._id, seat: r.seat ?? 0, idea: r.nodeId, state: 'dropped' as const};
      const picked = ans?.pick !== undefined ? item.choices?.[ans.pick] : undefined;
      return {id: r._id, seat: r.seat ?? 0, at: r.at, idea: r.nodeId, state: r.state as RunItem['state'], ...(gone.has(r.nodeId) && {gone: true as const}), form: item.form, format: item.format, stem: item.stem, ...(item.choices && {choices: item.choices.map(c => c.text)}), ...(item.fact && {fact: true as const}),
        // (a skipped question's key stays on the server: skipping must not be a way to read the answer)
        ...(ans?.result === 'skip' && {answer: {...ans, why: '', model: '', quote: '', from}}),
        ...(ans && ans.result !== 'skip' && {answer: {...ans, ...(item.right !== undefined && {right: item.right}), ...(item.fact && {accept: item.fact.accept}), why: item.why, model: item.model, quote: item.quote, from,
          ...(picked?.because && ans.result === 'wrong' && {because: picked.because}), ...(picked?.confuses && ans.result === 'wrong' && {confuses: picked.confuses}), ...(item.points && {points: item.points.map(p => p.text)})}})};
    });
  },
});

/** An answer of his own into the ledger, and every derived row after it. */
async function record(ctx: MutationCtx, userId: Id<'users'>, row: Doc<'checkItems'>, e: {result: 'right' | 'partial' | 'wrong' | 'dontknow'; form: Form; graded: 'app' | 'grader'; thinking?: string; contra?: boolean; ms?: number; open?: boolean; aided?: boolean}) {
  const item = row.item as Item, board = row.boardId ? await ctx.db.get(row.boardId) : null;
  // a right answer given after asking the chat about this question (practice.ts) is on record with help: it moves nothing
  const tag = e.aided && e.result === 'right' ? 'aided' as const : row.tag;
  const id = await ctx.db.insert('evidence', {userId, nodeId: row.nodeId, ...(board?.subjectId && {subjectId: board.subjectId}), item: item.stem, source: row.source, weight: weightFor(row.source, board?.kind),
    result: e.result, form: e.form, graded: e.graded, ...(tag && {tag}), ...(e.contra && {contra: true}), ...(row.run && {run: row.run}), itemId: row._id,
    ...(e.thinking && {thinking: e.thinking.slice(0, 2000)}), ...(e.ms !== undefined && {ms: e.ms}), ...(e.open !== undefined && {open: e.open}), at: Date.now()});
  // a right answer closes the wrong pictures on record for the idea: the tutor is no longer told he holds them
  if (e.result === 'right' && !tag) for (const m of await ctx.db.query('misconceptions').withIndex('by_user', q => q.eq('userId', userId)).collect()) if (m.nodeId === row.nodeId && !m.resolved) await ctx.db.patch(m._id, {resolved: true, resolvedBy: id});
  await syncMastery(ctx, userId);
  await refreshLearner(ctx, userId);
  if (board?.subjectId) await refreshPlan(ctx, userId, board.subjectId);
  return id;
}

// A tap, "I don't know" or Skip on a stored question: graded here against the stored key and written to the ledger in
// one mutation. Calling it twice returns the first result: one question, one row.
//   A wrong tap also records the wrong idea behind that choice (its `because`) as a wrong model on the idea.
//   "I don't know" is its own result and never a wrong model. A skip records nothing.
export const answer = mutation({
  args: {id: v.id('checkItems'), pick: v.optional(v.number()), dontknow: v.optional(v.boolean()), skip: v.optional(v.boolean()), ms: v.optional(v.number()), open: v.optional(v.boolean())},
  handler: async (ctx, a): Promise<Answer | null> => answerItem(ctx, await me(ctx), a),
});
export async function answerItem(ctx: MutationCtx, userId: Id<'users'>, {id, pick, dontknow, skip, ms, open, text, aided}: {id: Id<'checkItems'>; pick?: number; dontknow?: boolean; skip?: boolean; ms?: number; open?: boolean; text?: string; aided?: boolean}): Promise<Answer | null> {
  {
    const row = await ctx.db.get(id);
    if (!row || row.userId !== userId || !row.item) return null;
    if (row.answer) return row.answer as Answer;
    if (row.state !== 'ready') return null;
    const item = row.item as Item, at = Date.now();
    let ans: Answer;
    if (skip) ans = {result: 'skip', at};
    else if (dontknow) ans = {result: 'dontknow', at, row: await record(ctx, userId, row, {result: 'dontknow', form: item.form, graded: 'app', ms, open})};
    else if (item.fact) {
      // a typed fact, marked by code against the accepted answers (memory/items.ts checkFact); a wrong one names no wrong idea
      const said = (text ?? '').trim().slice(0, 300);
      if (!said) return null;
      const right = checkFact(said, item.fact);
      ans = {result: right ? 'right' : 'wrong', at, said, row: await record(ctx, userId, row, {result: right ? 'right' : 'wrong', form: 'tap', graded: 'app', thinking: said, ms, open, aided}), ...(aided && right && {remark: 'aided' as const})};
    } else {
      if (item.form !== 'tap' || pick === undefined || !Number.isInteger(pick) || !item.choices?.[pick]) return null;
      const right = pick === item.right, evidenceId = await record(ctx, userId, row, {result: right ? 'right' : 'wrong', form: 'tap', graded: 'app', ms, open, aided});
      const because = item.choices[pick].because;
      if (!right && because && !row.tag) await ctx.db.insert('misconceptions', {userId, nodeId: row.nodeId, text: `Picked "${cut(item.choices[pick].text, 160)}", which would be right if ${because.replace(/[.]$/, '')}.`, evidenceIds: [evidenceId], resolved: false});
      ans = {result: right ? 'right' : 'wrong', at, pick, said: item.choices[pick].text, row: evidenceId, ...(aided && right && {remark: 'aided' as const})};
    }
    await ctx.db.patch(id, {state: 'answered', answer: ans});
    return ans;
  }
}

// A Tutor mode stop's question is the tutor's own (ask_learner), asked about the stretch he just watched, and carries
// its key: the one choice marked right. His tap is graded here against the stored question and written as a `chapter`
// row. The row is tied to no idea (none is saved for a stretch until the chat has been read), so it is on record and
// moves no date. One question, one row. Nothing for a question with no key or an answer in his own words.
export const stopAnswer = mutation({
  args: {panelId: v.id('panels'), messageId: v.string(), askId: v.string(), picked: v.string()},
  handler: async (ctx, a) => stopEvidence(ctx, await me(ctx), a),
});
export async function stopEvidence(ctx: MutationCtx, userId: Id<'users'>, {panelId, messageId, askId, picked}: {panelId: Id<'panels'>; messageId: string; askId: string; picked: string}): Promise<'right' | 'wrong' | null> {
  const panel = await ctx.db.get(panelId), board = panel?.userId === userId ? await ctx.db.get(panel.boardId) : null;
  if (!panel || !board || board.userId !== userId) return null;
  const row = (await ctx.db.query('messages').withIndex('by_panel', q => q.eq('panelId', panelId)).collect()).find(m => msgId(m) === messageId);
  const ask = ((row?.meta as {asked?: {asks?: {id: string; prompt: string; options?: {label: string; right?: boolean}[]}[]}} | undefined)?.asked?.asks ?? []).find(q => q.id === askId);
  const key = ask?.options?.filter(o => o.right) ?? [];
  if (!ask || key.length !== 1 || !ask.options!.some(o => o.label === picked)) return null;
  const itemId = `${messageId}:${askId}`;
  const had = (await ctx.db.query('evidence').withIndex('by_user', q => q.eq('userId', userId)).order('desc').take(200)).find(e => e.source === 'chapter' && e.itemId === itemId);
  if (had) return had.result === 'right' ? 'right' : 'wrong';
  const result = picked === key[0].label ? 'right' as const : 'wrong' as const;
  await ctx.db.insert('evidence', {userId, ...(board.subjectId && {subjectId: board.subjectId}), item: ask.prompt, source: 'chapter', weight: weightFor('chapter', board.kind), result, form: 'tap', graded: 'app', itemId, thinking: picked.slice(0, 2000), at: Date.now()});
  return result;
}

// A check he stopped, or left for a new one: the questions he never reached are let go of, so the next check can ask
// them at once instead of writing new ones. Only unanswered items, only his own.
export const release = mutation({
  args: {run: v.string()},
  handler: async (ctx, a) => {
    const userId = await me(ctx);
    for (const i of await ctx.db.query('checkItems').withIndex('by_run', q => q.eq('run', a.run)).collect())
      if (i.userId === userId && i.state === 'ready' && !i.answer) await ctx.db.patch(i._id, {run: undefined, seat: undefined});
  },
});

// The shadow log of his ideas (memory/shadow.ts): per answer, where the schedule put the idea and where key-point
// credit, unasked use and FSRS-6 defaults would each have put it; and the unaided-next rate. Read from a shell
// (npx convex run checks:shadow '{"userId": "..."}'); nothing on screen reads it.
export const shadow = internalQuery({
  args: {userId: v.id('users')},
  handler: async (ctx, {userId}) => {
    const byNode = new Map<string, Doc<'evidence'>[]>();
    for (const e of await ctx.db.query('evidence').withIndex('by_user', q => q.eq('userId', userId)).collect()) if (e.nodeId) byNode.set(e.nodeId, [...(byNode.get(e.nodeId) ?? []), e]);
    const ideas: {idea: string; log: ReturnType<typeof shadowLog>}[] = [];
    for (const [id, rows] of byNode) { const n = await ctx.db.get(id as Id<'nodes'>); if (n) ideas.push({idea: n.name, log: shadowLog(rows.map(toEvidenceIn), metOf(n))}); }
    return {unaidedNext: unaidedNext([...byNode.values()].map(rows => rows.map(toEvidenceIn))), ideas: ideas.filter(i => i.log.length)};
  },
});

export const itemFor = internalQuery({
  args: {userId: v.id('users'), id: v.string()},
  handler: async (ctx, {userId, id}) => {
    const itemId = ctx.db.normalizeId('checkItems', id), row = itemId && await ctx.db.get(itemId);
    return row && row.userId === userId && row.item ? {state: row.state, item: row.item as Item, answer: row.answer as Answer | undefined} : null;
  },
});

// A typed answer once the grader has been heard (checkWrite.ts grade): the verdict was computed by rule, and it is
// written here with his words. "I can't tell" stores what he said and records nothing. The first result stands.
export const saveGrade = internalMutation({
  args: {userId: v.id('users'), id: v.id('checkItems'), said: v.string(), result: v.union(v.literal('right'), v.literal('partial'), v.literal('wrong'), v.literal('cant')), contra: v.boolean(), graded: v.any(), ms: v.optional(v.number()), open: v.optional(v.boolean())},
  handler: async (ctx, {userId, id, said, result, contra, graded, ms, open}): Promise<Answer | null> => {
    const row = await ctx.db.get(id);
    if (!row || row.userId !== userId || !row.item) return null;
    if (row.answer) return row.answer as Answer;
    const at = Date.now(), calls = row.calls ?? {writer: 0, reader: 0, grade: 0}, g = graded as Graded;
    const evidenceId = result === 'cant' ? undefined : await record(ctx, userId, row, {result, form: 'words', graded: 'grader', thinking: said, contra, ms, open});
    // a typed answer that states the opposite of the key is a wrong model in his own words
    if (evidenceId && contra && !row.tag) await ctx.db.insert('misconceptions', {userId, nodeId: row.nodeId, text: cut(g.wrong || `Wrote: "${said}"`, 300), evidenceIds: [evidenceId], resolved: false});
    // Shadow: a key point that belongs to another of his ideas, hit in his own words, is logged for that idea and
    // applied to nothing (R12). Whether such credit is ever counted is a decision for after a few weeks of these rows.
    if (evidenceId && !row.tag) for (const [k, p] of ((row.item as Item).points ?? []).entries()) {
      const other = p.idea && p.idea !== row.nodeId && g.points[k]?.hit && !g.points[k]?.contra ? ctx.db.normalizeId('nodes', p.idea) : null, node = other && await ctx.db.get(other);
      if (node && node.userId === userId) await ctx.db.insert('evidence', {userId, nodeId: node._id, item: (row.item as Item).stem, source: 'implicit', weight: 0, result: 'right', ...(row.run && {run: row.run}), itemId: row._id, at});
    }
    if (evidenceId) await syncMastery(ctx, userId);
    const ans: Answer = {result, at, said: said.slice(0, 2000), graded: g, ...(evidenceId && {row: evidenceId})};
    await ctx.db.patch(id, {state: 'answered', answer: ans, calls: {...calls, grade: calls.grade + 1}});
    return ans;
  },
});

// "That's not right" on a graded answer, his own call (learning-design-v2.md 3.6). Only a check's own rows.
//   bad:   a bad question. The row leaves, the idea stands as it did before it, and the question is retired.
//   slip:  a miss he knew. The row stays, tagged, and moves nothing.
//   aided: a right answer he guessed or looked up. The same.
//   self:  "I had it" on a typed answer marked short, or on a missed pick-one (research/round6/02-grading.md A3). It becomes right, marked as his own call: half strength, never
//          past the 7 day rung, never the typed proof (memory/mastery.ts apply).
// A wrong model the answer was read as holding goes with it: none of the four leaves him holding one.
export const remark = mutation({
  args: {id: v.id('evidence'), as: v.union(v.literal('bad'), v.literal('slip'), v.literal('aided'), v.literal('self'))},
  handler: async (ctx, {id, as}) => {
    const userId = await me(ctx), row = await ctx.db.get(id);
    if (!row || row.userId !== userId || !(row.source === 'check' || row.source === 'sayback' || row.source === 'chapter') || row.tag === 'slip' || row.tag === 'aided' || row.graded === 'self') return false;
    const missed = row.result === 'wrong', short = row.form === 'words' && (missed || row.result === 'partial');
    if ((as === 'slip' && !missed) || (as === 'aided' && row.result !== 'right') || (as === 'self' && !short && !(missed && row.form === 'tap'))) return false;
    if (as === 'bad') await ctx.db.delete(id);
    else if (as === 'self') await ctx.db.patch(id, {result: 'right', graded: 'self', contra: undefined});
    else await ctx.db.patch(id, {tag: as});
    for (const m of await ctx.db.query('misconceptions').withIndex('by_user', q => q.eq('userId', userId)).collect()) {
      // a wrong picture this answer had closed opens again: a right answer he took back proves nothing
      if (m.resolvedBy === id) { await ctx.db.patch(m._id, {resolved: false, resolvedBy: undefined}); continue; }
      if (!m.evidenceIds.includes(id)) continue;
      const left = m.evidenceIds.filter(e => e !== id);
      if (left.length) await ctx.db.patch(m._id, {evidenceIds: left}); else await ctx.db.delete(m._id);
    }
    const itemId = row.itemId ? ctx.db.normalizeId('checkItems', row.itemId) : null, item = itemId && await ctx.db.get(itemId);
    if (item && item.userId === userId) await ctx.db.patch(item._id, {...(as === 'bad' && {state: 'retired' as const}), answer: {...(item.answer as Answer), remark: as}});
    await syncMastery(ctx, userId);
    await refreshLearner(ctx, userId);
    return true;
  },
});
