// Pure: evidence in, mastery rows out. No Convex imports so tests run under plain node.
// The schedule is one fold over an idea's evidence rows, oldest first (learning-design-v2.md, section 2). Nothing is
// edited in place: taking an answer back is a row leaving and a replay.

export const DAY = 24 * 60 * 60 * 1000;
/** Days until the next check at rungs 0..4. A rung is fractional: between two rungs the gap is on a log scale. */
export const GAPS = [1, 3, 7, 21, 60] as const;
export const TOP = GAPS.length - 1;
/** A second right answer inside this window of the last one moves nothing: it shows what is active, not what stuck. */
export const SAME_SITTING = 20 * 60 * 60 * 1000;
/** Taps alone, a partial answer and a self-marked one hold an idea at the 7 day rung. */
export const TAP_CEIL = 2;
export const REASK_DAYS = 2;
export const FIRM_SPAN = 7 * DAY;
export const DAILY_REVIEW_LIMIT = 5;

/** Where a ledger row came from. drill, guided, onboarding: a built test's lessons. check: a question of /test or a
 *  quick check. sayback: his own words on an idea after a line. chapter: a Tutor mode stop's question. lesson: a question
 *  in a lesson, answered with the worked example just shown (LESSON). reask: he asked about an idea again. guess: a guess before the source, which weighs nothing. used, implicit: shadow rows, logged and
 *  never applied (he used the idea unasked; another question's key point named it). */
export type Source = 'drill' | 'guided' | 'onboarding' | 'check' | 'sayback' | 'chapter' | 'lesson' | 'reask' | 'guess' | 'used' | 'implicit';
export type Weight = 1 | 0.5 | 0;
/** partial: a typed answer with some of the key's points. dontknow: "I don't know", a gap and never a wrong belief. */
export type Result = 'right' | 'partial' | 'wrong' | 'dontknow' | 'skip';
export type Form = 'tap' | 'words';
/** Who set the mark: the app against a stored key, the grader, or he himself ("I had it"). */
export type Graded = 'app' | 'grader' | 'self';
/** slip, aided: his own call on an answer, which then moves nothing. retest: "asked another way" at a check's end. */
export type Tag = 'slip' | 'aided' | 'retest';

// Wander boards (every channel is one) record what was taught, never what is known, so a lesson's sources weigh 0 there.
// A check, a say-back or a chapter question is different: he answered it himself, so it counts wherever it was asked,
// and how much it moves the idea comes from its form (apply, below), not from this weight.
export function weightFor(source: Source, boardKind?: 'wander' | 'guided'): Weight {
  if (source === 'check' || source === 'sayback' || source === 'chapter') return 1;
  if (source === 'lesson' || source === 'reask' || source === 'guess' || source === 'used' || source === 'implicit' || boardKind === 'wander') return 0;
  return ({drill: 1, guided: 0.5, onboarding: 0} as const)[source];
}

export type EvidenceIn = {
  _id: string;
  nodeId?: string;
  taskId?: string;
  weight: number;
  result: Result;
  at: number;
  source?: Source;
  /** unset on a built test's rows, which count as taps */
  form?: Form;
  graded?: Graded;
  tag?: Tag;
  /** a typed answer that states the opposite of the key: the idea goes back to the start */
  contra?: boolean;
};

export type MasteryKey = {nodeId: string} | {taskId: string};

/** How one idea stands, read off its evidence. coldRight and coldWrong are the counts of right answers and of misses
 *  ("I don't know" included). wordsRights: right, typed and graded by the grader, the typed proof. typed: typed answers
 *  that were right or partly, his own words. rightDays: distinct days with a right answer. would: shadow only, the
 *  rung movement inferred evidence would have caused. asked 0 with a row: he only asked about it again. */
export type IdeaState = {
  rung: number;
  metAt: number;
  lastAt: number;
  dueAt: number;
  asked: number;
  /** when he last answered a question on it, whatever came of the answer */
  askedAt?: number;
  coldRight: number;
  coldWrong: number;
  wordsRights: number;
  typed: number;
  rightDays: number;
  firstRightAt?: number;
  lastRightAt?: number;
  /** a right answer in a lesson after his last answer was a miss (the lesson a test lines up): it reads as Once */
  lessonRightAt?: number;
  last: 'right' | 'partial' | 'wrong' | 'dontknow' | null;
  /** right answers in a row at the end: the built tests' learner notes read it */
  streak: number;
  would: number;
};
export type MasteryRow = MasteryKey & IdeaState;

export const gapDays = (rung: number) => {
  const lo = Math.min(TOP, Math.floor(rung)), hi = Math.min(TOP, lo + 1);
  return GAPS[lo] * (GAPS[hi] / GAPS[lo]) ** (rung - lo);
};
const rungFor = (days: number) => GAPS.reduce((k, d, i) => (d <= days ? i : k), 0);

