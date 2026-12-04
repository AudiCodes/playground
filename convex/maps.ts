// A main session's Map (src/proto/shell/map.ts): the learner's goal and the outline of what to read, watch and work on.
// One row per main session, made when the tutor writes the first map with its set_map tool (the hosted chat calls
// `write` itself, the local Claude session through /map/set in http.ts). The learner changes it by hand in the Map panel,
// one small change at a time (`change`).
import {v} from 'convex/values';
import {internalMutation, mutation, query, type MutationCtx, type QueryCtx} from './_generated/server';
import type {Doc, Id} from './_generated/dataModel';
import {me, mine} from './lib';
import {adoptName, swappedTitle, lineMove, lineMoved, type LineMove, nameOwn, dropOwn, readSource, tickedOnly, viewMap, adoptChannel, asEdit, edit, find, finishedLine, finishLine, lineOfSource, linkChannel, nodeOfBoard, rewrite, rewriteSteps, stepsWritten, subMap, sourceOf, walk, waylines, writtenLine, type LearnMap, type MapNode, type Used} from '../src/proto/shell/map';
import {linkOf} from '../src/proto/shell/links';
import {appLog, sittingLog, type Sitting} from './ai/boardContext';
import {DEFAULT_MODES} from '../src/proto/shell/modes';
import {keepPlanned} from './memory/planned';
import {timed} from '../src/proto/shell/lineTimes';

const fields = {id: v.string(), text: v.string(), ideas: v.optional(v.array(v.object({name: v.string(), can: v.array(v.string())}))), learn: v.optional(v.array(v.string())), note: v.optional(v.string()), url: v.optional(v.string()), origin: v.optional(v.union(v.literal('primary'), v.literal('review'), v.literal('vendor'), v.literal('commentary'))), mins: v.optional(v.number()), guess: v.optional(v.boolean()),
  state: v.union(v.literal('open'), v.literal('done'), v.literal('cut')), verdict: v.optional(v.string()), counters: v.optional(v.string()),
  quote: v.optional(v.string()), boardId: v.optional(v.string()), rough: v.optional(v.boolean()), project: v.optional(v.boolean()), own: v.optional(v.boolean()), hand: v.optional(v.number()),
  openedAt: v.optional(v.number()), openedPos: v.optional(v.number()), doneAt: v.optional(v.number()), donePos: v.optional(v.number())};
// three levels, as map.ts MAX_DEPTH allows (a validator cannot refer to itself)
const deepest = v.object(fields), middle = v.object({...fields, children: v.optional(v.array(deepest))});
const top = v.object({...fields, children: v.optional(v.array(middle))});
export const mapShape = v.object({goal: v.string(), why: v.optional(v.string()), budget: v.optional(v.string()), nodes: v.array(top),
  log: v.optional(v.string()), was: v.optional(v.array(v.string())), seq: v.number(), at: v.number(), draft: v.optional(v.boolean()),
  tab: v.optional(v.literal('ideas')), offer: v.optional(v.union(v.literal(0), v.literal(1), v.literal(2)))});

type Db = QueryCtx['db'];

// a message that is only an address: a source handed in (a channel opens with its line's), not a question
const onlyLink = (t: string) => /^\s*https?:\/\/\S+\s*$/.test(t);

/** What the learner did in a channel opened for a line of the map, read from what the app stored there: its sources
 *  with where they stopped and the time spent, their own questions in order (not the app's quiet messages or a bare
 *  address), and when they were last there. */
export async function sittingOf(db: Db, board: Doc<'whiteboards'>, node: MapNode): Promise<Sitting> {
  const sources: Sitting['sources'] = [], asked: {text: string; at: number}[] = [];
  let last = 0;
  for (const p of await db.query('panels').withIndex('by_board', q => q.eq('boardId', board._id)).collect()) {
    const s = (p.state ?? {}) as {src?: unknown; title?: unknown; now?: unknown; spent?: unknown};
    if ((p.type === 'youtube' || p.type === 'doc') && typeof s.src === 'string' && s.src) sources.push({kind: p.type === 'youtube' ? 'video' : 'doc',
      ...(typeof s.title === 'string' && s.title && {title: s.title}), ...(typeof s.now === 'number' && {now: s.now}), ...(typeof s.spent === 'number' && s.spent > 0 && {spent: s.spent})});
    if (p.type !== 'chat') continue;
    // (the latest 200 of a chat: this runs on every save of the channel, and a long chat must not make a save too big)
    for (const m of await db.query('messages').withIndex('by_panel', q => q.eq('panelId', p._id)).order('desc').take(200)) {
      last = Math.max(last, m.at);
      if (m.who === 'me' && !(m.meta as {quiet?: boolean} | undefined)?.quiet && m.text.trim() && !onlyLink(m.text)) asked.push(m);
    }
  }
  return {id: node.id, text: node.text, state: node.state, sources, asked: asked.sort((a, b) => a.at - b.at).map(m => m.text), ...(last && {last}),
    ...(board.digestMd.trim() && {digest: board.digestMd})};
}

