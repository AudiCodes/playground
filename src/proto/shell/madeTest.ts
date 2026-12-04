// A kept test (convex/madeTests.ts): what it covers, where it stands, its score and its XP. Pure, so the server and the
// page read it the same way and the rules are tested under plain node. The questions themselves are a check's run
// (checks.ts): written and checked from his own source, graded only when he finishes.
import {walk, type LearnMap, type MapNode} from './map';

/** What a test covers, as of when it was made: one source (a channel), or the lines of the map he had finished. */
export type TestScope = {kind: 'source'; boardId: string; title: string} | {kind: 'map'; lines: {id: string; text: string; boardId?: string}[]; due?: boolean};
/** His answer to one question before it is marked. ms: time spent on it, capped (WORK_CAP). */
export type Draft = {pick?: number; text?: string; dontknow?: boolean; ms: number};
/** start: made, not begun. taking: begun, not finished. done: finished, marks shown. */
export type Phase = 'start' | 'taking' | 'done';
export const phaseOf = (t: {startedAt?: number; finishedAt?: number}): Phase => (t.finishedAt ? 'done' : t.startedAt ? 'taking' : 'start');

/** A question left open while he walks away counts five minutes at most: XP is minutes of work, not minutes away. */
export const WORK_CAP = 5 * 60_000;
export const workOf = (answers: Record<string, Draft>) => Object.values(answers).reduce((n, a) => n + Math.min(WORK_CAP, Math.max(0, a.ms)), 0);
/** One point for each whole minute of work. Never rounded up: a minute not worked is not credited. */
export const xpOf = (workMs: number) => Math.floor(workMs / 60_000);

/** A draft that answers the question: a pick, words, or "I don't know". There is no skip. */
export const answers = (d: Draft | undefined) => !!d && (d.dontknow || d.pick !== undefined || !!d.text?.trim());

export const TEST_QUESTIONS = 5;

/** The order a test asks its questions in: the ones written so far, in the order they were written (each seat is written
 *  on its own, and the first ready is asked first), then a gap for each seat still being written. A question that was
 *  ready before the test was made (from: when it was made) counts as written then, so those go in the plan's order, taught
 *  ideas first. A question keeps its place once written, so an answered one never moves. Dropped seats are left out. */
export function askOrder<T extends {seat: number; state: string; at?: number}>(seats: number, items: T[], from = 0): (T | undefined)[] {
  const live = items.filter(i => i.seat < seats && i.state !== 'dropped' && i.state !== 'rejected'), when = (i: T) => Math.max(i.at ?? 0, from);
  const ready = [...live].sort((a, b) => when(a) - when(b) || a.seat - b.seat);
  const settled = new Set(items.filter(i => i.seat < seats && i.state !== 'rejected').map(i => i.seat));
  return [...ready, ...Array.from({length: seats}, (_, k) => k).filter(k => !settled.has(k)).map(() => undefined)];
}

type Marked = {result: 'right' | 'partial' | 'wrong' | 'dontknow' | 'skip' | 'cant'; remark?: 'bad' | 'slip' | 'aided' | 'self'};
/** How a marked answer counts: "I had it" is right; a bad question, a slip, "I guessed or looked" and an answer the
 *  grader could not read leave the count. */
export const countedAs = (a: Marked) => (a.result === 'skip' || a.result === 'cant' || a.remark === 'bad' || a.remark === 'slip' || a.remark === 'aided' ? null : a.remark === 'self' ? 'right' as const : a.result);
/** right: counted right on his own. helped: right with help (he asked the chat on it, or said he guessed or looked); it
 *  is in the count, never in the marks. of: every answer that counts, helped ones included. */
export type Score = {right: number; partly: number; helped: number; of: number};
export function scoreOf(marked: (Marked | undefined)[]): Score {
  const rs = marked.flatMap(a => (a ? [countedAs(a)] : [])).filter(Boolean);
  const helped = marked.filter(a => a?.remark === 'aided' && a.result === 'right').length;
  return {right: rs.filter(r => r === 'right').length, partly: rs.filter(r => r === 'partial').length, helped, of: rs.length + helped};
}
/** The result's heading: what happened, in plain words. It never reads as zero when he got one right, with help or not. */
export function scoreLine(s: Score): string {
  if (!s.of) return 'Nothing counted';
  const got = s.right + s.helped, partly = s.partly ? `, ${s.partly} partly` : '';
  if (!got) return `${s.of === 1 ? 'Not right yet' : `None of ${s.of} right yet`}${partly}`;
  const help = !s.helped ? '' : s.helped === got ? ', with help' : `, ${s.helped} of them with help`;
  return `${got} of ${s.of} right${help}${partly}`;
}

/** Missed means a lesson is worth lining up: wrong, "I don't know", or only partly right. */
export const missed = (a: Marked | undefined) => { const c = a && countedAs(a); return c === 'wrong' || c === 'dontknow' || c === 'partial'; };

/** The test's name in the list and on its pages. */
export function titleOf(s: TestScope): string {
  if (s.kind === 'source') return s.title;
  if (s.due) return 'What has come round again';
  return `What you finished on the map (${s.lines.length} ${s.lines.length === 1 ? 'line' : 'lines'})`;
}
/** What it covers, in one line under the title. */
export function coversOf(s: TestScope): string {
  if (s.kind === 'source') return 'This source only.';
  const named = s.lines.slice(0, 3).map(l => l.text), more = s.lines.length - named.length;
  if (s.due) return `Only ideas that have come round again, from: ${named.join('; ')}${more > 0 ? `; and ${more} more` : ''}.`;
  return `The lines you had finished: ${named.join('; ')}${more > 0 ? `; and ${more} more` : ''}.`;
}

/** "3 Dec" this year, "3 Dec 2025" before. */
export function dayOf(at: number, now = Date.now()): string {
  const d = new Date(at), n = new Date(now), m = d.toLocaleString('en-GB', {month: 'short'});
  return `${d.getDate()} ${m}${d.getFullYear() === n.getFullYear() ? '' : ` ${d.getFullYear()}`}`;
}

/** What "Test me" typed in the chat looks like: the words alone, or with "on this" / "now" after them. A question about
 *  tests ("how do tests work?") is a message to the tutor. */
export const asksForTest = (text: string) => /^\s*(?:\/test\b.*|(?:please\s+)?(?:test|quiz)\s+me(?:\s+(?:on\s+(?:this|it|that|what\s+i(?:'ve|\s+have)?\s+(?:finished|done))|now|please))?\s*[.!]?\s*)$/i.test(text);

/** How long after a line is finished its offer stands. Past it, the moment has gone and the Tests tab is the way in. */
export const OFFER_FOR = 15 * 60_000;
export const offerKey = (line: string, board: string) => `test-line:${board}:${line}`;

/** The line just finished that may be offered: on a main session the newest one finished; in a channel, its own. */
export function justFinished(map: LearnMap | null | undefined, at: {main: true} | {channel: string}, now: number, tested: (board: string, since: number) => boolean): MapNode | null {
  if (!map) return null;
  const lines = walk(map.nodes).map(p => p.node).filter(n => n.state === 'done' && !!n.boardId && !!n.hand && now - n.hand < OFFER_FOR && !n.children?.length
    && ('main' in at || n.boardId === at.channel) && !tested(n.boardId!, n.hand!));
  return lines.sort((a, b) => b.hand! - a.hand!)[0] ?? null;
}

