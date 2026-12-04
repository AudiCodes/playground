import {dropBoardClips} from './clips';
import {internal} from './_generated/api';
import {v} from 'convex/values';
import {mutation, query} from './_generated/server';
import type {MutationCtx, QueryCtx} from './_generated/server';
import type {Doc, Id} from './_generated/dataModel';
import {me, mine, msgId} from './lib';
import {modeFor} from './modes';
import {cleanContext} from './ai/boardContext';
import {planOf} from './plans';
import {leave} from './groups';
import {hasNotes, notedMarks} from './notes';
import {noteSitting} from './maps';
import {isBlank} from '../src/proto/shell/blank';
import {used} from '../src/proto/shell/draft';
import {waylines} from '../src/proto/shell/map';

// the shell's pane kinds vs the stored panel types
const toType = {chat: 'chat', video: 'youtube', sketch: 'sketch', doc: 'doc', code: 'code', web: 'web', vscode: 'vscode', reading: 'reading', brief: 'brief', post: 'post', map: 'map'} as const;
type Kind = keyof typeof toType;
const toKind = (t: Doc<'panels'>['type']): Kind | null => t === 'youtube' ? 'video' : t === 'empty' ? null : t;

// a chat row as the shell holds it: `id` is the client's stable id (meta.cid), or the row id for a row the server wrote
type Msg = {id?: string; who: 'me' | 'ai'; text: string; at?: number; model?: string; plan?: string} & Record<string, unknown>;
const toMsg = (m: Doc<'messages'>): Msg => {
  const {noAt, cid: _, ...flags} = (m.meta ?? {}) as Record<string, unknown>;
  return {id: msgId(m), who: m.who, text: m.text, ...(noAt ? {} : {at: m.at}), ...(m.model && {model: m.model}), ...(m.plan && {plan: m.plan}), ...flags};
};

/** A draft: a whiteboard nothing was done on (draft.ts used), judged from the row, its stored panels, whether any chat on
 *  it holds a message, and what was made from it. The panels are read only when the row alone does not settle it. */
async function isDraft(ctx: QueryCtx, board: Doc<'whiteboards'>, panels?: Doc<'panels'>[]): Promise<boolean> {
  if (used(board, [], 0)) return false;
  panels ??= await ctx.db.query('panels').withIndex('by_board', q => q.eq('boardId', board._id)).collect();
  if (used(board, panels, 0)) return false;
  for (const p of panels) if (await ctx.db.query('messages').withIndex('by_panel', q => q.eq('panelId', p._id)).first()) return false;
  const made = await ctx.db.query('subjects').withIndex('by_board', q => q.eq('forBoard', board._id)).first()
    ?? await ctx.db.query('clips').withIndex('by_board', q => q.eq('boardId', board._id)).first()
    ?? await ctx.db.query('gathered').withIndex('by_board', q => q.eq('boardId', board._id)).first();
  return !made;
}

export const listLoose = query({
  args: {},
  handler: async ctx => {
    const userId = await me(ctx);
    const all = await ctx.db.query('whiteboards').withIndex('by_user', q => q.eq('userId', userId)).order('desc').collect();
    // plan: the one the whiteboard shows, which for a member of a group is its group's (plans.ts)
    // blank: made and never used, by what is stored on it (blank.ts). Panels are read only for a row whose times never moved.
    // draft: nothing was done on it (draft.ts), so the shell lists it nowhere. A blank row that is not a draft is one the
    // learner kept by hand (named, pinned, in a group) or a test's chat.
    return Promise.all(all.filter(b => !b.subjectId).map(async board => {
      const {layout: _, digestMd: __, plan: ___, ...b} = board, plan = await planOf(ctx.db, board);
      const settled = used(board, [], 0), timeless = board.createdAt === board.updatedAt;
      const panels = settled && !timeless ? [] : await ctx.db.query('panels').withIndex('by_board', q => q.eq('boardId', board._id)).collect();
      const blank = timeless && isBlank(board, panels.map(p => p.type));
      const draft = !settled && await isDraft(ctx, board, panels);
      return {...b, ...(plan && {plan}), ...(blank && {blank}), ...(draft && {draft})};
    }));
  },
});