/** The source the learner spent the most time with in a channel, when it is one they really had (a minute or more):
 *  what a line finished there is marked on, so a source swapped in there ("got anything shorter") reaches the map. */
export async function usedIn(db: Db, boardId: Id<'whiteboards'>): Promise<Used | undefined> {
  let best: (Used & {spent: number}) | undefined;
  for (const p of await db.query('panels').withIndex('by_board', q => q.eq('boardId', boardId)).collect()) {
    const s = (p.state ?? {}) as {src?: unknown; title?: unknown; spent?: unknown; length?: unknown};
    if ((p.type !== 'youtube' && p.type !== 'doc') || typeof s.src !== 'string' || !s.src || typeof s.spent !== 'number' || s.spent < 60) continue;
    if (best && best.spent >= s.spent) continue;
    const url = p.type === 'youtube' ? `https://www.youtube.com/watch?v=${s.src}` : s.src;
    best = {url, spent: s.spent, ...(typeof s.title === 'string' && s.title && {title: s.title}), ...(typeof s.length === 'number' && s.length > 0 && {mins: Math.max(1, Math.round(s.length / 60))})};
  }
  return best && {url: best.url, ...(best.title && {title: best.title}), ...(best.mins && {mins: best.mins})};
}

/** Every channel opened from this map that is still the main session's, with what was done in it. */
export async function sittingsOf(db: Db, main: Doc<'whiteboards'>, map: LearnMap): Promise<Sitting[]> {
  const out: Sitting[] = [];
  for (const {node} of walk(map.nodes)) {
    const id = node.boardId && db.normalizeId('whiteboards', node.boardId), b = id && await db.get(id);
    if (b && b.userId === main.userId && main.groupId && b.groupId === main.groupId) out.push(await sittingOf(db, b, node));
  }
  return out;
}

/** After a channel is saved: the map's log says what the learner did there, so the last sitting is on the map (and the
 *  main session's tutor knows it) when they just leave, not only when they say "done". A line already finished keeps
 *  the log finish_line wrote. */
export async function noteSitting(ctx: MutationCtx, board: Doc<'whiteboards'>) {
  const where = await roleOf(ctx.db, board);
  if (where.role !== 'channel') return;
  const first = await rowOf(ctx.db, where.head._id), held = first && await sourceIn(ctx.db, board._id);
  // (what the app has read of the channel's source by now corrects the line: map.ts readSource)
  const fixed = first && held ? readSource(first.map, board._id, held, Date.now()) : first?.map;
  if (first && fixed && fixed !== first.map) await putMap(ctx.db, first, fixed);
  const row = first && fixed ? {...first, map: fixed} : first, at = row && nodeOfBoard(row.map, board._id);
  if (!row || !at || at.node.state !== 'open') return;
  // the log is the tutor's too (set_map, finish_line): only an empty one, or one this wrote, is replaced
  if (row.map.log && !appLog(row.map.log)) return;
  const log = sittingLog(await sittingOf(ctx.db, board, at.node));
  const next = log ? edit(row.map, {op: 'log', text: log}, Date.now()) : row.map;
  if (next !== row.map) await putMap(ctx.db, row, next);
}
/** Every write of a map: its lines' open and done times follow its state (lineTimes.ts). */
export const putMap = (db: MutationCtx['db'], row: Doc<'maps'>, map: LearnMap) => db.patch(row._id, {map: timed(row.map, map, Date.now())});
export const rowOf = (db: Db, boardId: Id<'whiteboards'>) => db.query('maps').withIndex('by_board', q => q.eq('boardId', boardId)).first();

