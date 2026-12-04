// What each source line of a map teaches, written from the source itself (prompts/line-ideas.md). The map tutor drafts
// a line's ideas only from what a lookup gave it, and a video search gives a title and nothing more, so a fresh map's
// videos said nothing of what they teach until a chat in their channel was read. Right after a map is drafted, the app
// asks here for every source line that has no ideas: its captions and description, its abstract or its page text are
// read, one model call writes the ideas, and they go on the line and into the memory (memory/planned.ts). A line whose
// source gives too little is tried once from the map and again when its own channel is first opened.
import {v} from 'convex/values';
import {internalMutation, internalQuery, type ActionCtx} from './_generated/server';
import {internal} from './_generated/api';
import type {Id} from './_generated/dataModel';
import {fill, parseJson, type Creds} from './ai/core';
import {sayWith} from './checkWrite';
import {z} from 'zod';
import {ideasOf, nodeOfBoard, walk} from '../src/proto/shell/map';
import {linesWanting, THIN, withIdeas, type Span} from '../src/proto/shell/lineIdeas';
export {arxivId, youtubeId} from '../src/proto/shell/lineIdeas';
import {roleOf, rowOf} from './maps';
import {keepPlanned} from './memory/planned';
import {timed} from '../src/proto/shell/lineTimes';

const TEXT_MAX = 6000;

/** The map a whiteboard holds or is a channel of, and the lines of it to write ideas for. */
export const wanting = internalQuery({
  args: {userId: v.id('users'), boardId: v.string()},
  handler: async (ctx, {userId, boardId}) => {
    const id = ctx.db.normalizeId('whiteboards', boardId), board = id && await ctx.db.get(id);
    if (!board || board.userId !== userId) return null;
    const where = await roleOf(ctx.db, board);
    if (where.role === 'none') return null;
    const head = where.role === 'channel' ? where.head : board, row = await rowOf(ctx.db, head._id);
    if (!row) return null;
    const only = where.role === 'channel' ? nodeOfBoard(row.map, board._id)?.node.id : undefined;
    if (where.role === 'channel' && !only) return null;
    const known = [...new Set(walk(row.map.nodes).flatMap(p => (p.node.ideas ?? []).map(i => i.name)))];
    return {head: head._id, goal: row.map.goal, known, lines: linesWanting(row.map, row.ideasTried ?? [], only)};
  },
});

export const put = internalMutation({
  args: {userId: v.id('users'), head: v.id('whiteboards'), got: v.array(v.object({id: v.string(), url: v.string(), ideas: v.any()})), tried: v.array(v.string())},
  handler: async (ctx, {userId, head, got, tried}) => {
    const row = await rowOf(ctx.db, head);
    if (!row || row.userId !== userId) return 0;
    const ideas = got.map(g => ({...g, ideas: ideasOf(g.ideas)}));
    const map = withIdeas(row.map, ideas), wrote = ideas.filter(g => g.ideas.length).length;
    await ctx.db.patch(row._id, {map: timed(row.map, map, Date.now()), ideasTried: [...new Set([...(row.ideasTried ?? []), ...tried])].slice(-200)});
    if (wrote) await keepPlanned(ctx, userId, map);
    return wrote;
  },
});

const Written = z.object({lines: z.array(z.object({id: z.string(), ideas: z.array(z.unknown()).default([])}))});

/** What a source says of itself, as plain text: the caller knows how to read a video, a paper and a page. */
export type Read = (url: string, part?: Span) => Promise<string>;

// POST /map/ideas {boardId}: a main session (every line still wanting ideas) or a channel (its own line). Returns how
// many lines got ideas. Nothing to do costs no model call.
export async function write({ctx, userId, creds, body, read}: {ctx: ActionCtx; userId: Id<'users'>; creds: Creds; body: Record<string, unknown>; read: Read}) {
  if (typeof body.boardId !== 'string') return {lines: 0};
  const w = await ctx.runQuery(internal.lineIdeas.wanting, {userId, boardId: body.boardId});
  if (!w?.lines.length) return {lines: 0};
  const texts = await Promise.all(w.lines.map(l => read(l.url, l.part).catch(() => '')));
  const ask = w.lines.map((l, k) => ({...l, have: texts[k].replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX)})).filter(l => l.have.length >= THIN);
  let got: {id: string; url: string; ideas: unknown}[] = [];
  if (ask.length) {
    const prompt = fill('line-ideas', {
      goal: w.goal || '(none)',
      known: w.known.join('\n') || '(none)',
      sources: ask.map(l => `[${l.id}] ${l.text}${l.part ? ` (only minutes ${Math.floor(l.part.from / 60)} to ${Math.ceil(l.part.to / 60)} of the video: what is said there follows)` : ''}\n${l.have}`).join('\n\n'),
    });
    const out = parseJson(await sayWith(creds)('chat', prompt), Written);
    got = out.lines.flatMap(o => { const l = ask.find(a => a.id === o.id); return l ? [{id: l.id, url: l.url, ideas: o.ideas}] : []; });
  }
  const lines = await ctx.runMutation(internal.lineIdeas.put, {userId, head: w.head, got, tried: w.lines.map(l => l.key)});
  return {lines, read: ask.length, thin: w.lines.length - ask.length};
}
