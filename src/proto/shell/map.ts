// A main session's Map: the learner's goal and a free outline of what to read, watch and work on for it. It is not a
// form. A flat list of four lines and a three-level outline are both maps: a line with lines under it is a heading of
// whoever wrote it, a line with an address is a source, and any line can open a channel (a whiteboard of its own) to
// work in. The tutor writes and rewrites it with its set_map tool (convex/maps.ts); the learner renames, cuts, finishes,
// moves and adds lines by hand in the Map panel (MapPanel.tsx). Pure, and run on both sides.
// It has no dates, no weekly grid and no score: only where the learner is and what is left. The line on the last sitting
// (log) is kept for the tutor ("where was I"); the Map panel does not draw it.
import {linkOf, type LinkKind} from './links';

/** open: still ahead. done: the learner finished it. cut: the learner dropped it; it stays, struck through, so both
 *  sides can see what was dropped, and the tutor can never bring it back. */
export type NodeState = 'open' | 'done' | 'cut';
/** text: the line itself. learn: what the learner will get from it, one to three short points (from what was read of
 *  the source, never from its title alone; a line without them is drawn as before). note: one line on why it is here. url: the source it opens (its kind is read off the address).
 *  mins: how long it takes. guess: that length is the tutor's estimate, not one read from the source or a lookup: the
 *  map draws it as "about 15 min" and says nothing more about it. verdict: the learner's own line once it is done. counters and quote go together:
 *  the line this one argues against, and the words of this source that do the arguing. boardId: the channel opened for
 *  it, set by the app only. rough: a line the learner added in their own words that is not worked out yet (no source,
 *  no channel); pressing it takes it to the main chat, and it goes once the tutor rewrites the line or a channel opens.
 *  project: a heading the learner started as a project ("Start a project"), set by the app only: its steps are the lines
 *  under it, and its own channel (boardId) shows those same lines as a small map beside its chat (subMap), where the tutor
 *  drafts them (rewriteSteps). There is one list of steps, this one: each step opens a channel like any other line.
 *  origin: what kind of source it is (the original result, a review, a company's own telling, commentary), set by the
 *  tutor only when what it was given of the source shows it; a quiet word in the line's meta.
 *  own: the learner's own find, put on the map by the app when they pasted its link (or pressed Add to map): theirs to
 *  take off again with one press (dropOwn).
 *  hand: when the learner last changed the line by hand (added, renamed, finished, cut, put back), set by the app only: a
 *  rewrite the tutor wrote from an older reading of the map does not undo it (rewrite, `since`).
 *  children: the lines under it, three levels deep at most. */
export const ORIGINS = ['primary', 'review', 'vendor', 'commentary'] as const;
export type Origin = typeof ORIGINS[number];
/** An idea a source teaches, as the tutor drafted it: its name, and the two or three things he will be able to do once
 *  he has it (each a short claim starting with a verb). The words live here, on the map; the memory keeps one row per
 *  idea and per thing under it (convex/memory/planned.ts), which is where answers land and marks are read from. */
export type Idea = {name: string; can: string[]};
export type MapNode = {id: string; text: string; ideas?: Idea[]; learn?: string[]; note?: string; url?: string; origin?: Origin; mins?: number; guess?: boolean; state: NodeState; verdict?: string;
  counters?: string; quote?: string; boardId?: string; rough?: boolean; project?: boolean; own?: boolean; hand?: number; children?: MapNode[];
  /** when the line was first opened (its channel made) and when it was marked done, with its place on the map at each, set
   *  by the app only (lineTimes.ts) and never shown */
  openedAt?: number; openedPos?: number; doneAt?: number; donePos?: number};
/** goal: the learner's, in their words. why and budget: what it is for and how much time they have, when they said.
 *  log: one line on the last sitting ("did X, next is Y"). was: earlier goals, newest last. seq: the highest line number
 *  ever given, so an id is never given twice. at: when it last changed. draft: the tutor's draft, which the learner
 *  has not pressed or edited yet (the tutor rewriting it again does not end that). */
export type LearnMap = {goal: string; why?: string; budget?: string; nodes: MapNode[]; log?: string; was?: string[]; seq: number; at: number; draft?: boolean;
  /** which of the map's two tabs he last chose: the lines (unset) or the same map as a list of ideas */
  tab?: 'ideas';
  /** how much to offer him on this map unasked (lessons, tests): 0 nothing, 1 some, 2 a lot. Set by the map tutor from
   *  what he said about his goal (map_view), and moved by what he does: taking a lesson raises it, declining an offer
   *  lowers it. Never shown and never named to him. Unset: the tutor has not judged it yet */
  offer?: Level};
export type Tab = 'material' | 'ideas';
export type Level = 0 | 1 | 2;
/** How much to offer on a map, for anything that offers lessons or tests on it: some, until the tutor or his own acts say otherwise. */
export const offerLevel = (m: Pick<LearnMap, 'offer'> | null | undefined): Level => m?.offer ?? 1;
const level = (n: number): Level => (n <= 0 ? 0 : n >= 2 ? 2 : 1);

export const MAX_DEPTH = 3;
export const MAX_NODES = 80;
export const MAX_LEARN = 3;
export const MAX_IDEAS = 4;
export const MAX_CAN = 3;
export const MAX = {goal: 160, why: 200, budget: 60, text: 240, learn: 110, idea: 60, can: 90, note: 220, verdict: 200, quote: 300, log: 220, mins: 600} as const;
const KEEP_GOALS = 5;

export const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max).trimEnd() : '');
/** A line's own words: kept whole up to the limit, and past it cut at the last word that fits, with an ellipsis, never
 *  in the middle of a word. */