/** Where a whiteboard sits: a main session (it can hold a map), a channel of one (the map is its head's), or neither (a
 *  test, or a whiteboard of a course, which set their own order). In words for the tutor when it is not a main session. */
export type Role = {role: 'main'} | {role: 'channel'; head: Doc<'whiteboards'>} | {role: 'none'; why: string};
export async function roleOf(db: Db, board: Doc<'whiteboards'>): Promise<Role> {
  if (board.purpose === 'test') return {role: 'none', why: 'This chat makes a test. Nothing was written.'};
  if (board.subjectId) return {role: 'none', why: 'This whiteboard belongs to a test, which sets its own order. Nothing was written.'};
  const group = board.groupId && await db.get(board.groupId);
  const head = group && group.head && group.head !== board._id ? await db.get(group.head) : null;
  return head ? {role: 'channel', head} : {role: 'main'};
}

/** The learner's latest messages on a whiteboard, newest first: what a new goal must quote (map.ts saidBy). */
export async function heardOn(db: Db, boardId: Id<'whiteboards'>, max = 8): Promise<string[]> {
  const said: {text: string; at: number}[] = [];
  for (const p of await db.query('panels').withIndex('by_board', q => q.eq('boardId', boardId)).collect()) {
    if (p.type !== 'chat') continue;
    for (const m of await db.query('messages').withIndex('by_panel', q => q.eq('panelId', p._id)).order('desc').take(12)) if (m.who === 'me') said.push(m);
  }
  return said.sort((a, b) => b.at - a.at).slice(0, max).map(m => m.text);
}

/** When the tutor's turn now under way on a whiteboard began (schema.ts turns): the moment it read the map. A line the
 *  learner changed by hand after that is not undone by what the tutor then writes (map.ts rewrite). */
async function turnBegan(db: Db, boardId: Id<'whiteboards'>): Promise<number | undefined> {
  let began: number | undefined;
  for (const p of await db.query('panels').withIndex('by_board', q => q.eq('boardId', boardId)).collect()) {
    if (p.type !== 'chat') continue;
    // (a row left by a turn that died without ending is not a turn under way: past ten minutes it is not counted)
    for (const t of await db.query('turns').withIndex('by_panel', q => q.eq('panelId', p._id)).collect()) if (Date.now() - t.startedAt < 10 * 60_000) began = Math.min(began ?? Infinity, t.startedAt);
  }
  return began;
}

export const get = query({
  args: {boardId: v.id('whiteboards')},
  handler: async (ctx, {boardId}): Promise<LearnMap | null> => { await mine(ctx, boardId); return (await rowOf(ctx.db, boardId))?.map ?? null; },
});

// every map of the learner as the sidebar lists it under its main session: the lines that are work, in map order, each
// with where it stands (map.ts waylines)
export const ways = query({
  args: {},
  handler: async ctx => {
    const userId = await me(ctx);
    return (await ctx.db.query('maps').withIndex('by_user', q => q.eq('userId', userId)).collect()).map(r => ({boardId: r.boardId, ...waylines(r.map)}));
  },
});

// one change by the learner, applied to the map as it is stored now: a change made from a stale screen cannot undo
// what the tutor wrote in between
export const change = mutation({
  args: {boardId: v.id('whiteboards'), edit: v.any()},
  handler: async (ctx, {boardId, edit: raw}) => {
    await mine(ctx, boardId);
    const row = await rowOf(ctx.db, boardId), e = asEdit(raw);
    if (!row || !e) return;
    const next = edit(row.map, e, Date.now());
    if (next !== row.map) await putMap(ctx.db, row, next);
  },
});

