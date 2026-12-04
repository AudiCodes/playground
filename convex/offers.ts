// The skill bank's server half (src/proto/shell/autoSkills.ts): the record of what was suggested and how it ended, and
// the two reads a trigger needs, his ledger and the lines of the map a chat belongs to.
import {v} from 'convex/values';
import {mutation, query} from './_generated/server';
import {me, mine} from './lib';
import {ledgerOf, scopeOf} from './checks';
import {roleOf, rowOf} from './maps';
import {standingOf} from './memory/checks';
import {fresh, SAME_SITTING} from './memory/mastery';
import {needsOf} from './memory/graph';
import {offerLevel, walk} from '../src/proto/shell/map';

const KEEP_DAYS = 30;

// The suggestions shown in the last 30 days, newest first: what "once", "four a day" and "quiet after three" are read from.
// A key shown longer ago than that may be offered once more.
export const list = query({
  args: {},
  handler: async ctx => {
    const userId = await me(ctx), since = Date.now() - KEEP_DAYS * 86_400_000;
    return (await ctx.db.query('offers').withIndex('by_user', q => q.eq('userId', userId).gt('at', since)).order('desc').take(400)).map(({key, skill, at, end, endedAt, card, boardId}) => ({key, skill, at, ...(endedAt && {endedAt}), ...(typeof card?.prompt === 'string' && {words: card.prompt as string}), ...(boardId && {boardId}), ...(end ? {end} : card && boardId ? {card} : {})}));
  },
});

// A suggestion went up on the chat box. Showing the same key twice is one row.
export const shown = mutation({
  args: {key: v.string(), skill: v.string(), card: v.optional(v.any()), boardId: v.optional(v.id('whiteboards'))},
  handler: async (ctx, {key, skill, card, boardId}) => {
    const userId = await me(ctx), k = key.slice(0, 300);
    const had = (await ctx.db.query('offers').withIndex('by_user', q => q.eq('userId', userId)).collect()).find(o => o.key === k);
    if (boardId) await mine(ctx, boardId);
    if (!had) await ctx.db.insert('offers', {userId, key: k, skill: skill.slice(0, 40), at: Date.now(), ...(card && boardId && {card, boardId})});
    // (a key last shown longer ago than `list` looks may be offered once more: that showing takes the row over)
    else if (Date.now() - had.at > KEEP_DAYS * 86_400_000) await ctx.db.patch(had._id, {at: Date.now(), end: undefined, ...(card && boardId && {card, boardId})});
  },
});

// How it ended. The first ending stands: a card he took is not later called ignored.
export const ended = mutation({
  args: {key: v.string(), end: v.union(v.literal('answered'), v.literal('declined'), v.literal('typed-past'), v.literal('stale'))},
  handler: async (ctx, {key, end}) => {
    const userId = await me(ctx);
    const row = (await ctx.db.query('offers').withIndex('by_user', q => q.eq('userId', userId)).collect()).find(o => o.key === key);
    if (row && !row.end) await ctx.db.patch(row._id, {end, endedAt: Date.now()});
  },
});

// Settings: wake the kinds that went quiet. Their "Not now" rows stop counting; what was offered stays offered.
export const wake = mutation({
  args: {skill: v.string()},
  handler: async (ctx, {skill}) => {
    const userId = await me(ctx);
    for (const o of await ctx.db.query('offers').withIndex('by_user', q => q.eq('userId', userId)).collect()) if (o.skill === skill && o.end === 'declined') await ctx.db.patch(o._id, {end: 'stale'});
  },
});

/** When he last missed an idea, in a check, a test or a lesson, when no right answer came after it; else undefined. */
const lastMiss = (row: {last: string | null; lastAt: number; lastRightAt?: number} | undefined, lessonAt = 0) => {
  const at = Math.max(row && (row.last === 'wrong' || row.last === 'dontknow') ? row.lastAt : 0, lessonAt);
  return at > (row?.lastRightAt ?? 0) ? at : undefined;
};

