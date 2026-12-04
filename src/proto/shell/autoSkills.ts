// The skill bank: the few things the app may suggest at the right moment so what he learns sticks (learning-design-v2.md
// section 4). Each is one entry in BANK: when it applies (a pure function of the moment and his ledger), the one line
// it offers, and what Yes does. Every one is a suggestion on the chat box with a one-press "Not now" (asks.ts Docked).
// Nothing waits on an answer, nothing is held back if he ignores it, and none of them ever says he knows something:
// they only record what he did. /test and /brief are not here: those are his to ask for. Stopping a video for
// questions is not here either: a video's first card asks how he wants to watch it (asks.ts watchOffer).
// Two things that used to be offers are not: an idea he asks about again just comes back within two days (reasked,
// below, no question asked), and every answer's feedback already carries the line of its source.
import type {CheckAsk} from './checks';
import {blocked, capsFor, quietKinds, TRIGGERS, triggerOf, wordsFor, xpDue, type Level, type Profile, type Raised, type TriggerId} from './triggers';
import type {Scope} from './stubs';

export type SkillId = TriggerId;

/** An idea of his ledger as the triggers read it. used: he has answered a question on it or put it in his own words.
 *  asked: questions he answered on it. missed: his last answer was a miss or an "I don't know". misses: how many
 *  answers on it were. due: its next check has come round. never: never asked, and met a day or more ago.
 *  needs: the ideas it builds on. wrong: a wrong picture of it is on record. */
export type BankIdea = {id: string; name: string; aliases: string[]; boards: string[]; hold: 'seen' | 'yours'; used: boolean; due: boolean; at: number;
  asked?: number; missed?: boolean; misses?: number; never?: boolean; needs?: string[]; wrong?: boolean;
  /** when he last missed it, in a test, a check or a lesson */
  missedAt?: number};
/** What the app knows when a moment comes: his ideas, the whiteboards he sat in, and the map this chat belongs to. */
/** boards: the map's main session and its channels. offer: how much the map offers unasked (map.ts offerLevel). xp: the
 *  minutes of work since the last test on the map. lessons: when each lesson on it was started, this last week. */
export type Ledger = {ideas: BankIdea[]; sat: string[]; map: string; boards?: string[]; offer?: Level; xp?: number; lessons?: number[]};

/** Something that just happened in the app. Each is data the app already has: no model is asked whether to offer.
 *  quick: it follows the tutor's answer to a quick question, or he said "just tell me": nothing is offered then. */
export type Moment = (
  /** a line was finished (the tutor's finish_line, or its circle filled). next: the line after it */
  | {kind: 'line-done'; nodeId: string; boardId: string; text: string; next?: string; minutes?: number}
  /** a main session or a channel was opened; awayDays: whole days since he last answered or wrote anything on this map */
  | {kind: 'sitting-start'; boardId: string; awayDays: number}
  /** a line's channel was opened. fresh: nothing of his there yet. briefed: the tutor has already told him what it
   *  holds. text: the line and what it says he will learn */
  | {kind: 'line-opened'; nodeId: string; boardId: string; fresh: boolean; briefed?: boolean; text: string; learn: string[]; video?: boolean; source?: boolean}
  /** a check ended with a miss or an "I don't know" on this idea; confuses: the idea his wrong pick mixed it up with */
  | {kind: 'missed'; ideaId: string; confuses?: string}
  /** a piece of material was finished (a video played to its end, a paper read through): fired by the lessons builder */
  | {kind: 'piece-done'; nodeId: string; boardId: string; text: string}
  /** he asked about the same idea again: times in this sitting, sittings in which he asked */
  | {kind: 'asked'; ideaId: string; times: number; sittings: number}
) & {quick?: boolean};

/** What Yes does. check: a check from the ledger (CheckCard.tsx). guess: one message to the tutor, and a guess row
 *  that weighs nothing. */
export type BankAct = {do: 'check'; ask: CheckAsk} | {do: 'guess'; text: string; about: string}
  /** a kept test or a lesson on this scope (stubs.ts startTest, startLesson) */
  | {do: 'test'; scope: Scope} | {do: 'lesson'; scope: Scope}
  /** "Tomorrow" on a line's test: filed as the next sitting's card */
  | {do: 'later'; scope: Scope}
  /** a short kept test on just the ideas that have come due on this map (madeTests.ts make, due) */
  | {do: 'due-test'; mapId: string}
  /** the source's chat, opened holding the missed question, his answer and the passage (practice.ts talkFor) */
  | {do: 'talk'; ideaId: string};