// from the tutor's set_map tool: {said} is what the tutor is told once it is kept, {error} why it was not
export const write = internalMutation({
  args: {userId: v.id('users'), boardId: v.string(), raw: v.any()},
  handler: async (ctx, {userId, boardId, raw}): Promise<{said: string} | {error: string}> => {
    const id = ctx.db.normalizeId('whiteboards', boardId), board = id && await ctx.db.get(id);
    if (!id || !board || board.userId !== userId) return {error: 'That whiteboard is not yours.'};
    const where = await roleOf(ctx.db, board);
    if (where.role === 'none') return {error: where.why};
    if (where.role === 'channel') return {error: `The map is kept on the main session, "${where.head.title}". Change it there: tell the learner to go back to it, in one line, and carry on here. Nothing was written.`};
    const row = await rowOf(ctx.db, id);
    const next = rewrite(row?.map, raw, Date.now(), await heardOn(ctx.db, id), await turnBegan(ctx.db, id));
    if ('error' in next) return {error: `${next.error} Nothing was written.`};
    if (row) await putMap(ctx.db, row, next);
    else await ctx.db.insert('maps', {userId, boardId: id, map: timed(null, next, Date.now())});
    await keepPlanned(ctx, userId, next);
    return {said: writtenLine(next, !row)};
  },
});

// from the main session's map_view tool: the tab the map shows (as he said in words) and how much to offer on it
export const view = internalMutation({
  args: {userId: v.id('users'), boardId: v.string(), raw: v.any()},
  handler: async (ctx, {userId, boardId, raw}): Promise<{said: string} | {error: string}> => {
    const id = ctx.db.normalizeId('whiteboards', boardId), board = id && await ctx.db.get(id);
    if (!id || !board || board.userId !== userId) return {error: 'That whiteboard is not yours.'};
    const where = await roleOf(ctx.db, board);
    if (where.role !== 'main') return {error: 'The map is shown and changed on the main session. Nothing was changed.'};
    const row = await rowOf(ctx.db, id);
    if (!row) return {error: 'There is no map yet. Nothing was changed.'};
    const r = viewMap(row.map, raw, Date.now());
    if ('error' in r) return r;
    if (r.map !== row.map) await putMap(ctx.db, row, r.map);
    return {said: r.said};
  },
});

// every map of the learner, whole: the Graph page's outline reads each line's ideas from them
export const all = query({
  args: {},
  handler: async ctx => {
    const userId = await me(ctx);
    return (await ctx.db.query('maps').withIndex('by_user', q => q.eq('userId', userId)).collect()).map(r => ({boardId: r.boardId as string, map: r.map}));
  },
});

// from a channel's finish_line tool: the line the channel was opened for, on its main session's map, marked done with
// the learner's verdict. The one change to the map a channel can make; everything else is the main session's.
export const finish = internalMutation({
  args: {userId: v.id('users'), boardId: v.string(), verdict: v.optional(v.string())},
  handler: async (ctx, {userId, boardId, verdict}): Promise<{said: string} | {error: string}> => {
    const id = ctx.db.normalizeId('whiteboards', boardId), board = id && await ctx.db.get(id);
    if (!id || !board || board.userId !== userId) return {error: 'That whiteboard is not yours.'};
    const where = await roleOf(ctx.db, board);
    if (where.role === 'none') return {error: where.why};
    if (where.role === 'main') return {error: 'This is the main session: finish a line here with set_map. Nothing was written.'};
    const row = await rowOf(ctx.db, where.head._id);
    if (!row) return {error: 'The main session has no map yet. Nothing was written.'};
    const done = finishLine(row.map, id, verdict, Date.now(), await usedIn(ctx.db, id));
    if ('error' in done) return done;
    if (done.map !== row.map) await putMap(ctx.db, row, done.map);
    return {said: finishedLine(done.map, done.node)};
  },
});

// from a project channel's set_steps tool: the steps of the project it was opened for, which are the lines under the
// project's heading on the main session's map (map.ts rewriteSteps). Nothing else on the map can change from here.
export const writeSteps = internalMutation({
  args: {userId: v.id('users'), boardId: v.string(), raw: v.any()},
  handler: async (ctx, {userId, boardId, raw}): Promise<{said: string} | {error: string}> => {
    const id = ctx.db.normalizeId('whiteboards', boardId), board = id && await ctx.db.get(id);
    if (!id || !board || board.userId !== userId) return {error: 'That whiteboard is not yours.'};
    const where = await roleOf(ctx.db, board);
    if (where.role === 'none') return {error: where.why};
    if (where.role === 'main') return {error: 'This is the main session: write a project\'s steps here with set_map, as lines under it. Nothing was written.'};
    const row = await rowOf(ctx.db, where.head._id), at = row && nodeOfBoard(row.map, id);
    if (!row || !at?.node.project) return {error: 'This channel is not a project on the map, so it has no steps to write. Give the steps in the chat in a few lines. Nothing was written.'};
    const next = rewriteSteps(row.map, at.node.id, raw, Date.now(), await turnBegan(ctx.db, id));
    if ('error' in next) return {error: `${next.error} Nothing was written.`};
    await putMap(ctx.db, row, next);
    return {said: stepsWritten(next, at.node.id)};
  },
});