export const words = (v: unknown, max: number) => {
  const all = line(v, Infinity);
  if (all.length <= max) return all;
  const cut = all.slice(0, max - 1), space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, '')}…`;
};
/** A line's "you will learn" points as kept: at most MAX_LEARN, each whole up to MAX.learn and cut at a word past it. */
export const learnOf = (v: unknown): string[] => (Array.isArray(v) ? v.map(x => words(x, MAX.learn)).filter(Boolean).slice(0, MAX_LEARN) : []);
/** A line's ideas as kept: at most MAX_IDEAS, each named, each with at most MAX_CAN things he will be able to do. An idea
 *  with no thing under it is kept by its name alone. Two ideas of one name are one. */
export function ideasOf(v: unknown): Idea[] {
  if (!Array.isArray(v)) return [];
  const out: Idea[] = [];
  for (const x of v) {
    const r = (x && typeof x === 'object' ? x : {}) as {name?: unknown; can?: unknown};
    const name = words(r.name, MAX.idea);
    if (!name || out.some(i => i.name.toLowerCase() === name.toLowerCase())) continue;
    const can = (Array.isArray(r.can) ? r.can : []).map(c => words(c, MAX.can)).filter((c, i, all) => c && all.findIndex(x => x.toLowerCase() === c.toLowerCase()) === i);
    out.push({name, can: can.slice(0, MAX_CAN)});
    if (out.length >= MAX_IDEAS) break;
  }
  return out;
}
/** A line's why as kept: one short clause. Of what the tutor wrote, the first sentence that is about the source, never
 *  one about what the tutor itself could not read or had to estimate ("Length is my estimate", "I have only its title"):
 *  those are not the learner's to read on every line. hedged: such a sentence was there and spoke of the length. */
// (the tutor speaking of itself or of how it got a length; never a topic word such as "estimation" or "the Born approximation")
const CAVEAT = /\b(my (own )?(estimate|guess)|(is|are|was) (only )?(an?|my) (rough )?(estimate|guess)|(minutes?|mins|length|time) (is |are |was )?(estimated|guessed|approximate)|estimated from|from its (pages|page count|length|title)|(only|just) (have )?(its|the) (title|name|date)|(its|the) title (only|alone)|title and date|I (have|had|could|couldn['’]?t|did|didn['’]?t|haven['’]?t|only|just))\b/i;
const LENGTH = /\b(length|minutes?|mins?|long|pages?)\b/i;
// a sentence ends at a full stop that is not an abbreviation's or an initial's ("Dr. Preskill", "vs. Ng", "U.S. labs")
const SENTENCE = /(?<=[.!?])(?<!\b(?:vs|etc|Dr|Mr|Mrs|Ms|St|Prof|al|Fig|No|cf|\p{Lu})\.)\s+(?=[\p{Lu}"“(])/u;
const CLAUSE = /\s*[;:]\s+|\s+-\s+/;
export function whyOf(v: unknown): {note: string; hedged: boolean} {
  // (a sentence with no hedge in it is kept as written; one with a hedge loses that clause only: "Gentle start; length is my estimate")
  const said = line(v, 2000).split(SENTENCE).map(x => (CAVEAT.test(x) ? x.split(CLAUSE) : [x]));
  const first = said.map(clauses => clauses.filter(c => !CAVEAT.test(c))).find(clauses => clauses.length);
  return {note: words((first ?? []).join('; '), MAX.note), hedged: said.flat().some(c => CAVEAT.test(c) && LENGTH.test(c))};
}
const minsOf = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 1 ? Math.min(MAX.mins, Math.round(v)) : undefined);
// one video is one source under any of its addresses, and one paper under any of its versions
export const sourceOf = (url: string) => { const l = linkOf(url); return l?.id ? `${l.kind}:${l.kind === 'paper' ? l.id.replace(/v\d+$/, '') : l.id}` : url; };
/** Two lines are the same thing when they share a source, or with no source between them the same words. */
const same = (a: {text: string; url?: string}, b: {text: string; url?: string}) =>
  a.url && b.url ? sourceOf(a.url) === sourceOf(b.url) : !a.url && !b.url && a.text.toLowerCase() === b.text.toLowerCase();

/** A line's length as the learner reads it: an estimate says so in one word. */
export const minsWords = (n: {mins?: number; guess?: boolean}) => (n.mins ? `${n.guess ? 'about ' : ''}${n.mins} min` : '');
export const kindOf = (n: {url?: string}): LinkKind | undefined => (n.url ? linkOf(n.url)?.kind : undefined);

// ---- reading the outline

export type Placed = {node: MapNode; depth: number; parent?: MapNode; path: MapNode[]};
/** Every line in reading order, with how deep it sits and the lines above it. */
export function walk(nodes: MapNode[], depth = 1, path: MapNode[] = []): Placed[] {
  return nodes.flatMap(node => [{node, depth, parent: path[path.length - 1], path}, ...walk(node.children ?? [], depth + 1, [...path, node])]);
}
export const find = (m: LearnMap, id: string) => walk(m.nodes).find(p => p.node.id === id);
/** The line a channel was opened for. */
export const nodeOfBoard = (m: LearnMap, boardId: string) => walk(m.nodes).find(p => p.node.boardId === boardId);

/** What is left to do, in reading order: open lines with no open line under them, outside anything cut or finished. */
export function ahead(m: LearnMap): MapNode[] {
  const live = (p: Placed) => p.node.state === 'open' && p.path.every(a => a.state === 'open');
  // (a heading whose lines are all finished is finished with them: it has no circle of its own to press)
  const spent = (n: MapNode): boolean => { const on = (n.children ?? []).filter(c => c.state !== 'cut'); return on.length > 0 && on.every(c => c.state === 'done' || spent(c)); };
  return walk(m.nodes).filter(p => live(p) && !(p.node.children ?? []).some(c => c.state === 'open') && !spent(p.node)).map(p => p.node);
}
/** "You are here": the next source still ahead, or with no source left the next line. */
export const upNext = (m: LearnMap) => { const left = ahead(m); return left.find(n => n.url) ?? left[0]; };
/** What the map counts, in one place for the Map's "N left" and the sidebar's "2 of 7": every line of work that is not
 *  inside a project, and each project as one thing however many steps it has (it is done when its steps are, or when it
 *  is marked done itself). Steps are the project's own count ("2 of 5 steps" on its heading), so starting a project adds
 *  one to the map's total, not five. Cut lines count nowhere. */
export function tally(m: LearnMap): {done: number; total: number; left: MapNode[]} {
  const units = walk(m.nodes).filter(p => onMap(p) && !p.path.some(a => a.project) && (p.node.project || !hasLines(p.node)));
  // (finished: marked done itself or under a heading that is; a project also once every one of its steps is)
  const finished = (p: Placed) => p.node.state === 'done' || p.path.some(a => a.state === 'done') || (!!p.node.project && stepsOf(p.node).total > 0 && stepsOf(p.node).done === stepsOf(p.node).total);
  const left = units.filter(p => !finished(p)).map(p => p.node);
  return {done: units.length - left.length, total: units.length, left};
}
const onMap = (p: Placed) => p.node.state !== 'cut' && p.path.every(a => a.state !== 'cut');
const hasLines = (n: MapNode) => (n.children ?? []).some(c => c.state !== 'cut');
/** A project's steps: the lines of work under its heading that are still on the map, and how many are done. */
export function stepsOf(n: MapNode): {done: number; total: number} {
  const steps = walk(n.children ?? []).filter(p => onMap(p) && !hasLines(p.node));
  return {done: steps.filter(p => n.state === 'done' || p.node.state === 'done' || p.path.some(a => a.state === 'done')).length, total: steps.length};
}
/** How much is left, as the Next row reads it: the count of what is ahead (tally), and the minutes added up when the lines
 *  carry them. A total only adds what is known: with every line timed it is the time left; with some untimed it says how
 *  many it covers; with fewer than half timed it is left off, as it would mislead more than help. Never a score. */
export function leftLine(m: LearnMap): string {
  const left = tally(m).left, timed = left.filter(n => n.mins);
  if (!left.length) return '';
  const count = `${left.length} left`;
  if (timed.length * 2 < left.length) return count;
  const sum = timed.reduce((t, n) => t + (n.mins ?? 0), 0), r = sum < 10 ? sum : Math.round(sum / 5) * 5;
  const time = r < 90 ? `${r} min` : `${Math.floor(r / 60)} h${r % 60 ? ` ${r % 60} min` : ''}`;
  return timed.length === left.length ? `${count} · about ${time}` : `${count} · about ${time} for ${timed.length} of them`;
}
// the tutor names the line it argues against in its own words, near enough to the line's text
const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const names = (said: string, text: string) => { const a = bare(said), b = bare(text); if (!a || !b) return false; const [s, l] = a.length < b.length ? [a, b] : [b, a]; return a === b || (s.length >= 12 && (` ${l} `.includes(` ${s} `) || a.slice(0, 24) === b.slice(0, 24))); };
/** Whether a line still argues against something on the map: not once the line it names was cut by the learner (and
 *  no line still ahead goes by that name), so neither the panel nor the tutor calls it a counterpoint any more. */
export const countering = (m: LearnMap, n: MapNode) => {
  if (!n.counters || !n.quote) return false;
  const named = walk(m.nodes).filter(p => p.node.id !== n.id && names(n.counters!, p.node.text)).map(p => p.node);
  return !named.length || named.some(x => x.state !== 'cut');
};
/** The line that holds this source, when the map has one (a line still on the map before a cut one). */
export const lineOfSource = (m: LearnMap, url: string): MapNode | undefined => {
  const link = linkOf(url), hits = link ? walk(m.nodes).map(p => p.node).filter(n => n.url && sourceOf(n.url) === sourceOf(link.url)) : [];
  return hits.find(n => n.state !== 'cut') ?? hits[0];
};
/** A line marked done with one click and nothing behind it: no channel was ever opened for it and the learner said nothing
 *  about it. The map says "Done" for it as for any finished line; the tutor is told it is not something they studied. */
export const tickedOnly = (n: MapNode) => n.state === 'done' && !n.boardId && !n.verdict;
/** A line still to be worked out with the tutor: the learner's own words, with no source and no channel yet. */
export const isRough = (n: MapNode) => !!n.rough && !n.url && !n.boardId && n.state === 'open';

/** The map as the sidebar lists it under its main session: every line that is work (not a heading, not cut), in map
 *  order, each with where it stands. now: the line "you are here" points at. It is wayfinding, not a sequence: any row
 *  can be pressed in any order. folded: the channels of cut lines, which the sidebar leaves out (a cut line's channel is
 *  not a whiteboard of its own: it is reached again by putting the line back). */
export type Wayline = {id: string; text: string; state: 'done' | 'now' | 'todo'; boardId?: string; url?: string; rough?: boolean; project?: boolean;
  /** a project's heading with steps under it, listed for its channel: a place to go, not a line of work, so it is never counted */
  heading?: boolean};
export function waylines(m: LearnMap): {lines: Wayline[]; done: number; total: number; folded: string[]} {
  const next = upNext(m);
  const heads = (n: MapNode) => (n.children ?? []).some(c => c.state !== 'cut');
  const lines = walk(m.nodes).filter(p => p.node.state !== 'cut' && p.path.every(a => a.state !== 'cut') && (!heads(p.node) || (!!p.node.project && !!p.node.boardId)))
    .map(({node: n}): Wayline => ({id: n.id, text: n.text, state: n.state === 'done' ? 'done' : n.id === next?.id ? 'now' : 'todo', ...(n.boardId && {boardId: n.boardId}), ...(n.url && {url: n.url}), ...(isRough(n) && {rough: true}), ...(n.project && {project: true}), ...(heads(n) && {heading: true})}));
  // the channels of lines that are cut (or sit under a cut heading): they fold away with their line, and come back with it
  const folded = walk(m.nodes).filter(p => p.node.boardId && (p.node.state === 'cut' || p.path.some(a => a.state === 'cut'))).map(p => p.node.boardId!);
  // (the count beside the main session is the map's own: tally, where a project is one thing)
  const {done, total} = tally(m);
  return {lines, done, total, folded};
}
/** The sidebar's rows for a map: only where the learner has been (a line whose channel still exists) and the one line
 *  that is next. The rest of what is ahead stays on the map, so the sidebar never reads as a list of things owed. */
export const sideLines = (lines: Wayline[], has: (boardId: string) => boolean) => lines.filter(l => (!!l.boardId && has(l.boardId)) || l.state === 'now');
/** How many lines ahead the Map draws in full: the one that is next and the two after it. */
export const FULL_AHEAD = 3;
/** The lines the Map draws in full (title, what you will learn, why): everything finished, the line that is next and
 *  the two after it. Any later line is one quiet title row until the learner presses it open. Headings are not lines of
 *  work and are always drawn. */
export function inFull(m: LearnMap): Set<string> {
  const left = ahead(m), next = upNext(m), order = next ? [next, ...left.filter(n => n.id !== next.id)] : left;
  return new Set([...walk(m.nodes).filter(p => p.node.state === 'done').map(p => p.node.id), ...order.slice(0, FULL_AHEAD).map(n => n.id)]);
}
export const cutLines = (m: LearnMap) => walk(m.nodes).filter(p => p.node.state === 'cut').map(p => p.node);

/** The map as plain markdown to paste elsewhere (a note, a message): the goal and what it is for, what is done with the
 *  learner's verdicts, and what is next. Cut lines are left out. */
export function toText(m: LearnMap): string {
  const src = (n: MapNode) => { const k = kindOf(n); return [k && k[0].toUpperCase() + k.slice(1), n.mins && minsWords(n)].filter(Boolean).join(', '); };
  const item = (n: MapNode) => `- ${n.text}${src(n) ? ` (${src(n)})` : ''}${n.url ? ` ${n.url}` : ''}`;
  const done = walk(m.nodes).filter(p => p.node.state === 'done').map(p => `${item(p.node)}${p.node.verdict ? `\n  You said: "${p.node.verdict}"` : ''}`);
  const next = ahead(m).map(item);
  return [`# ${m.goal}`, [m.why, m.budget].filter(Boolean).join(' · '),
    done.length && `## Done\n${done.join('\n')}`,
    `## Next\n${next.length ? next.join('\n') : 'Nothing left on the map.'}`,
    m.log && `Last sitting: ${m.log}`].filter(Boolean).join('\n\n') + '\n';
}

