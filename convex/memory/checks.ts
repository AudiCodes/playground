// Pure: which ideas a check asks, and in which form. No Convex imports, so the rules are tested under plain node.
// A check (/test, or the quick check the skill bank offers) is a few questions on ideas he has actually met. This picks
// the ideas (learning-design-v2.md 2.4); the question writer writes each one. Nothing here knows about a model.
import type {Hold} from './graph';
import {normalize} from './graph';
import {DAY, fresh, gapDays, SAME_SITTING, TAP_CEIL, type Form, type IdeaState} from './mastery';

/** An idea as the picker sees it. boards: the whiteboards it came up on, first one first. at: when it first came up.
 *  retired: he said to stop bringing it back. bare: nothing of his source to write a fair question from. */
export type Idea = {id: string; name: string; statement: string; aliases: string[]; boards: string[]; hold: Hold; at: number; touched?: number; retired?: boolean; bare?: boolean;
  /** a thing under an idea (memory/planned.ts): the idea it belongs to */
  parent?: string};
/** Where the check draws from: these whiteboards (a map's channels, or one channel), or everywhere; narrowed by words. */
export type Scope = {boards: ReadonlySet<string> | 'all'; words?: string};
/** An idea that may be asked: its line (the first whiteboard in scope he sat in that it came up on) and how it stands. */
/** group: the idea a thing belongs to, so a check spreads across ideas before it asks a second thing of one. */
export type Cand = {id: string; line: string; state: IdeaState; group?: string};
/** Why an idea was picked, in the order seats are filled. missed: his last answer on it was a miss. never: met a day
 *  or more ago and never asked. due: its next check has come round. early: past half its gap (/test only). today:
 *  met today (/test only). */
export type Why = 'taught' | 'missed' | 'never' | 'due' | 'early' | 'today';
export type Picked = {id: string; line: string; why: Why; form: Form};

/** Of a check's seats, the share kept for ideas never asked: two of five, one of three. Without them a map's later
 *  ideas starve behind what is due (the design's table 2). */
export const NEVER_SHARE = 0.4;
export const PER_LINE = 2;
/** A check is never mostly failures, and never mostly typing. */
const capOf = (n: number) => (n >= 5 ? 2 : 1);

const isMiss = (s: IdeaState) => s.last === 'wrong' || s.last === 'dontknow';

/** How one idea stands for a check right now; null when there is nothing to ask about it yet. */
export function standingOf(s: IdeaState, now: number): 'missed' | 'never' | 'due' | null {
  if (s.asked === 0) return now - s.metAt >= DAY ? 'never' : null;
  return isMiss(s) ? 'missed' : s.dueAt <= now ? 'due' : null;
}

const fits = (idea: Idea, words: string) => {
  const hay = normalize([idea.name, ...idea.aliases, idea.statement].join(' '));
  return normalize(words).split(' ').filter(Boolean).every((w) => hay.includes(w));
};

/** The ideas a check may draw from. Only ideas from a whiteboard he sat in (`sat`: maps.ts satIn) and inside the scope:
 *  an idea a brief named in a channel he opened and left was never met. Never a retired one, and never one with no
 *  passage of his source to ask from. Order is kept: the picker breaks its ties by it. */
export function poolOf(ideas: Idea[], mastery: ReadonlyMap<string, IdeaState>, sat: ReadonlySet<string>, scope: Scope): Cand[] {
  return ideas.flatMap((idea) => {
    const line = idea.boards.find((b) => sat.has(b) && (scope.boards === 'all' || scope.boards.has(b)));
    if (!line || idea.retired || idea.bare || (scope.words && !fits(idea, scope.words))) return [];
    return [{id: idea.id, line, state: mastery.get(idea.id) ?? fresh(idea.at), ...(idea.parent && {group: idea.parent})}];
  });
}

/** The ideas to ask, at most n, in the order they are asked, each with its form.
 *  1. Anything answered in the last 20 hours is left out, missed or not.
 *  2. Missed, oldest miss first: at most two of five, one otherwise.
 *  3. Never asked and met a day ago: two of five seats, one of three, one from each line before a second from any,
 *     lines with nothing asked yet first.
 *  4. Due, most overdue first (time since the last answer over the idea's gap).
 *  5. Fill: more never-asked; for /test, then ideas past half their gap, then ideas met today.
 *  6. Spread: one thing of an idea before a second thing of the same idea, while other ideas have something to give.
 *  7. Mixed: at most two from a line while other lines have something to give, never two in a row from one line, and
 *     two ideas on record as confused (`apart`) never share a check.
 *  8. Form: an idea wants a sentence at the 7 day rung or above, or once it has a right answer and no typed proof.
 *     At most two typed in five, one otherwise, to the highest rungs; a /test that asks three or more always has one. The
 *     first two questions are taps while there are taps to ask.
 *  0. Before all of these, on a test: an idea the chat explained or corrected since it was last asked (`taught`,
 *     practice.ts), two of five at most, whenever it was answered.
 *  Fewer than n qualify: the check is shorter. It is never padded, and nothing counts what was left over. */
