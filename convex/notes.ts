import {v} from 'convex/values';
import {internalMutation, query} from './_generated/server';
import {internal} from './_generated/api';
import type {Id} from './_generated/dataModel';
import {me} from './lib';

type Mark = {id: string; on: string; quote: string; note: string; at: number; color?: string; video?: {src: string; t: number}};

/** The highlights of a panel's state that carry a note: what the Notes list shows. */
export const notedMarks = (state: unknown) => ((state as {marks?: Mark[]} | null)?.marks ?? []).filter(m => typeof m?.note === 'string' && m.note.trim());
/** Kept on the panel row as `noted` (whiteboards.save), so the list reads only the panels that have one. */
export const hasNotes = (state: unknown) => notedMarks(state).length > 0;

// Every note the learner wrote on a highlight, across all their whiteboards, newest first, each with the whiteboard it is on.
export const list = query({
  args: {},
  handler: async ctx => {
    const userId = await me(ctx);
    // the panels marked as holding a note, and those not saved since the mark was kept (noted unset), which may hold one
    const panels = [
      ...await ctx.db.query('panels').withIndex('by_user_noted', q => q.eq('userId', userId).eq('noted', true)).collect(),
      ...await ctx.db.query('panels').withIndex('by_user_noted', q => q.eq('userId', userId).eq('noted', undefined)).collect(),
    ].sort((a, b) => a._creationTime - b._creationTime);  // the order the by_user index gave, so notes made at the same moment keep theirs
    const boards = new Map<Id<'whiteboards'>, {title: string; subjectId?: Id<'subjects'>; category?: string} | null>();
    // on: what the note sits beside, for the Notes page ('chat': an answer, 'doc': a paper or page, with its page number when it has one)
    const out: {id: string; boardId: Id<'whiteboards'>; board: string; subjectId?: Id<'subjects'>; category?: string; panel: string; on: 'chat' | 'doc' | 'other'; page?: number; quote: string; note: string; at: number; color?: string;
      /** a note made in a chat beside a video: the video and the second it was at */
      video?: {src: string; t: number}}[] = [];
    for (const p of panels) {
      const state = p.state as {title?: string};
      const marks = notedMarks(p.state);
      if (!marks.length) continue;
      if (!boards.has(p.boardId)) {
        const b = await ctx.db.get(p.boardId);
        const s = b?.subjectId ? await ctx.db.get(b.subjectId) : null;
        boards.set(p.boardId, b ? {title: b.title, subjectId: b.subjectId, category: s?.category ?? b.category} : null);
      }
      const b = boards.get(p.boardId);
      if (!b) continue;
      const panel = p.type === 'chat' ? 'Chat' : p.type === 'doc' ? state.title?.trim() || 'Document' : p.type === 'sketch' ? 'Sketch' : 'Panel';
      const on = p.type === 'chat' || p.type === 'doc' ? p.type : 'other';
      for (const m of marks) out.push({id: `${p._id}:${m.id}`, boardId: p.boardId, board: b.title, subjectId: b.subjectId, category: b.category, panel, on,
        ...(on === 'doc' && /^\d+$/.test(m.on) && {page: Number(m.on)}), quote: m.quote, note: m.note, at: m.at, color: m.color,
        ...(on === 'chat' && typeof m.video?.src === 'string' && typeof m.video.t === 'number' && {video: {src: m.video.src, t: m.video.t}})});
    }
    return out.sort((a, b) => b.at - a.at);
  },
});

// Once, after deploy: marks every panel row saved before `noted` existed, 50 at a time (a sketch's state can be large), so the Notes list stops
// reading them. Safe to run again; the list is right with or without it.  npx convex run notes:backfill
export const backfill = internalMutation({
  args: {cursor: v.optional(v.union(v.string(), v.null()))},
  handler: async (ctx, {cursor}) => {
    const page = await ctx.db.query('panels').paginate({cursor: cursor ?? null, numItems: 50});
    for (const p of page.page) if (p.noted === undefined) await ctx.db.patch(p._id, {noted: hasNotes(p.state)});
    if (!page.isDone) await ctx.scheduler.runAfter(0, internal.notes.backfill, {cursor: page.continueCursor});
  },
});