// ---- the learner's own changes, each small enough to apply to whatever the map holds by the time it lands

export type Edit =
  | {op: 'rename'; id: string; text: string}
  | {op: 'cut'; id: string}
  | {op: 'restore'; id: string}
  | {op: 'done'; id: string; verdict?: string}
  | {op: 'undone'; id: string}
  | {op: 'verdict'; id: string; verdict: string}
  /** past that many of the lines beside it that are still on the map: toward the start (negative) or the end. One step
   *  is the keyboard's move; a drop anywhere among its siblings is the count of lines it passed. */
  | {op: 'move'; id: string; by: number}
  /** dropped by a drag: into the lines under the heading `into` (the top level when left out), before the line `before`
   *  (the end when left out). A line can leave its heading or join another; a heading moves only with what fits the depth. */
  | {op: 'place'; id: string; into?: string; before?: string}
  /** a new line after `after`, or at the end of the map when it is left out */
  | {op: 'add'; text: string; after?: string}
  | {op: 'goal'; text: string}
  /** a project started by the learner: a heading at the end of the map, in their words, with no steps yet */
  | {op: 'project'; text: string}
  /** the learner pressed a line: nothing on the map changes but that it is no longer an untouched draft */
  | {op: 'seen'}
  /** the line on the last sitting. Written by the app and the tutor; asEdit never makes one from the learner's screen */
  | {op: 'log'; text: string}
  /** the tab he chose, from the map or said in the chat */
  | {op: 'tab'; tab: Tab}
  /** how much to offer, as the map tutor judged it (map_view); never from his screen */
  | {op: 'offer'; level: Level}
  /** one step more or less to offer, from what he did: took a lesson (1) or declined an offer (-1) */
  | {op: 'offer-by'; by: 1 | -1};

/** What came in from outside as one change, or null when it is not one. */
export function asEdit(raw: unknown): Edit | null {
  const e = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = typeof e.id === 'string' && e.id && e.id.length <= 20 ? e.id : null;
  const text = typeof e.text === 'string' ? e.text : null;
  if (e.op === 'seen') return {op: 'seen'};
  if (e.op === 'tab') return e.tab === 'material' || e.tab === 'ideas' ? {op: 'tab', tab: e.tab} : null;
  if (e.op === 'offer-by') return e.by === 1 || e.by === -1 ? {op: 'offer-by', by: e.by} : null;
  if (e.op === 'goal' || e.op === 'project') return text !== null ? {op: e.op, text} : null;
  if (e.op === 'add') return text !== null ? {op: 'add', text, ...(typeof e.after === 'string' && e.after.length <= 20 && {after: e.after})} : null;
  if (!id) return null;
  if (e.op === 'rename') return text !== null ? {op: 'rename', id, text} : null;
  if (e.op === 'cut' || e.op === 'restore' || e.op === 'undone') return {op: e.op, id};
  if (e.op === 'done') return {op: 'done', id, ...(typeof e.verdict === 'string' && {verdict: e.verdict})};
  if (e.op === 'verdict' && typeof e.verdict === 'string') return {op: 'verdict', id, verdict: e.verdict};
  if (e.op === 'place') {
    const ref = (x: unknown) => (typeof x === 'string' && x && x.length <= 20 ? x : undefined);
    if ((e.into !== undefined && !ref(e.into)) || (e.before !== undefined && !ref(e.before))) return null;
    return {op: 'place', id, ...(ref(e.into) && {into: ref(e.into)}), ...(ref(e.before) && {before: ref(e.before)})};
  }
  if (e.op === 'move' && typeof e.by === 'number' && Number.isInteger(e.by) && e.by !== 0 && Math.abs(e.by) <= MAX_NODES) return {op: 'move', id, by: e.by};
  return null;
}

/** The outline with the line `id` replaced by what `f` makes of it (a list to put in its place: none removes it). */
function mapAt(nodes: MapNode[], id: string, f: (n: MapNode, siblings: MapNode[], at: number) => MapNode[] | null): MapNode[] | null {
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.id === id) { const put = f(n, nodes, i); return put && [...nodes.slice(0, i), ...put, ...nodes.slice(i + 1)]; }
    if (n.children) { const inner = mapAt(n.children, id, f); if (inner) return nodes.map(x => (x === n ? {...n, children: inner} : x)); }
  }
  return null;
}
const siblingsOf = (nodes: MapNode[], id: string): MapNode[] | null => {
  if (nodes.some(n => n.id === id)) return nodes;
  for (const n of nodes) { const s = n.children && siblingsOf(n.children, id); if (s) return s; }
  return null;
};

// (anything the learner or the app does to the map ends its time as an untouched draft)
const touched = ({draft: _, ...m}: LearnMap): LearnMap => m;
const stamp = (m: LearnMap, nodes: MapNode[], now: number, more: Partial<LearnMap> = {}): LearnMap => ({...touched(m), ...more, nodes, at: now});
const withGoal = (m: LearnMap, goal: string): Pick<LearnMap, 'goal' | 'was'> =>
  goal.toLowerCase() === m.goal.toLowerCase() ? {goal, was: m.was} : {goal, was: [...(m.was ?? []), m.goal].slice(-KEEP_GOALS)};

/** The map after one change by the learner. A change that names a line the map no longer holds, or that does not apply
 *  to the state the line is in now, changes nothing (the same object comes back). */
export function edit(m: LearnMap, e: Edit, now: number): LearnMap {
  if (e.op === 'log') { const log = line(e.text, MAX.log); return log && log !== m.log ? {...m, log, at: now} : m; }
  if (e.op === 'seen') return m.draft ? touched(m) : m;
  // (how the map is shown and how much it offers are not changes to its lines: a draft stays a draft)
  if (e.op === 'tab') { const {tab: _, ...rest} = m; return (m.tab ?? 'material') === e.tab ? m : {...rest, ...(e.tab === 'ideas' && {tab: 'ideas' as const}), at: now}; }
  // (what he does moves it between 1 and 2 only: 0, offer nothing unasked, is the map tutor's to set and to lift)
  if (e.op === 'offer' || e.op === 'offer-by') { const was = offerLevel(m), to = e.op === 'offer' ? level(e.level) : was === 0 ? 0 : Math.min(2, Math.max(1, was + e.by)) as Level; return m.offer === to ? m : {...m, offer: to, at: now}; }
  // (the reason under the goal was written for the goal it had: it goes with it, until the tutor or the learner says a new one)
  if (e.op === 'goal') { const goal = line(e.text, MAX.goal); if (!goal || goal === m.goal) return m; const {why: _, ...rest} = touched(m); return {...rest, ...withGoal(m, goal), at: now}; }
  if (e.op === 'add') {
    const text = words(e.text, MAX.text);
    if (!text || walk(m.nodes).length >= MAX_NODES) return m;
    // (their own words, with no source yet: it is worked out in the main chat before it is a channel)
    const node: MapNode = {id: `n${m.seq + 1}`, text, state: 'open', rough: true, hand: now};
    const after = e.after ? mapAt(m.nodes, e.after, n => [n, node]) : null;
    return stamp(m, after ?? [...m.nodes, node], now, {seq: m.seq + 1});
  }
  if (e.op === 'project') {
    const text = words(e.text, MAX.goal);
    if (!text || walk(m.nodes).length >= MAX_NODES) return m;
    // (no steps yet: like a line in their own words, it is worked out in the main chat, which is where its steps are drafted)
    return stamp(m, [...m.nodes, {id: `n${m.seq + 1}`, text, state: 'open', rough: true, project: true, hand: now}], now, {seq: m.seq + 1});
  }
  const change = (f: (n: MapNode) => MapNode | null) => {
    const nodes = mapAt(m.nodes, e.id, n => { const put = f(n); return put && put !== n ? [{...put, hand: now}] : null; });
    return nodes ? stamp(m, nodes, now) : m;
  };
  const bare = ({verdict: _, ...n}: MapNode) => n;
  switch (e.op) {
    case 'rename': { const text = words(e.text, MAX.text); return change(n => (text && text !== n.text ? {...n, text} : null)); }
    case 'cut': return change(n => (n.state === 'cut' ? null : {...bare(n), state: 'cut'}));
    case 'restore': return change(n => (n.state === 'cut' ? {...n, state: 'open'} : null));
    case 'done': {
      const verdict = line(e.verdict, MAX.verdict);
      return change(n => (n.state === 'open' ? {...n, state: 'done', ...(verdict && {verdict})} : null));
    }
    case 'undone': return change(n => (n.state === 'done' ? {...bare(n), state: 'open'} : null));
    case 'verdict': { const verdict = line(e.verdict, MAX.verdict); return change(n => (n.state !== 'done' ? null : verdict ? {...n, verdict} : bare(n))); }
    case 'move': {
      const sib = siblingsOf(m.nodes, e.id);
      if (!sib) return m;
      const at = sib.findIndex(n => n.id === e.id);
      if (sib[at].state === 'cut') return m;
      // (cut lines beside it are stepped over, not counted; a move further than the list goes stops at its end)
      const dir = Math.sign(e.by);
      let to = at;
      for (let i = at + dir, passed = 0; sib[i] && passed < Math.abs(e.by); i += dir) if (sib[i].state !== 'cut') { to = i; passed++; }
      if (to === at) return m;
      const moved = [...sib];
      moved.splice(at, 1); moved.splice(to, 0, sib[at]);
      const swap = (nodes: MapNode[]): MapNode[] => (nodes === sib ? moved : nodes.map(n => (n.children ? {...n, children: swap(n.children)} : n)));
      return stamp(m, swap(m.nodes), now);
    }
    case 'place': {
      const at = find(m, e.id), home = e.into ? find(m, e.into) : undefined;
      if (!at || at.node.state === 'cut' || (e.into && !home) || e.before === e.id) return m;
      // (only under a line that is a heading already, never under itself or its own lines, and never deeper than a map goes)
      const tall = (n: MapNode): number => 1 + Math.max(0, ...(n.children ?? []).map(tall));
      if (home && (!home.node.children?.length || home.node.state === 'cut' || home.node.id === e.id || home.path.some(a => a.id === e.id) || home.depth + tall(at.node) > MAX_DEPTH)) return m;
      const list = home ? home.node.children! : m.nodes;
      if (e.before && !list.some(n => n.id === e.before)) return m;
      // (where it already is: the same list, with the same line after it once cut lines are stepped over)
      const stay = list.filter(n => n.state !== 'cut' || n.id === e.before), here = stay.findIndex(n => n.id === e.id);
      if (here >= 0 && (stay[here + 1]?.id ?? undefined) === e.before) return m;
      const put = (l: MapNode[]) => { const rest = l.filter(n => n.id !== e.id), i = e.before ? rest.findIndex(n => n.id === e.before) : rest.length; return [...rest.slice(0, i), {...at.node, hand: now}, ...rest.slice(i)]; };
      const out = mapAt(m.nodes, e.id, () => [])!;
      // (a heading left with no lines is a line again)
      const tidy = (nodes: MapNode[]): MapNode[] => nodes.map(n => { if (!n.children) return n; const {children, ...rest} = n; return children.length ? {...rest, children: tidy(children)} : rest; });
      const nodes = home ? mapAt(out, home.node.id, h => [{...h, children: put(h.children ?? [])}]) : put(out);
      return nodes ? stamp(m, tidy(nodes), now) : m;
    }
  }
}