// one whiteboard with its panels and their threads, in the shell's BoardState shape
export const get = query({
  args: {id: v.id('whiteboards')},
  handler: async (ctx, {id}) => {
    const b = await ctx.db.get(id);
    if (!b || b.userId !== await me(ctx)) return null;  // deleted while open: the shell moves away, so no throw
    const panels = await ctx.db.query('panels').withIndex('by_board', q => q.eq('boardId', id)).collect();
    const panes = await Promise.all(panels.map(async p => {
      const {key, ...rest} = p.state as {key: number};
      const msgs = p.type === 'chat'
        ? (await ctx.db.query('messages').withIndex('by_panel', q => q.eq('panelId', p._id)).collect()).map(toMsg)
        : undefined;
      return {id: key, kind: toKind(p.type), ...rest, ...(msgs && {msgs}), panelId: p._id};
    }));
    return {board: b, tree: b.layout?.tree ?? null, panes};
  },
});

export const create = mutation({
  // named: made with a name of its own (from a lesson, a plan link, the Graph page), so it is never a draft
  args: {subjectId: v.optional(v.id('subjects')), title: v.string(), category: v.optional(v.string()), purpose: v.optional(v.literal('test')), named: v.optional(v.literal(true))},
  handler: async (ctx, {subjectId, title, category, purpose, named}) => {
    const userId = await me(ctx);
    if (subjectId) await mine(ctx, subjectId);
    const now = Date.now();
    return ctx.db.insert('whiteboards', {userId, subjectId, title, kind: 'wander', archived: false, layout: null, digestMd: '', createdAt: now, updatedAt: now, ...(named && {named}),
      ...(!subjectId && {category: await modeFor(ctx, userId, category), ...(purpose && {purpose})})});
  },
});

export const update = mutation({
  args: {id: v.id('whiteboards'), title: v.optional(v.string()), named: v.optional(v.boolean()), archived: v.optional(v.boolean()),
    updatedAt: v.optional(v.number()), digestMd: v.optional(v.string()), kind: v.optional(v.union(v.literal('wander'), v.literal('guided'))), contextMd: v.optional(v.string()),
    claudeSession: v.optional(v.union(v.null(), v.object({id: v.string(), title: v.string()}))),  // null detaches
    // 'project': pinned; 'done': a pin marked complete; null: an ordinary whiteboard again. 'chat' is only ever read (schema.ts)
    tier: v.optional(v.union(v.null(), v.literal('project'), v.literal('done')))},
  handler: async (ctx, {id, contextMd, claudeSession, tier, ...patch}) => {
    const b = await mine(ctx, id);
    if (tier !== undefined && b.groupId) throw new Error('A whiteboard in a group is pinned with its group.');
    if (claudeSession && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(claudeSession.id)) throw new Error('That is not a Claude Code session id.');
    await ctx.db.patch(id, {
      ...patch,
      ...(contextMd !== undefined && {contextMd: cleanContext(contextMd)}),
      ...(tier !== undefined && {tier: tier ?? undefined}),
      ...(claudeSession !== undefined && {claudeSession: claudeSession ? {id: claudeSession.id, title: claudeSession.title.slice(0, 120)} : undefined}),
    });
  },
});

