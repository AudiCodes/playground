// When the app offers a lesson or a test unasked (research/round6/01-triggers.md, first screen), as data. The docked
// card on the chat box is the one place such an offer appears (autoSkills.ts walks the bank; this file says which
// rows may fire at which depth, and how often anything may be raised at all). Every number here is a setting to tune:
// change it here and the tests in triggers.test.ts say what moved.

/** How much the app offers on a map, kept hidden (never a word he sees): 0 nothing unasked, 1 some (the research's
 *  "shallow" column), 2 a lot (its "deep" column). Set from the goal conversation and moved by what he does (levelAfter). */
export type Level = 0 | 1 | 2;
/** His setting for offers: Normal, Fewer, Only when I ask. */
export type Often = 'on' | 'fewer' | 'off';

/** A card's words with its subject in them ("{name}"): the same card on two things never says the same words. */
export const wordsFor = (t: Trigger, name: string) => t.words.replace('{name}', name.length > 48 ? `${name.slice(0, 47).trimEnd()}…` : name);

/** The rows of the trigger table, and the older bank cards that now count inside the same caps. */
export type TriggerId =
  | 'lesson-open' | 'lesson-done' | 'test-line' | 'test-xp' | 'quick-check' | 'lesson-missed' | 'lesson-asked'
  | 'say-back' | 'guess-first' | 'before-you-build' | 'tell-apart' | 'another-way' | 'step-back';

/** One row. kind groups rows for "two declines in a row of one kind". row: its number in the research's table (0: an
 *  older bank card). some, lots: whether it fires at level 1 and at level 2. words: the card's line, as he reads it. */
export type Trigger = {id: TriggerId; row: number; kind: 'lesson' | 'test' | 'check'; some: boolean; lots: boolean; words: string;
  /** the profile switch that must be on for it */
  needs?: 'recommendTest';
  /** dropped when still unseen this long after its moment (minutes); unset: WITHDRAW.waitingMin */
  withdrawMin?: number;
  /** may be raised in the first minute after a source opens (the opening itself is its moment) */
  atOpening?: true};

export const TRIGGERS: Record<TriggerId, Trigger> = {
  'lesson-open': {id: 'lesson-open', row: 1, kind: 'lesson', some: false, lots: true, words: 'A lesson on "{name}"? Beside the source.', atOpening: true},
  'lesson-done': {id: 'lesson-done', row: 2, kind: 'lesson', some: false, lots: true, words: 'Finished "{name}". A lesson so it sticks?'},
  'test-line': {id: 'test-line', row: 3, kind: 'test', some: true, lots: true, words: 'Line done: "{name}". Test yourself on it?', needs: 'recommendTest', withdrawMin: 15},
  'test-xp': {id: 'test-xp', row: 4, kind: 'test', some: false, lots: true, words: '{xp} XP done. A test shows what stuck.', needs: 'recommendTest', withdrawMin: Infinity},
  // (row 5 and row 6 keep their ids; since the chat-beside-practice list of 3 Dec they are a short test on what has come
  // due, and a talk in the chat after a second miss: research/round6/research/07-chat-beside-practice.md items 10, 11)
  'quick-check': {id: 'quick-check', row: 5, kind: 'test', some: false, lots: true, words: 'Some ideas have come round again. A short test on just those?'},
  'lesson-missed': {id: 'lesson-missed', row: 6, kind: 'check', some: false, lots: true, words: '{name}: missed twice. Talk this one through?'},
  'lesson-asked': {id: 'lesson-asked', row: 7, kind: 'lesson', some: false, lots: true, words: 'You keep coming back to {name}. A lesson on it?'},
  // the older bank cards: on at level 2, off at level 1 ("nothing unasked except the line test")
  'say-back': {id: 'say-back', row: 0, kind: 'check', some: false, lots: true, words: ''},
  'guess-first': {id: 'guess-first', row: 0, kind: 'check', some: false, lots: true, words: ''},
  'before-you-build': {id: 'before-you-build', row: 0, kind: 'check', some: false, lots: true, words: ''},
  'tell-apart': {id: 'tell-apart', row: 0, kind: 'check', some: false, lots: true, words: ''},
  'another-way': {id: 'another-way', row: 0, kind: 'check', some: false, lots: true, words: ''},
  'step-back': {id: 'step-back', row: 0, kind: 'check', some: false, lots: true, words: ''},
};

