// What the AI routes read and write. Internal only: the HTTP layer has already resolved the signed-in user.
import {v} from 'convex/values';
import {internalMutation, internalQuery, type MutationCtx, type QueryCtx} from '../_generated/server';
import type {Doc, Id} from '../_generated/dataModel';
import {boardNotes, memoryNotes, nowNotes, type BesidePanel, type Heard, type Idea, type MapView} from './boardContext';
import {IMAGE_TYPES, MAX_IMAGE} from './imageBytes';
import {schoolOf} from '../../src/proto/shell/connect';
import {planOf} from '../plans';
import {roleOf, rowOf, satIn, sittingsOf} from '../maps';
import {nodeOfBoard} from '../../src/proto/shell/map';
import {leftStanding, liftClosing} from '../../src/proto/shell/asks';
import {holdOf, type Provenance} from '../memory/graph';
import {ownedBy} from '../memory/mastery';
import {standingOf} from '../memory/checks';
import {fresh, type IdeaState} from '../memory/mastery';
import {metOf} from '../memory/sync';
import type {Item} from '../memory/items';
import type {Answer} from '../checks';
import {BANK, names, quiet} from '../../src/proto/shell/autoSkills';
import {PACKET_MAX, packetLines, type Attempt, type Packet, type PacketIdea} from './packet';
import type {LineIdea} from './practice';
import {ideaMark} from '../memory/ideaMark';

const learnerMd = async (ctx: QueryCtx, userId: Id<'users'>) =>
  (await ctx.db.query('profiles').withIndex('by_user', q => q.eq('userId', userId)).first())?.learnerMd ?? '';

export const learner = internalQuery({
  args: {userId: v.id('users')},
  handler: (ctx, {userId}) => learnerMd(ctx, userId),
});