// from a channel's change_line tool: "skip this", "something shorter" or "open the next one", said in the channel. The
// rules are map.ts lineMove's. open: the line the app opens next (taking: the caller can take the learner there).
export const moveLine = internalMutation({
  args: {userId: v.id('users'), boardId: v.string(), move: v.any(), taking: v.boolean()},
  handler: async (ctx, {userId, boardId, move: raw, taking}): Promise<{said: string; open?: string} | {error: string}> => {
    const id = ctx.db.normalizeId('whiteboards', boardId), board = id && await ctx.db.get(id);
    if (!id || !board || board.userId !== userId) return {error: 'That whiteboard is not yours.'};
    const where = await roleOf(ctx.db, board);
    if (where.role === 'none') return {error: where.why};
    if (where.role === 'main') return {error: 'This is the main session: change the map here with set_map. Nothing was written.'};
    const row = await rowOf(ctx.db, where.head._id);
    if (!row) return {error: 'The main session has no map yet. Nothing was written.'};
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, text = (x: unknown, max: number) => (typeof x === 'string' ? x.slice(0, max) : '');
    const move: LineMove | null = r.do === 'cut' || r.do === 'next' ? {do: r.do}
      : r.do === 'swap' ? {do: 'swap', url: text(r.url, 2000), ...(text(r.title, 300) && {title: text(r.title, 300)}), ...(typeof r.mins === 'number' && {mins: r.mins})} : null;
    if (!move) return {error: 'change_line needs "do": "next", "cut" or "swap". Nothing was written.'};
    const done = lineMove(row.map, id, move, text(r.said, 400), await heardOn(ctx.db, id), Date.now());
    if ('error' in done) return done;
    if (done.map !== row.map) await putMap(ctx.db, row, done.map);
    const was = nodeOfBoard(row.map, id)?.node.text, title = done.did === 'swap' && was ? swappedTitle(board.title, was, done.node.text) : null;
    if (title) await ctx.db.patch(id, {title});
    return {said: lineMoved(done, taking), ...(done.did === 'next' && done.next && {open: done.next.id})};
  },
});

/** A channel's place: its main session, and the line of the map it was opened for (with the headings above it). Null
 *  for a whiteboard that is not a channel. */
export const whereOf = query({
  args: {boardId: v.id('whiteboards')},
  handler: async (ctx, {boardId}) => {
    const board = await mine(ctx, boardId), where = await roleOf(ctx.db, board);
    if (where.role !== 'channel') return null;
    const map = (await rowOf(ctx.db, where.head._id))?.map, at = map && nodeOfBoard(map, boardId);
    // what a project builds on, by name: the map's finished lines with the learner's verdicts
    const basis = board.aim && map ? walk(map.nodes).filter(p => p.node.state === 'done' && !tickedOnly(p.node)).map(p => ({text: p.node.text, ...(p.node.verdict && {verdict: p.node.verdict})})) : undefined;
    return {head: {id: where.head._id, title: where.head.title}, ...(board.aim && {aim: board.aim}), ...(basis && {basis}), ...(at && {node: {id: at.node.id, text: at.node.text, path: at.path.map(p => p.text), done: at.node.state === 'done', cut: at.node.state === 'cut' || at.path.some(p => p.state === 'cut'), ...(at.node.own && {own: true}), ...(at.node.project && {project: true, steps: walk(subMap(map!, at.node.id)?.nodes ?? []).filter(p => p.node.state !== 'cut').length})}}),
      // a channel opened on a source that is no line of the map (and is no project): the learner can put it there, when
      // pressing would do something (not a source they cut, one whose line has another channel, or a full map)
      ...(map && !at && !board.aim && await canAdopt(ctx.db, map, board) && {unlisted: true})};
  },
});

