// The chat beside practice (research/round6/research/07-chat-beside-practice.md, the list of 3 Dec 22:50). What the
// chat tutor is told about the question he has open, the "with help" record when he asks the chat while one is open,
// and what the tutor taught (note_taught), which the next test on that source asks. Nothing here shows anything: the
// pure rules are ai/practice.ts.
import {v} from 'convex/values';
import {internalMutation, mutation, query, type QueryCtx} from './_generated/server';
import type {Doc, Id} from './_generated/dataModel';
import {me, mine} from './lib';
import {roleOf} from './maps';
import type {Item} from './memory/items';
import type {Place, Point} from './memory/lessons';
import {boardsOf, keyWords, normalize} from './memory/graph';
import {OPEN_FOR, type OpenQuestion} from './ai/practice';

type Db = QueryCtx['db'];
/** Where an open question lives, to mark it "with help". */
type Ref = {kind: 'test'; id: Id<'madeTests'>; key: string; at: number} | {kind: 'lesson'; id: Id<'lessons'>; key: string; at: number};

// The test page says which question is on screen, each time one shows.
export const shown = mutation({
  args: {id: v.id('madeTests'), item: v.id('checkItems')},
  handler: async (ctx, {id, item}) => {
    const t = await mine(ctx, id);
    if (t.finishedAt || t.open?.item === item && Date.now() - t.open.at < 1000) return;
    await ctx.db.patch(id, {open: {item, at: Date.now()}});
  },
});

/** The main session a whiteboard belongs to: a channel's head, or itself. */
const sessionOf = async (db: Db, board: Doc<'whiteboards'>) => { const w = await roleOf(db, board); return w.role === 'channel' ? w.head._id : board._id; };

/** The question he has open where this chat is, newest first: a test of this map he left mid-question (shown within
 *  OPEN_FOR and not finished), or the question the lesson on this whiteboard is asking. Null when there is none. */
async function openOn(db: Db, userId: Id<'users'>, boardId: Id<'whiteboards'>, now: number): Promise<{q: OpenQuestion; ref: Ref} | null> {
  const board = await db.get(boardId);
  if (!board || board.userId !== userId) return null;
  const found: {q: OpenQuestion; ref: Ref}[] = [];
  const session = await sessionOf(db, board);
  for (const t of await db.query('madeTests').withIndex('by_session', q => q.eq('session', session)).order('desc').take(5)) {
    if (t.userId !== userId || t.finishedAt || !t.open || now - t.open.at > OPEN_FOR) continue;
    const row = await db.get(t.open.item), item = row?.item as Item | undefined;
    if (!row || !item) continue;
    const idea = t.names[row.nodeId as string] || undefined;
    found.push({q: {kind: 'test', stem: item.stem, ...(item.choices && {choices: item.choices.map(c => c.text), right: item.right}), ...(item.fact && {accept: item.fact.accept}), answered: !!t.answers[row._id], ...(idea && {idea})},
      ref: {kind: 'test', id: t._id, key: row._id, at: t.open.at}});
    break;
  }
  for (const l of await db.query('lessons').withIndex('by_board', q => q.eq('boardId', boardId)).order('desc').take(5)) {
    const place = l.place as Place | undefined, points = l.points as Point[] | undefined, seen = l.openedAt ?? l.at;
    if (l.userId !== userId || !place || place.done || place.stage !== 'ask' || !points || now - seen > OPEN_FOR) continue;
    const key = `${place.at}:${place.asked}`, item = points[place.at]?.questions?.[place.asked];
    if (!item?.choices || (l.answers as Record<string, unknown> | undefined)?.[key]) continue;
    found.push({q: {kind: 'lesson', stem: item.stem, choices: item.choices.map(c => c.text), right: item.right, answered: false, idea: points[place.at].title}, ref: {kind: 'lesson', id: l._id, key, at: seen}});
    break;
  }
  return found.sort((a, b) => b.ref.at - a.ref.at)[0] ?? null;
}