// null when the panel is not this user's chat
export const chatContext = internalQuery({
  args: {userId: v.id('users'), panelId: v.string(), said: v.optional(v.string())},
  handler: async (ctx, {userId, panelId, said}) => {
    const id = ctx.db.normalizeId('panels', panelId);
    const panel = id && await ctx.db.get(id);
    if (!panel || panel.userId !== userId) return null;
    const board = await ctx.db.get(panel.boardId);
    if (!board || board.userId !== userId) return null;
    const subject = board.subjectId ? await ctx.db.get(board.subjectId) : null;
    // a panel that is on the board and not in its layout tree is hidden (src/proto/shell/dock.ts)
    const keys = (t: unknown): number[] => typeof t === 'number' ? [t] : t && typeof t === 'object' ? [...keys((t as {a: unknown}).a), ...keys((t as {b: unknown}).b)] : [];
    const tree = (board.layout as {tree?: unknown} | undefined)?.tree;
    const all = await ctx.db.query('panels').withIndex('by_board', q => q.eq('boardId', board._id)).collect();
    const onScreen = new Set(tree === undefined || tree === null ? all.map(p => (p.state as {key: number}).key) : keys(tree));
    const beside: BesidePanel[] = await Promise.all(all
      .filter(p => p._id !== panel._id).map(async p => {
        const state = p.state as Omit<BesidePanel, 'type'>, hidden = !onScreen.has((p.state as {key: number}).key);
        // a video the learner is in: what its captions say around their second (captions.ts), or that it has none
        const kept = p.type === 'youtube' && state.src && state.now !== undefined && !hidden
          ? await ctx.db.query('captions').withIndex('by_video', q => q.eq('videoId', state.src!)).first() : null;
        const heard: Heard | undefined = kept ? (kept.none ? 'none' : {cues: kept.cues, auto: kept.auto}) : undefined;
        return {type: p.type, ...state, hidden, ...(heard && {heard})};
      }));
    // a chat that makes a test is told the account's connected school site, and what it has saved so far
    let builder: {school?: string; sources: {title: string; kind: 'material' | 'paper'; words: number; url?: string}[]} | undefined;
    if (board.purpose === 'test') {
      const profile = await ctx.db.query('profiles').withIndex('by_user', q => q.eq('userId', userId)).first();
      const school = schoolOf(profile);
      const rows = (await ctx.db.query('gathered').withIndex('by_board', q => q.eq('boardId', board._id)).collect()).sort((a, b) => a.addedAt - b.addedAt);
      builder = {...(school && {school}), sources: rows.map(({title, kind, words, url}) => ({title, kind, words, ...(url && {url})}))};
    }
    // the ideas saved from this main session and its channels, each seen or the learner's own, with where it first came
    // up and the learner's own words on it (the newest ideas only: a row carries its embedding)
    const ideas: Idea[] = [];
    const from = new Map<string, string>([[board._id, board.title]]);
    const group = board.groupId && await ctx.db.get(board.groupId);
    if (group && (group.head || board.aim)) for (const b of await ctx.db.query('whiteboards').withIndex('by_group', q => q.eq('groupId', group._id)).collect()) from.set(b._id, b.title);
    // An idea is "only seen" where the learner sat: it is saved from every answer, and a channel they opened and left holds
    // only the tutor's brief of its source. Passed on as seen, those were credited to them ("you also met JEPA", from a talk
    // they never played), so an idea counts as seen only from a whiteboard they wrote on or spent a minute with a source on.
    const sat = new Map<string, Promise<boolean>>();
    const satOn = (b: Id<'whiteboards'>) => sat.get(b) ?? sat.set(b, satIn(ctx.db, b)).get(b)!;
    // a main session is told its Map; a channel is told its main session's, and the line it was opened for
    const where = await roleOf(ctx.db, board);
    const recent = await ctx.db.query('nodes').withIndex('by_user', q => q.eq('userId', userId)).order('desc').take(120);
    // (in a channel the learner packet stands in place of this list: how they did on this line's ideas, not every idea met)
    for (const n of where.role === 'channel' ? [] : recent) {
      const prov = (n.provenance as Provenance[]).filter(p => p?.boardId && from.has(p.boardId));
      if (!prov.length) continue;
      const firm = (await ctx.db.query('mastery').withIndex('by_node', q => q.eq('nodeId', n._id)).collect()).some(ownedBy);  // his by answers, as the Graph page reads it
      const hold = holdOf(n.provenance, firm), here = hold === 'yours' ? prov : (await Promise.all(prov.map(async p => (await satOn(p.boardId as Id<'whiteboards'>) ? [p] : [])))).flat();
      if (!here.length) continue;
      const first = [...here].sort((a, b) => a.at - b.at)[0];
      const saidId = prov.flatMap(p => p.said ?? []).map(id => ctx.db.normalizeId('messages', id)).find(Boolean);
      const said = saidId ? await ctx.db.get(saidId) : null;
      ideas.push({name: n.name, hold, aliases: n.aliases, ...(first.boardId !== board._id && {from: from.get(first.boardId)}),
        ...(said?.who === 'me' && said.userId === userId && {words: said.text})});
    }
    const packet = packetLines(await packetOf(ctx, userId, board._id, new Set(from.keys()), recent, where.role === 'channel', said));
    const mainMap = where.role === 'main' ? (await rowOf(ctx.db, board._id))?.map ?? null : null;
    const map: MapView | undefined = where.role === 'main' ? {role: 'main', map: mainMap, ...(mainMap && {sittings: await sittingsOf(ctx.db, board, mainMap)})}
      : where.role === 'channel' ? await channelView(ctx, where.head, board._id) : undefined;
    return {panelId: panel._id, boardId: board._id, kind: board.kind, ...(map && {role: map.role}), ...(subject && {outlineMd: subject.planMd}), boardMd: boardNotes(board.contextMd, beside, await planOf(ctx.db, board), map), nowMd: nowNotes(beside, map), memoryMd: memoryNotes({learnerMd: await learnerMd(ctx, userId), digestMd: board.digestMd, ideas, map, packet}), maps: map?.role === 'main', mapped: !!mainMap, claudeSession: board.claudeSession?.id, ...(builder && {builder})};
  },
});

/** The learner packet's facts (packet.ts), read from the ledger. scope: this whiteboard and the others of its map.
 *  line: in a channel, block 3 lists the ideas saved from this whiteboard; anywhere, the ideas their message names. */