/** An idea nothing has been asked about: its first check is a day after he met it. */
export const fresh = (metAt: number): IdeaState => ({rung: 0, metAt, lastAt: metAt, dueAt: metAt + DAY, asked: 0, coldRight: 0, coldWrong: 0, wordsRights: 0, typed: 0, rightDays: 0, last: null, streak: 0, would: 0});

const isReask = (e: EvidenceIn) => e.source === 'reask';
const isShadow = (e: EvidenceIn) => e.source === 'used' || e.source === 'implicit';
const isLesson = (e: EvidenceIn) => e.source === 'lesson';
/** An answer of his own that the schedule reads: not a skip, not a guess, and on a built test only a cold one. */
const isCold = (e: EvidenceIn) => e.weight === 1 && e.result !== 'skip' && e.source !== 'guess' && !isReask(e) && !isShadow(e) && !isLesson(e);
const folds = (e: EvidenceIn) => isCold(e) || isReask(e) || isShadow(e) || isLesson(e);

/** One evidence row in, the idea's next state out (learning-design-v2.md 2.2 and 2.3).
 *  A right answer moves the rung by its strength times its timing: a typed answer the grader passed in full is worth 1,
 *  anything else right (a tap, a partial, "I had it") 0.5 and never past TAP_CEIL; timing is the share of the gap that
 *  had passed. A full typed answer after a long gap may jump to the rung that gap fits, at most two up. A miss halves
 *  the rung and returns tomorrow; a typed answer that states the opposite goes to the start. */
export function apply(s: IdeaState, e: EvidenceIn): IdeaState {
  if (!folds(e)) return s;
  // LESSON: a right answer in a lesson, the worked example just above it, shows the idea once and no more. It lifts an
  // idea with no right answer to "right once" and moves nothing else: no rung, no date, no day, no streak, no last answer.
  // ("Right once" is all it is: the picker then asks the idea in his own words, and two more right answers are still
  // needed, on days a week apart, before it is firm.)
  // After a miss (the lesson a test lines up for it), the right answer is kept with its time, and the mark reads Once
  // until a later answer says otherwise. Holding still needs cold right answers a day apart.
  if (isLesson(e)) return e.result !== 'right' ? s : s.last === 'wrong' || s.last === 'dontknow' ? {...s, lessonRightAt: e.at} : !s.coldRight ? {...s, coldRight: 1} : s;
  if (isReask(e)) return {...s, dueAt: Math.min(s.dueAt, e.at + REASK_DAYS * DAY)};
  const since = e.at - s.lastAt, timing = Math.max(0, Math.min(1, since / (gapDays(s.rung) * DAY)));
  if (isShadow(e)) return s.last === 'wrong' || s.last === 'dontknow' ? s : {...s, would: s.would + 0.5 * timing};
  const n = {...s, asked: s.asked + 1, askedAt: e.at};
  if (e.tag) return n;
  if (e.result === 'right' || e.result === 'partial') {
    const words = e.form === 'words';
    if (words) n.typed = s.typed + 1;
    if (s.asked > 0 && since < SAME_SITTING) return n;
    const full = words && e.result === 'right' && e.graded !== 'self';
    let rung = Math.min(TOP, s.rung + (full ? 1 : 0.5) * timing);
    if (full) rung = Math.max(rung, Math.min(s.rung + 2, rungFor(since / DAY), TOP));
    else rung = Math.min(rung, Math.max(s.rung, TAP_CEIL));
    Object.assign(n, {rung, lastAt: e.at, dueAt: e.at + gapDays(rung) * DAY, last: e.result});
    if (e.result === 'right') {
      const newDay = s.lastRightAt === undefined || Math.floor(s.lastRightAt / DAY) !== Math.floor(e.at / DAY);
      Object.assign(n, {coldRight: s.coldRight + 1, streak: s.streak + 1, wordsRights: s.wordsRights + (full ? 1 : 0), firstRightAt: s.firstRightAt ?? e.at, lastRightAt: e.at, rightDays: s.rightDays + (newDay ? 1 : 0)});
    }
    return n;
  }
  return Object.assign(n, {rung: e.contra ? 0 : Math.floor(s.rung / 2), coldWrong: s.coldWrong + 1, streak: 0, last: e.result === 'dontknow' ? 'dontknow' as const : 'wrong' as const, lastAt: e.at, dueAt: e.at + DAY});
}

export function keyString(k: MasteryKey): string {
  return 'nodeId' in k ? `node:${k.nodeId}` : `task:${k.taskId}`;
}