/** A match: the thing the offer is about. key: what "once" and "Not now" are remembered under. */
type Hit = {key: string; prompt: string; yes: string; act: BankAct; also?: {label: string; act: BankAct}};
/** What a trigger reads beyond the ledger: the XP since the last test, what was raised before, tests put off. */
export type Now = {xp: number; shown: Raised[]; now: number; later: Later[]};
/** A line's test he put off with "Tomorrow": offered at the first sitting of a later day. */
export type Later = {nodeId: string; text: string; boardId?: string; day: string};
export type AutoSkill = {id: SkillId; header: string; when: (m: Moment, l: Ledger, day: string, n: Now) => Hit | null};
export type Offer = Hit & {skill: SkillId; header: string};

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Whether text names an idea: its name or an alias as whole words. Names under four letters are too loose to match. */
export const names = (text: string, i: Pick<BankIdea, 'name' | 'aliases'>) => { const hay = ` ${norm(text)} `; return [i.name, ...i.aliases].map(norm).some(n => n.length >= 4 && hay.includes(` ${n} `)); };
const metOn = (l: Ledger, i: BankIdea) => i.boards.find(b => l.sat.includes(b));
const DAY = 86_400_000;
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** An idea a line can lean on and he cannot yet: never asked, or coming back after a miss. */
const shaky = (i: BankIdea) => !!i.missed || !(i.asked ?? (i.used ? 1 : 0));