/** A channel's line finished from the channel itself (the tutor's finish_line tool, when the learner says they are done
 *  there): the line is marked done with the learner's verdict, and the log says what was finished. All
 *  through edit(), as the main session's own changes are. Refused for a whiteboard that is no line's channel, and for a
 *  line the learner cut. A line already done keeps its state and takes a new verdict only when one is given. */
export function finishLine(m: LearnMap, boardId: string, verdict: string | undefined, now: number, used?: Used): {map: LearnMap; node: MapNode} | {error: string} {
  const found = nodeOfBoard(m, boardId);
  if (!found) return {error: 'This channel was not opened for a line of the map, so there is no line to mark. Nothing was written.'};
  if (found.node.state === 'cut') return {error: `The learner cut "${found.node.text}" from the map. Only they put it back, on the main session. Nothing was written.`};
  let id = found.node.id;
  if (used && found.node.state === 'open') ({map: m, id} = swapped(m, found.node, used, now));
  const at = find(m, id)!;
  const said = line(verdict, MAX.verdict);
  let next = at.node.state === 'done' ? (said ? edit(m, {op: 'verdict', id: at.node.id, verdict: said}, now) : m) : edit(m, {op: 'done', id: at.node.id, ...(said && {verdict: said})}, now);
  if (next === m) return {map: m, node: at.node};  // already done, nothing new: a later log is not overwritten
  // (the next line is left out of the log: the Next row shows it, and would go stale here once the map changes)
  next = edit(next, {op: 'log', text: `Finished "${at.node.text}"${said ? `: "${said}"` : ''}`}, now);
  return {map: next, node: find(next, at.node.id)!.node};
}

/** The source the learner actually spent their time on in a channel (convex/maps.ts usedIn): its address, its title, and
 *  its minutes when known. */
export type Used = {url: string; title?: string; mins?: number};

/** The map with a line moved onto the source its channel swapped in ("got anything shorter"): the line takes the new
 *  source's address, title and length, and the source it had stays right after it as a cut line, so the map shows what
 *  really happened and the old source is never proposed again. The same source, or a line with none, is left alone. */
function swapped(m: LearnMap, n: MapNode, used: Used, now: number): {map: LearnMap; id: string} {
  const url = linkOf(used.url)?.url, same = {map: m, id: n.id};
  if (!url || !n.url || sourceOf(url) === sourceOf(n.url)) return same;
  const others = walk(m.nodes).map(p => p.node).filter(x => x.id !== n.id && x.url && sourceOf(x.url) === sourceOf(url));
  // a source the learner cut never comes back through a swap: the line is finished as it is
  if (others.some(x => x.state === 'cut')) return same;
  // the source swapped in is already another line (open or done): that line is the one they did, and this one is cut,
  // never doubled. The channel moves to that line, so a later finish_line from it lands there and Put back on the cut
  // line brings back a line with no channel.
  const twin = others[0];
  if (twin) {
    const {boardId, ...unlinked} = n;
    let nodes = mapAt(m.nodes, n.id, () => [{...unlinked, state: 'cut', note: `The app swapped it for "${words(twin.text, 120)}" in its channel`}]);
    if (nodes && boardId && !twin.boardId) nodes = mapAt(nodes, twin.id, x => [{...x, boardId}]);
    return nodes ? {map: stamp(m, nodes, now), id: twin.id} : same;
  }
  if (walk(m.nodes).length >= MAX_NODES) return same;
  const text = words(used.title, MAX.text) || n.text, mins = minsOf(used.mins);
  const {mins: _m, guess: _g, note: _n, learn: _l, ideas: _i, counters: _c, quote: _q, origin: _o, ...kept} = n;
  const old: MapNode = {id: `n${m.seq + 1}`, text: n.text, url: n.url, ...(n.mins && {mins: n.mins}), state: 'cut'};
  const nodes = mapAt(m.nodes, n.id, () => [{...kept, text, url, ...(mins && {mins}), note: `Swapped in for "${words(n.text, 120)}" in its channel`}, old]);
  return nodes ? {map: stamp(m, nodes, now, {seq: m.seq + 1}), id: n.id} : same;
}

/** What a channel can do to the map besides finishing its line, when the learner asks for it there in words: cut the
 *  channel's own line ("skip this"), move it onto a shorter source ("something shorter"), or open the line that is next
 *  ("open the next one"). */
export type LineMove = {do: 'cut'} | {do: 'next'} | {do: 'swap'; url: string; title?: string; mins?: number};
export type Moved = {map: LearnMap; did: LineMove['do']; node: MapNode; next?: MapNode};
const NO_WORDS = 'This needs "said": the learner\'s own words asking for it, copied exactly from one of their latest messages in this channel. If they did not ask for it, change nothing and carry on. Nothing was written.';

/** The map after a channel's change_line, or the sentence that says why nothing was done. The rules are the map's own,
 *  held here whatever the tutor sends: only on words the learner said in the channel (heard), only this channel's line,
 *  a finished line is not cut, a source the learner cut never comes back through a swap, and "next" changes nothing on
 *  the map (the app opens the line; next: which one). */
export function lineMove(m: LearnMap, boardId: string, move: LineMove, said: string, heard: readonly string[], now: number): Moved | {error: string} {
  const found = nodeOfBoard(m, boardId);
  if (!found) return {error: 'This channel was not opened for a line of the map, so there is no line to act on. Nothing was written.'};
  if (!saidBy(line(said, 400), heard)) return {error: NO_WORDS};
  const n = found.node, after = (map: LearnMap) => { const left = ahead(map).filter(x => x.id !== n.id); return left.find(x => x.url) ?? left[0]; };
  if (move.do === 'next') {
    const next = after(m);
    return next ? {map: m, did: 'next', node: n, next} : {error: 'Nothing else is left on the map: this line is the last one ahead. Say so in one line. Nothing was opened.'};
  }
  if (n.state === 'cut') return {error: `"${n.text}" is already cut from the map. Nothing was written.`};
  if (n.state === 'done') return {error: `"${n.text}" is finished on their map. A finished line is not cut or swapped from here: they change it on the map. Nothing was written.`};
  if (move.do === 'cut') {
    const map = edit(edit(m, {op: 'cut', id: n.id}, now), {op: 'log', text: `Cut "${words(n.text, 120)}" from its channel`}, now);
    return {map, did: 'cut', node: find(map, n.id)!.node, next: after(map)};
  }
  if (!linkOf(move.url)) return {error: 'The address of the shorter source is not a public https one. Give the full address from a lookup. Nothing was written.'};
  const {map, id} = swapped(m, n, {url: move.url, ...(move.title && {title: move.title}), ...(move.mins && {mins: move.mins})}, now);
  if (map === m) return {error: `"${n.text}" was not swapped: the source you gave is the one it already holds, is one the learner cut, or the map is full. Offer a different one. Nothing was written.`};
  return {map, did: 'swap', node: find(map, id)!.node, next: after(map)};
}

/** What change_line answers. taking: the app can take the learner to the next line itself (the local session); without
 *  it they open it from the sidebar. */