// He sent a message in the chat while a question was open: that question is marked as asked about. His answer to it,
// if he gives it after this, is recorded with help (madeTests.ts finish, lessons.ts act). Nothing is locked.
export const asked = internalMutation({
  args: {userId: v.id('users'), boardId: v.id('whiteboards')},
  handler: async (ctx, {userId, boardId}) => {
    const now = Date.now(), o = await openOn(ctx.db, userId, boardId, now);
    if (!o) return null;
    const row = o.ref.kind === 'test' ? await ctx.db.get(o.ref.id) : await ctx.db.get(o.ref.id);
    if (!row) return null;
    await ctx.db.patch(row._id, {helped: {...(row.helped ?? {}), [o.ref.key]: now}});
    return o.q;
  },
});

// note_taught: the tutor explained an idea, or corrected a wrong idea, in this chat. Kept by name; the next test on this
// source finds the saved idea by that name. At most one row per idea and chat a day: the same idea explained twice is one.
export const taught = internalMutation({
  args: {userId: v.id('users'), boardId: v.string(), idea: v.string(), wrong: v.optional(v.string())},
  handler: async (ctx, {userId, boardId, idea, wrong}): Promise<{said: string} | {error: string}> => {
    const id = ctx.db.normalizeId('whiteboards', boardId), board = id && await ctx.db.get(id);
    if (!id || !board || board.userId !== userId) return {error: 'That whiteboard is not this learner\'s.'};
    const name = idea.replace(/\s+/g, ' ').trim().slice(0, 120), w = wrong?.replace(/\s+/g, ' ').trim().slice(0, 160) || undefined;
    if (name.length < 3) return {error: 'Name the idea in a few words.'};
    const day = Date.now() - 86_400_000;
    const had = (await ctx.db.query('taught').withIndex('by_user', q => q.eq('userId', userId).gt('at', day)).collect()).find(t => t.boardId === id && t.idea.toLowerCase() === name.toLowerCase() && !t.usedRun);
    if (had) await ctx.db.patch(had._id, {at: Date.now(), ...(w && {wrong: w})});
    else await ctx.db.insert('taught', {userId, boardId: id, idea: name, ...(w && {wrong: w}), at: Date.now()});
    return {said: 'Noted. Say nothing about it to the learner.'};
  },
});

/** The ideas the tutor taught on these whiteboards that no test has asked since: each saved idea it names (by its name,
 *  an alias, or two shared key words; only ideas that came up on the chat's own whiteboard), with the wrong idea it
 *  corrected when there was one. Rows a test already used, or older than a month, are left out. */
export async function taughtOn(db: Db, userId: Id<'users'>, boards: Id<'whiteboards'>[]): Promise<Map<string, {rows: Id<'taught'>[]; wrong?: string}>> {
  const within = new Set<string>(boards), out = new Map<string, {rows: Id<'taught'>[]; wrong?: string}>();
  const rows = (await db.query('taught').withIndex('by_user', q => q.eq('userId', userId).gt('at', Date.now() - 30 * 86_400_000)).collect()).filter(t => !t.usedRun && within.has(t.boardId));
  if (!rows.length) return out;
  const nodes = (await db.query('nodes').withIndex('by_user', q => q.eq('userId', userId)).collect()).filter(n => !n.retired);
  for (const t of rows) {
    // (an idea explained on the main session's chat is looked for on every line of the test; one in a channel, there)
    const here = nodes.filter(n => boardsOf(n.provenance).some(b => b === t.boardId || within.has(b)));
    const n = matchIdea(t.idea, here);
    if (!n) continue;
    const row = await db.query('mastery').withIndex('by_node', q => q.eq('nodeId', n._id)).first();
    if (row?.askedAt !== undefined && row.askedAt > t.at) continue;  // asked since it was taught
    const had = out.get(n._id);
    out.set(n._id, {rows: [...(had?.rows ?? []), t._id], ...((t.wrong ?? had?.wrong) && {wrong: t.wrong ?? had?.wrong})});
  }
  return out;
}

/** The saved idea a name the tutor gave means: the same name or an alias, else the most key words shared (two at least,
 *  or all of a short name's). */