export function pickChecks(pool: Cand[], now: number, n: number, {test = false, apart = [], taught = []}: {test?: boolean; apart?: (readonly [string, string])[]; taught?: readonly string[]} = {}): Picked[] {
  const want = Math.max(0, Math.floor(n));
  const recent = (i: Cand) => i.state.askedAt !== undefined && now - i.state.askedAt < SAME_SITTING;
  const asked = pool.filter((i) => i.state.asked > 0 && !recent(i));
  const ratio = (i: Cand) => (now - i.state.lastAt) / (gapDays(i.state.rung) * DAY);
  const missed = asked.filter((i) => isMiss(i.state)).sort((a, b) => a.state.lastAt - b.state.lastAt);
  const due = asked.filter((i) => !isMiss(i.state) && i.state.dueAt <= now).sort((a, b) => ratio(b) - ratio(a));
  const askedOn = new Map<string, number>(), nth = new Map<string, number>();
  for (const i of pool) if (i.state.asked > 0) askedOn.set(i.line, (askedOn.get(i.line) ?? 0) + 1);
  const never = pool.filter((i) => i.state.asked === 0 && now - i.state.metAt >= DAY).sort((a, b) => a.state.metAt - b.state.metAt)
    .map((i) => { nth.set(i.line, (nth.get(i.line) ?? 0) + 1); return {i, k: (askedOn.get(i.line) ?? 0) + nth.get(i.line)!}; })
    .sort((a, b) => a.k - b.k || a.i.state.metAt - b.i.state.metAt).map((x) => x.i);
  const early = test ? asked.filter((i) => !isMiss(i.state) && i.state.dueAt > now && ratio(i) >= 0.5).sort((a, b) => ratio(b) - ratio(a)) : [];
  const today = test ? pool.filter((i) => i.state.asked === 0 && now - i.state.metAt < DAY) : [];

  const picked: (Cand & {why: Why})[] = [], perLine = new Map<string, number>();
  const clash = (i: Cand) => apart.some(([a, b]) => (a === i.id && picked.some((p) => p.id === b)) || (b === i.id && picked.some((p) => p.id === a)));
  const take = (list: Cand[], why: Why, cap: number, lineCap = PER_LINE) => {
    let k = 0;
    for (const i of list) {
      if (picked.length >= want || k >= cap) break;
      if (picked.some((p) => p.id === i.id) || (perLine.get(i.line) ?? 0) >= lineCap || clash(i)) continue;
      // (while other lines still give, one thing per idea: a check spreads across ideas first)
      if (lineCap !== Infinity && i.group && picked.some((p) => p.group === i.group)) continue;
      picked.push({...i, why}); perLine.set(i.line, (perLine.get(i.line) ?? 0) + 1); k++;
    }
  };
  if (test) take(pool.filter((i) => taught.includes(i.id)), 'taught', capOf(want));
  take(missed, 'missed', capOf(want)); take(never, 'never', Math.round(want * NEVER_SHARE)); take(due, 'due', want); take(never, 'never', want); take(early, 'early', want); take(today, 'today', want);
  // one line's own /test: when the other lines have nothing more to give, the line cap goes
  take(missed, 'missed', capOf(want) - picked.filter((p) => p.why === 'missed').length, Infinity);
  take(due, 'due', want, Infinity); take(never, 'never', want, Infinity); take(early, 'early', want, Infinity); take(today, 'today', want, Infinity);

  // mixed first, so that ties between equal rungs go to the idea asked earlier in the check
  const mixed: typeof picked = [], pile = [...picked];
  while (pile.length) { const k = pile.findIndex((i) => i.line !== mixed.at(-1)?.line); mixed.push(...pile.splice(k < 0 ? 0 : k, 1)); }
  const wants = (i: Cand) => i.state.rung >= TAP_CEIL || (i.state.coldRight >= 1 && i.state.wordsRights === 0);
  const typed = new Set(mixed.filter(wants).sort((a, b) => b.state.rung - a.state.rung).slice(0, capOf(want)).map((i) => i.id));
  if (test && mixed.length >= 3 && !typed.size) typed.add([...mixed].sort((a, b) => b.state.rung - a.state.rung)[0].id);

  const out: Picked[] = [], left = [...mixed];
  while (left.length) {
    const taps = left.filter((i) => !typed.has(i.id)), from = out.length < 2 && taps.length ? taps : left;
    const next = from.find((i) => i.line !== out.at(-1)?.line) ?? from[0];
    left.splice(left.indexOf(next), 1);
    out.push({id: next.id, line: next.line, why: next.why, form: typed.has(next.id) ? 'words' : 'tap'});
  }
  return out;
}

/** A say-back's one question: on the idea the next line builds on when it names one, else the first picked. The other
 *  ideas of the line stand by (two at most), so a seat no fair question can be written for is not the end of it. */
export function saybackOrder(picked: string[], ideas: {id: string; name: string; aliases: string[]}[], next = ''): {ask: string; spares: string[]} | null {
  const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), hay = ` ${norm(next)} `;
  const named = picked.find(id => { const i = ideas.find(x => x.id === id); return !!i && [i.name, ...i.aliases].map(norm).some(x => x.length >= 4 && hay.includes(` ${x} `)); });
  const ask = named ?? picked[0];
  return ask ? {ask, spares: picked.filter(id => id !== ask).slice(0, 2)} : null;
}