export function lineMoved(r: Moved, taking: boolean): string {
  const next = r.next ? `Next on the map is "${r.next.text}".` : 'Nothing else is left on the map.';
  if (r.did === 'next') return taking
    ? `The app is taking the learner to "${r.next!.text}", the next line of their map, in its own channel. In one line, say it is opening. Say nothing about what it holds: its own channel does.`
    : `The line after this one on their map is "${r.next!.text}". In one line, name it and say they open it from the map, or from its row under the main session in the sidebar. Do not say you opened it.`;
  if (r.did === 'cut') return `Cut "${r.node.text}" from the learner's map. The bar above this chat now says so, with Put it back. ${next} In one line, say it is cut and that Put it back above undoes it, then name the next line${r.next ? ' and offer to open it' : ''}. Never argue for the line.`;
  return `The line on the learner's map now holds "${r.node.text}"${r.node.mins ? ` (${r.node.mins} min)` : ''}, and the source it had is kept below it as cut. Now open the new source beside this chat with open_video or open_page (asked true), and say in one line what changed on the map.`;
}

/** What finish_line answers once the line is marked: what the learner now sees, and what to say. */
export function finishedLine(m: LearnMap, node: MapNode): string {
  const next = upNext(m);
  return `Marked "${node.text}" done on the learner's map${node.verdict ? `, with their words "${node.verdict}"` : ''}. ${next ? `Next on the map is "${next.text}".` : 'Nothing is left on the map.'} In one line, tell them it is marked on their map and ${next ? 'name the next line and offer to open it for them' : 'that the map has nothing left, so the main session is where to ask what next'}. Do not plan the rest of the map here.`;
}

/** The first message of a channel opened for a line with no source, and of a new project: sent quietly (the learner
 *  sees only the tutor's answer), so the channel opens with the tutor already on the line or the project's goal
 *  (prompts/map-channel.md). */
/** What the tutor is told when he takes its offer of a project on a whiteboard that has no map yet: a project is a heading
 *  on the map, so the map is drafted first and the project is offered again on it. */
export const noMapProject = (aim: string) => `[The learner said yes to starting the project "${aim.replace(/\s+/g, ' ').trim().slice(0, 160)}". This whiteboard has no map yet, and a project is a heading on the map. Draft the map now with set_map from what they have said and handed in here, with the sources they gave as its lines, and ask nothing more first. Say in one line that the map comes first and the project goes on it. Then offer the project again with offer_learner: kind "start_project", the same topic, one option "Start it".]`;
export const lineOpening = (text: string) => `I opened "${text}" from my map. Start me on it: the first thing to do for my goal, in a few lines.`;
/** The quiet message a press on a rough line sends to the main chat (prompts/map-main.md, "A line still in their words"). */
export const roughOpening = (n: {id: string; text: string}) => `I pressed the line "${n.text}" [${n.id}] on my map. It has no source yet. Help me work it out.`;
/** The quiet first message of a project's own channel (prompts/map-channel.md, "A project"). steps: how many it already
 *  has, for one whose steps were drafted before it had a channel. */
export const projectChannelOpening = (text: string, steps: number) => steps
  ? `I opened my project "${text}". It has ${steps} ${steps === 1 ? 'step' : 'steps'} already, beside this chat. Tell me in a line or two where to start.`
  : `I started a project: "${text}". Draft its steps with me.`;

/** The app's own change when a channel is opened for a line: the line remembers it. Not a change the learner or the tutor can send. */
export function linkChannel(m: LearnMap, id: string, boardId: string, now: number): LearnMap {
  const nodes = mapAt(m.nodes, id, ({rough: _, ...n}) => [{...n, boardId}]);
  return nodes ? stamp(m, nodes, now) : m;
}

// a line still named as maps.openSource names a pasted link: host and path, no spaces
export const ADDRESS_NAME = /^[\w.-]+\.[a-z]{2,}(\/\S*)?$/i;
/** The title a line's channel takes when its source is swapped for another: the new line's, when the channel was
 *  still called by the old line. Null when it keeps its title (the learner named it, or nothing changed). */
export const swappedTitle = (title: string, was: string, now: string): string | null => (title === was && now !== was ? now.slice(0, 120) : null);
/** What a channel's line is called when "Add to map" puts it on the map: its source's title, unless that is still a raw
 *  address (a page that would not be read) and the channel has since been given a real name. */
export const adoptName = (sourceTitle: string | undefined, channelTitle: string): string =>
  sourceTitle && !(ADDRESS_NAME.test(sourceTitle) && !ADDRESS_NAME.test(channelTitle)) ? sourceTitle : channelTitle;
/** What the app read of the source a line's channel holds: its length and its title. The line stops claiming more minutes than the
 *  source has (a length the tutor guessed), and takes the source's length when it had none. A line with fewer minutes is
 *  a part of the source ("the first 20 minutes") and keeps them. Another source in the channel changes nothing. */
export function readSource(m: LearnMap, boardId: string, src: Used, now: number): LearnMap {
  const at = nodeOfBoard(m, boardId), url = linkOf(src.url)?.url;
  if (!at || !url || !at.node.url || sourceOf(at.node.url) !== sourceOf(url)) return m;
  // (a length read from the source is known: it replaces an estimate of the whole, and an estimate of a part stays one)
  const got = minsOf(src.mins), mins = got && (!at.node.mins || at.node.mins > got) ? got : undefined;
  // (their own find is called by its address only until its title is known)
  const title = words(src.title, MAX.text), text = at.node.own && title && ADDRESS_NAME.test(at.node.text) && title !== at.node.text ? title : undefined;
  if (!mins && !text) return m;
  const nodes = mapAt(m.nodes, at.node.id, ({guess, ...n}) => [{...n, ...(text && {text}), ...(mins ? {mins} : guess && {guess})}]);
  return nodes ? {...m, nodes, at: now} : m;
}

/** A channel opened on a source that is not on the map (a link handed in on the main session), put on the map by the
 *  learner: a line of its own at the end, or the line that already holds that source when it has no channel. A source
 *  the learner cut stays cut, and a channel already on the map changes nothing (the same object comes back). */
export function adoptChannel(m: LearnMap, src: {text: string; url?: string; mins?: number}, boardId: string, now: number, own = false): LearnMap {
  if (nodeOfBoard(m, boardId)) return m;
  const url = src.url ? linkOf(src.url)?.url : undefined, twin = url ? lineOfSource(m, url) : undefined;
  if (twin) return twin.state === 'cut' || twin.boardId ? m : linkChannel(m, twin.id, boardId, now);
  const text = words(src.text, MAX.text), mins = minsOf(src.mins);
  if (!text || walk(m.nodes).length >= MAX_NODES) return m;
  return stamp(m, [...m.nodes, {id: `n${m.seq + 1}`, text, ...(url && {url}), ...(mins && {mins}), state: 'open', boardId, ...(own && {own: true, hand: now})}], now, {seq: m.seq + 1});
}

/** A name for the learner's own find, from its channel once that has one (the page gave no title of its own): taken only
 *  while the line is still called by its address. */
export function nameOwn(m: LearnMap, boardId: string, title: string, now: number): LearnMap {
  const at = nodeOfBoard(m, boardId), text = words(title, MAX.text);
  if (!at?.node.own || !text || ADDRESS_NAME.test(text) || !ADDRESS_NAME.test(at.node.text)) return m;
  const nodes = mapAt(m.nodes, at.node.id, n => [{...n, text}]);
  return nodes ? {...m, nodes, at: now} : m;
}

/** "Take it off", pressed in the channel of a line that is the learner's own find: the line leaves the map (it was never
 *  the tutor's plan), and its channel stays as a whiteboard under the main session, where Add to map puts it back. Any
 *  other line is cut on the map instead, so this changes nothing for it. */
export function dropOwn(m: LearnMap, boardId: string, now: number): LearnMap {
  const at = nodeOfBoard(m, boardId);
  if (!at?.node.own || at.node.children?.length) return m;
  const nodes = mapAt(m.nodes, at.node.id, () => []);
  return nodes ? stamp(m, nodes, now) : m;
}

// ---- the tutor's rewrite

// a note that calls the line the other side of an argument, in the words tutors use for it
const OPPOSES = /\b(counter-?point|counter-?argument|opposing|opposite view|other side|rebuttal|rebuts|refutes|disagrees|sceptic|skeptic|bear case)\b/i;
const NO_QUOTE = (text: string) => `"${text}" is labelled as arguing against another line, and no line of it was quoted. Check before you label: give "counters" (the line it argues against) and "quote" (the sentence of its abstract or text that disagrees, word for word, from what you were given). If what you have of it does not disagree, it is not a counterpoint: say what it is instead, or look for one that is.`;
const NO_GOAL_WORDS = 'A new goal needs "said": their own words that state it, copied exactly from one of their recent messages. For a first map when they stated no goal ("idk", "skip", "just go"), the goal is the topic as they typed it, and "said" is that message copied whole, however short ("crispr"). Send the map again that way. For a changed goal, keep the goal as it is or ask them what they want it to be. Never mention this check to the learner.';

const plain = (s: string) => s.toLowerCase().replace(/[‘’]/g, '\'').replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const whole = (s: string) => s.replace(/[\s.!?]+$/, '');
/** Whether the learner said these words, near enough to count as quoting them (case, curly quotes and spacing aside):
 *  a phrase of 8 characters or more inside one of their messages, or a whole message however short, since a topic they
 *  typed on its own ("crispr", "AI") is their words. */
export const saidBy = (said: string, heard: readonly string[]) => {
  const s = plain(said);
  return !!s && heard.some(h => { const t = plain(h); return (s.length >= 8 && t.includes(s)) || whole(t) === whole(s); });
};

type Raw = Record<string, unknown>;