const pane = v.object({
  id: v.number(),
  kind: v.union(v.literal('chat'), v.literal('video'), v.literal('sketch'), v.literal('doc'), v.literal('code'), v.literal('web'), v.literal('vscode'), v.literal('reading'), v.literal('brief'), v.literal('post'), v.literal('map'), v.null()),
  file: v.optional(v.string()), read: v.optional(v.boolean()),  // a code panel: the open file, relative to its folder (src); read: shown as a page
  src: v.optional(v.string()), title: v.optional(v.string()), asked: v.optional(v.string()), ink: v.optional(v.string()),
  tabs: v.optional(v.array(v.object({src: v.string(), title: v.optional(v.string())}))), tab: v.optional(v.number()),  // a browser panel: its open tabs and which one shows (src and title mirror that one)
  notes: v.optional(v.array(v.object({id: v.string(), x: v.number(), y: v.number(), text: v.string(), w: v.optional(v.number())}))),  // typed text on a sketch
  // highlights with notes on this panel (src/proto/shell/markdata.ts): a passage of a paper or a chat message, or a sketch note
  marks: v.optional(v.array(v.object({id: v.string(), on: v.string(), quote: v.string(), nth: v.optional(v.number()), note: v.string(), at: v.number(), color: v.optional(v.string()),
    // made in a chat beside a video: the video and the second it was at (src/proto/shell/markdata.ts stampVideo)
    video: v.optional(v.object({src: v.string(), t: v.number()}))}))),
  // a sketch's ink as strokes (points packed into a string, see src/proto/shell/inkspace.ts), the part of it the panel shows, and
  // where a drawing from before strokes existed (ink, one picture) sits
  strokes: v.optional(v.array(v.object({id: v.string(), w: v.number(), d: v.string()}))),
  view: v.optional(v.object({x: v.number(), y: v.number(), z: v.number()})),
  // a sketch on the Excalidraw editor (src/proto/shell/sketchScene.ts): its whole scene as one JSON string (images are in file
  // storage, never inline), the text typed into it for the tutor's view of the whiteboard, and drawings asked for and not drawn yet.
  // strokes, notes, ink and inkAt are how a sketch was stored before; they stay on an old sketch until it is first changed.
  scene: v.optional(v.string()),
  typed: v.optional(v.array(v.object({id: v.string(), text: v.string()}))),
  draw: v.optional(v.array(v.object({
    n: v.number(), replace: v.optional(v.boolean()), prose: v.optional(v.boolean()),
    spec: v.object({
      title: v.optional(v.string()), direction: v.union(v.literal('down'), v.literal('right'), v.literal('ring')),
      nodes: v.array(v.object({id: v.string(), label: v.string(), role: v.string()})),
      edges: v.array(v.object({from: v.string(), to: v.string(), label: v.optional(v.string())})),
      groups: v.optional(v.array(v.object({id: v.string(), label: v.string(), nodes: v.array(v.string())}))),
    }),
  }))),
  inkAt: v.optional(v.object({x: v.number(), y: v.number()})),
  at: v.optional(v.number()), chapters: v.optional(v.array(v.object({t: v.number(), title: v.string()}))),  // a video: the second it opens at, and its chapters
  // a video or a paper: where the learner is in it (the second playing, the page in view) and the seconds they have spent with it,
  // so the tutor can answer "what does he mean here" and knows whether they have had the source (convex/ai/boardContext.ts)
  now: v.optional(v.number()), spent: v.optional(v.number()),
  // a video: tutor mode is on (src/proto/shell/videoTutor.ts): it stops at each chapter end for one question
  tutor: v.optional(v.boolean()),
  effort: v.optional(v.union(v.literal('low'), v.literal('medium'), v.literal('high'))),  // a chat: how hard its model thinks (/effort); none is the model's own default
  under: v.optional(v.number()), first: v.optional(v.string()),  // a side chat: the chat panel it belongs to, and the question it opens with until that is sent
  // a reading list (convex/ai/reading.ts ReadingList): the topic, and what arXiv and YouTube turned up for it. A source
  // that has not answered is absent, and the panel asks it again
  reading: v.optional(v.object({
    topic: v.string(),
    papers: v.optional(v.array(v.object({arxivId: v.string(), title: v.string(), authors: v.array(v.string()), published: v.string(), summary: v.string()}))),
    videos: v.optional(v.array(v.object({id: v.string(), title: v.string(), channel: v.string(), length: v.optional(v.string()), published: v.optional(v.string())}))),
  })),
  // a post on X (convex/ai/handIn.ts Post): its author and words as X's public embed gave them; src is its address
  post: v.optional(v.object({by: v.string(), handle: v.string(), text: v.string(), date: v.optional(v.string())})),
  noFrame: v.optional(v.boolean()),  // a page whose site refuses to be shown inside another page: the panel links out instead of framing it
  step: v.optional(v.boolean()),  // a Code panel that is its channel's code step (code.ts), not a folder on the Mac
  pdf: v.optional(v.string()),  // a document from the web: this app's own stored copy of it as a PDF, which the reader draws
  cleared: v.optional(v.number()),  // a chat: how many times /clear emptied it, so its local Claude session starts over each time
  cards: v.optional(v.array(v.any())),  // a chat: the cards his own acts raised and he has not answered (asks.ts cardsKept)
  msgs: v.optional(v.array(v.any())),  // sent only for a pane whose thread changed
  panelId: v.optional(v.id('panels')),
  live: v.optional(v.any()),  // server-owned (panels.patchState); echoed back by the client and ignored here
});