// What a trigger reads when a moment comes (autoSkills.ts Ledger), for the map this whiteboard belongs to: the ideas
// from its channels and how each stands, where he sat, the map's lines, and how long he has been away.
export const ledger = query({
  args: {boardId: v.id('whiteboards')},
  handler: async (ctx, {boardId}) => {
    const userId = await me(ctx), board = await mine(ctx, boardId), where = await roleOf(ctx.db, board);
    const head = where.role === 'channel' ? where.head : board, now = Date.now();
    const {ideas, mastery, sat} = await ledgerOf(ctx.db, userId, await scopeOf(ctx.db, head));
    const mine_ = new Set(ideas.filter(i => i.boards.some(b => sat.has(b))).map(i => i.id));
    const needs = needsOf(await ctx.db.query('edges').withIndex('by_user', q => q.eq('userId', userId)).collect(), mine_);
    const wrong = new Set((await ctx.db.query('misconceptions').withIndex('by_user', q => q.eq('userId', userId)).collect()).flatMap(m => (!m.resolved && m.nodeId ? [m.nodeId as string] : [])));
    const map = (await rowOf(ctx.db, head._id))?.map;
    const flat = map ? walk(map.nodes).filter(p => !p.node.children?.length && p.node.state !== 'cut') : [];
    const last = Math.max(0, ...[...mastery.values()].map(r => r.lastAt), ...ideas.map(i => i.touched ?? 0));
    const boards = await scopeOf(ctx.db, head);
    // XP is one point per minute of work: each minute in which he answered something on this map's ideas (a lesson's
    // question, a check, a test), counted since the last test made on this map
    const since = (await ctx.db.query('madeTests').withIndex('by_session', q => q.eq('session', head._id)).order('desc').first())?.at ?? 0;
    const minutes = new Set<number>(), here = new Set([...mine_, ...ideas.flatMap(i => (i.parent && mine_.has(i.id) ? [i.parent] : []))]);
    for await (const e of ctx.db.query('evidence').withIndex('by_user', q => q.eq('userId', userId)).order('desc')) {
      if (e.at <= since || e.at < now - 30 * 86_400_000 || minutes.size >= 600) break;  // (bounded: never more than a month back)
      if (e.nodeId && here.has(e.nodeId) && e.source !== 'reask' && e.source !== 'guess') minutes.add(Math.floor(e.at / 60_000));
    }
    // when he started each lesson on this map in the last week (a run of them raises how much it offers), and the
    // questions he missed in lessons here, by idea (a second miss, test or lesson, offers a talk in the chat)
    const lessons: number[] = [], lessonMiss = new Map<string, {n: number; at: number}>();
    for (const b of boards) for (const l of await ctx.db.query('lessons').withIndex('by_board', q => q.eq('boardId', b)).collect()) {
      if (l.userId !== userId) continue;
      if (l.at > now - 7 * 86_400_000) lessons.push(l.at);
      const points = l.points as {idea?: string}[] | undefined, scope = l.scope as {kind: string; nodeId?: string};
      for (const [key, a] of Object.entries((l.answers ?? {}) as Record<string, {right: boolean; at: number}>)) {
        // (a lesson on one idea is all about it: a miss there is a miss on that idea, whichever idea its point was saved under)
        const idea = !a.right && (scope.kind === 'idea' && scope.nodeId ? scope.nodeId : points?.[Number(key.split(':')[0])]?.idea);
        if (idea) { const had = lessonMiss.get(idea); lessonMiss.set(idea, {n: (had?.n ?? 0) + 1, at: Math.max(had?.at ?? 0, a.at)}); }
      }
    }
    return {
      map: head._id as string, sat: [...sat], away: last ? Math.floor((now - last) / 86_400_000) : 0,
      boards: boards as string[], offer: offerLevel(map), xp: minutes.size, lessons,
      ideas: ideas.filter(i => i.boards.some(b => sat.has(b)) && !i.retired).map(i => {
        const row = mastery.get(i.id), s = standingOf(row ?? fresh(i.at), now);
        // (due: a test could ask it now; one answered in the last 20 hours waits, as the picker's rule 1 says)
        const recent = row?.askedAt !== undefined && now - row.askedAt < SAME_SITTING;
        return {id: i.id, name: i.name, aliases: i.aliases, boards: i.boards, hold: i.hold, used: i.hold === 'yours' || (!!row && row.asked > 0), due: (s === 'missed' || s === 'due') && !recent, at: i.at,
          asked: row?.asked ?? 0, misses: (row?.coldWrong ?? 0) + (lessonMiss.get(i.id)?.n ?? 0), ...(s === 'missed' && {missed: true}),
          // (his last miss, when nothing right came after it)
          ...(lastMiss(row, lessonMiss.get(i.id)?.at) && {missedAt: lastMiss(row, lessonMiss.get(i.id)?.at)}), ...(s === 'never' && !i.retired && !i.bare && {never: true}), ...(needs.has(i.id) && {needs: needs.get(i.id)}), ...(wrong.has(i.id) && {wrong: true})};
      }),
      lines: flat.map((p, k) => ({id: p.node.id, text: p.node.text, state: p.node.state, learn: p.node.learn ?? [], ...(p.node.url && {source: true as const}), ...(p.node.boardId && {boardId: p.node.boardId}), ...(flat[k + 1] && {next: flat[k + 1].node.text})})),
    };
  },
});

// The lines of the map this whiteboard belongs to, with each line's state: watched by the chat so a line going from open
// to done is a moment (autoSkills.ts 'line-done'). Reads the map row only, so it reruns only when the map changes.
export const lines = query({
  args: {boardId: v.id('whiteboards')},
  handler: async (ctx, {boardId}) => {
    const board = await mine(ctx, boardId), where = await roleOf(ctx.db, board);
    const map = (await rowOf(ctx.db, where.role === 'channel' ? where.head._id : board._id))?.map;
    const flat = map ? walk(map.nodes).filter(p => !p.node.children?.length && p.node.state !== 'cut') : [];
    return flat.map((p, k) => ({id: p.node.id, text: p.node.text, state: p.node.state, learn: p.node.learn ?? [], ...(p.node.url && {source: true as const}), ...(p.node.boardId && {boardId: p.node.boardId}), ...(flat[k + 1] && {next: flat[k + 1].node.text})}));
  },
});
