// Pure: the one read of how an idea or a thing stands, as every page marks it (research/round6/03-idea-states.md part
// A). Three marks and two overlays, read off the mastery row the ledger already keeps. Ticking a line never moves it:
// only answers do. The map's lines, its Ideas tab, the Graph and a test's result all draw from this one function
// (src/proto/shell/ideas.ts markOf reads the Graph's answers through it; convex/madeTests.ts reads the rows directly).
import {SAME_SITTING, type IdeaState} from './mastery';

/** not: nothing right yet, or a miss from Once. once: one right answer. holding: right again on a later day, and the
 *  last answer was right. */
export type Mark = 'not' | 'once' | 'holding';
/** A mark and what rides on it. due: a right answer's next check has come round (Once or Holding). back: the last
 *  answer was a miss and it comes back at its next date. */
export type IdeaMark = {mark: Mark; due?: true; back?: true};
export const MARK_NAME: Record<Mark, string> = {not: 'Not yet', once: 'Once', holding: 'Holding'};

/** A stored mastery row as written before every field existed: a missing count reads as none. */
export type MarkRead = Pick<IdeaState, 'dueAt'> & Partial<Pick<IdeaState, 'last' | 'lastAt' | 'rightDays' | 'firstRightAt' | 'lastRightAt' | 'coldRight' | 'lessonRightAt'>>;

/** A right answer a day or more after the first one is what Holding needs. rightDays counts distinct days already;
 *  the 20 hour window is the ledger's own (SAME_SITTING), used when the day count is missing. */
const laterDay = (s: MarkRead) => (s.rightDays ?? 0) >= 2 || (!!s.firstRightAt && !!s.lastRightAt && s.lastRightAt - s.firstRightAt >= SAME_SITTING);

export function ideaMark(s: MarkRead | null | undefined, now: number): IdeaMark {
  // (a right answer in a lesson is Once, research/round6/03-idea-states.md: it sets no last answer, only coldRight)
  if (!s?.last) return {mark: s?.coldRight ? 'once' : 'not'};
  // a miss is one step down: Holding to Once, Once to Not yet; a right answer in the lesson after it is Once
  if ((s.last === 'wrong' || s.last === 'dontknow') && s.lessonRightAt && s.lessonRightAt >= (s.lastAt ?? 0)) return {mark: 'once'};
  if (s.last === 'wrong' || s.last === 'dontknow') return {mark: laterDay(s) ? 'once' : 'not', ...(s.dueAt > now && {back: true as const})};
  if ((s.rightDays ?? 0) === 0 && !s.lastRightAt) return {mark: 'not'};
  // Time alone shows only as the due notch, on Once as on Holding. A Holding mark fades to Once when twice its gap has
  // passed since the last right answer (research/round6/03-idea-states.md, "Due could fade Holding to Once after twice
  // the gap"): a two-week absence leaves notches, never a count or a check. One right answer clears it.
  const due = s.dueAt <= now ? {due: true as const} : {};
  if (s.last === 'right' && laterDay(s)) return {mark: faded(s, now) ? 'once' : 'holding', ...due};
  return {mark: 'once', ...due};
}

/** Twice the gap since the last right answer: dueAt - lastRightAt is the gap the ledger set at that answer. */
const faded = (s: MarkRead, now: number) => s.lastRightAt !== undefined && s.dueAt > s.lastRightAt && now - s.lastRightAt >= 2 * (s.dueAt - s.lastRightAt);