/** The caps, by level. sessionIdleMin: a session ends after this long with no input. */
export const CAPS = {
  2: {perSession: 3, perDay: 4, gapMin: 15},
  1: {perSession: 1, perDay: 2, gapMin: 30},
  sessionIdleMin: 30,
} as const;

/** After a "Not now". anyMin: no card of any kind for this long. runs: n declines in a row of one kind quiet that kind
 *  for days (a yes or typing past one breaks the run). */
export const DECLINE = {anyMin: 30, runs: [{n: 3, days: 7}, {n: 2, days: 3}]};

/** How the level moves with what he does, never by asking: a lesson taken raises it, a run of lesson declines lowers it,
 *  three lesson buttons pressed in a week raise it. It never drops to 0 by itself: only the map tutor sets 0. */
export const LEVEL = {lessonDeclinesDown: 3, lessonPressesUp: 3, pressDays: 7};
export function levelAfter(level: Level, e: {lessonTaken?: boolean; lessonDeclineRun?: number; lessonPresses?: number}): Level {
  if (level === 0) return 0;
  if (e.lessonTaken || (e.lessonPresses ?? 0) >= LEVEL.lessonPressesUp) return 2;
  if ((e.lessonDeclineRun ?? 0) >= LEVEL.lessonDeclinesDown) return 1;
  return level;
}

/** Cards that waited behind the never-interrupt list. */
export const WITHDRAW = {waitingMin: 10};

/** The recommended test (row 4): XP is one active minute. */
export const XP = {every: 120, metDays: 2, minIdeas: 3, backoff: [60, 120], minGapDays: 3};

/** Never interrupt (section 3): hold the card for these, then show it at the next boundary or let it go. */
export const HOLD = {typedSec: 5, scrolledSec: 10, openedSec: 60};

/** The profile in Settings. Defaults apply silently. */
export type Profile = {briefs: boolean; often: Often; recommendTest: boolean};
export const PROFILE: Profile = {briefs: false, often: 'on', recommendTest: true};

const MIN = 60_000, DAY = 86_400_000;

/** One card that was raised: what "once", the caps and the runs are read from. words: the line it said. */
export type Raised = {key: string; skill: string; at: number; end?: 'answered' | 'declined' | 'typed-past' | 'stale'; endedAt?: number; words?: string; boardId?: string};
/** When it ended, or when it went up if that is not known. */
const endAt = (x: Raised) => x.endedAt ?? x.at;

export const triggerOf = (skill: string): Trigger | undefined => TRIGGERS[skill as TriggerId];
/** Whether a row may fire at this level with this profile. */
export const onAt = (t: Trigger, level: Level, p: Pick<Profile, 'recommendTest'>) => level > 0 && (level === 2 ? t.lots : t.some) && (!t.needs || p[t.needs]);

/** The caps for this level and setting: "fewer" halves each, rounded down, never under one. */
export function capsFor(level: Exclude<Level, 0>, often: Often) {
  const c = CAPS[level], f = (n: number) => (often === 'fewer' ? Math.max(1, Math.floor(n / 2)) : n);
  return {perSession: f(c.perSession), perDay: f(c.perDay), gapMs: c.gapMin * MIN};
}