async function packetOf(ctx: QueryCtx, userId: Id<'users'>, boardId: Id<'whiteboards'>, scope: Set<string>, recent: Doc<'nodes'>[], line: boolean, said?: string): Promise<Packet> {
  const now = Date.now(), inScope = recent.filter(n => (n.provenance as Provenance[]).some(p => p?.boardId && scope.has(p.boardId)));
  const named = said?.trim() ? inScope.filter(n => names(said, n)) : [];
  const here = line ? inScope.filter(n => (n.provenance as Provenance[]).some(p => p?.boardId === boardId)) : [];
  const picked = [...new Set([...named, ...here])].slice(0, PACKET_MAX.ideas);
  const needed: Doc<'nodes'>[] = [];
  for (const n of picked) for (const e of await ctx.db.query('edges').withIndex('by_from', q => q.eq('from', n._id)).collect()) {
    const to = e.kind === 'requires' && needed.length < PACKET_MAX.needed && !picked.some(x => x._id === e.to) && !needed.some(x => x._id === e.to) ? await ctx.db.get(e.to) : null;
    if (to && to.userId === userId) needed.push(to);
  }
  const ideaOf = async (n: Doc<'nodes'>, isNeeded: boolean): Promise<PacketIdea> => {
    const row = await ctx.db.query('mastery').withIndex('by_node', q => q.eq('nodeId', n._id)).first(), met = metOf(n);
    const {_id, _creationTime, userId: _u, nodeId: _n, taskId: _t, ...stored} = row ?? ({} as Doc<'mastery'>);
    const s: IdeaState = {...fresh(met), ...(row ? stored : {})};
    const saidId = (n.provenance as Provenance[]).flatMap(p => p.said ?? []).map(id => ctx.db.normalizeId('messages', id)).find(Boolean), own = saidId ? await ctx.db.get(saidId) : null;
    const missed = s.last === 'wrong' ? (await ctx.db.query('checkItems').withIndex('by_node', q => q.eq('nodeId', n._id)).order('desc').take(12)).find(i => (i.answer as Answer | undefined)?.result === 'wrong') : undefined;
    const choice = missed ? (missed.item as Item).choices?.[(missed.answer as Answer).pick ?? -1] : undefined;
    const mixedId = choice?.confuses ? ctx.db.normalizeId('nodes', choice.confuses) : null, mixed = mixedId ? await ctx.db.get(mixedId) : null;
    const st = standingOf(s, now);
    return {name: n.name, met, asked: s.asked, right: s.coldRight, typed: s.typed, last: s.last, ...(s.askedAt !== undefined && {lastAt: s.askedAt}),
      ...(own?.who === 'me' && own.userId === userId && {words: own.text}), ...(choice && {picked: choice.text}), ...(mixed && mixed.userId === userId && {mixed: mixed.name}),
      ...((st === 'missed' || st === 'due') && {due: true}), ...(isNeeded && {needed: true})};
  };
  const ideas = [...await Promise.all(picked.map(n => ideaOf(n, false))), ...await Promise.all(needed.map(n => ideaOf(n, true)))];
  const attempts: Attempt[] = [];
  // (newest answer first: an item may be written long before it is answered, so the order is the answer's, not the item's)
  const answeredItems = (await ctx.db.query('checkItems').withIndex('by_user', q => q.eq('userId', userId)).order('desc').take(120)).filter(i => i.answer).sort((x, y) => (y.answer as Answer).at - (x.answer as Answer).at);
  for (const i of answeredItems) {
    const a = i.answer as Answer | undefined, item = i.item as Item | undefined;
    if (attempts.length >= PACKET_MAX.attempts) break;
    if (!a || !item || !i.boardId || !scope.has(i.boardId) || a.result === 'skip' || a.result === 'cant' || a.remark === 'bad' || a.remark === 'aided' || a.remark === 'slip') continue;
    attempts.push({at: a.at, idea: (await ctx.db.get(i.nodeId))?.name ?? 'an idea', stem: item.stem, result: a.remark === 'self' ? 'right' : a.result, form: item.form, ...(a.said && {said: a.said}), ...(a.remark === 'self' && {self: true})});
  }
  const wrong: Packet['wrong'] = [];
  for (const m of await ctx.db.query('misconceptions').withIndex('by_user', q => q.eq('userId', userId)).collect()) {
    const n = !m.resolved && m.nodeId && wrong.length < PACKET_MAX.wrong ? await ctx.db.get(m.nodeId) : null;
    if (n && (n.provenance as Provenance[]).some(p => p?.boardId && scope.has(p.boardId))) wrong.push({idea: n.name, text: m.text});
  }
  // the line's own ideas and their things, with the marks his map shows (a channel only)
  const onLine: LineIdea[] = [];
  if (here.length) {
    const marks = async (id: Id<'nodes'>) => ideaMark(await ctx.db.query('mastery').withIndex('by_node', q => q.eq('nodeId', id)).order('desc').first(), now);
    for (const n of here.filter(x => !x.retired && (!x.parentId || !here.some(y => y._id === x.parentId))).slice(0, 8)) {
      const things = await ctx.db.query('nodes').withIndex('by_parent', q => q.eq('parentId', n._id)).collect();
      onLine.push({name: n.name, ...await marks(n._id), things: await Promise.all(things.filter(t => !t.retired).slice(0, 4).map(async t => ({name: t.name, ...await marks(t._id)})))});
    }
  }
  const shown = (await ctx.db.query('offers').withIndex('by_user', q => q.eq('userId', userId).gt('at', now - 30 * 86_400_000)).collect()).map(({key, skill, at, end}) => ({key, skill, at, ...(end && {end})}));
  return {ideas, attempts, wrong, quiet: quiet(shown, now).map(id => BANK.find(s => s.id === id)?.header ?? id), ...(onLine.length && {line: onLine})};
}