async function canAdopt(db: Db, map: LearnMap, board: Doc<'whiteboards'>) {
  const src = await sourceIn(db, board._id);
  return adoptChannel(map, {text: adoptName(src?.title, board.title), ...(src && {url: src.url})}, board._id, 0, true) !== map;
}

/** The source a channel holds: its address, its title and its length when known. */
async function sourceIn(db: Db, boardId: Id<'whiteboards'>): Promise<Used | undefined> {
  // (a video, a paper or a post before a Browser panel that happens to sit first: the source is what was opened to study)
  const panels = await db.query('panels').withIndex('by_board', q => q.eq('boardId', boardId)).collect(), study = (t: string) => t === 'youtube' || t === 'doc' || t === 'post';
  for (const p of [...panels.filter(p => study(p.type)), ...panels.filter(p => !study(p.type))]) {
    const s = (p.state ?? {}) as {src?: unknown; title?: unknown; length?: unknown};
    if (typeof s.src !== 'string' || !s.src) continue;
    const url = p.type === 'youtube' ? `https://www.youtube.com/watch?v=${s.src}` : /^https:\/\//i.test(s.src) ? s.src : null;
    if (url) return {url, ...(typeof s.title === 'string' && s.title && {title: s.title}), ...(typeof s.length === 'number' && s.length > 0 && {mins: Math.max(1, Math.round(s.length / 60))})};
  }
}

// "Add to map", pressed in a channel that is not on the map: the channel becomes a line of its main session's map,
// with the source it holds. The learner's own act, so nothing is asked.
export const adopt = mutation({
  args: {boardId: v.id('whiteboards')},
  handler: async (ctx, {boardId}) => {
    const board = await mine(ctx, boardId), where = await roleOf(ctx.db, board);
    if (where.role !== 'channel' || board.aim) return;
    const row = await rowOf(ctx.db, where.head._id), src = await sourceIn(ctx.db, boardId);
    if (!row) return;
    const next = adoptChannel(row.map, {text: adoptName(src?.title, board.title), ...(src && {url: src.url, mins: src.mins})}, boardId, Date.now(), true);
    if (next !== row.map) await putMap(ctx.db, row, next);
  },
});

// A channel that was named by its address has a name now (App.tsx BoardHost): its line, when it is the learner's own find
// and still called by that address, takes it.
export const nameLine = mutation({
  args: {boardId: v.id('whiteboards'), title: v.string()},
  handler: async (ctx, {boardId, title}) => {
    const board = await mine(ctx, boardId), where = await roleOf(ctx.db, board);
    if (where.role !== 'channel') return;
    const row = await rowOf(ctx.db, where.head._id), next = row && nameOwn(row.map, boardId, title, Date.now());
    if (row && next && next !== row.map) await putMap(ctx.db, row, next);
  },
});

// "Take it off", pressed in the channel of a line that is the learner's own find (map.ts dropOwn): the line leaves the
// map and the channel stays.
export const unadopt = mutation({
  args: {boardId: v.id('whiteboards')},
  handler: async (ctx, {boardId}) => {
    const board = await mine(ctx, boardId), where = await roleOf(ctx.db, board);
    if (where.role !== 'channel') return;
    const row = await rowOf(ctx.db, where.head._id), next = row && dropOwn(row.map, boardId, Date.now());
    if (row && next && next !== row.map) await putMap(ctx.db, row, next);
  },
});

// Pressing a line of the map: its channel, a whiteboard of its own under the main session. The first channel makes the
// group the main session heads; a line whose channel still exists goes back to it. made: just made. fresh: its
// opening still has to be done (just made, or never on screen: `unopened`), so the app starts its chat:
// the line's source handed in (url), or with no source the line itself.
export const openChannel = mutation({
  args: {boardId: v.id('whiteboards'), nodeId: v.string()},
  handler: async (ctx, {boardId, nodeId}): Promise<Opened> => {
    const main = await mine(ctx, boardId);
    if ((await roleOf(ctx.db, main)).role !== 'main') throw new Error('Only a main session opens channels from its map.');
    const row = await rowOf(ctx.db, boardId), at = row && find(row.map, nodeId);
    if (!row || !at) throw new Error('That line is no longer on the map.');
    return channelOf(ctx, main, row, at.node);
  },
});

