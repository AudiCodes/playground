// A YouTube video's captions, kept once per video (schema.ts captions). Filled from the /yt/at route the first time a
// panel shows the video; read where the tutor's context is built (ai/store.ts), around the second the learner is at, and by
// a video panel's tutor mode (src/proto/shell/videoTutor.ts), which asks about the stretch just played.
import {v} from 'convex/values';
import {internalMutation, internalQuery, query} from './_generated/server';
import {me} from './lib';

/** The most cues kept for one video, and the longest line: about three hours of speech, under a document's size limit
 *  at the very worst (3000 x 200 characters). */
export const MAX_CUES = 3000, MAX_CUE = 200;
/** A video kept as having no captions is asked again after this long: YouTube may have left the track out that once. */
export const NONE_AGAIN_MS = 24 * 3600_000;

export const known = internalQuery({
  args: {videoId: v.string()},
  handler: async (ctx, {videoId}) => {
    const row = await ctx.db.query('captions').withIndex('by_video', q => q.eq('videoId', videoId)).first();
    return !!row && !(row.none && Date.now() - row.at > NONE_AGAIN_MS);
  },
});

// (a lookup that failed is never kept: only a video's captions, or that it has none)
export const keep = internalMutation({
  args: {videoId: v.string(), cues: v.array(v.object({t: v.number(), text: v.string()})), auto: v.boolean()},
  handler: async (ctx, {videoId, cues, auto}) => {
    const had = await ctx.db.query('captions').withIndex('by_video', q => q.eq('videoId', videoId)).first();
    if (had && !had.none) return;
    const kept = cues.slice(0, MAX_CUES).map(c => ({t: c.t, text: c.text.slice(0, MAX_CUE)}));
    const row = {videoId, cues: kept, auto, ...(!kept.length && {none: true}), at: Date.now()};
    if (had) await ctx.db.replace(had._id, row);
    else await ctx.db.insert('captions', row);
  },
});

/** Whether a video's captions are kept: 'yes', 'none' (it has no English captions), or 'unknown' (not looked up yet, or
 *  the lookup failed). A video panel's tutor mode can only be turned on for 'yes'. */
export const have = query({
  args: {videoId: v.string()},
  handler: async (ctx, {videoId}): Promise<'yes' | 'none' | 'unknown'> => {
    await me(ctx);
    const row = await ctx.db.query('captions').withIndex('by_video', q => q.eq('videoId', videoId)).first();
    return !row ? 'unknown' : row.none || !row.cues.length ? 'none' : 'yes';
  },
});

/** The caption lines of one stretch of a video, for the question tutor mode asks about it. Null when none are kept. */
export const between = query({
  args: {videoId: v.string(), from: v.number(), to: v.number()},
  handler: async (ctx, {videoId, from, to}) => {
    await me(ctx);
    const row = await ctx.db.query('captions').withIndex('by_video', q => q.eq('videoId', videoId)).first();
    if (!row || row.none) return null;
    return {cues: row.cues.filter(c => c.t >= from - 2 && c.t < to), auto: row.auto};
  },
});