async function channelView(ctx: QueryCtx, head: Doc<'whiteboards'>, boardId: Id<'whiteboards'>): Promise<MapView> {
  const map = (await rowOf(ctx.db, head._id))?.map ?? null, at = map && nodeOfBoard(map, boardId);
  const board = await ctx.db.get(boardId);
  return {role: 'channel', head: head.title, map, ...(at && {on: {id: at.node.id, text: at.node.text, path: at.path.map(p => p.text), ...(at.node.project && {project: true})}}), ...(board?.aim && {aim: board.aim})};
}

export const taskContext = internalQuery({
  args: {userId: v.id('users'), taskId: v.string()},
  handler: async (ctx, {userId, taskId}) => {
    const id = ctx.db.normalizeId('tasks', taskId);
    const task = id && await ctx.db.get(id);
    if (!task || task.userId !== userId) return null;
    const subject = await ctx.db.get(task.subjectId);
    const misses = (await ctx.db.query('evidence').withIndex('by_task', q => q.eq('taskId', task._id)).order('desc').take(40))
      .filter(e => e.result === 'wrong').slice(0, 5).map(e => ({item: e.item, thinking: e.thinking}));
    // a test made on a whiteboard: the paper that whiteboard holds is what its lessons were written from
    let paper: {title: string; src: string} | undefined;
    if (subject?.forBoard) for (const p of await ctx.db.query('panels').withIndex('by_board', q => q.eq('boardId', subject.forBoard!)).collect()) {
      const st = p.state as {src?: unknown; title?: unknown} | null;
      if (p.type === 'doc' && typeof st?.src === 'string' && st.src) { paper = {title: typeof st.title === 'string' ? st.title : 'Paper', src: st.src}; break; }
    }
    return {goal: subject?.goal ?? '', title: task.title, question: task.question, atom: task.atom, misses, paper};
  },
});

// The answer as rows of the thread. A question or offer it ended on (the session's ask_learner and offer_learner) is a
// row of its own after it, stored here and nowhere else: a page reloaded or left mid-answer finds it on the box all the
// same. raw: the answer with the session's requests still in it. A stopped answer puts nothing up.
// An answer that ends on a question in its own words, and raised no card, has that question lifted onto the box the same
// way (asks.ts liftClosing): the stored text ends before it, and the question is the row after.
export async function storeReply(ctx: MutationCtx, {userId, panelId, boardId, raw, text, model, stopped}: {userId: Id<'users'>; panelId: Id<'panels'>; boardId: Id<'whiteboards'>; raw: string; text: string; model: string; stopped: boolean}) {
  const at = Date.now();
  await ctx.db.patch(boardId, {updatedAt: at});
  const standing = stopped ? [] : leftStanding(raw), lifted = stopped || standing.length ? null : liftClosing(raw, text);
  const id = await ctx.db.insert('messages', {userId, panelId, who: 'ai', text: lifted?.text ?? text, at, model, ...(stopped ? {meta: {stopped: true}} : {})});
  for (const [i, meta] of [...standing, ...(lifted ? [{asked: lifted.asked}] : [])].entries()) await ctx.db.insert('messages', {userId, panelId, who: 'ai', text: '', at: at + 1 + i, meta});
  return id;
}
export const saveReply = internalMutation({
  args: {userId: v.id('users'), panelId: v.id('panels'), boardId: v.id('whiteboards'), raw: v.string(), text: v.string(), model: v.string(), stopped: v.boolean()},
  handler: storeReply,
});