/** The bank, in the order offers are tried. Adding a skill is one entry. */
const words = (id: TriggerId, name = '') => wordsFor(TRIGGERS[id], name);
const lessonOn = (scope: Scope): BankAct => ({do: 'lesson', scope});
/** A line ticked within this many active minutes of opening was skimmed: no test card. */
const SKIM_MIN = 10;
const BOUNDARY: Moment['kind'][] = ['line-done', 'piece-done', 'sitting-start'];
export const BANK: AutoSkill[] = [
  // 4. the recommended test: only at a boundary, and then the only card
  {id: 'test-xp', header: 'Test', when: (m, l, _, n) => {
    if (!BOUNDARY.includes(m.kind)) return null;
    const xs = n.shown.filter(x => x.skill === 'test-xp'), since = xs.filter(x => x.end === 'answered').at(-1)?.at ?? 0;
    const declinedAtXp = xs.filter(x => x.end === 'declined' && x.at > since).map(x => Number(x.key.split(':')[2]) || 0);
    const xp = xpDue({xpSinceTest: n.xp, ideasMetAt: l.ideas.map(i => i.at), now: n.now, declinedAtXp, ...(xs.length && {lastShown: Math.max(...xs.map(x => x.at))})});
    return xp === null ? null : {key: `xp:${l.map}:${xp}`, prompt: words('test-xp').replace('{xp}', String(xp)), yes: 'Test me', act: {do: 'test', scope: {kind: 'map', mapId: l.map}}};
  }},
  // 3. a line ticked done after 10+ active minutes on it: a test on it, now or tomorrow
  {id: 'test-line', header: 'Test', when: (m, l) => {
    if (m.kind !== 'line-done' || (m.minutes ?? Infinity) < SKIM_MIN) return null;
    // (nothing of his to ask from: he never sat in its channel, or nothing was saved from it, so no test is offered)
    if (!l.sat.includes(m.boardId) || !l.ideas.some(i => i.boards.includes(m.boardId))) return null;
    const scope: Scope = {kind: 'line', nodeId: m.nodeId, text: m.text, boardId: m.boardId};
    return {key: `test-line:${m.nodeId}`, prompt: words('test-line', m.text), yes: 'Test me now', act: {do: 'test', scope}, also: {label: 'Tomorrow', act: {do: 'later', scope}}};
  }},
  // 3, the day after: the test he put off
  {id: 'test-line', header: 'Test', when: (m, _, day, n) => {
    if (m.kind !== 'sitting-start') return null;
    const t = n.later.find(x => x.day < day);
    return t ? {key: `test-later:${t.nodeId}`, prompt: `Yesterday you finished "${t.text.length > 60 ? `${t.text.slice(0, 59)}…` : t.text}". Test yourself on it now?`, yes: 'Test me', act: {do: 'test', scope: {kind: 'line', nodeId: t.nodeId, text: t.text, ...(t.boardId && {boardId: t.boardId})}}} : null;
  }},
  // 2. a piece finished with no lesson on it; its key is row 1's, so a no at the opening closes this too
  {id: 'lesson-done', header: 'Lesson', when: m => m.kind === 'piece-done'
    ? {key: `lesson:${m.nodeId}`, prompt: words('lesson-done', m.text), yes: 'A lesson', act: lessonOn({kind: 'piece', boardId: m.boardId, text: m.text})} : null},
  // 1. a piece opened for the first time (a video's first card is the watch card: its lesson comes at row 2)
  {id: 'lesson-open', header: 'Lesson', when: m => m.kind === 'line-opened' && m.fresh && !m.video && m.source
    ? {key: `lesson:${m.nodeId}`, prompt: words('lesson-open', m.text), yes: 'A lesson', act: lessonOn({kind: 'piece', boardId: m.boardId, text: m.text})} : null},
  // 6. the same idea missed a second time, in a test, a check or a lesson: talk it through in its source's chat. After a
  // check it comes at once; after a test or a lesson, at the next whiteboard he opens within a day. Once per idea and miss count
  {id: 'lesson-missed', header: 'Talk it over', when: (m, l, _, n) => {
    const i = m.kind === 'missed' ? l.ideas.find(x => x.id === m.ideaId)
      : m.kind === 'sitting-start' ? l.ideas.filter(x => (x.misses ?? 0) >= 2 && x.missedAt !== undefined && n.now - x.missedAt < DAY).sort((a, b) => b.missedAt! - a.missedAt!)[0] : undefined;
    return i && (i.misses ?? 0) >= 2 ? {key: `talk:${i.id}:${i.misses}`, prompt: words('lesson-missed', cap(i.name)), yes: 'Talk it through', act: {do: 'talk', ideaId: i.id}} : null;
  }},
  // 7. three questions on one idea in a sitting, or at two sittings
  {id: 'lesson-asked', header: 'Lesson', when: (m, l) => {
    if (m.kind !== 'asked' || (m.times < 3 && m.sittings < 2)) return null;
    const i = l.ideas.find(x => x.id === m.ideaId);
    return i ? {key: `lesson-idea:${i.id}`, prompt: words('lesson-asked', i.name), yes: 'A lesson', act: lessonOn({kind: 'idea', ideaId: i.id, name: i.name})} : null;
  }},
  // 8. he tapped a wrong choice that belongs to another of his ideas: one case that turns on the difference, once per pair
  {id: 'tell-apart', header: 'Tell apart', when: (m, l) => {
    if (m.kind !== 'missed' || !m.confuses) return null;
    const a = l.ideas.find(x => x.id === m.ideaId), b = l.ideas.find(x => x.id === m.confuses && x.id !== m.ideaId && metOn(l, x));
    if (!a || !b) return null;
    const pair = [a, b].sort((x, y) => (x.id < y.id ? -1 : 1));
    return {key: `apart:${pair[0].id}:${pair[1].id}`, prompt: `${cap(a.name)} and ${b.name} are easy to mix up. One case to sort?`, yes: 'One case', act: {do: 'check', ask: {kind: 'apart', only: [a.id, b.id]}}};
  }},
  // 10. the same idea missed at two sittings, and it builds on one he has never been asked or is missing: one question on that, once per idea
  {id: 'step-back', header: 'One step back', when: (m, l) => {
    if (m.kind !== 'missed') return null;
    const i = l.ideas.find(x => x.id === m.ideaId), under = i && (i.misses ?? 0) >= 2 ? l.ideas.find(x => i.needs?.includes(x.id) && metOn(l, x) && shaky(x)) : undefined;
    return i && under ? {key: `back:${i.id}`, prompt: `${cap(i.name)} leans on ${under.name}. One question on that first?`, yes: 'One question', act: {do: 'check', ask: {kind: 'one', only: [under.id]}}} : null;
  }},
  // 9. a check ended with a miss: the same idea on a plainer case. It is recorded and moves nothing. One per check
  {id: 'another-way', header: 'Another way', when: (m, l) => {
    if (m.kind !== 'missed') return null;
    const i = l.ideas.find(x => x.id === m.ideaId);
    return i ? {key: `again:${i.id}:${i.misses ?? 1}`, prompt: 'The one you missed, asked another way?', yes: 'Ask me', act: {do: 'check', ask: {kind: 'retest', only: [i.id]}}} : null;
  }},
  // 1. a line is finished on a whiteboard he sat in, with an idea he has never put in his own words: once per line
  {id: 'say-back', header: 'Say it back', when: (m, l) => {
    if (m.kind !== 'line-done' || !l.sat.includes(m.boardId)) return null;
    const seen = l.ideas.filter(i => i.hold === 'seen' && !i.used && i.boards.includes(m.boardId));
    return seen.length ? {key: `say-back:${m.nodeId}`, prompt: 'Say the main idea of this one back, in a sentence or two?', yes: 'I\'ll try',
      act: {do: 'check', ask: {kind: 'sayback', ...(m.next && {next: m.next}), only: seen.map(i => i.id)}}} : null;
  }},
  // 2. first open of the day on a map with two or more ideas come due (or coming back after a miss): a short test on just
  // those, five questions at most, once a day per map. Never the count, and the same card after two days away as after a
  // month: nothing piles up, and nothing is asked unless he takes it
  {id: 'quick-check', header: 'Short test', when: (m, l, day) => {
    if (m.kind !== 'sitting-start') return null;
    if (l.ideas.filter(i => i.due && metOn(l, i)).length < 2) return null;
    return {key: `due:${l.map}:${day}`, prompt: words('quick-check'), yes: 'Test me', act: {do: 'due-test', mapId: l.map}};
  }},
  // 3. a line opened for the first time that leans on an idea he has never been asked or is missing: one question on
  // it first. The line opens either way. Once per line, one idea
  {id: 'before-you-build', header: 'Before this', when: (m, l) => {
    if (m.kind !== 'line-opened' || !m.fresh) return null;
    const text = [m.text, ...m.learn].join('. ');
    // (the planning chat names the topic while orienting him: an idea met only there was never studied anywhere)
    const i = l.ideas.find(x => shaky(x) && !x.boards.includes(m.boardId) && x.boards.some(b => b !== l.map && l.sat.includes(b)) && names(text, x));
    return i ? {key: `before:${m.nodeId}`, prompt: `This one leans on ${i.name}. One question on it first?`, yes: 'One question', act: {do: 'check', ask: {kind: 'one', only: [i.id]}}} : null;
  }},
  // 4. a line he has not started, which says what he will learn: one guess before the source. No right or wrong is
  // shown and the guess weighs nothing. Never once the tutor has briefed him (the guess would be of something he was
  // just told), and never on an idea he holds a wrong picture of. Once per line
  {id: 'guess-first', header: 'Guess first', when: (m, l) => {
    if (m.kind !== 'line-opened' || !m.fresh || m.briefed || !m.learn.length) return null;
    if (l.ideas.some(i => i.wrong && names(m.learn[0], i))) return null;
    const about = m.learn[0].replace(/[.?!]+$/, '');
    return {key: `guess:${m.nodeId}`, prompt: `Before you start: a guess at ${about}?`, yes: 'I\'ll guess',
      act: {do: 'guess', about, text: `[The learner agreed to guess before starting this source. Ask one short question they cannot fully answer yet, about this: "${m.learn[0]}". They may be wrong: that is the point. When they answer, do not say whether it is right. Say "Noted" and one line on what to watch for in the source that will settle it. Nothing more.]`}};
  }},
];