/** The map as the tutor rewrote it, or the sentence that says why it was not kept (the tutor reads it and tries again).
 *  heard: the learner's recent messages, which a new goal must quote. The tutor sends every line it wants, in order.
 *  What it cannot do, whatever it sends:
 *  - set or change the goal unless the learner stated it, in words it quotes from them;
 *  - bring back a line the learner cut (a line that is the same source or words as a cut one is refused);
 *  - lose what the learner did: a finished or cut line it left out stays, and so does one with a channel opened for it,
 *    and a verdict the learner wrote is kept;
 *  - call a line a counterpoint without quoting the words of the source that disagree;
 *  - link anything but a public https address, or reuse an id;
 *  - undo what the learner did by hand while it was answering. since: when its turn began, which is when it read the
 *    map. A line the learner changed after that keeps their name for it and the state they left it in, and a line they
 *    added after that stays, at the end, though the tutor could not have sent it. */
export function rewrite(stored: LearnMap | undefined, raw: unknown, now: number, heard: readonly string[], since?: number): LearnMap | {error: string} {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Raw;
  if (!Array.isArray(r.nodes)) return {error: 'A map needs "nodes": every line, in order.'};
  const goal = line(r.goal, MAX.goal) || stored?.goal || '';
  if (!goal) return {error: 'A first map needs "goal": what the learner wants, in their words, with "said" quoting them.'};
  const newGoal = !stored || goal.toLowerCase() !== stored.goal.toLowerCase();
  if (newGoal && !saidBy(line(r.said, 400), heard)) return {error: NO_GOAL_WORDS};

  const old = stored ? walk(stored.nodes) : [];
  const taken = new Set<string>();
  let seq = stored?.seq ?? 0, count = 0, error = '';
  const all: MapNode[] = [];
  const build = (list: unknown[], depth: number): MapNode[] => list.flatMap((x): MapNode[] => {
    if (error) return [];
    const n = (x && typeof x === 'object' ? x : {}) as Raw;
    if (depth > MAX_DEPTH) { error = `A map is ${MAX_DEPTH} levels deep at most. Put "${line(n.text, 60)}" one level up.`; return []; }
    let text = words(n.text, MAX.text);
    if (!text) { error = 'Every line needs its "text".'; return []; }
    const url = n.url ? linkOf(String(n.url))?.url : undefined;
    if (n.url && !url) { error = `The address of "${text}" is not a public https one. Give the full address, or leave it out.`; return []; }
    const sent: NodeState = n.state === 'done' || n.state === 'cut' ? n.state : 'open';
    // (an id is taken once: a second line sent under it is matched by what it is, or is new)
    // (and an id whose line has a channel on one source is not taken by another source: that channel holds the old one,
    // so the new source is a line of its own and the old line stays, with its channel, for the learner to cut)
    const byId = old.find(o => o.node.id === n.id && !taken.has(o.node.id))?.node;
    const moved = !!byId?.boardId && !!byId.url && !!url && sourceOf(byId.url) !== sourceOf(url);
    const was = (moved ? undefined : byId) ?? old.find(o => !taken.has(o.node.id) && same(o.node, {text, url}))?.node;
    // (changed by hand since the tutor read the map: the tutor's word for it is from before, so theirs stands)
    if (since !== undefined && was?.hand !== undefined && was.hand >= since) text = was.text;
    const theirs = since !== undefined && was?.hand !== undefined && was.hand >= since;
    const state: NodeState = theirs ? was.state : was?.state === 'done' ? 'done' : sent;  // what they finished stays finished; only the learner undoes or cuts it
    // a cut source stays cut under any id: matched by its address, whichever line it is sent on
    const cutOne = was?.state === 'cut' ? was : url && state !== 'cut' ? old.find(o => o.node.state === 'cut' && o.node.url && same(o.node, {text: o.node.text, url}))?.node : undefined;
    if (cutOne && state !== 'cut') { error = `The learner cut "${cutOne.text}". It stays cut: leave it out or keep it as cut, and choose something else. Only the learner puts a cut line back.`; return []; }
    if (all.some(a => same(a, {text, url}))) { error = `"${text}" is in the map twice. Keep one.`; return []; }
    if (++count > MAX_NODES) { error = `A map holds ${MAX_NODES} lines at most, with the finished and cut ones. Fold some under fewer headings.`; return []; }
    const {note, hedged} = whyOf(n.note), counters = line(n.counters, MAX.text), quote = line(n.quote, MAX.quote);
    if ((counters || OPPOSES.test(note)) && state === 'open' && !(counters && quote.length >= 20)) { error = NO_QUOTE(text); return []; }
    const verdict = state === 'done' ? was?.verdict ?? line(n.verdict, MAX.verdict) : '';
    // a line sent back without its address, length or note keeps the stored ones: a source stays known by its address,
    // so a cut one cannot come back under another title
    const sentMins = minsOf(n.mins), mins = sentMins || was?.mins, keptUrl = url ?? was?.url, keptNote = note || was?.note;
    // a length is an estimate when the tutor says so ("guess"), or said so in the note it was not to write it in; one sent
    // again as it was keeps what it was, and a new length sent as known is taken as known
    const guess = !!mins && (sentMins ? n.guess === true || (hedged && n.guess !== false) || (n.guess === undefined && sentMins === was?.mins && !!was?.guess) : !!was?.guess);
    // (the points are about one source: sent back without them they stay, unless the line now holds another source)
    const sameSource = !url || !was?.url || sourceOf(url) === sourceOf(was.url);
    const sentLearn = learnOf(n.learn), learn = sentLearn.length ? sentLearn : was?.learn && sameSource ? was.learn : undefined;
    // (sent back without them they stay; sent as an empty list they go: the tutor took back what it guessed from a title)
    const sentIdeas = ideasOf(n.ideas), ideas = sentIdeas.length ? sentIdeas : Array.isArray(n.ideas) ? undefined : was?.ideas && sameSource ? was.ideas : undefined;
    const thin = sentIdeas.find(i => i.can.length < 2);
    if (thin) { error = `The idea "${thin.name}" on "${text}" has ${thin.can.length ? 'one thing' : 'no things'} under it. Give each idea two or three things they will be able to do, each 12 words at most and starting with a verb, from what you have of the source; or leave that idea out.`; return []; }
    // (what kind of source it is: only one of the fixed words, only on a line with a source, and kept only with that source)
    const said = typeof n.origin === 'string' ? ORIGINS.find(o => o === (n.origin as string).trim().toLowerCase()) : undefined;
    const origin = !keptUrl ? undefined : said ?? (was?.origin && (!url || !was.url || sourceOf(url) === sourceOf(was.url)) ? was.origin : undefined);
    const against = counters && quote ? {counters, quote} : !counters && !quote && was?.counters && was.quote ? {counters: was.counters, quote: was.quote} : undefined;
    if (was) taken.add(was.id);
    // a line of the learner's own stays rough until the tutor works it out: sent back as it was, it is still theirs to press
    // (a project stays to be worked out until it has steps, whatever else the tutor wrote on its heading)
    const rough = !!was?.rough && !was.boardId && state === 'open' && (was.project ? !keptUrl : !keptUrl && !keptNote && !learn && !ideas && text === was.text);
    const node: MapNode = {id: was?.id ?? `n${++seq}`, text, ...(ideas && {ideas}), ...(learn && {learn}), ...(keptNote && {note: keptNote}), ...(keptUrl && {url: keptUrl}), ...(origin && {origin}), ...(mins && {mins}), ...(guess && {guess}), state, ...(verdict && {verdict}),
      ...against, ...(was?.boardId && {boardId: was.boardId}), ...(rough && {rough}), ...(was?.project && {project: true}), ...(was?.own && {own: true}), ...(was?.hand !== undefined && {hand: was.hand})};
    all.push(node);
    const kids = Array.isArray(n.children) && n.children.length ? build(n.children, depth + 1) : [];
    // (a line with lines under it has been worked out: it is a heading now)
    const {rough: _, ...heading} = node;
    return [kids.length ? {...heading, children: kids} : node];
  });
  let nodes = build(r.nodes, 1);
  if (error) return {error};
  if (!nodes.length) return {error: 'A map needs at least one line.'};

  // what the learner finished, dropped or opened a channel for is theirs: a line the tutor left out goes back under the
  // nearest line above it that is still there (or at the top level), finished ones first and cut ones last
  const late = (n: MapNode) => since !== undefined && n.hand !== undefined && n.hand >= since;
  const left = old.filter(o => !taken.has(o.node.id) && (o.node.state !== 'open' || o.node.boardId || late(o.node)));
  for (const o of [...left.filter(o => o.node.state !== 'cut'), ...left.filter(o => o.node.state === 'cut')]) {
    if (all.length >= MAX_NODES + 20) break;
    const {children: _, ...kept} = o.node;
    all.push(kept);
    const placed = walk(nodes);
    const home = [...o.path].reverse().find(a => (placed.find(p => p.node.id === a.id)?.depth ?? MAX_DEPTH) < MAX_DEPTH);
    // (a line they added while the tutor was answering goes where they put it: at the end)
    const put = (list: MapNode[]) => (kept.state === 'cut' || (kept.state === 'open' && !kept.boardId) ? [...list, kept] : [kept, ...list]);
    nodes = home ? mapAt(nodes, home.id, h => [{...h, children: put(h.children ?? [])}])! : put(nodes);
  }
  // checked on the map as it will be stored, restored lines included
  if (r.newcomer === true) { const long = firstLong({goal, nodes, seq, at: now}); if (long) return {error: long}; }
  const why = r.why === undefined ? stored?.why : line(r.why, MAX.why), budget = r.budget === undefined ? stored?.budget : line(r.budget, MAX.budget);
  const log = r.log === undefined ? stored?.log : line(r.log, MAX.log);
  const g = stored ? withGoal(stored, goal) : {goal};
  return {...g, ...(why && {why}), ...(budget && {budget}), ...(log && {log}), nodes, seq, at: now, ...((!stored || stored.draft) && {draft: true}), ...(stored?.tab && {tab: stored.tab}), ...(stored?.offer !== undefined && {offer: stored.offer})};
}