export function matchIdea<N extends {name: string; aliases: string[]}>(idea: string, nodes: N[]): N | undefined {
  const flat = normalize(idea);
  const same = nodes.find(n => [n.name, ...n.aliases].some(a => normalize(a) === flat));
  if (same) return same;
  const mine = keyWords(idea);
  let best: N | undefined, score = 0;
  for (const n of nodes) {
    const theirs = keyWords([n.name, ...n.aliases].join(' ')), k = [...theirs].filter(w => mine.has(w)).length;
    if (k >= Math.min(2, mine.size, theirs.size) && k > score) { best = n; score = k; }
  }
  return score ? best : undefined;
}

// "Talk this one through?": the last question he missed on this idea (a test's or a check's, or a lesson's), his answer,
// the right one and the passage, as the message his source's chat opens with. Null when none is on record.
export const talkFor = query({
  args: {nodeId: v.id('nodes')},
  handler: async (ctx, {nodeId}): Promise<{boardId: string; text: string} | null> => {
    const userId = await me(ctx), node = await ctx.db.get(nodeId);
    if (!node || node.userId !== userId) return null;
    type Miss = {at: number; boardId?: string; stem: string; choices?: string[]; his: string; right?: string; quote?: string; label?: string};
    const misses: Miss[] = [];
    for (const i of await ctx.db.query('checkItems').withIndex('by_node', q => q.eq('nodeId', nodeId)).order('desc').take(20)) {
      const a = i.answer as {result: string; at: number; said?: string} | undefined, item = i.item as Item | undefined, from = i.passage as {boardId?: string; label?: string} | undefined;
      if (!a || !item || (a.result !== 'wrong' && a.result !== 'dontknow')) continue;
      misses.push({at: a.at, boardId: from?.boardId ?? i.boardId, stem: item.stem, ...(item.choices && {choices: item.choices.map(c => c.text)}),
        his: a.result === 'dontknow' ? 'I don\'t know' : a.said ?? '', right: item.choices?.[item.right ?? -1]?.text ?? item.fact?.accept[0], quote: item.quote, label: from?.label});
      break;
    }
    for (const l of await ctx.db.query('lessons').withIndex('by_user', q => q.eq('userId', userId)).order('desc').take(30)) {
      const points = l.points as Point[] | undefined, answers = (l.answers ?? {}) as Record<string, {pick: number; right: boolean; at: number}>;
      for (const [key, ans] of Object.entries(answers)) {
        const [k, j] = key.split(':').map(Number), p = points?.[k], q = p?.questions?.[j];
        if (ans.right || !p || p.idea !== nodeId || !q?.choices) continue;
        misses.push({at: ans.at, boardId: l.boardId, stem: q.stem, choices: q.choices.map(c => c.text), his: q.choices[ans.pick]?.text ?? '', right: q.choices[q.right ?? -1]?.text, quote: p.quote, label: p.from?.label});
      }
    }
    const m = misses.sort((a, b) => b.at - a.at)[0];
    if (!m) return null;
    // (a map's test is written on the main session: the talk goes to the source the idea came from, its channel)
    let boardId = m.boardId ? ctx.db.normalizeId('whiteboards', m.boardId) : null;
    const isChannel = async (id: Id<'whiteboards'>) => { const b = await ctx.db.get(id); return !!b && b.userId === userId && (await roleOf(ctx.db, b)).role === 'channel'; };
    if (!boardId || !await isChannel(boardId)) for (const b of boardsOf(node.provenance)) { const id = ctx.db.normalizeId('whiteboards', b); if (id && await isChannel(id)) { boardId = id; break; } }
    if (!boardId) return null;
    const text = ['Talk me through this one. I got it wrong.', '', `The question: ${m.stem}`, ...(m.choices ? [`The choices: ${m.choices.map((c, i) => `${'ABCD'[i]}) ${c}`).join(' ')}`] : []),
      `My answer: ${m.his || '(nothing)'}`, ...(m.right ? [`The right answer: ${m.right}`] : []), ...(m.quote ? ['', `Where it comes from${m.label ? ` (${m.label})` : ''}: "${m.quote}"`] : [])].join('\n');
    return {boardId, text};
  },
});
