// A check: a few questions on ideas he has met, asked one at a time on the chat box (CheckCard.tsx). /test is one, the
// quick check the skill bank offers is one, and saying a line back is one with a single typed question.
// The server picks the ideas (convex/checks.ts plan), writes each question from a passage of his own source and checks
// it before he sees it (convex/checkWrite.ts), grades a tap against the stored key and a typed answer point by point,
// and writes every answer to the ledger. The thread keeps only the plan: which ideas, in which form. What was asked and
// answered is read from the server (checks.run), so the page and the ledger cannot disagree.
// Everything here is pure: what is on the card, the words of the feedback, his calls on an answer, the end line.
import type {RunItem, Seat} from '../../../convex/checks';
export type {RunItem, Seat};

/** A check as its row of the thread holds it. run: what its items and ledger rows share. names: each idea's name, for
 *  the end line (a question never names the idea it tests). stopped: he pressed Stop. tag: "asked another way". */
export type Plan = {run: string; source: 'check' | 'sayback' | 'chapter'; tag?: 'retest'; seats: Seat[]; spares?: Seat[]; names: Record<string, string>; stopped?: true};

/** What a check is started for. words and all narrow or widen /test; only: the ideas a say-back or one offer is about. */
export type CheckAsk = {kind: 'test'; n: number; all?: boolean; words?: string} | {kind: 'quick'; n: number} | {kind: 'sayback'; only: string[]; next?: string}
  | {kind: 'one'; only: string[]} | {kind: 'retest'; only: string[]} | {kind: 'apart'; only: string[]};

export const MAX_QUESTIONS = 10;
/** His own call on a graded answer ("That's not right"). bad: a bad question, the row leaves. slip: a miss he knew,
 *  the row stays and moves nothing. aided: he guessed or looked, the same. self: "I had it", counted at half strength. */
export type Remark = 'bad' | 'slip' | 'aided' | 'self';
type Answered = RunItem & {answer: NonNullable<RunItem['answer']>};

/** The run's seats in order, each with its item once it is written. A seat nothing fair could be written for is left
 *  out: the check is shorter and nothing says so. */
export const seated = (p: Plan, items: RunItem[]): (RunItem | undefined)[] =>
  p.seats.map((_, k) => items.find(i => i.seat === k)).filter(i => i?.state !== 'dropped');
export const answered = (p: Plan, items: RunItem[]): Answered[] => seated(p, items).filter((i): i is Answered => !!i?.answer);
/** Every seat has been answered, or he stopped. A check with no seat left to ask is over too. */
export const isOver = (p: Plan, items: RunItem[]) => !!p.stopped || seated(p, items).every(i => i?.answer);

/** What the card shows. feedback: an answer he has not moved on from yet. asking: the next question. writing: the next
 *  question is still being written and checked. null: nothing, the check is over. `seen`: the answers he pressed Next on. */
export type Showing = {phase: 'feedback'; item: Answered; n: number; of: number} | {phase: 'asking'; item: RunItem; n: number; of: number} | {phase: 'writing'; n: number; of: number} | null;
export function showing(p: Plan, items: RunItem[], seen: ReadonlySet<string>): Showing {
  const seats = seated(p, items), of = seats.length;
  const fb = seats.findIndex(i => i?.answer && !seen.has(i.id));
  if (fb >= 0) return {phase: 'feedback', item: seats[fb] as Answered, n: fb + 1, of};
  if (p.stopped) return null;
  const left = seats.filter(i => !i?.answer), n = of - left.length + 1;
  if (!left.length) return null;
  // The next question is the first one that is written, not the first seat: three are written at once and any may
  // land first. Only the opening holds: the first two are taps while a tap is still to come.
  const ready = left.filter((i): i is RunItem => !!i), tapsLeft = p.seats.some((s, k) => s.form === 'tap' && !items.some(i => i.seat === k && (i.answer || i.state === 'dropped')));
  const item = n <= 2 && tapsLeft ? ready.find(i => i.form === 'tap') : ready[0];
  return item ? {phase: 'asking', item, n, of} : {phase: 'writing', n, of};
}