function keysOf(e: EvidenceIn): MasteryKey[] {
  const keys: MasteryKey[] = [];
  if (e.nodeId) keys.push({nodeId: e.nodeId});
  if (e.taskId) keys.push({taskId: e.taskId});
  return keys;
}

// A row exists only for items with an answer of his own, one he asked about again, or a shadow row. Input order does
// not matter. met: when each idea first came up (by keyString); without it an item is met at its first row.
export function computeMastery(evidence: EvidenceIn[], met?: ReadonlyMap<string, number>): MasteryRow[] {
  const sorted = evidence.filter(folds).sort((a, b) => a.at - b.at || (a._id < b._id ? -1 : a._id > b._id ? 1 : 0));
  const rows = new Map<string, MasteryRow>();
  for (const e of sorted) for (const key of keysOf(e)) {
    const id = keyString(key);
    rows.set(id, {...key, ...apply(rows.get(id) ?? fresh(Math.min(met?.get(id) ?? e.at, e.at)), e)});
  }
  return [...rows.keys()].sort().map((k) => rows.get(k)!);
}

type Stored = Partial<Pick<IdeaState, 'typed' | 'rightDays' | 'coldRight' | 'wordsRights' | 'firstRightAt' | 'lastRightAt' | 'last'>>;
/** "Yours" by answers: he typed a right or partly right answer, or was right on two different days. One right tap is
 *  right by chance one time in three and changes nothing. (His own words in chat and highlights: memory/graph.ts holdOf.) */
export const ownedBy = (r: Stored | null | undefined) => !!r && ((r.typed ?? 0) >= 1 || (r.rightDays ?? 0) >= 2);
/** The last answer was a miss or an "I don't know": shown beside seen or yours, never instead. */
export const comingBack = (r: Stored | null | undefined) => r?.last === 'wrong' || r?.last === 'dontknow';
/** Two right answers, one of them typed and passed by the grader, a week apart, and the last answer right. The app
 *  has no word for this on screen: it shows the facts (factsOf). */
export const isFirm = (r: Stored | null | undefined) =>
  !!r && r.last === 'right' && (r.coldRight ?? 0) >= 2 && (r.wordsRights ?? 0) >= 1 && r.firstRightAt !== undefined && r.lastRightAt !== undefined && r.lastRightAt - r.firstRightAt >= FIRM_SPAN;
const TIMES = ['', 'once', 'twice', 'three times', 'four times', 'five times'];
/** What he did, as facts: "Right twice, 9 days apart". Never "known", never a percentage. Empty when nothing was right. */
export function factsOf(r: Stored | null | undefined): string {
  const n = r?.coldRight ?? 0;
  if (!r || !n) return '';
  const days = r.firstRightAt !== undefined && r.lastRightAt !== undefined ? Math.round((r.lastRightAt - r.firstRightAt) / DAY) : 0;
  return `Right ${TIMES[n] ?? `${n} times`}${n >= 2 && days >= 1 ? `, ${days} ${days === 1 ? 'day' : 'days'} apart` : ''}`;
}

// A review is one cold check today on an item that already had cold evidence before today.
// scope holds the subject's keyStrings; a row counts once even when it carries both a node and a task.
export function reviewsDoneToday(evidence: EvidenceIn[], dayStart: number, scope: Set<string>): number {
  const cold = evidence.filter(isCold);
  const inScope = (e: EvidenceIn) => keysOf(e).map(keyString).filter((k) => scope.has(k));
  const before = new Set(cold.filter((e) => e.at < dayStart).flatMap(inScope));
  return cold.filter((e) => e.at >= dayStart && inScope(e).some((k) => before.has(k))).length;
}

const offsetAt = (at: number, fmt: Intl.DateTimeFormat) => {
  const p = Object.fromEntries(fmt.formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(at / 1000) * 1000;
};

// Local midnight of the day holding `now` in an IANA zone; UTC midnight when the zone is missing or unknown.
export function localDayStart(now: number, timeZone: string | undefined): number {
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat('en-US', {timeZone: timeZone || 'UTC', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric'});
  } catch {
    return now - (now % DAY);
  }
  const local = now + offsetAt(now, fmt);
  const midnight = local - (local % DAY);
  // The offset at midnight can differ from now's on a DST change day.
  return midnight - offsetAt(midnight - offsetAt(now, fmt), fmt);
}

export function selectDue<R extends MasteryKey & {dueAt: number}>(rows: R[], now: number, alreadyToday: number, limit = DAILY_REVIEW_LIMIT): R[] {
  return rows
    .filter((r) => r.dueAt <= now)
    .sort((a, b) => a.dueAt - b.dueAt || (keyString(a) < keyString(b) ? -1 : 1))
    .slice(0, Math.max(0, limit - alreadyToday));
}