// upsert a client thread into the stored one. Rows the snapshot does not mention stay: an AI reply the server wrote
// after the client last read must survive a stale save. Removing a row is messages.remove, never an omission, and the
// ids it removed (panels.deletedCids) are skipped here, so a stale snapshot cannot bring them back.
async function mergeThread(ctx: MutationCtx, userId: Id<'users'>, panelId: Id<'panels'>, gone: string[], msgs: Msg[]) {
  const have = new Map((await ctx.db.query('messages').withIndex('by_panel', q => q.eq('panelId', panelId)).collect()).map(m => [msgId(m), m]));
  const skip = new Set(gone);
  for (const {id, who, text, at, model, plan, ...flags} of msgs) {
    if (typeof id !== 'string' || !id) throw new Error('Every message needs an id');
    if (skip.has(id)) continue;
    const old = have.get(id);
    const meta = {...flags, cid: old ? old.meta?.cid : id, ...(typeof at !== 'number' && {noAt: true})};
    if (meta.cid === undefined) delete meta.cid;
    const body = {who, text, model, plan, meta: Object.keys(meta).length ? meta : undefined};
    if (!old) have.set(id, (await ctx.db.get(await ctx.db.insert('messages', {userId, panelId, at: Date.now(), ...body})))!);
    else if (JSON.stringify([old.who, old.text, old.model, old.plan, old.meta]) !== JSON.stringify([who, text, model, plan, body.meta])) await ctx.db.patch(old._id, body);
  }
}

// the whole board as the shell edits it: layout tree plus panes, reconciled against the stored panels
export const save = mutation({
  args: {id: v.id('whiteboards'), tree: v.any(), panes: v.array(pane)},
  handler: async (ctx, {id, tree, panes}) => {
    const b = await mine(ctx, id);
    const userId = b.userId;
    const have = await ctx.db.query('panels').withIndex('by_board', q => q.eq('boardId', id)).collect();
    const byKey = new Map(have.map(p => [(p.state as {key: number}).key, p]));
    // whether this save wrote anything: a channel's sitting (noteSitting) can only have moved when it did
    let wrote = false;
    for (const p of have) if (!panes.some(x => x.id === (p.state as {key: number}).key)) { await deletePanel(ctx, p._id); wrote = true; }
    for (const [order, {id: key, kind, msgs, panelId: _, live: __, ...rest}] of panes.entries()) {
      const old = byKey.get(key);
      const live = (old?.state as {live?: unknown} | undefined)?.live;
      const state = {key, ...rest, ...(live !== undefined && {live})}, type = kind ? toType[kind] : 'empty';
      let panelId = old?._id;
      const noted = hasNotes(state);
      if (!old) { panelId = await ctx.db.insert('panels', {userId, boardId: id, type, state, order, noted}); wrote = true; }
      else if (old.type !== type || old.order !== order || old.noted !== noted || JSON.stringify(old.state) !== JSON.stringify(state)) { await ctx.db.patch(old._id, {type, state, order, noted}); wrote = true; }
      if (msgs) { await mergeThread(ctx, userId, panelId!, old?.deletedCids ?? [], msgs as Msg[]); wrote = true; }
    }
    if (JSON.stringify(b.layout?.tree) !== JSON.stringify(tree)) await ctx.db.patch(id, {layout: {tree}});
    if (b.groupId && wrote) await noteSitting(ctx, b);
  },
});

async function deletePanel(ctx: MutationCtx, id: Id<'panels'>) {
  for (const m of await ctx.db.query('messages').withIndex('by_panel', q => q.eq('panelId', id)).collect()) await ctx.db.delete(m._id);
  await ctx.db.delete(id);
}