const dot = (s: string) => (/[.!?]"?$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
const clause = (s: string) => s.trim().replace(/[.!?]+$/, '');
/** a point as part of a sentence: its capital goes, unless the word is a name or an abbreviation (T2, Rydberg stays as written when its second letter is not lower case) */
const inline = (s: string) => (/^[A-Z][a-z]+ /.test(s) && !/^(I|Rydberg) /.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** The line or two under an answer (learning-design-v2.md 3.4). About the answer, never about him: the verdict, what he
 *  got in his own words, what is missing or false. "I don't know" gets the answer and no verdict. */
export function noteOf(i: Answered): string {
  const a = i.answer, g = a.graded;
  if (a.result === 'skip') return 'Skipped.';
  if (a.result === 'dontknow') return dot(a.model);
  if (a.result === 'cant') return `I can't tell from this whether you have it. A full answer says: ${dot(a.model)} Not counted.`;
  if (i.form === 'tap') return a.result === 'right' ? `Right. ${dot(a.why)}` : `It was "${clause(i.choices?.[a.right ?? -1] ?? a.model)}". ${dot(a.why)}${a.because ? ` Your pick would be right if ${dot(a.because)}` : ''}`;
  const got = (g?.points ?? []).filter(p => p.hit && !p.contra), missed = (g?.points ?? []).filter(p => !p.hit || p.contra).map(p => clause(p.point));
  const fix = g?.wrong ? ` One thing to fix: ${dot(g.wrong)}` : '';
  if (a.result === 'right') return `Right.${got[0]?.quote ? ` You said "${clause(got[0].quote)}".` : ''}${fix}`;
  if (a.result === 'partial') return `Partly. You have ${dot(got.map(p => inline(clause(p.point))).join('; '))} Missing: ${dot(missed.map(inline).join('; '))}${fix}`;
  return `Not yet.${fix} A full answer says: ${dot(a.model)}`;
}
/** What he said, as the thread shows it. */
export const saidOf = (i: Answered) => (i.answer.result === 'skip' ? 'Skipped' : i.answer.result === 'dontknow' ? 'I don\'t know' : i.answer.said ?? '');
/** Where the question came from, which opens that place: From 12:40 in Lukin's talk: "..." */
export const sourceOf = (i: Answered) => `From ${i.answer.from.label}: "${i.answer.quote.replace(/\s+/g, ' ').trim()}"`;

// ---- his say on a graded answer

export const REMARKS: Record<Remark, {label: string; after: string}> = {
  bad: {label: 'Bad question', after: 'Removed. That question won\'t be asked again.'},
  slip: {label: 'It was a slip', after: 'Marked as a slip. Not counted against it.'},
  aided: {label: 'I guessed or looked', after: 'Marked. Not counted.'},
  self: {label: 'I had it', after: 'Counted as yours to call.'},
};
/** The choices behind "That's not right" on one answer, two or three and never a form: a bad question always, a slip
 *  after a miss, "I guessed or looked" after a right answer, "I had it" after "Not yet" or "Partly" on a typed answer.
 *  None once he has made his call, on a skip, or where nothing was recorded. */
export function remarksFor(i: Answered): Remark[] {
  const a = i.answer;
  if (a.remark || !a.row || a.result === 'skip' || a.result === 'cant') return [];
  const typedShort = i.form === 'words' && (a.result === 'wrong' || a.result === 'partial');
  return ['bad', ...(a.result === 'wrong' ? ['slip' as const] : []), ...(a.result === 'right' ? ['aided' as const] : []), ...(typedShort ? ['self' as const] : [])];
}
/** How an answer counts once his own call is in: "I had it" is right, the other three take it out of the count, and
 *  so do a skip and an answer the grader could not tell. */
const counted = (a: Answered['answer']) => (a.result === 'skip' || a.result === 'cant' || a.remark === 'bad' || a.remark === 'slip' || a.remark === 'aided' ? null : a.remark === 'self' ? 'right' as const : a.result);

const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** The ideas he missed or did not know in this check, each once, as they come back tomorrow. */
export const missedIn = (p: Plan, items: RunItem[]) => [...new Set(answered(p, items).filter(i => { const c = counted(i.answer); return c === 'wrong' || c === 'dontknow'; }).map(i => i.idea))];

/** The one line a check ends on: a count and what happens next. "3 of 5 right, 1 partly. Atom loss comes back
 *  tomorrow." Stopped: "Stopped after 2. Both count." No grade word, no streak, nothing about last time. An "asked
 *  another way" answer moves nothing, and its line says so. */
export function endLine(p: Plan, items: RunItem[]): string {
  const rs = answered(p, items).map(i => counted(i.answer)), n = rs.filter(Boolean).length;
  if (!seated(p, items).length && !p.stopped) return 'Nothing here I can ask a fair question about yet.';
  if (!n) return p.stopped ? 'Stopped. Nothing was recorded.' : 'Nothing was recorded.';
  if (p.tag === 'retest') return rs[0] === 'right' ? 'Right this time. It still comes back tomorrow.' : 'It comes back tomorrow.';
  if (p.stopped) return `Stopped after ${n}. ${n === 1 ? 'It counts' : n === 2 ? 'Both count' : 'They all count'}.`;
  const right = rs.filter(r => r === 'right').length, partly = rs.filter(r => r === 'partial').length;
  const missed = missedIn(p, items).map(id => p.names[id]).filter(Boolean);
  const back = missed.length ? ` ${cap(list(missed.slice(0, 3)))} ${missed.length === 1 ? 'comes' : 'come'} back tomorrow.` : '';
  return `${right} of ${n} right${partly ? `, ${partly} partly` : ''}.${back}`;
}

/** The first idea he missed (or did not know) in a check, with the idea his wrong pick mixed it up with, if any. */
export function firstMiss(p: Plan, items: RunItem[]): {idea: string; confuses?: string} | null {
  const [idea] = missedIn(p, items), from = answered(p, items).find(i => i.idea === idea);
  return idea ? {idea, ...(from?.answer.confuses && {confuses: from.answer.confuses})} : null;
}

/** The seats still to be written, in the batches they are asked for: one, one, then threes. The first question shows
 *  as soon as it alone is ready, and the rest arrive while he is on it. */
export function batches(p: Plan, items: RunItem[]): number[][] {
  const missing = p.seats.map((_, k) => k).filter(k => !items.some(i => i.seat === k)), out: number[][] = [];
  for (const k of missing) { const last = out.at(-1); if (last && k >= 2 && last[0] >= 2 && last.length < 3) last.push(k); else out.push([k]); }
  return out;
}

/** What may follow /test: a number of questions, "all" (every map), or words to narrow it to. */
export function testArgs(arg: string | null): {n: number; all: boolean; words?: string} {
  const parts = (arg ?? '').split(/\s+/).filter(Boolean), num = parts.find(p => /^\d{1,2}$/.test(p)), all = parts.includes('all');
  const words = parts.filter(p => p !== num && p !== 'all').join(' ');
  return {n: Math.min(MAX_QUESTIONS, Math.max(1, num ? Number(num) : 5)), all, ...(words && {words})};
}

/** Why there is nothing to ask, as one line that says what to do. */
export function emptyLine(why: 'nothing' | 'brief-only' | 'recent' | 'no-match' | undefined, words?: string): string {
  if (why === 'no-match') return `Nothing you have met matches "${words}" yet.`;
  if (why === 'recent') return 'Nothing to ask right now: everything here was answered recently. It comes back on its own.';
  if (why === 'brief-only') return 'Nothing to check here yet: so far this holds only the tutor\'s brief. Ask something about it or spend a minute in the source, then run /test.';
  return 'Nothing to check here yet. Ideas are saved as you read, watch and ask; then /test has something to ask.';
}
