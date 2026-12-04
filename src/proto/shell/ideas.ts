// Pure: what a map teaches, read against the memory. A map line names its ideas and the things he will be able to do
// under each (map.ts Idea); the memory holds one node per idea and per thing (convex/memory/planned.ts) with his answers
// on it (convex/memory/graphView.ts `ans`). This joins the two for the map's lines, its Ideas tab and the Graph's outline.
// A mark is read from answers only: ticking a line, opening a source or reading a lesson's intro moves nothing.
import {leanOrder} from '../../../convex/memory/graph';
import {ideaMark, type IdeaMark, type Mark} from '../../../convex/memory/ideaMark';
import type {Answers, GraphData, GraphNode, Place} from './graphView';
import {walk, type LearnMap, type MapNode} from './map';

export type {Mark};
/** A mark and what rides on it (convex/memory/ideaMark.ts, the one read every page shares). */
export type Standing = IdeaMark;

/** The Graph's answers on a node, read by the same function the test's result uses on the stored row. */
export const markOf = (a: Answers | undefined, now: number): Standing => ideaMark(a && {last: a.last, rightDays: a.days, dueAt: a.due, firstRightAt: a.first, lastRightAt: a.lastRight, coldRight: a.right, lessonRightAt: a.lessonRight, lastAt: a.lastAt}, now);

export type Thing = {text: string; id?: string; s: Standing};
/** Where an idea is taught: a line of a map (its channel, when one is open), or a whiteboard off any map. */
export type From = {line?: string; text: string; boardId?: string};
/** An idea as the map and the Graph show it. key: its name as matched. id: its node in the memory, once there is one.
 *  things: what he will be able to do, each with its mark. own: the idea's mark, only for an idea with no things (an
 *  idea the extractor saved from a conversation): an idea with things shows a count of them, never a mark of its own.
 *  gist: what it says, for an idea saved from a conversation. */
export type IdeaRow = {key: string; name: string; id?: string; things: Thing[]; own?: Standing; gist?: string; from: From[]};

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The memory's nodes, looked up by an idea's name or alias, and a thing by its words under its idea. */
export type Memory = {byName: Map<string, GraphNode>; kids: Map<string, GraphNode[]>; byBoard: Map<string, GraphNode[]>; now: number};
export function memoryOf(data: GraphData | undefined, now: number): Memory {
  const byName = new Map<string, GraphNode>(), kids = new Map<string, GraphNode[]>(), byBoard = new Map<string, GraphNode[]>();
  for (const n of data?.nodes ?? []) {
    if (n.parent) { kids.set(n.parent, [...(kids.get(n.parent) ?? []), n]); continue; }
    for (const k of [n.name, ...n.aliases].map(norm)) if (k && !byName.has(k)) byName.set(k, n);
    for (const b of n.boards) byBoard.set(b, [...(byBoard.get(b) ?? []), n]);
  }
  return {byName, kids, byBoard, now};
}

/** How many of an idea's things have at least one right answer: "2 of 3". */
export const shownOf = (r: IdeaRow) => r.things.filter(t => t.s.mark !== 'not').length;

/** The ideas of one line: the ones the tutor drafted for it, then (with `saved`) any other idea the memory saved from its
 *  channel, which has no things of its own. */
export function lineIdeas(n: MapNode, mem: Memory, saved = true): IdeaRow[] {
  const from: From = {line: n.id, text: n.text, ...(n.boardId && {boardId: n.boardId})};
  const rows: IdeaRow[] = [];
  for (const r of (n.ideas ?? []).map(i => {
    const node = mem.byName.get(norm(i.name)), kids = node ? mem.kids.get(node.id) ?? [] : [];
    const things = i.can.map(text => { const k = kids.find(x => norm(x.name) === norm(text)); return {text, ...(k && {id: k.id}), s: markOf(k?.ans, mem.now)}; });
    return {key: node?.id ?? `name:${norm(i.name)}`, name: i.name, ...(node && {id: node.id}), things, ...(!things.length && {own: markOf(node?.ans, mem.now)}), from: [from]};
  })) if (!rows.some(x => x.key === r.key)) rows.push(r);  // (two names of one idea on a line are one row)
  if (!saved || !n.boardId) return rows;
  const have = new Set(rows.map(r => r.key));
  const more = (mem.byBoard.get(n.boardId) ?? []).filter(x => !have.has(x.id) && !x.retired)
    .map((x): IdeaRow => ({key: x.id, name: x.name, id: x.id, things: [], own: markOf(x.ans, mem.now), gist: x.statement, from: [from]}));
  return [...rows, ...more];
}

/** Every idea a map teaches, once each, in learning order: the order of the map, moved only so that no idea comes before
 *  one it leans on (the memory's "requires" links). An idea taught on two lines lists both, first one first. */
