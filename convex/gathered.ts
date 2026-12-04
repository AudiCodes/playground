// What a test-builder chat gathered for its whiteboard: study material and past papers, each saved as text (gatherRules.ts).
// Rows are written by the tutor's save_source tool through /sources/save (http.ts) or by the learner pasting text into the
// chat's card. The card lists the rows themselves, so it can only show what was really saved; a test made in that chat is
// written from them (ai/routes.ts /ai/test/gathered).
import {v} from 'convex/values';
import {internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx} from './_generated/server';
import type {Doc, Id} from './_generated/dataModel';
import {me, mine} from './lib';
import {MAX_SOURCES, cleanSource, pickSources, sameSource, toView, wordCount, type SourceIn} from './gatherRules';

const rowsOf = (ctx: QueryCtx, boardId: Id<'whiteboards'>) => ctx.db.query('gathered').withIndex('by_board', q => q.eq('boardId', boardId)).collect();

// every source saved for a whiteboard, oldest first, without its text
export const list = query({
  args: {boardId: v.id('whiteboards')},
  handler: async (ctx, {boardId}) => {
    const userId = await me(ctx), board = await ctx.db.get(boardId);
    if (!board || board.userId !== userId) return [];
    return (await rowsOf(ctx, boardId)).sort((a, b) => a.addedAt - b.addedAt).map(toView);
  },
});

export const remove = mutation({
  args: {id: v.id('gathered')},
  handler: async (ctx, {id}) => { await mine(ctx, id); await ctx.db.delete(id); },
});

// One source kept for a builder whiteboard. The same thing saved again (gatherRules.ts sameSource) takes the old row's
// place, so a tool call that is retried leaves one row; anything else is added beside what is there.
async function put(ctx: MutationCtx, board: Doc<'whiteboards'>, s: SourceIn) {
  if (board.purpose !== 'test') return {error: 'You can add material only in a New test chat.'};
  const have = await rowsOf(ctx, board._id), old = have.find(r => sameSource(r, s));
  if (!old && have.length >= MAX_SOURCES) return {error: `This test is full (${MAX_SOURCES} files). Remove one first.`};
  const row = {userId: board.userId, boardId: board._id, kind: s.kind, title: s.title, text: s.text, words: wordCount(s.text), addedAt: old?.addedAt ?? Date.now(), ...(s.url && {url: s.url}), ...(s.cut && {cut: true})};
  if (old) await ctx.db.replace(old._id, row);
  const id = old?._id ?? await ctx.db.insert('gathered', row);
  return {id, words: row.words, cut: !!s.cut, replaced: !!old, count: have.length + (old ? 0 : 1)};
}

// text the learner pastes into the card themselves
export const add = mutation({
  args: {boardId: v.id('whiteboards'), title: v.string(), kind: v.union(v.literal('material'), v.literal('paper')), text: v.string()},
  handler: async (ctx, {boardId, ...raw}) => {
    const board = await mine(ctx, boardId), s = cleanSource(raw);
    if ('error' in s) throw new Error(s.error);
    const r = await put(ctx, board, s);
    if ('error' in r) throw new Error(r.error);
    return r;
  },
});

// from the tutor's save_source tool (http.ts /sources/save): the caller is the local bridge acting for the board's owner
export const save = internalMutation({
  args: {userId: v.id('users'), boardId: v.string(), source: v.any()},
  handler: async (ctx, {userId, boardId, source}) => {
    const id = ctx.db.normalizeId('whiteboards', boardId), board = id && await ctx.db.get(id);
    if (!board || board.userId !== userId) return {error: 'That whiteboard is not yours.'};
    const s = cleanSource(source);
    return 'error' in s ? s : put(ctx, board, s);
  },
});

// what a test is made from: the study material and the past papers saved on a whiteboard, oldest first. ids: the sources
// the card listed when the learner pressed Make; only those are used, and gone counts the ones removed since.
export const forTest = internalQuery({
  args: {userId: v.id('users'), boardId: v.string(), ids: v.optional(v.array(v.string()))},
  handler: async (ctx, {userId, boardId, ids}) => {
    const id = ctx.db.normalizeId('whiteboards', boardId), board = id && await ctx.db.get(id);
    if (!id || !board || board.userId !== userId) return null;
    const all = (await rowsOf(ctx, id)).sort((a, b) => a.addedAt - b.addedAt).map(({_id, title, text, url, kind}) => ({id: _id as string, title, text, kind, ...(url && {url})}));
    const {rows, gone} = pickSources(all, ids);
    return {material: rows.filter(r => r.kind === 'material'), papers: rows.filter(r => r.kind === 'paper'), gone};
  },
});