/** steps: the line is a project, and this many steps are under it already (its channel opens on its small map). */
type Opened = {id: Id<'whiteboards'>; made: boolean; fresh: boolean; url?: string; steps?: number};
/** A line's channel: the one it has, while that channel is still one of this main session's (one moved out has a life
 *  of its own now), or a new one the line now remembers. */
async function channelOf(ctx: MutationCtx, main: Doc<'whiteboards'>, row: Doc<'maps'>, node: MapNode): Promise<Opened> {
  const had = node.boardId && ctx.db.normalizeId('whiteboards', node.boardId), old = had && await ctx.db.get(had);
  const url = {...(node.url && {url: node.url}), ...(node.project && {steps: (node.children ?? []).filter(c => c.state !== 'cut').length})};
  if (had && old && old.userId === main.userId && main.groupId && old.groupId === main.groupId) return {id: had, made: false, fresh: await unopened(ctx, had), ...url};
  // (a project's channel carries the project's goal line: the sidebar and the tutor know it as a project by that)
  const now = Date.now(), id = await newChannel(ctx, main, node.text, now, node.project ? node.text.slice(0, 160) : undefined);
  await putMap(ctx.db, row, linkChannel(row.map, node.id, id, now));
  return {id, made: true, fresh: true, ...url};
}

// A source handed in or asked for on a Map page (src/proto/shell/mapPage.ts): it opens in a channel, never on the main
// session. A source that is a line of the map opens that line's channel, as pressing the line does. Any other gets a
// channel of its own. add: it also becomes a line at the end of the map. A link the learner pasted is asked about first
// (the docked prompt: "Add it to the map" or "Just open it"), so it lands there only on their yes; mine: the line is then
// their own find. With add left out (what the tutor opened) it goes on the map. The address sent back is the one given, so the channel's first message hands in exactly what was asked for (a video at its time).
export const openSource = mutation({
  args: {boardId: v.id('whiteboards'), url: v.string(), title: v.optional(v.string()), mine: v.optional(v.boolean()), add: v.optional(v.boolean())},
  handler: async (ctx, {boardId, url, title, mine: theirs, add = true}): Promise<Opened> => {
    const main = await mine(ctx, boardId), link = linkOf(url);
    if ((await roleOf(ctx.db, main)).role !== 'main') throw new Error('Only a main session opens channels.');
    if (!link) throw new Error('That address is not a public https one.');
    const row = await rowOf(ctx.db, boardId), line = row && lineOfSource(row.map, link.url);
    if (row && line && line.state !== 'cut') return {...await channelOf(ctx, main, row, line), url};
    // the same source handed in again goes back to the channel it already has, on the map or not
    for (const b of main.groupId ? await ctx.db.query('whiteboards').withIndex('by_group', q => q.eq('groupId', main.groupId)).collect() : []) {
      const held = b._id !== main._id && !b.aim ? await sourceIn(ctx.db, b._id) : undefined;
      if (held && sourceOf(held.url) === sourceOf(link.url)) return {id: b._id, made: false, fresh: await unopened(ctx, b._id), url};
    }
    const u = new URL(link.url), name = (title ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) || (u.hostname.replace(/^www\./, '') + u.pathname).slice(0, 80);
    // (named by its address until its source is read: the app then gives it the source's title, App.tsx BoardHost)
    const now = Date.now(), id = await newChannel(ctx, main, name, now, undefined, !!title);
    // a link they chose to add is their own find (one press takes it off again, `unadopt`); a source they cut stays cut,
    // so its channel stays off the map
    const next = row && add && adoptChannel(row.map, {text: name, url: link.url}, id, now, !!theirs);
    if (row && next && next !== row.map) await putMap(ctx.db, row, next);
    return {id, made: true, fresh: true, url};
  },
});

/** Whether a channel was never opened: it holds no message and no source (just made, or made and left before its board
 *  was on screen). Its opening is then the app's to do. A channel that holds its opening and nothing after it (left
 *  before its source was read) is not this: the chat itself picks that up from the stored message the next time it is on
 *  screen (Board.tsx, the hand-in left unread), which is the one place a cut-off opening is repaired. */
