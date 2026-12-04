// A whiteboard's field brief (ai/brief.ts): one row per whiteboard, written by POST /ai/brief and read by the Brief
// panel. Writing it again replaces the row, so asking twice (a retry, a double click) leaves one brief.
import {v} from 'convex/values';
import {internalMutation, internalQuery, query, type ActionCtx} from './_generated/server';
import {internal} from './_generated/api';
import type {Id} from './_generated/dataModel';
import {me} from './lib';
import {AiError, describe, modelFor, type Creds} from './ai/core';
import {briefOf, briefShape, isEmpty, lacking, materialOf, type Material, type Written} from './ai/brief';
import {writeBrief} from './ai/briefAsk';
import * as memory from './memory/http';

export const get = query({
  args: {boardId: v.id('whiteboards')},
  handler: async (ctx, {boardId}) => {
    const userId = await me(ctx);
    const row = await ctx.db.query('briefs').withIndex('by_board', q => q.eq('boardId', boardId)).first();
    return row && row.userId === userId ? row.brief : null;
  },
});

// null when the whiteboard is not this user's
export const material = internalQuery({
  args: {userId: v.id('users'), boardId: v.string()},
  handler: async (ctx, {userId, boardId}): Promise<Material | null> => {
    const id = ctx.db.normalizeId('whiteboards', boardId), board = id && await ctx.db.get(id);
    if (!id || !board || board.userId !== userId) return null;
    const panels = await ctx.db.query('panels').withIndex('by_board', q => q.eq('boardId', id)).collect();
    let asked = 0;
    for (const p of panels.filter(p => p.type === 'chat'))
      asked += (await ctx.db.query('messages').withIndex('by_panel', q => q.eq('panelId', p._id)).take(200)).filter(m => m.who === 'me').length;
    const ideas = (await ctx.db.query('nodes').withIndex('by_user', q => q.eq('userId', userId)).collect())
      .filter(n => n.provenance.some((p: {boardId?: string} | null) => p?.boardId === id));
    return materialOf(board, panels, ideas, asked);
  },
});

export const put = internalMutation({
  args: {userId: v.id('users'), boardId: v.string(), brief: briefShape},
  handler: async (ctx, {userId, brief, ...a}) => {
    const boardId = ctx.db.normalizeId('whiteboards', a.boardId), board = boardId && await ctx.db.get(boardId);
    if (!boardId || !board || board.userId !== userId) return false;  // the whiteboard was deleted while its brief was being written
    const [old, ...extra] = await ctx.db.query('briefs').withIndex('by_board', q => q.eq('boardId', boardId)).collect();
    for (const x of extra) await ctx.db.delete(x._id);
    // two asked for at once: the one begun later is the one kept, whichever lands last
    if (old && old.brief.at <= brief.at) await ctx.db.replace(old._id, {userId, boardId, brief});
    else if (!old) await ctx.db.insert('briefs', {userId, boardId, brief});
    return true;
  },
});

// POST /ai/brief {boardId}, mounted in http.ts with its `keyed` wrapper. With too little on the whiteboard it answers
// {lacking} and writes nothing; a brief that is already stored stays until a new one is whole.
export async function write({ctx, userId, creds, body}: {ctx: ActionCtx; userId: Id<'users'>; creds: Creds; body: Record<string, unknown>}): Promise<Written> {
  const boardId = typeof body.boardId === 'string' ? body.boardId : '';
  const read = () => ctx.runQuery(internal.briefs.material, {userId, boardId});
  const before = await read();
  if (!before) throw new AiError(404, 'Not found.');
  const short = lacking(before);
  if (short) return {lacking: short};
  // The ideas of this session are saved when a whiteboard is left, and a brief is asked for while still on it: read
  // what is new first. A brief can still be written from the rest when that fails.
  await memory.extract({ctx, userId, creds, body: {boardId}}).catch(e => console.log('[brief] ideas not read first:', describe(e, creds).message));
  const m = await read();
  if (!m) throw new AiError(404, 'Not found.');
  const began = Date.now();
  const brief = briefOf(await writeBrief(modelFor(creds, 'make'), m), m, began);
  if (isEmpty(brief)) throw new AiError(502, 'The brief that came back cited nothing on this whiteboard, so it was not kept. Try again.');
  if (!await ctx.runMutation(internal.briefs.put, {userId, boardId, brief})) throw new AiError(404, 'Not found.');
  return {written: true};
}
