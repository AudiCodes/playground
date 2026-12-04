// A paper's words, kept against the whiteboard it is open on (schema.ts paperText). The app reads the pages with pdf.js when
// the paper is opened (PaperPdf.tsx pagesText) and hands them here; nothing is fetched for this. Read by checks.ts (a test
// question's passage) and lessons.ts (a lesson's passages).
import {v} from 'convex/values';
import {mutation} from './_generated/server';
import type {QueryCtx} from './_generated/server';
import type {Id} from './_generated/dataModel';
import {me} from './lib';

/** The most characters kept for one paper (the app's own test budget, Board.tsx TEST_CHARS), and the most pages. */
export const MAX_CHARS = 120_000, MAX_PAGES = 300;

export const keep = mutation({
  args: {boardId: v.id('whiteboards'), src: v.string(), title: v.string(), pages: v.array(v.object({page: v.number(), text: v.string()}))},
  handler: async (ctx, {boardId, src, title, pages}) => {
    const userId = await me(ctx), board = await ctx.db.get(boardId);
    if (!board || board.userId !== userId) return;
    let room = MAX_CHARS;
    const kept = pages.slice(0, MAX_PAGES).map(p => { const text = p.text.slice(0, Math.max(room, 0)); room -= text.length; return {page: p.page, text}; }).filter(p => p.text.trim());
    if (!kept.length) return;
    const row = {userId, boardId, src: src.slice(0, 600), title: title.slice(0, 300), pages: kept, at: Date.now()};
    const had = (await ctx.db.query('paperText').withIndex('by_board', q => q.eq('boardId', boardId)).collect()).find(r => r.src === row.src);
    if (!had) await ctx.db.insert('paperText', row);
    else if (had.pages.length !== kept.length || had.pages.at(-1)!.text !== kept.at(-1)!.text) await ctx.db.replace(had._id, row);
  },
});

/** The papers kept on a whiteboard, with the panel each is open in when it still is. */
export async function papersOn(db: QueryCtx['db'], boardId: Id<'whiteboards'>) {
  const rows = await db.query('paperText').withIndex('by_board', q => q.eq('boardId', boardId)).collect();
  if (!rows.length) return [];
  const panels = await db.query('panels').withIndex('by_board', q => q.eq('boardId', boardId)).collect();
  return rows.map(r => ({title: r.title, pages: r.pages, panelId: panels.find(p => p.type === 'doc' && (p.state as {src?: string} | undefined)?.src === r.src)?._id}));
}