/** For a newcomer the first two lines ahead are short, known sources: each has an address and its minutes, at most
 *  NEWCOMER_MINS. The sentence that says which line breaks that, or nothing. A long source may come later, or early as a
 *  part of it ("read the abstract and figure 1", with that part's minutes). */
export const NEWCOMER_MINS = 15;
function firstLong(m: LearnMap): string {
  // (a line they already opened a channel for is theirs in progress, not the tutor's pick, so it is not held to this)
  const bad = ahead(m).filter(n => !n.boardId).slice(0, 2).find(n => !n.url || !n.mins || n.mins > NEWCOMER_MINS);
  if (!bad) return '';
  const why = !bad.url ? 'has no source' : !bad.mins ? 'has no known length' : `takes ${bad.mins} minutes`;
  return `This learner is new, so the first two lines ahead are short sources with their minutes, ${NEWCOMER_MINS} or fewer each. "${bad.text}" ${why}. Put a short video or reading with its minutes in its place, give the part to read with that part's minutes ("read the abstract and figure 1", 5), or move it later in the map.`;
}

// ---- a project's own small map

/** A project's small map: the project as the goal and its steps as the lines. It is a view of the same nodes, not a
 *  copy: every change made through it is an ordinary Edit by id on the whole map, so the main map shows it too. Null when
 *  the map no longer holds the project. */
export function subMap(m: LearnMap, projectId: string): LearnMap | null {
  const at = find(m, projectId);
  return at ? {goal: at.node.text, nodes: at.node.children ?? [], seq: m.seq, at: m.at} : null;
}
/** The first step of a project still ahead, in order: what "open the first step" opens. */
export const firstStep = (m: LearnMap, projectId: string): MapNode | undefined => { const sub = subMap(m, projectId); return sub ? ahead(sub)[0] : undefined; };
/** Whether a project's steps are drafted and none is started: no step has a channel or is done. The moment the app
 *  offers to open the first one. */
export function stepsUnstarted(m: LearnMap, projectId: string): boolean {
  const sub = subMap(m, projectId);
  return !!sub && ahead(sub).length > 0 && walk(sub.nodes).every(p => !p.node.boardId && p.node.state !== 'done');
}

export const MAX_STEPS = 12;
const asSent = (n: MapNode): Raw => ({id: n.id, text: n.text, ideas: n.ideas, learn: n.learn, note: n.note, url: n.url, origin: n.origin, mins: n.mins, state: n.state, verdict: n.verdict, counters: n.counters, quote: n.quote,
  ...(n.children && {children: n.children.map(asSent)})});

/** The map after a project's tutor rewrote that project's steps from its channel (its set_steps tool), or the sentence
 *  that says why it was not kept. Only the lines under the project change: it is the whole map sent back as it stands
 *  with new children for that one heading, so every rule of rewrite holds here too (a cut step stays cut, a finished one
 *  stays finished, a step with a channel is never lost, what the learner changed by hand since the turn began stands). */
export function rewriteSteps(stored: LearnMap, projectId: string, raw: unknown, now: number, since?: number): LearnMap | {error: string} {
  const at = find(stored, projectId);
  if (!at?.node.project) return {error: 'This channel is not a project on the map, so it has no steps to write.'};
  if (at.node.state === 'cut' || at.path.some(a => a.state === 'cut')) return {error: `The learner cut "${at.node.text}" from the map. Only they put it back, on the main session.`};
  const steps = Array.isArray((raw as Raw | null)?.steps) ? (raw as {steps: unknown[]}).steps : null;
  if (!steps?.length) return {error: 'A project needs "steps": every step, in order.'};
  if (steps.length > MAX_STEPS) return {error: `A project holds ${MAX_STEPS} steps at most. Make them bigger pieces.`};
  // (a step keeps its id only when it is one of this project's own: an id from elsewhere on the map would move that line here)
  const own = new Set(walk(at.node.children ?? []).map(p => p.node.id));
  // (and its minutes only with a source they were read from: a guess at how long a piece of a build takes is not kept)
  const sent = steps.map((x): Raw => { const {id, children: _, mins, ...s} = (x && typeof x === 'object' ? x : {}) as Raw; return {...s, ...(s.url ? {mins} : {}), ...(typeof id === 'string' && own.has(id) && {id})}; });
  const whole = (list: MapNode[]): Raw[] => list.map(n => (n.id === projectId ? {...asSent(n), children: sent} : {...asSent(n), ...(n.children && {children: whole(n.children)})}));
  return rewrite(stored, {nodes: whole(stored.nodes)}, now, [], since);
}

/** What set_steps answers once the steps are kept. */
export function stepsWritten(m: LearnMap, projectId: string): string {
  const sub = subMap(m, projectId)!, left = ahead(sub);
  return `Written: ${left.length} ${left.length === 1 ? 'step' : 'steps'} ahead${left[0] ? `; the first is "${left[0].text}"` : ''}. The learner sees them in the small map beside this chat, and under the project's heading on their main map: they are the same lines. In one or two lines, say what the project now holds and what the first step is. Do not list the steps in the chat. The app itself offers to open the first step in its own channel once you finish: do not offer it, and do not start the step here.`;
}

// ---- what the tutor is told

/** The tutor's tool, as both of its paths declare it: the hosted chat (convex/ai/routes.ts) and the local Claude session
 *  (local/board-tools.mjs, which cannot import this file and repeats the words; map.test.ts holds the two together). */
export const SET_MAP = {
  name: 'set_map',
  description: 'Write or rewrite the learner\'s Map on this main session: their goal and a free outline of what to read, watch and work on for it. They see it in the Map panel beside this chat and change it there by hand too. Call it to draft the first map once you know enough about them (or they said to just start), whenever they change it in words ("I have 3 hours", "something shorter", "skip this", "give me the counterpoint", "I want to build X instead"), when they finish a line ("done", "what next"), and to update the log of the last sitting. Send the whole map every time: every line you want, in order, with lines under a heading as its "children". A line the learner cut stays cut, and what they finished stays finished, whatever you send. The result says what was kept, or why nothing was.',
  goal: 'The learner\'s goal in a few words, in their terms: "Understand quantum computing well enough to judge startups". Changing it needs "said".',
  said: 'Only when the goal is new or changed: the learner\'s own words stating it, copied exactly from one of their messages.',
  why: 'What they want it for, when they said ("for my mom\'s company eval"). Leave out to keep what is there.',
  budget: 'The time they have, when they said ("3 hours", "a weekend"). Leave out to keep what is there.',
  log: 'One line on the latest sitting: what they did and what is next ("Watched the 3Blue1Brown qubit video; next is the Preskill talk").',
  newcomer: 'Pass true when the learner is new to the field, by their words or your assumption: then the first two lines ahead must each be a source with its minutes, 15 or fewer (a part of a long one counts: \"read the abstract and figure 1\", 5).',
  nodes: 'Every line of the map in order. A line with "children" is a heading. For a line already in the map, give its id from the map you were shown.',
  node: {
    id: 'The id of a line already in the map, as shown in square brackets. Leave out for a new line.',
    text: 'A few words naming the source, the question or the piece of work: "Preskill, NISQ talk, first 20 minutes".',
    ideas: 'What they will learn from it: two to four ideas, each with "name" (two to five words, sentence case: "Superposition and measurement") and "can": two or three things they will be able to do once they have it, each a plain claim of 12 words at most that starts with a verb ("Say why measuring a qubit gives one answer"), no brackets, no worked numbers. Taken from the abstract, description, chapters or text a lookup or the learner gave you. Use the same name for an idea another line already has. Leave it out when all you have of the source is its title: never guess from a title. Left out, a line keeps the ideas it has; an empty list takes them away.',
    note: 'Why it is here, tied to the learner\'s goal: one short clause, 12 words at most ("so you can tell which claims outrun the hardware"). Only the why. Nothing about what you could not read, what you have of the source, or how you got its length.',
    url: 'The full https address of the source, from a lookup or from the learner. Never one from memory.',
    origin: 'What kind of source it is, only when the lookup or the source itself shows it: "primary" (the original result, paper or talk by the people who did the work), "review" (a survey or overview of others\' work), "vendor" (a company on its own product or results) or "commentary" (someone else\'s take, news or opinion). Leave it out when you cannot tell: never guess it from a title.',
    mins: 'How many minutes it takes. From the lookup or the source when it gave a length; otherwise your estimate, with "guess" true. Leave it out when you cannot even estimate.',
    guess: 'Pass true when "mins" is your estimate (from its pages, or for a part of a longer source) and not a length the lookup or the source gave you. The map then reads "about 15 min". Never say it is an estimate anywhere else.',
    state: '"open" (still ahead, the default), "done" (the learner said they finished it), or "cut" (the learner said to skip or drop it).',
    verdict: 'Only with state "done": the learner\'s own one line on it, in their words. Never yours. Leave out if they gave none.',
    counters: 'Only when this line argues against another: that line\'s text. Needs "quote".',
    quote: 'With "counters": the sentence of this source\'s abstract or text that disagrees with the other, word for word from what you were given.',
    children: 'The lines under this one, when it is a heading. Three levels deep at most.',
  },
} as const;

/** The channel's tool for finishing its own line, as both paths declare it (convex/ai/routes.ts and local/board-tools.mjs,
 *  which repeats the words; map.test.ts holds the two together). */