// An answer on its way (schema.ts turns). The row is the panel's one: a new turn takes it over, and an older turn ending
// late leaves a newer one's row alone.
export const turnStart = internalMutation({
  args: {userId: v.id('users'), panelId: v.id('panels')},
  handler: async (ctx, {userId, panelId}) => {
    const startedAt = Date.now();
    for (const t of await ctx.db.query('turns').withIndex('by_panel', q => q.eq('panelId', panelId)).collect()) await ctx.db.delete(t._id);
    await ctx.db.insert('turns', {userId, panelId, startedAt});
    return startedAt;
  },
});
export const turnEnd = internalMutation({
  args: {panelId: v.id('panels'), startedAt: v.number()},
  handler: async (ctx, {panelId, startedAt}) => {
    for (const t of await ctx.db.query('turns').withIndex('by_panel', q => q.eq('panelId', panelId)).collect()) if (t.startedAt === startedAt) await ctx.db.delete(t._id);
  },
});
/** Whether the answer that started then should halt: the learner pressed Stop on it (messages.ts stop). */
export const stopAsked = internalQuery({
  args: {panelId: v.id('panels'), startedAt: v.number()},
  // (a turn whose row is gone was taken over by a newer one on the same chat, Send now: it stops too)
  handler: async (ctx, {panelId, startedAt}) => { const mine = (await ctx.db.query('turns').withIndex('by_panel', q => q.eq('panelId', panelId)).collect()).find(t => t.startedAt === startedAt); return !mine || !!mine.stopAt; },
});

export const YT_SEARCHES_PER_DAY = 100;

// Counts one video search against today's limit (UTC day); false once the day's searches are used up.
export const countYtSearch = internalMutation({
  args: {userId: v.id('users')},
  handler: async (ctx, {userId}) => {
    const day = new Date().toISOString().slice(0, 10);
    const lim = await ctx.db.query('limits').withIndex('by_user_day', q => q.eq('userId', userId).eq('day', day)).unique();
    const used = lim?.ytSearches ?? 0;
    if (used >= YT_SEARCHES_PER_DAY) return false;
    if (lim) await ctx.db.patch(lim._id, {ytSearches: used + 1});
    else await ctx.db.insert('limits', {userId, day, builds: 0, uploadsBytes: 0, ytSearches: 1});
    return true;
  },
});

// Counts one image search (the tutor's show_images) against today's limit; false once the day's searches are used up.
export const IMG_SEARCHES_PER_DAY = 150;
export const countImgSearch = internalMutation({
  args: {userId: v.id('users')},
  handler: async (ctx, {userId}) => {
    const day = new Date().toISOString().slice(0, 10);
    const lim = await ctx.db.query('limits').withIndex('by_user_day', q => q.eq('userId', userId).eq('day', day)).unique();
    const used = lim?.imgSearches ?? 0;
    if (used >= IMG_SEARCHES_PER_DAY) return false;
    if (lim) await ctx.db.patch(lim._id, {imgSearches: used + 1});
    else await ctx.db.insert('limits', {userId, day, builds: 0, uploadsBytes: 0, imgSearches: 1});
    return true;
  },
});

// Counts one arXiv lookup (a reading list's papers) against today's limit; false once the day's lookups are used up.
export const PAPER_SEARCHES_PER_DAY = 100;
export const countPaperSearch = internalMutation({
  args: {userId: v.id('users')},
  handler: async (ctx, {userId}) => {
    const day = new Date().toISOString().slice(0, 10);
    const lim = await ctx.db.query('limits').withIndex('by_user_day', q => q.eq('userId', userId).eq('day', day)).unique();
    const used = lim?.paperSearches ?? 0;
    if (used >= PAPER_SEARCHES_PER_DAY) return false;
    if (lim) await ctx.db.patch(lim._id, {paperSearches: used + 1});
    else await ctx.db.insert('limits', {userId, day, builds: 0, uploadsBytes: 0, paperSearches: 1});
    return true;
  },
});

// whose whiteboard this is (the local bridge names a board, not a user, when its session asks for images)
export const boardOwner = internalQuery({
  args: {boardId: v.string()},
  handler: async (ctx, {boardId}) => { const id = ctx.db.normalizeId('whiteboards', boardId); return id ? (await ctx.db.get(id))?.userId ?? null : null; },
});

// the storage ids among these that are this user's own uploads, with their type: a chat may only send images its sender uploaded
export const ownedImages = internalQuery({
  args: {userId: v.id('users'), ids: v.array(v.string())},
  handler: async (ctx, {userId, ids}) => {
    const out: {id: Id<'_storage'>; mediaType: string}[] = [];
    for (const raw of ids.slice(0, 8)) {
      const id = ctx.db.system.normalizeId('_storage', raw);
      if (!id) continue;
      const row = await ctx.db.query('files').withIndex('by_storage', q => q.eq('storageId', id)).unique();
      const meta = row?.userId === userId ? await ctx.db.system.get(id) : null;
      if (meta && IMAGE_TYPES.includes(meta.contentType ?? '') && meta.size <= MAX_IMAGE) out.push({id, mediaType: meta.contentType!});
    }
    return out;
  },
});