async function unopened(ctx: MutationCtx, boardId: Id<'whiteboards'>) {
  for (const p of await ctx.db.query('panels').withIndex('by_board', q => q.eq('boardId', boardId)).collect()) {
    if (p.type !== 'chat') { if (typeof (p.state as {src?: unknown} | undefined)?.src === 'string') return false; continue; }
    if (await ctx.db.query('messages').withIndex('by_panel', q => q.eq('panelId', p._id)).first()) return false;
  }
  return true;
}

/** A new channel under a main session. The first one makes the group the main session heads; a group the main session
 *  was already in gets it as its head. */
async function newChannel(ctx: MutationCtx, main: Doc<'whiteboards'>, title: string, now: number, aim?: string, named = true) {
  let group = main.groupId ? await ctx.db.get(main.groupId) : null;
  if (group && !group.head) {
    // a group made by hand becomes a main session's only when the main session is its one member: its other members
    // would otherwise turn into channels without anyone asking
    const others = (await ctx.db.query('whiteboards').withIndex('by_group', q => q.eq('groupId', group!._id)).collect()).filter(b => b._id !== main._id);
    if (others.length) throw new Error('This whiteboard is in a group with others. Move it out of the group, then open the line again.');
    await ctx.db.patch(group._id, {head: main._id});
  }
  if (!group) {
    // the first channel: a group headed by the main session, which takes the main session's recorded steps with it
    // (groups.ts joining), as the sidebar and the tutor read a grouped whiteboard's steps from its group
    const id = await ctx.db.insert('groups', {userId: main.userId, name: main.title, tier: 'project', category: main.category ?? DEFAULT_MODES[0].id, createdAt: now, head: main._id, ...(main.plan && {plan: main.plan})});
    await ctx.db.patch(main._id, {groupId: id, tier: undefined, plan: undefined});
    group = (await ctx.db.get(id))!;
  }
  const groupId = group._id;
  return ctx.db.insert('whiteboards', {userId: main.userId, title, kind: 'wander', archived: false, layout: null, digestMd: '', createdAt: now, updatedAt: now,
    named, category: group.category, groupId, ...(aim && {aim})});
}

// "Start a project", pressed on the Map or taken from the tutor's offer: the project becomes a heading at the end of the
// map, in the learner's words. The app then opens its channel (openChannel), whose first screen is the project's small
// map beside its chat: the tutor drafts its steps there (map-channel.md). Returns the heading's id, or null when the
// map is full.
export const addProject = mutation({
  args: {boardId: v.id('whiteboards'), aim: v.string()},
  handler: async (ctx, {boardId, aim}): Promise<string | null> => {
    await mine(ctx, boardId);
    const row = await rowOf(ctx.db, boardId);
    if (!row) throw new Error('A project starts from a map.');
    const next = edit(row.map, {op: 'project', text: aim}, Date.now());
    if (next === row.map) return null;
    await putMap(ctx.db, row, next);
    return `n${next.seq}`;
  },
});

/** Whether the learner did anything on a whiteboard: wrote a message of their own there (not the address or the quiet
 *  message the app sends to open a channel), took a lesson on it, or spent a minute or more with a source. A channel they opened and left
 *  holds the tutor's brief of its source and nothing of theirs: the ideas that brief named were never met. */
export async function satIn(db: Db, boardId: Id<'whiteboards'>): Promise<boolean> {
  // (a lesson on it that he answered in or finished is time with the source too: a test can ask it straight after)
  for (const l of await db.query('lessons').withIndex('by_board', q => q.eq('boardId', boardId)).collect())
    if (Object.keys(l.answers ?? {}).length || (l.place as {done?: boolean} | undefined)?.done) return true;
  for (const p of await db.query('panels').withIndex('by_board', q => q.eq('boardId', boardId)).collect()) {
    if (p.type !== 'chat') { if (((p.state as {spent?: unknown} | undefined)?.spent as number) >= 60) return true; continue; }
    for (const m of await db.query('messages').withIndex('by_panel', q => q.eq('panelId', p._id)).order('desc').take(200))
      if (m.who === 'me' && !(m.meta as {quiet?: boolean} | undefined)?.quiet && m.text.trim() && !onlyLink(m.text)) return true;
  }
  return false;
}

// (A project channel made before projects were headings on the map has a goal line (aim) and no line of the map: nothing
// makes one any more, and the ones that exist open as they always did, with no small map.)