export async function removeBoard(ctx: MutationCtx, id: Id<'whiteboards'>) {
  const board = await ctx.db.get(id);
  if (board) await leave(ctx, board, true);  // the last whiteboard of a group takes the group with it
  await dropBoardClips(ctx, id);  // the videos made on it, with their audio
  // the tests made on this whiteboard go with it: each is a task set of its own (tests.ts), purged like a removed subject
  for (const t of await ctx.db.query('subjects').withIndex('by_board', q => q.eq('forBoard', id)).collect()) {
    await ctx.db.delete(t._id);
    await ctx.scheduler.runAfter(0, internal.subjects.purgeSubject, {userId: t.userId, id: t._id});
  }
  for (const g of await ctx.db.query('gathered').withIndex('by_board', q => q.eq('boardId', id)).collect()) await ctx.db.delete(g._id);  // what a builder chat gathered here
  for (const b of await ctx.db.query('briefs').withIndex('by_board', q => q.eq('boardId', id)).collect()) await ctx.db.delete(b._id);
  for (const m of await ctx.db.query('maps').withIndex('by_board', q => q.eq('boardId', id)).collect()) await ctx.db.delete(m._id);
  for (const p of await ctx.db.query('panels').withIndex('by_board', q => q.eq('boardId', id)).collect()) await deletePanel(ctx, p._id);
  await ctx.db.delete(id);
}

// Removes the whiteboards among these that are still drafts, and says how many went. The rule is asked again here, from
// what is stored now: a whiteboard that was used since the page last heard (a message on its way, another window) stays.
export const discard = mutation({
  args: {ids: v.array(v.id('whiteboards'))},
  handler: async (ctx, {ids}) => {
    const userId = await me(ctx);
    let gone = 0;
    for (const id of ids.slice(0, DISCARD_MAX)) {
      const board = await ctx.db.get(id);
      if (!board || board.userId !== userId || !await isDraft(ctx, board)) continue;
      await removeBoard(ctx, id);
      gone++;
    }
    return gone;
  },
});
export const DISCARD_MAX = 50;

/** The channels of a main session: the other whiteboards of the group it heads. None for any other whiteboard. */
async function channelsOf(db: QueryCtx['db'], board: Doc<'whiteboards'>): Promise<Doc<'whiteboards'>[]> {
  const group = board.groupId && await db.get(board.groupId);
  if (!group || group.head !== board._id) return [];
  return (await db.query('whiteboards').withIndex('by_group', q => q.eq('groupId', group._id)).collect()).filter(b => b._id !== board._id && b.userId === board.userId);
}

/** Deleting a whiteboard as the learner asks for it. A main session goes with everything in it: its map and every
 *  channel opened from it, each with its chats, sources and notes, so none is left behind in the sidebar as a
 *  whiteboard of its own. A channel or a plain whiteboard goes alone, as before. */
export async function removeWhole(ctx: MutationCtx, id: Id<'whiteboards'>) {
  const board = await ctx.db.get(id);
  if (!board) return;
  for (const c of await channelsOf(ctx.db, board)) await removeBoard(ctx, c._id);
  await removeBoard(ctx, id);
}

export const remove = mutation({
  args: {id: v.id('whiteboards')},
  handler: async (ctx, {id}) => { await mine(ctx, id); await removeWhole(ctx, id); },
});

// What deleting a main session takes with it, for the question asked first: whether it has a map and how many lines,
// its channels, and the notes taken on it and in them. Null for a whiteboard that is not a main session with a map or
// channels: that one is deleted alone.
export const losing = query({
  args: {id: v.id('whiteboards')},
  handler: async (ctx, {id}): Promise<{lines: number; channels: number; notes: number; highlights: number} | null> => {
    const board = await ctx.db.get(id);
    if (!board || board.userId !== await me(ctx)) return null;
    const channels = await channelsOf(ctx.db, board), map = (await ctx.db.query('maps').withIndex('by_board', q => q.eq('boardId', id)).first())?.map;
    if (!map && !channels.length) return null;
    // (every panel is read: one not saved since `noted` was kept may hold a note, and a highlight with no note is lost too)
    let notes = 0, marks = 0;
    for (const b of [board, ...channels]) for (const p of await ctx.db.query('panels').withIndex('by_board', q => q.eq('boardId', b._id)).collect()) {
      notes += notedMarks(p.state).length; marks += ((p.state as {marks?: unknown[]} | null)?.marks ?? []).length;
    }
    return {lines: map ? waylines(map).lines.length : 0, channels: channels.length, notes, highlights: marks - notes};
  },
});