/** He asked about an idea he met a day or more ago: the idea he named, or null. Nothing is offered for it: its next
 *  check is pulled in to within two days (a reask row), which credits nothing, so there is nothing to ask him. */
export const reasked = (said: string, l: Ledger, now: number): string | null => l.ideas.find(x => metOn(l, x) && now - x.at > DAY && names(said, x))?.id ?? null;

/** A casual question of a line or less, or "just tell me": the answer is all he wants, so nothing is offered after it.
 *  (A question, not any short message: "ok" after a long answer is not a request to be left alone.) */
export const wantsOnlyAnswer = (said: string): boolean => {
  const t = said.trim();
  return /\bjust (tell|give) me\b|\bno questions\b|\bdon'?t (ask|quiz)\b/i.test(t) || (t.includes('?') && t.split(/\s+/).length <= 14 && !/\b(explain|walk me through|in detail|teach me|step by step|deeper)\b/i.test(t) && !/https?:\/\//.test(t));
};

// ---- the caps: how often anything is suggested at all (the numbers are triggers.ts CAPS and DECLINE)

/** One offer that was shown (convex/offers.ts). end: answered (he took it), declined ("Not now"), typed-past (he wrote
 *  something else, which is not a no), stale (what it was about went away). Unset while it is still on the box.
 *  words: the line it said, so the same words are not raised twice in a day. */