export const FINISH_LINE = {
  name: 'finish_line',
  description: 'Mark the line of the learner\'s map that this channel was opened for as done, with their verdict on it in their own words. Call it when they say they finished the source or the line here ("done", "finished it", "done, kinda mid"), not when they finished only a part of it ("done with the first chapter"). The map itself stays on the main session; this only finishes this channel\'s own line and writes the log of the sitting. The result says what was marked and what is next, or why nothing was.',
  verdict: 'The learner\'s own one line on it, copied from what they said ("kinda mid, the error part was good"). Never yours. Leave out if they gave none.',
} as const;

/** The channel's tool for acting on the map in the learner's words, as both paths declare it (convex/ai/routes.ts and
 *  local/board-tools.mjs, which repeats the words; map.test.ts holds the two together). */
export const CHANGE_LINE = {
  name: 'change_line',
  description: 'Act on the learner\'s map from this channel, only when they ask for it here in words. "next": open the line of the map that comes next ("open the next one", "pull up the next thing"). "cut": drop this channel\'s own line from the map ("skip this", "not reading this", "I already know this"). "swap": put a shorter or lighter source in this line\'s place ("something shorter", "is there a shorter one"), which you found with a lookup first. Every call needs "said". Finishing the line is finish_line, not this. Anything else on the map (other lines, the order, the goal) is changed on the main session. The result says what was done, or why nothing was.',
  do: '"next", "cut" or "swap".',
  said: 'The learner\'s own words asking for this, copied exactly from one of their latest messages in this channel.',
  url: 'Only with "swap": the full https address of the shorter source, from a lookup. Never one from memory.',
  title: 'Only with "swap": the shorter source\'s title, as the lookup gave it.',
  mins: 'Only with "swap": how many minutes the shorter source takes, when the lookup gave it.',
} as const;

/** A project channel's tool for writing its own steps, as both paths declare it (convex/ai/routes.ts and
 *  local/board-tools.mjs, which repeats the words; map.test.ts holds the two together). */
export const SET_STEPS = {
  name: 'set_steps',
  description: 'Write or rewrite the steps of the project this channel was opened for. They are lines of the learner\'s map, under the project\'s heading: the small map beside this chat and the main map show the same ones. Call it to draft the steps, and whenever the learner changes them in words here ("add a step for lighting", "drop the second one", "make the first step smaller", "done with the first one"). Send every step every time, in order. Only in a project channel. A step the learner cut stays cut, and one they finished stays finished, whatever you send. The result says what was kept, or why nothing was.',
  steps: 'Every step of the project in order, 1 to 12. For a step already there, give its id from the list of steps you were shown.',
  step: {
    id: 'The id of a step already there, as shown in square brackets. Leave out for a new step.',
    text: 'A few words naming the piece of the build: "Block out the main shape in Blender".',
    note: 'One short clause, 12 words at most, saying what done looks like for this step.',
    url: 'Only when a lookup or the learner gave you a source for this step: its full https address. Never one from memory.',
    mins: 'How many minutes it takes, only when you know it.',
    state: '"open" (still ahead, the default), "done" (the learner said they finished it), or "cut" (the learner said to drop it).',
    verdict: 'Only with state "done": the learner\'s own one line on it, in their words. Never yours.',
  },
} as const;

/** The main session's tool for which tab the map shows and how much to offer on it, as both paths declare it
 *  (convex/ai/routes.ts and local/board-tools.mjs, which repeats the words; map.test.ts holds the two together). */
export const MAP_VIEW = {
  name: 'map_view',
  description: 'Set which tab the learner\'s map shows, or how much to offer them on it. "tab", only when they ask for it in words: "ideas" shows the map as a list of the ideas it teaches ("show me the ideas", "just the concepts"); "material" shows the videos, papers and other lines ("just the material", "back to the videos"). "offer": how much the app offers them unasked on this map, lessons with each piece and tests: 0 nothing unasked, 1 some, 2 a lot. Set it once you have heard what they want from the goal, and again when they tell you ("teach me properly", "I just want the gist", "yes, a lesson with each piece"). It is never shown to them and never named. Send only what changes. The result says what changed.',
  tab: '"material" or "ideas".',
  offer: '0, 1 or 2: how much to offer unasked on this map.',
} as const;
const TAB_WORDS = {material: 'the Material tab: the lines of the map', ideas: 'the Ideas tab: the ideas the map teaches, in learning order'} as const;
/** The map after map_view, and what the tutor is told; or why nothing changed. */
export function viewMap(m: LearnMap, raw: unknown, now: number): {map: LearnMap; said: string} | {error: string} {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const tab = r.tab === 'material' || r.tab === 'ideas' ? r.tab : undefined, offer = r.offer === 0 || r.offer === 1 || r.offer === 2 ? r.offer : undefined;
  if (!tab && offer === undefined) return {error: 'map_view needs "tab" ("material" or "ideas") or "offer" (0, 1 or 2). Nothing was changed.'};
  let map = m;
  if (tab) map = edit(map, {op: 'tab', tab}, now);
  if (offer !== undefined) map = edit(map, {op: 'offer', level: offer}, now);
  const said = [tab && `The map now shows ${TAB_WORDS[tab]}; the learner sees it beside this chat. Say so in one line.`, offer !== undefined && `Kept: offer ${offer} on this map. Say nothing about this number to the learner.`].filter(Boolean).join(' ');
  return {map, said};
}

const KIND: Record<LinkKind, string> = {video: 'video', paper: 'paper', post: 'post on X', page: 'page'};
const ORIGIN_WORDS: Record<Origin, string> = {primary: 'a primary source', review: 'a review', vendor: 'a company\'s own telling', commentary: 'commentary'};
const STATE: Record<NodeState, string> = {open: 'ahead', done: 'done', cut: 'cut by the learner'};

/** The map as the tutor reads it: the goal and what it is for, then every line with its id, its state and what it holds.
 *  ids: only the main session's tutor changes lines by id (set_map). A channel's is shown the map without them, so it
 *  names a line by its title and never says "(n7)" to the learner. */
export function mapLines(m: LearnMap, ids = true): string {
  const tag = (id: string) => (ids ? `[${id}] ` : '');
  const next = upNext(m), left = ahead(m).length;
  const head = [`Goal: ${m.goal}`, m.why && `For: ${m.why}`, m.budget && `Time they have: ${m.budget}`,
    m.was?.length && `Earlier goals (kept as history): ${m.was.join('; ')}`, m.log && `Last sitting: ${m.log}`,
    next ? `You are here: next is ${tag(next.id)}"${next.text}", ${left} ${left === 1 ? 'line' : 'lines'} left.` : 'You are here: nothing is left ahead.',
    ids && `Shown as: the ${m.tab === 'ideas' ? 'Ideas' : 'Material'} tab. How much to offer unasked (never shown to them): ${m.offer ?? 'not judged yet'}.`];
  const lines = walk(m.nodes).map(({node: n, depth}) => {
    const kind = kindOf(n), src = n.url ? ` (${kind ? `${KIND[kind]}, ` : ''}${n.url}${n.mins ? `, ${minsWords(n)}${n.guess ? ' (your estimate)' : ''}` : ''})` : n.mins ? ` (${minsWords(n)})` : '';
    return `${'  '.repeat(depth - 1)}- ${tag(n.id)}"${n.text}"${src}${n.origin ? `, ${ORIGIN_WORDS[n.origin]}` : ''}: ${STATE[n.state]}${tickedOnly(n) ? ', ticked by hand and never opened (not something they studied here)' : ''}${n.boardId ? ', has a channel' : ''}${n.own ? ', the learner\'s own find' : ''}${n.project ? `, a project the learner started${n.children?.length ? ': the lines under it are its steps' : ', with no steps yet'}` : isRough(n) ? ', added by the learner in their own words and not worked out yet' : ''}.${n.ideas?.length ? ` Ideas: ${n.ideas.map(i => `${i.name}${i.can.length ? ` (${i.can.join('; ')})` : ''}`).join('; ')}.` : n.learn?.length ? ` They will learn: ${n.learn.join('; ')}.` : ''}${n.note ? ` Why: ${n.note}` : ''}${n.counters ? countering(m, n) ? ` (argues against "${n.counters}")` : ` (it argued against "${n.counters}", which the learner cut: do not call it a counterpoint)` : ''}${n.verdict ? ` | The learner's verdict: "${n.verdict}"` : ''}`;
  });
  return [...head.filter(Boolean), 'Lines:', ...lines].join('\n');
}

/** A project's steps as its own channel's tutor reads them, with the ids set_steps takes. */
export function stepLines(m: LearnMap, projectId: string): string {
  const sub = subMap(m, projectId);
  if (!sub) return '';
  const lines = walk(sub.nodes).map(({node: n, depth}) => `${'  '.repeat(depth - 1)}- [${n.id}] "${n.text}"${n.url ? ` (${n.url})` : ''}: ${STATE[n.state]}${n.boardId ? ', has a channel' : ''}.${n.note ? ` Done when: ${n.note}` : ''}${n.verdict ? ` | The learner's verdict: "${n.verdict}"` : ''}`);
  return lines.length ? `This project's steps as they stand now (the ids in square brackets are for set_steps only):\n${lines.join('\n')}` : 'This project has no steps yet.';
}

/** What set_map answers once the map is kept: what the learner now sees, and what to say about it. */
export function writtenLine(m: LearnMap, isNew: boolean): string {
  const next = upNext(m), left = ahead(m).length;
  return `${isNew ? 'Written' : 'Rewritten'}: ${left} ${left === 1 ? 'line' : 'lines'} left${next ? `; next is "${next.text}"` : ''}. The learner sees it in the Map panel beside this chat, where pressing a line opens it in a channel of its own. In one or two lines, tell them ${isNew ? 'it is there, that it is theirs to change, and what comes first' : 'what changed'}. Do not repeat the map in the chat, and never call it a syllabus or a course.`;
}
