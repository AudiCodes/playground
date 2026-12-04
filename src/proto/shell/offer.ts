// The chat's offers to open a source, and the unasked test offer: the pure rules. The offers themselves are docked
// prompts on the chat box (asks.ts Docked), which also holds the one-answer-per-offer rule.

type PaneLike = {kind?: string | null; src?: string; asked?: string};

/** The panel a Yes would add is already on the board (the same video, document or search): the board keeps the one it has. */
export function alreadyOpen(panes: PaneLike[], p: PaneLike): boolean {
  return panes.some(x => x.kind === p.kind && (p.src ? x.src === p.src : !!p.asked && !x.src && x.asked === p.asked));
}

const PLAN_BLOCK = /^\s*<plan>[\s\S]*?<\/plan>\s*/;

/** The tutor's answer says it is opening something beside the chat ("I am opening it beside this chat: …"): a tutor with
 *  no tools opens a source the learner asked for this way, and the app opens it with no question. */
export const tutorOpens = (aiText: string | undefined) => !!aiText && /\bI(?: am|'m|’m) opening\b[^.?!\n]{0,140}\b(?:next to|beside) (?:this|the) chat\b/i.test(aiText);

/** The tutor's answer offers to open something as a panel ("I can open X as a panel next to this chat", "Want me to open it?"). */
export const tutorOffered = (aiText: string | undefined) => !!aiText &&
  /\b(open|pull up|play|show)\b[^.?!\n]{0,140}\b(as a (new )?panel|in a (new )?panel|(next to|beside) (this|the) chat)\b|\b(want|would you like) me to (open|pull up|play)\b|\bshall i open\b/i
    .test(aiText.replace(PLAN_BLOCK, ''));

/** A short plain acceptance: "yes", "sure", "ok open it". */
export const saysYes = (text: string) => text.trim().length <= 40 &&
  /^(y|ya|yes|yea|yeah|yep|yup|sure|ok|okay|k|please|do it|go ahead|go for it|open it|open that|play it|let'?s do it|let'?s go)\b[\s\w,]*[.!]*$/i.test(text.trim())
  && !/\b(no|not|don'?t|but|wait|instead)\b/i.test(text);

/** What makes two offers the same offer: the kind and the address, or the search when there is no address. Not the title:
 *  the tutor words one video's title differently from one line to the next, and two papers can share a title. */
export const offerKey = (it: {kind: string; title: string; url?: string; query?: string}) =>
  `${it.kind}:${(it.url?.trim() || it.query?.trim() || it.title).toLowerCase().replace(/\s+/g, ' ').replace(/\/+$/, '')}`;

/** What the intent call is sent when the app, not the learner, takes up the tutor's offer. */
export const ACCEPTS = "(accepts the tutor's offer)";

const STOP = new Set(['the', 'a', 'an', 'of', 'on', 'in', 'at', 'to', 'for', 'and', 'with', 'by', 'from', 'talk', 'video', 'youtube', 'full', 'section', 'part']);
const words = (s: string) => [...new Set(s.toLowerCase().match(/[a-z0-9]+/g) ?? [])].filter(w => !STOP.has(w));

/** Of a search's results, the one whose title best matches what was asked for: the named title counts most, a year or number
 *  in it counts double, and the search's own order breaks ties. YouTube's first hit is often a short clip about the thing. */
export function pickVideo<R extends {title: string}>(want: {title: string; query?: string}, results: R[]): R | undefined {
  const named = words(want.title), asked = words(want.query ?? '').filter(w => !named.includes(w));
  let best: R | undefined, top = -1;
  for (const r of results) {
    const has = new Set(words(r.title));
    const score = named.reduce((n, w) => n + (has.has(w) ? (/^\d+$/.test(w) ? 2 : 1) : 0), 0) + asked.reduce((n, w) => n + (has.has(w) ? 0.5 : 0), 0);
    if (score > top) { top = score; best = r; }
  }
  return best;
}

const TIME = /(?<![\d:.\w/=#[])(?:(\d{1,2}):)?([0-5]?\d):([0-5]\d)(?![\d:]|\s?[ap]\.?m\b)/gi;

/** A tutor answer with its timestamps ("12:34", "1:02:03") turned into links that move the open video there. Code, math and existing links are left alone. */
export const linkTimes = (md: string) => md.split(/(```[\s\S]*?```|`[^`]*`|\$\$[\s\S]*?\$\$|\$[^$\n]*\$|\[[^\]\n]*\]\([^)\n]*\)|https?:\/\/\S+)/).map((p, i) => i % 2 ? p
  : p.replace(TIME, (m, h: string | undefined, mm: string, ss: string) => `[${m}](#t=${+(h ?? 0) * 3600 + +mm * 60 + +ss})`)).join('');

/** The second a "#t=754" link points at; null for any other link. */
export const timeOfLink = (href: string | null | undefined) => { const m = href?.match(/^#t=(\d+)$/); return m ? +m[1] : null; };

/** The start time a YouTube link itself carries (?t=754, &start=754, t=1h2m3s). */
export function timeInUrl(url: string): number | undefined {
  const m = url.match(/[?&#](?:t|start)=(?:(\d+)h)?(?:(\d+)m)?(\d+)?s?(?=&|#|$)/);
  if (!m || !(m[1] || m[2] || m[3])) return undefined;
  return +(m[1] ?? 0) * 3600 + +(m[2] ?? 0) * 60 + +(m[3] ?? 0) || undefined;
}

// ---- A test the tutor offers unasked. The tutor's own judgement is not enough (it offered within minutes), so the
// whiteboard checks every unasked offer against what was really studied on it and drops the ones that come too soon.
// A test the learner asked for is never checked: it is asked about at once.

type StudyMsg = {who: 'me' | 'ai'; text: string; at?: number; ask?: boolean; file?: unknown; quiet?: boolean};

/** What an unasked offer waits for. turns: messages the learner wrote, over every chat and side chat. explanations: tutor
 *  answers of at least `explanation` characters. studied: from the first message on the whiteboard to the newest.
 *  open: how long the whiteboard has been open this visit. again: how long a "Not now" (or an offer left unanswered) holds. */
export const TEST_OFFER = {turns: 12, explanations: 6, explanation: 400, studied: 30 * 60_000, open: 10 * 60_000, again: 7 * 24 * 3600_000};

export type Study = {turns: number; explanations: number; first?: number; last?: number};

/** How much was studied on a whiteboard, counted over all its chats (main and side). */
export function studyOn(panes: {msgs?: StudyMsg[]}[]): Study {
  const msgs = panes.flatMap(p => p.msgs ?? []).filter(m => m.text && !m.ask && !m.file);
  const times = msgs.flatMap(m => (m.at ? [m.at] : []));
  return {
    turns: msgs.filter(m => m.who === 'me' && !m.quiet).length,
    explanations: msgs.filter(m => m.who === 'ai' && m.text.length >= TEST_OFFER.explanation).length,
    ...(times.length && {first: Math.min(...times), last: Math.max(...times)}),
  };
}

export type OfferBlock = 'declined' | 'mid-task' | 'plan-unfinished' | 'just-opened' | 'too-little' | 'too-soon';

/** Why an unasked test offer is dropped now, or null when it may be shown.
 *  midTask: a chat holds an unsent message or an open question, or another chat is still answering.
 *  planOpen: the whiteboard has recorded steps and they are not all done. declinedAt: the last "Not now" here. */
export function unaskedOfferBlock(a: {study: Study; openedAt: number; now: number; midTask: boolean; planOpen: boolean; declinedAt?: number}): OfferBlock | null {
  if (a.declinedAt !== undefined && a.now - a.declinedAt < TEST_OFFER.again) return 'declined';
  if (a.midTask) return 'mid-task';
  if (a.planOpen) return 'plan-unfinished';
  if (a.now - a.openedAt < TEST_OFFER.open) return 'just-opened';
  if (a.study.turns < TEST_OFFER.turns || a.study.explanations < TEST_OFFER.explanations) return 'too-little';
  if (a.study.first === undefined || a.study.last === undefined || a.study.last - a.study.first < TEST_OFFER.studied) return 'too-soon';
  return null;
}

/** The learner's own words ask for a test ("test me", "make me a quiz on this"). Read only when the tutor did not say
 *  whether it was asked (a session from before it was told to). */
export const asksForTest = (text: string | undefined) => !!text &&
  /\b(test|quiz|examine) me\b|\b(make|give|write|build|create|want|need|get|do|take)\b[^.?!\n]{0,40}\b(test|quiz|exam|mock)\b|\bmock test\b/i.test(text);

/** Whether a tutor's request for a test is the learner's own ask. The tutor says so (`asked`); when it says nothing, the
 *  learner's last message decides. */
export const learnerAsked = (asked: boolean | undefined, lastSaid: string | undefined) => asked ?? asksForTest(lastSaid);