export type Shown = Raised;
/** His setting: Normal, Fewer, Only when I ask. */
export type Mode = Profile['often'];
/** Still on the box: shown and not ended. A reload brings it back as it was (Bank.ts), so it is not offered anew.
 *  One of a kind that has left the bank is not brought back: nothing here knows what its Yes did. */
export const standing = <S extends Shown>(shown: S[]): S[] => shown.filter(x => !x.end && BANK.some(s => s.id === x.skill));

/** The cards gone quiet after a run of "Not now" (triggers.ts DECLINE): each declined card of a quiet kind, by id. */
export const quiet = (shown: Shown[], now: number): SkillId[] => {
  const kinds = quietKinds(shown, now);
  return [...new Set(shown.filter(x => x.end === 'declined' && triggerOf(x.skill) && kinds.includes(triggerOf(x.skill)!.kind)).map(x => x.skill as SkillId))];
};

/** What the gate reads besides the moment: the map's hidden offer level, his profile, when this sitting began, and
 *  the signals other builders own (XP since the last test, tests put off until tomorrow). */
export type Gate = {level: Level; profile: Pick<Profile, 'often' | 'recommendTest'>; sessionStart: number; xp?: number; later?: Later[];
  /** told why each matching card was held back (dev builds log it) */
  why?: (id: SkillId, block: string) => void};

/** The one offer for this moment, or null. The bank is walked in order and the first match the caps allow wins
 *  (triggers.ts blocked): never the same key twice, nothing the map's offer level switches off, at most so many a sitting and a day,
 *  a gap between two, nothing for half an hour after a "Not now", a kind quiet after a run of them, never the same
 *  words twice in a day, and nothing at all on "Only when I ask". dayStart: local midnight. */
export function nextOffer(m: Moment, l: Ledger, shown: Shown[], now: number, dayStart: number, gate: Gate): Offer | null {
  if (m.quick) return null;
  const had = new Set(shown.filter(x => x.end).map(x => x.key)), up = new Set(shown.filter(x => !x.end).map(x => x.key)), day = new Date(dayStart).toISOString().slice(0, 10);
  const n: Now = {xp: gate.xp ?? 0, shown, now, later: gate.later ?? []};
  // (a run of "Not now" quiets a kind on this map only: the cards shown on its own whiteboards)
  const onMap = l.boards ? shown.filter(x => !!x.boardId && l.boards!.includes(x.boardId)) : shown;
  for (const s of BANK) {
    const t = TRIGGERS[s.id];
    if (gate.profile.often === 'off' || gate.level === 0 || !(gate.level === 2 ? t.lots : t.some)) continue;
    const hit = s.when(m, l, day, n);
    if (!hit || had.has(hit.key)) continue;
    // (one that was on the box when the page went away is the same showing: it comes back uncounted)
    const b = up.has(hit.key) ? null : blocked({trigger: t, words: hit.prompt, level: gate.level, profile: gate.profile, shown, now, dayStart, sessionStart: gate.sessionStart, quietFrom: onMap});
    if (!b) return {...hit, skill: s.id, header: s.header};
    gate.why?.(s.id, b);
    // the recommended test is the only card at a boundary: when it is held back, nothing else takes its place
    if (s.id === 'test-xp') return null;
  }
  return null;
}
export {capsFor};
