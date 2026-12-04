// What the Graph page and the background extractor's sweep read.
import {v} from 'convex/values';
import {query} from '../_generated/server';
import type {Id} from '../_generated/dataModel';
import {me, msgId} from '../lib';
import {activityOf, unread} from './activity';
import {boardsOf, holdOf} from './graph';
import {comingBack, factsOf, ownedBy} from './mastery';

/** What the marks read off a mastery row (ideaMark.ts): the days with a right answer, the last answer, its next date,
 *  and the first and last right answers for a row written before the day count existed. */
const ansOf = (m: {coldRight?: number; rightDays?: number; last?: 'right' | 'partial' | 'wrong' | 'dontknow' | null; dueAt: number; firstRightAt?: number; lastRightAt?: number; lastAt: number; lessonRightAt?: number}) =>
  ({days: m.rightDays ?? 0, last: m.last ?? null, due: m.dueAt, ...(m.coldRight && {right: m.coldRight}), ...(m.firstRightAt && {first: m.firstRightAt}), ...(m.lastRightAt && {lastRight: m.lastRightAt}), ...(m.lessonRightAt && {lessonRight: m.lessonRightAt, lastAt: m.lastAt})});

const SWEEP = 20;
const LOOK = 40;  // whiteboards looked at, most recently used first: bounds what one query reads

// The learner's whole graph, lean: no embeddings, and a node's sources as whiteboard ids only. Titles are resolved in the
// shell from the lists it already holds, so this reruns when the graph changes and not on every message sent.
export const all = query({
  args: {},
  handler: async (ctx) => {
    const userId = await me(ctx);
    const nodes = await ctx.db.query('nodes').withIndex('by_user', (q) => q.eq('userId', userId)).collect();
    const edges = await ctx.db.query('edges').withIndex('by_user', (q) => q.eq('userId', userId)).collect();
    const fields = await ctx.db.query('fields').withIndex('by_user', (q) => q.eq('userId', userId)).collect();
    const rows = new Map((await ctx.db.query('mastery').withIndex('by_user', (q) => q.eq('userId', userId)).collect()).flatMap((m) => (m.nodeId ? [[m.nodeId as string, m] as const] : [])));
    const live = new Set<string>(fields.map((f) => f._id));
    // a main session's planning chat is no source: it is left out of where an idea came from, and an idea read only
    // there (from before extractor.ts kept nothing from it), with no answer of his, is not shown
    const planning = new Set<string>((await ctx.db.query('maps').withIndex('by_user', (q) => q.eq('userId', userId)).collect()).map((m) => m.boardId));
    const sources = (n: (typeof nodes)[number]) => boardsOf(n.provenance).filter((b) => !planning.has(b));
    const top = new Set<string>(nodes.filter((n) => !n.parentId && (rows.has(n._id) || sources(n).length || !boardsOf(n.provenance).length)).map((n) => n._id));
    const shown = nodes.filter((n) => (n.parentId ? top.has(n.parentId) : top.has(n._id)));
    const shownIds = new Set<string>(shown.map((n) => n._id));
    return {
      // fields: the ids of an idea's fields of knowledge, absent while it is not sorted yet
      // hold: 'seen' while the tutor only taught it, 'yours' once the learner did something with it (graph.ts holdOf)
      nodes: shown.map((n) => ({id: n._id as string, name: n.name, statement: n.statement, aliases: n.aliases, boards: sources(n), hold: holdOf(n.provenance, ownedBy(rows.get(n._id))),
        // what he did, as facts ("Right twice, 9 days apart"), whether his last answer was a miss, and whether he retired it
        ...(factsOf(rows.get(n._id)) && {facts: factsOf(rows.get(n._id))}), ...(comingBack(rows.get(n._id)) && {back: true}), ...(n.retired && {retired: true}),
        // a thing under an idea (memory/planned.ts), and what the map's marks read (src/proto/shell/ideas.ts markOf):
        // the days with a right answer, the last answer, and when it is next due
        ...(n.parentId && {parent: n.parentId as string}), ...(rows.get(n._id) && {ans: ansOf(rows.get(n._id)!)}), ...(n.fieldIds && {fields: (n.fieldIds as string[]).filter((f) => live.has(f))})})),
      fields: fields.map((f) => ({id: f._id as string, name: f.name})),
      edges: edges.filter((e) => shownIds.has(e.from) && shownIds.has(e.to)).map((e) => ({from: e.from as string, to: e.to as string, kind: e.kind})),
    };
  },
});

// Where on a whiteboard an idea came up: the ids of the chat messages it was read from, as the whiteboard's own thread
// names them (lib.ts msgId), oldest first. Asked for when the learner opens an idea's source, not for the whole graph.
export const source = query({
  args: {nodeId: v.string(), boardId: v.string()},
  handler: async (ctx, a): Promise<string[]> => {
    const userId = await me(ctx);
    const id = ctx.db.normalizeId('nodes', a.nodeId);
    const node = id && (await ctx.db.get(id));
    if (!node || node.userId !== userId) return [];
    const out: string[] = [];
    for (const p of node.provenance as {boardId?: string; messageIds?: string[]}[]) {
      if (p?.boardId !== a.boardId) continue;
      for (const raw of p.messageIds ?? []) {
        const mid = ctx.db.normalizeId('messages', raw);  // (the other keys are highlights and notes: memory/activity.ts)
        const m = mid && (await ctx.db.get(mid));
        if (m && m.userId === userId && !out.includes(msgId(m))) out.push(msgId(m));
      }
    }
    return out;
  },
});

// The whiteboards holding something the extractor has not read, most recently used first. The shell asks once when it
// opens and extracts a few, so a whiteboard left by closing the app is still read.
export const pending = query({
  args: {},
  handler: async (ctx): Promise<Id<'whiteboards'>[]> => {
    const userId = await me(ctx);
    const boards = await ctx.db.query('whiteboards').withIndex('by_user', (q) => q.eq('userId', userId)).collect();
    const out: Id<'whiteboards'>[] = [];
    for (const b of boards.sort((x, y) => y.updatedAt - x.updatedAt).slice(0, LOOK)) {
      if (out.length >= SWEEP) break;
      const panels = await ctx.db.query('panels').withIndex('by_board', (q) => q.eq('boardId', b._id)).collect();
      let fresh = unread(activityOf(panels.map((p) => ({id: p._id, type: p.type, state: p.state}))), b.extractedKeys ?? []).taken.length > 0;
      for (const p of panels) {
        if (fresh) break;
        if (p.type === 'chat') fresh = !!(await ctx.db.query('messages').withIndex('by_panel', (q) => q.eq('panelId', p._id).gt('at', b.extractedAt ?? 0)).first());
      }
      if (fresh) out.push(b._id);
    }
    return out;
  },
});