/** The kinds quiet right now, from runs of "Not now" in a row (stale rows are passed over). */
export function quietKinds(shown: Raised[], now: number): Trigger['kind'][] {
  const out: Trigger['kind'][] = [];
  for (const kind of ['lesson', 'test', 'check'] as const) {
    const ended = shown.filter(x => triggerOf(x.skill)?.kind === kind && x.end && x.end !== 'stale').sort((a, b) => endAt(b) - endAt(a));
    for (const r of DECLINE.runs) {
      const run = ended.slice(0, r.n);
      if (run.length === r.n && run.every(x => x.end === 'declined') && now - endAt(run[0]) < r.days * DAY) { out.push(kind); break; }
    }
  }
  return out;
}

export type Block = 'off' | 'level' | 'session' | 'day' | 'gap' | 'declined' | 'quiet' | 'words';

/** Why a card from this row may not be raised now, or null. Counted: every card raised (bank cards included) that did
 *  not go stale. sessionStart: when this sitting began (CAPS.sessionIdleMin of no input ends one). */
export function blocked(a: {trigger: Trigger; words: string; level: Level; profile: Pick<Profile, 'often' | 'recommendTest'>; shown: Raised[]; now: number; dayStart: number; sessionStart: number;
  /** the cards a run of "Not now" is counted in: this map's (decline streaks are per map); every card when absent */
  quietFrom?: Raised[]}): Block | null {
  const {trigger: t, level, profile, now} = a;
  if (profile.often === 'off') return 'off';
  if (level === 0 || !onAt(t, level, profile)) return 'level';
  const counted = a.shown.filter(x => x.end !== 'stale'), caps = capsFor(level, profile.often);
  if (counted.some(x => x.end === 'declined' && now - endAt(x) < DECLINE.anyMin * MIN)) return 'declined';
  if (counted.filter(x => x.at >= a.sessionStart).length >= caps.perSession) return 'session';
  if (counted.filter(x => x.at >= a.dayStart).length >= caps.perDay) return 'day';
  if (counted.length && now - Math.max(...counted.map(x => x.at)) < caps.gapMs) return 'gap';
  if (quietKinds(a.quietFrom ?? a.shown, now).includes(t.kind)) return 'quiet';
  if (a.words && counted.some(x => x.at >= a.dayStart && x.words === a.words)) return 'words';
  return null;
}

/** A card that waited (a video playing, a draft in the box, an answer streaming) is let go once it is this old. */
export const withdrawn = (t: Trigger, momentAt: number, now: number) => now - momentAt > (t.withdrawMin ?? WITHDRAW.waitingMin) * MIN;

/** Hold a card for now (section 3)? The opening's own card is exempt from the first-minute rule. */
export function held(a: {trigger: Trigger; now: number; lastTyped?: number; lastScrolled?: number; openedAt?: number; playing?: boolean}): boolean {
  const ago = (t?: number) => (t === undefined ? Infinity : (a.now - t) / 1000);
  return !!a.playing || ago(a.lastTyped) < HOLD.typedSec || ago(a.lastScrolled) < HOLD.scrolledSec || (!a.trigger.atOpening && ago(a.openedAt) < HOLD.openedSec);
}

/** The recommended test (row 4): due when XP since the last test reaches the next mark and 3+ ideas were met 2+ days
 *  ago. declinedAtXp: the XP count at each "Not now" on it since the last test, oldest first. lastShown: when the last
 *  XP card went up (never two in three days). Returns the XP to say on the card, or null. */
export function xpDue(a: {xpSinceTest: number; ideasMetAt: number[]; now: number; declinedAtXp: number[]; lastShown?: number}): number | null {
  const ripe = a.ideasMetAt.filter(t => a.now - t >= XP.metDays * DAY).length;
  if (ripe < XP.minIdeas) return null;
  if (a.lastShown !== undefined && a.now - a.lastShown < XP.minGapDays * DAY) return null;
  const n = a.declinedAtXp.length, last = a.declinedAtXp[n - 1];
  const mark = n === 0 ? XP.every : last + (XP.backoff[n - 1] ?? XP.every);
  return a.xpSinceTest >= mark ? a.xpSinceTest : null;
}
