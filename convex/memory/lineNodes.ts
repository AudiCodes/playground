// The memory's nodes for the map line a whiteboard is the channel of: the ideas the map planned for that line
// (memory/planned.ts wrote them) and the things under them. What is read on the channel (memory/extractor.ts) and a
// lesson finished there (lessons.ts) give them the channel as a place they came up, so a test can ask them at once.
import type {MutationCtx, QueryCtx} from '../_generated/server';
import type {Doc, Id} from '../_generated/dataModel';
import {roleOf, rowOf} from '../maps';
import {nodeOfBoard, type Idea} from '../../src/proto/shell/map';
import {keyWords, matchByName, normalize, type Provenance} from './graph';

/** The planned ideas of a channel's line, as the map has them. None for a whiteboard that is no line's channel. */
export async function lineIdeasOf(db: QueryCtx['db'], board: Doc<'whiteboards'>): Promise<Idea[]> {
  const where = await roleOf(db, board);
  const map = where.role === 'channel' ? (await rowOf(db, where.head._id))?.map : undefined;
  return (map && nodeOfBoard(map, board._id)?.node.ideas) ?? [];
}

/** The nodes of those ideas, top level only. */
export function plannedNodes<N extends {name: string; parentId?: unknown}>(ideas: Idea[], nodes: N[]): N[] {
  return ideas.flatMap(i => nodes.filter(n => !n.parentId && normalize(n.name) === normalize(i.name)).slice(0, 1));
}

/** Gives these ideas and the things under them this provenance, once per whiteboard. */
export async function cameUp(ctx: MutationCtx, ideas: Doc<'nodes'>[], all: Doc<'nodes'>[], prov: {boardId: Id<'whiteboards'>; messageIds: string[]; at: number}) {
  for (const idea of ideas) for (const n of [idea, ...all.filter(t => t.parentId === idea._id)]) {
    if ((n.provenance as Provenance[]).some(x => x.boardId === prov.boardId)) continue;
    await ctx.db.patch(n._id, {provenance: [...n.provenance, prov]});
  }
}

/** The planned ideas of the channel's line and their things take this provenance. */
export async function plannedCameUp(ctx: MutationCtx, userId: Id<'users'>, board: Doc<'whiteboards'>, prov: {boardId: Id<'whiteboards'>; messageIds: string[]; at: number}) {
  const ideas = await lineIdeasOf(ctx.db, board);
  if (!ideas.length || !prov.messageIds.length) return;
  const nodes = await ctx.db.query('nodes').withIndex('by_user', q => q.eq('userId', userId)).collect();
  await cameUp(ctx, plannedNodes(ideas, nodes), nodes, prov);
}

/** What a finished lesson leaves in the memory: the ideas its points teach that are known (by id, else by name), and
 *  a new idea for each point that teaches none of them. */
export function lessonIdeas(points: {idea?: string; title: string; intro: string[]}[], known: {_id: string; name: string; aliases: string[]; parentId?: unknown}[]) {
  const ideas = known.filter(n => !n.parentId), ids: string[] = [], fresh: {name: string; statement: string}[] = [];
  for (const p of points) {
    const hit = (p.idea && ideas.find(n => n._id === p.idea)) || matchByName({name: p.title, aliases: [], statement: ''}, ideas);
    if (hit) { if (!ids.includes(hit._id)) ids.push(hit._id); continue; }
    if (!fresh.some(f => normalize(f.name) === normalize(p.title))) fresh.push({name: p.title, statement: p.intro[0] ?? p.title});
  }
  return {ids, fresh};
}

/** Which idea each point of a lesson on a whole source teaches, one point to an idea, so every point leaves something a
 *  test can ask from the very lines it was taught from. The writer's own pick stands when no earlier point took it;
 *  otherwise the planned idea left over that shares the most key words with the point. Null: no planned idea is left,
 *  and the point is an idea of its own. */
export function pointIdeas(points: {idea?: string; title: string; intro: string[]}[], planned: {_id: string; name: string; statement: string}[], known: {_id: string}[]): (string | null)[] {
  const taken = new Set<string>(), out = points.map(p => (p.idea && known.some(n => n._id === p.idea) ? p.idea : null));
  out.forEach((id, k) => { if (id && taken.has(id)) out[k] = null; else if (id) taken.add(id); });
  // (the closest pair first, across every point and idea left, so an early point does not take a later one's idea)
  const pairs = points.flatMap((p, k) => { const mine = keyWords(`${p.title} ${p.intro.join(' ')}`); return planned.map((n, x) => ({k, id: n._id, x, score: [...keyWords(`${n.name} ${n.statement}`)].filter(w => mine.has(w)).length})); })
    .sort((a, b) => b.score - a.score || a.k - b.k || a.x - b.x);
  for (const q of pairs) if (!out[q.k] && !taken.has(q.id)) { out[q.k] = q.id; taken.add(q.id); }
  return out;
}

/** Of an idea's things, the one a lesson point teaches: the most words shared with the point, two at least. */
export function thingFor<T extends {name: string}>(point: string, things: T[]): T | undefined {
  const mine = keyWords(point);
  let best: T | undefined, score = 1;
  for (const t of things) { const n = [...keyWords(t.name)].filter(w => mine.has(w)).length; if (n > score) { best = t; score = n; } }
  return best;
}