export function mapIdeas(m: LearnMap, mem: Memory, edges: GraphData['edges'] = []): IdeaRow[] {
  const all = new Map<string, IdeaRow>();
  for (const p of walk(m.nodes)) {
    if (p.node.state === 'cut' || p.path.some(a => a.state === 'cut')) continue;
    for (const r of lineIdeas(p.node, mem)) {
      const had = all.get(r.key);
      if (had) had.from.push(...r.from); else all.set(r.key, {...r, from: [...r.from]});
    }
  }
  return leanOrder([...all.keys()], edges).map(k => all.get(k)!);
}

/** One heading of the Graph's outline: a source (a line of a map, or a whiteboard off any map) and the ideas it gave,
 *  each idea once across the whole outline (under the first source it came from; later sources name it in `also`).
 *  goal: the map it is a line of. */
export type Section = {id: string; title: string; goal?: string; map?: string; line?: string; boardId?: string; done?: boolean; ideas: IdeaRow[]; also: IdeaRow[]};

/** The Graph's outline: every map's lines that teach something, in map order, then the whiteboards off any map that the
 *  memory saved ideas from. Sources with nothing in them are left out. */
export function outlineOf(maps: {boardId: string; map: LearnMap}[], data: GraphData | undefined, places: Place[], now: number): Section[] {
  const mem = memoryOf(data, now), out: Section[] = [], placed = new Set<string>(), onMap = new Set<string>();
  const take = (rows: IdeaRow[]) => { const ideas: IdeaRow[] = [], also: IdeaRow[] = []; for (const r of rows) (placed.has(r.key) ? also : ideas).push(r); rows.forEach(r => placed.add(r.key)); return {ideas, also}; };
  for (const {boardId, map} of maps) {
    for (const p of walk(map.nodes)) {
      const n = p.node;
      if (n.boardId) onMap.add(n.boardId);
      if (n.state === 'cut' || p.path.some(a => a.state === 'cut')) continue;
      const rows = lineIdeas(n, mem);
      if (rows.length) out.push({id: `${boardId}/${n.id}`, title: n.text, goal: map.goal, map: boardId, line: n.id, ...(n.boardId && {boardId: n.boardId}), ...(n.state === 'done' && {done: true}), ...take(rows)});
    }
  }
  const byId = new Map(places.map(p => [p.id, p]));
  const loose = new Map<string, IdeaRow[]>();
  for (const n of data?.nodes ?? []) {
    // (an idea a map once planned and no longer holds, and that came up nowhere, was never taught: it is not shown)
    if (n.parent || n.retired || placed.has(n.id) || !n.boards.length) continue;
    const b = n.boards.find(x => !onMap.has(x) && byId.has(x)) ?? (n.boards.some(x => onMap.has(x)) ? null : '');
    if (b === null) continue;
    loose.set(b, [...(loose.get(b) ?? []), {key: n.id, name: n.name, id: n.id, things: [], own: markOf(n.ans, now), gist: n.statement, from: [{text: byId.get(b)?.title ?? 'Elsewhere', ...(b && {boardId: b})}]}]);
  }
  for (const [b, rows] of loose) out.push({id: `b:${b}`, title: byId.get(b)?.title ?? 'Elsewhere', ...(b && {boardId: b}), ...take(rows)});
  return out;
}

/** The "requires" links among the ideas showing, each as what it leans on (from) and what leans on it (to). */
export const linksAmong = (rows: IdeaRow[], edges: GraphData['edges']) => { const on = new Set(rows.map(r => r.key)); return edges.filter(e => e.kind === 'requires' && on.has(e.from) && on.has(e.to) && e.from !== e.to); };

/** How far down the picture an idea sits: one row below the deepest idea it leans on. */
export function depthsOf(keys: string[], links: {from: string; to: string}[]): Map<string, number> {
  const needs = new Map<string, string[]>();
  for (const l of links) needs.set(l.to, [...(needs.get(l.to) ?? []), l.from]);
  const d = new Map<string, number>(), at = (k: string, stack: Set<string>): number => {
    if (d.has(k)) return d.get(k)!;
    if (stack.has(k)) return 0;
    stack.add(k);
    const v = Math.max(-1, ...(needs.get(k) ?? []).map(x => at(x, stack))) + 1;
    stack.delete(k); d.set(k, v); return v;
  };
  for (const k of keys) at(k, new Set());
  return d;
}

/** A source's name for a small label: the part before its first comma, colon or bracket ("Kurzgesagt, Quantum Computers
 *  Explained" is "Kurzgesagt"). A title with none of those is kept whole, never cut. */
export const shortSource = (title: string) => { const head = title.split(/,\s|:\s|\s\(|\s[-\u2013\u2014]\s/)[0].trim(); return head.length >= 3 ? head : title; };
