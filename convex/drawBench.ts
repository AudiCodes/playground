// The drawing bench (scripts/draw/): rewrites a lesson's points with the real writer prompt so its drawings can be
// scored, and keeps each rewrite as a lesson of its own on the same whiteboard. Internal only: run with `npx convex run`
// and the admin key of a throwaway stack. One writer call per write; no questions are written.
import {v} from 'convex/values';
import {internal} from './_generated/api';
import {internalAction, internalMutation} from './_generated/server';
import type {Id} from './_generated/dataModel';
import {credsFrom, fill, parseJson} from './ai/core';
import {brief} from './lessonWrite';
import {sayWith} from './checkWrite';
import {freshPlace, passageBlock, pickPassages, readWritten, type Point} from './memory/lessons';
import {z} from 'zod';
import {modifyAccountCredentials} from '@convex-dev/auth/server';

const Written = z.object({title: z.string().optional(), points: z.array(z.unknown())});

/** The points the writer gives for this lesson's scope and source today, checked as the app checks them. */
export const write = internalAction({
  args: {id: v.id('lessons'), userId: v.id('users')},
  handler: async (ctx, {id, userId}): Promise<{title: string; points: Point[]; problems: string[]; ms: number}> => {
    const m = await ctx.runQuery(internal.lessons.material, {userId, id});
    if (!m) throw new Error('no such lesson');
    const ps = pickPassages(m.passages, m.scope, m.ideaText), t0 = Date.now();
    const raw = parseJson(await sayWith(credsFrom(new Headers({'x-pg-provider': 'claude'})))('chat', fill('lesson-write', {...brief(m.scope, m.title, m.ideas), passages: passageBlock(ps)})), Written);
    return {...readWritten(raw, ps, m.ideas), ms: Date.now() - t0};
  },
});

/** A bench lesson: these points on this whiteboard, ready to read (no questions), replacing one of the same key. */
export const put = internalMutation({
  args: {userId: v.id('users'), boardId: v.id('whiteboards'), key: v.string(), title: v.string(), points: v.any()},
  handler: async (ctx, {userId, boardId, key, title, points}): Promise<Id<'lessons'>> => {
    const ps = (points as Point[]).map(p => ({...p, questions: []}));
    const had = (await ctx.db.query('lessons').withIndex('by_board', q => q.eq('boardId', boardId)).collect()).find(l => l.key === key);
    const row = {userId, boardId, key, scope: {kind: 'material' as const}, title, state: 'ready' as const, points: ps, place: freshPlace(ps.length), answers: {}, scene: undefined, at: Date.now(), openedAt: Date.now()};
    if (had) { await ctx.db.replace(had._id, row); return had._id; }
    return ctx.db.insert('lessons', row);
  },
});

/** A whiteboard whose source is one tutor message (a topic the review data has no video on), with a lesson on all of it
 *  for drawBench.write to read. It is marked failed so the page never offers it or writes it. */
export const seed = internalMutation({
  args: {userId: v.id('users'), title: v.string(), text: v.string()},
  handler: async (ctx, {userId, title, text}) => {
    const now = Date.now();
    const boardId = await ctx.db.insert('whiteboards', {userId, title, kind: 'wander', archived: false, layout: {}, digestMd: '', createdAt: now, updatedAt: now, named: true});
    const panelId = await ctx.db.insert('panels', {userId, boardId, type: 'chat', state: {}, order: 0});
    await ctx.db.insert('messages', {userId, panelId, who: 'ai', text, at: now});
    const lessonId = await ctx.db.insert('lessons', {userId, boardId, key: 'material', scope: {kind: 'material'}, title, state: 'failed', why: 'bench source: written with drawBench.write only', at: now});
    return {boardId, lessonId};
  },
});

/** A password for a review account on a copied database, so the bench can sign in to screenshot the app. */
export const password = internalAction({
  args: {email: v.string(), secret: v.string()},
  handler: async (ctx, {email, secret}) => {
    // (only on a backend beside a local bridge: a throwaway copy on this Mac, never a hosted deployment)
    if (!process.env.CLAUDE_BRIDGE_URL?.startsWith('http://127.0.0.1')) throw new Error('drawBench.password runs only on a local backend');
    await modifyAccountCredentials(ctx, {provider: 'password', account: {id: email, secret}});
  },
});
