// Everything the app or the tutor needs from the learner: the shape, and the pure rules around it. A question's answer
// changes what gets made (the tutor's ask_learner tool, a new test's fixed questions from testSources.ts); an offer is a
// suggestion he may ignore (the tutor's offer_learner tool, or the app's own: a pasted link, a source to open).
// Both are a Docked, and one component draws every Docked on the chat box (Docked.tsx). The thread keeps what was
// answered (AskFlow.tsx). Board.tsx and NewTest.tsx hold the state.
import type {OpenIntent} from '../../../convex/ai/core';
import type {BankAct} from './autoSkills';
import type {Captions} from './videoTutor';
import {tutorOffered, tutorOpens} from './offer';
import {handedIn, severalLinks} from './links';

/** What the app does when an offer's option is chosen. A question's options have none: the answer goes to the tutor. */
export type OfferAct =
  /** open a source beside the chat (on a Map page: in a channel of its own); at: the second a video starts at */
  | {do: 'open'; intent: OpenIntent; at?: number}
  /** a PDF dropped into the chat opens as a panel beside it */
  | {do: 'open-file'; file: {title: string; src: string}}
  /** a link pasted on a main session: its channel opens, and with `add` it is a line at the end of the map. say: what was typed with it */
  | {do: 'open-source'; url: string; add: boolean; say: string}
  | {do: 'open-line'; nodeId: string; tab?: boolean}
  /** start a project in these words: it becomes a heading on the map and its channel opens (App.tsx startProject) */
  | {do: 'project'; aim: string}
  /** go to another whiteboard: a channel's way back to its main session */
  | {do: 'go'; boardId: string}
  /** run a slash skill (commands.ts SKILLS) */
  | {do: 'skill'; id: string}
  /** send this to the tutor as his message. plain: the links in it are part of what he chose, not something to open first */
  | {do: 'tell'; text: string; plain?: true}
  /** the cursor goes to the chat box, which says `hint`: what he sends is the answer */
  | {do: 'type'; hint: string}
  | {do: 'course'; goal: string}
  /** a pressed line's channel rests unbriefed (links.ts awaitsBrief): ask the tutor for its brief now */
  | {do: 'brief'}
  /** the open video's Tutor mode switch goes on (Board.tsx Video): it pauses for one question as he watches */
  | {do: 'tutor-mode'; src: string}
  /** nothing is done: he only watches. The thread keeps what he chose, so the card is not put up again */
  | {do: 'watch'}
  /** a suggestion of the skill bank (autoSkills.ts): a check, a message to the tutor, an idea to bring back, its source */
  | {do: 'bank'; act: BankAct}
  /** make a kept test on this whiteboard (a channel: its source) and open it (TestPage.tsx) */
  | {do: 'make-test'; boardId: string};

export type AskOption = {
  /** what the choice says, one to four words */
  label: string;
  /** one quiet line under it */
  hint?: string;
  /** chosen before the learner touches anything: the app's or the tutor's guess, and what a skip comes to */
  preset?: boolean;
  /** the question has a right answer and this is it (a Tutor mode stop). Never drawn: his tap is graded against it (markOf) */
  right?: boolean;
  /** an offer's option: what choosing it does */
  act?: OfferAct;
  /** an offer's option that cannot be taken now, and why ("Only 4 panels fit") */
  off?: string;
  /** the tour's name for this option, where a coach mark points at it */
  tour?: string;
};

export type Ask = {
  id: string;
  /** 'text' has no choices: the learner types the answer */
  kind: 'choice' | 'text';
  /** one or two words, 12 characters at most: "Exam", "Date" */
  header: string;
  /** the question, one line */
  prompt: string;
  /** one quiet line under it: the choices the tutor wrote after a question it asked in the answer's text (closingQuestion) */
  note?: string;
  options?: AskOption[];
  /** adds "Something else": the cursor goes to the chat box, and what he sends is the answer */
  allowOther: boolean;
  /** that field's placeholder, or a text question's */
  otherHint?: string;
  /** pick any, not pick one */
  multi: boolean;
  /** a form's own question, which has no skip (a new test's kind). Never set on a tutor's question: those can always be skipped. */
  must?: true;
  /** a quiz-me question or a Tutor mode stop: its no is "I don't know", sent as his answer (DONT_KNOW), never a skip */
  quiz?: true;
};

/** The quiz card's no, and what it sends: a try, so the tutor narrows the question or, after two, explains. */
export const DONT_KNOW = "I don't know";

export type AskAnswer =
  | {id: string; picked: string[]; other?: string}
  | {id: string; skipped: true};

/** One set of questions in a thread and what was answered so far. left: the question that stood open when the learner
 *  typed a message instead of answering; it folds, and the questions after it are not asked. */
export type Asked = {asks: Ask[]; answers: AskAnswer[]; left?: string;
  /** the set's own no, in the tutor's words ("Just draft it"): one press of it skips every question still open */
  no?: string;
  /** the question was lifted from the end of an answer (liftClosing), not asked through the tutor's tool: the answer was
   *  whole without it, so a skip of it is told to no one */
  closing?: true};

/** One thing the app or the tutor needs from the learner, docked on the chat box. Never a destructive confirmation:
 *  that guards an action he started and stays a dialog at its menu. */
export type Docked = {
  id: string;
  /** question: an answer changes what gets made. offer: a suggestion he may ignore. */
  need: 'question' | 'offer';
  from: 'tutor' | 'app';
  /** one to three questions; an offer has exactly one, and its options carry an `act` */
  asked: Asked;
  /** the one-press no, in the app's words: "Skip", "Not now", "Just draft it" */
  no: string;
  /** a question set whose no ends the whole set ("Just draft it"), not only the open question */
  noEnds?: boolean;
  /** offers: the key a no is remembered under ("open-line:<chat>:<line>", "brief:<chat>"). With none it is not remembered. */
  key?: string;
  /** offers: why it is up, when that moves its place in the queue (rankOf). act: he just did something that needs an
   *  answer (a pasted link, a dropped file, a command). suggestion: the skill bank thought of it. */
  why?: 'act' | 'suggestion';
  /** offers: what goes back in the chat box on a no, when the card took it from there (the link he pasted) */
  back?: string;
};

/** How a docked prompt ended. stale: what it was about is gone (the source is already open, another answer began). */
export type DockedEnd = 'answered' | 'declined' | 'typed-past' | 'stale';

/** An offer's place in the one queue, lowest first: what his own act just raised, then what the tutor's answer ended
 *  on, then what the app offers for where he is (a brief, a project's first step, a course), then a suggestion of the
 *  skill bank. */
export const rankOf = (o: Docked): number => (o.why === 'act' ? 0 : o.from === 'tutor' ? 1 : o.why === 'suggestion' ? 3 : 2);

/** The prompt on the box. There is one, whatever raised it and however many wait. A check in progress has the box to
 *  itself (CheckCard.tsx draws it): everything else waits until it ends or is stopped. Then a question outranks every
 *  offer, offers go by rankOf, and those of one rank wait in the order they came, except his own acts, where the newest
 *  is first. One whose key he said no to before is never shown. */
export function onTheBox(question: Docked | null, offers: Docked[], declined: (key: string) => boolean, checking = false): Docked | null {
  if (checking) return null;
  const open = offers.filter(o => !o.key || !declined(o.key));
  // (two cards of his own doing: the later act is the one he is looking at, so it shows first and the earlier one waits)
  return question ?? open.reduce<Docked | null>((best, o) => (best && (rankOf(best) < rankOf(o) || (rankOf(best) === rankOf(o) && o.why !== 'act')) ? best : o), null);
}

/** An offer joins the queue once: the same key, or with no key the same prompt, is one offer. */
export function joined(offers: Docked[], o: Docked): Docked[] {
  return offers.some(x => (o.key ? x.key === o.key : x.asked.asks[0]?.prompt === o.asked.asks[0]?.prompt)) ? offers : [...offers, o];
}

/** What an offer's taken option leaves in the thread: one quiet line saying what he chose. */
export type Chose = {prompt: string; label: string};

/** An app offer: one question, its options with what each does. */
/** A line opened by a press costs nothing: its source opens and the tutor is asked nothing. The brief is this offer,
 *  on the box until he takes it, declines it (remembered for this channel) or asks his own first question. */
export const briefOffer = (chat: string): Docked => offerOf({id: `brief:${chat}`, header: 'Brief', prompt: 'Want a short brief on this before you start?', key: `brief:${chat}`, options: [{label: 'Brief me', act: {do: 'brief'}}]});

/** The video open beside a pressed line's channel, as the first card reads it. captions: kept, none, a lookup that
 *  failed, or still being looked for. chapters: how many it lists. tutor: the switch is on already. */
export type Watching = {src: string; captions: Captions; chapters: number; tutor: boolean};

const NO_TUTOR: Partial<Record<Captions, string>> = {
  none: 'This video has no captions, so there is no Tutor mode.',
  unread: 'This video\u2019s captions could not be read, so there is no Tutor mode.'};

/** A video line's first card: how he wants to watch it. It takes the brief card's place and its key, so a no he gave
 *  the brief in this channel still holds. Tutor mode is offered only where it can run (captions kept) and is not on
 *  yet; where it cannot, one quiet line says why. Null while the captions are looked for: the card comes up whole. */
export function watchOffer(chat: string, v: Watching, briefs = true): Docked | null {
  if (v.captions === 'looking') return null;
  return offerOf({id: `watch:${chat}`, header: 'Video', prompt: 'How do you want to watch this?', key: `brief:${chat}`, note: NO_TUTOR[v.captions], options: [
    ...(v.captions === 'yes' && !v.tutor ? [{label: 'Tutor mode', hint: `The video pauses ${v.chapters > 0 ? 'at each chapter' : 'every few minutes'} and asks one question on what was just said.`, act: {do: 'tutor-mode' as const, src: v.src}}] : []),
    ...(briefs ? [{label: 'A short brief first', hint: 'What it covers and what to listen for.', act: {do: 'brief' as const}}] : []),
    {label: 'Just watch', act: {do: 'watch'}}]});
}

/** The card a pressed line's channel opens with: a video asks how to watch it, a paper or a page offers its brief.
 *  briefs: his profile says he wants briefs offered (off by default): without it no brief is offered at all. */
export const firstOffer = (chat: string, video: Watching | null, briefs = true): Docked | null => (video ? watchOffer(chat, video, briefs) : briefs ? briefOffer(chat) : null);

export function offerOf(o: {id: string; from?: 'tutor' | 'app'; header: string; prompt: string; note?: string; options: AskOption[]; no?: string; key?: string; why?: Docked['why']; back?: string}): Docked {
  return {id: o.id, need: 'offer', from: o.from ?? 'app', no: o.no ?? 'Not now', ...(o.key && {key: o.key}), ...(o.why && {why: o.why}), ...(o.back && {back: o.back}),
    asked: {asks: [{id: o.id, kind: 'choice', header: o.header, prompt: o.prompt, ...(o.note && {note: o.note}), options: o.options, allowOther: false, multi: false}], answers: []}};
}

const readable = (address: string) => { try { return decodeURI(address); } catch { return address; } };  // Shor%27s_algorithm reads as Shor's_algorithm
/** A link he pasted on a main session never lands on the map by itself: he is asked. typed: the message as he wrote it.
 *  It has no key, so a no is not remembered: pasting the link again is his own act, and it is asked about again. */
export function linkOffer(url: string, typed: string): Docked {
  const short = readable(url.replace(/^https?:\/\/(www\.)?/, '').replace(/#.*$/, '').replace(/\/$/, ''));
  return offerOf({id: `map-add:${url}`, why: 'act', header: 'Link', prompt: `What should I do with ${short.length > 48 ? `${short.slice(0, 47)}…` : short}?`, back: typed, options: [
    {label: 'Add it to the map', hint: 'A new line at the end. Its channel opens.', act: {do: 'open-source', url, add: true, say: typed}},
    {label: 'Just open it', hint: 'In a channel of its own, not on the map.', act: {do: 'open-source', url, add: false, say: typed}}]});
}
/** How the message that adds several pasted links opens: the card's words, then his links (ownWords.ts names a whiteboard past them). */
export const ADD_LINKS = 'Add these to the map:';
/** Several links pasted as one message: one card for all of them. Adding is the tutor's work (each needs a name, a
 *  place and a reason on the map, and a whiteboard with no map gets one drafted from them); opening is one source.
 *  mapped: the whiteboard has a map, where a source opens in a channel of its own. With none it opens beside the chat,
 *  as one pasted link does there. */
export function linksOffer(urls: string[], typed: string, mapped = true): Docked {
  return offerOf({id: `links:${urls.join(' ')}`, why: 'act', header: 'Links', prompt: `What should I do with these ${urls.length} links?`, back: typed, options: [
    {label: 'Add them to the map', hint: 'The tutor puts each one on your map.', act: {do: 'tell', text: `${ADD_LINKS}\n${urls.join('\n')}`, plain: true}},
    mapped ? {label: 'Just open the first', hint: 'In a channel of its own, not on the map.', act: {do: 'open-source', url: urls[0], add: false, say: urls[0]}}
      : {label: 'Just open the first', hint: 'Beside this chat.', act: {do: 'tell', text: urls[0]}}]});
}

/** A message that is nothing but a link (or, on a main session, several), sent while a check is on the box. The check
 *  is not his to lose to a paste: the link becomes a card that waits behind it, and a no gives the link back to the box.
 *  main: the chat of a main session. mapped: it holds a map, where a link is asked about. line: the map line this link
 *  already is. Null for anything else he typed, which is a message to the tutor like any other. */
export function heldLink(typed: string, at: {main: boolean; mapped: boolean; line?: string}): Docked | null {
  const many = at.main ? severalLinks(typed) : null;
  if (many) return linksOffer(many, typed.trim(), at.mapped);
  const one = handedIn(typed);
  if (!one || one.words) return null;
  const url = one.link.url, short = readable(url.replace(/^https?:\/\/(www\.)?/, '').replace(/#.*$/, '').replace(/\/$/, '')), name = short.length > 48 ? `${short.slice(0, 47)}…` : short;
  if (at.mapped && at.line) return offerOf({id: `held:${url}`, why: 'act', header: 'Link', prompt: `${name} is a line on your map. Open it?`, back: typed.trim(), options: [{label: 'Open it', act: {do: 'open-line', nodeId: at.line}}]});
  if (at.mapped) return linkOffer(url, typed.trim());
  return offerOf({id: `held:${url}`, why: 'act', header: 'Link', prompt: `Open ${name}?`, back: typed.trim(), options: [{label: 'Open it', hint: 'Beside this chat.', act: {do: 'tell', text: typed.trim()}}]});
}

/** The cards that are kept with the chat (the pane's `cards`), so a reload finds them on the box: the ones his own act
 *  raised (a pasted link, several links, /map, a dropped file). Everything else is raised again from stored state (a
 *  tutor's offer is a row of the thread, the brief and a project's first step are read from the thread and the map).
 *  One that holds a message back until he answers (`thread`) is not kept: the message is in the box's own state. */
export const cardsKept = (offers: Docked[]): Docked[] => offers.filter(o => o.why === 'act' && !('thread' in o));
/** The kept cards as they come back from storage: only what still has the shape of an offer with something to press. */
export function cardsFrom(raw: unknown): Docked[] {
  return (Array.isArray(raw) ? raw : []).filter((o): o is Docked => {
    const q = o && typeof o === 'object' && o.need === 'offer' && typeof o.id === 'string' && typeof o.no === 'string' ? o.asked?.asks?.[0] : null;
    return !!q && typeof q.prompt === 'string' && Array.isArray(q.options) && q.options.length > 0 && q.options.every((x: AskOption) => x && typeof x.label === 'string' && !!x.act) && Array.isArray(o.asked.answers);
  });
}

/** Every question of a set still unanswered, skipped: what "Just draft it" comes to. */
export const skipRest = (a: Asked): Asked => ({...a, answers: a.asks.map(q => answerTo(a, q.id) ?? {id: q.id, skipped: true as const})});

export const answerTo = (a: Asked, id: string) => a.answers.find(x => x.id === id);

/** The question waiting for an answer: the first unanswered one, unless the learner typed past it. */
export const openAsk = (a: Asked): Ask | null => (a.left ? null : a.asks.find(q => !answerTo(a, q.id)) ?? null);

/** How many questions come after the open one. */
export const askedAfter = (a: Asked): number => { const q = openAsk(a); return q ? a.asks.filter(x => !answerTo(a, x.id)).length - 1 : 0; };

/** An answer put in: a new one, or a changed one in its place. */
export const withAnswer = (a: Asked, ans: AskAnswer): Asked => ({...a, answers: a.asks.flatMap(q => (q.id === ans.id ? [ans] : a.answers.filter(x => x.id === q.id)))});

/** A set that was typed past, opened again at the question that was left. */
export const reopened = ({left: _, ...a}: Asked): Asked => a;

/** The set as it stands once the learner types a message instead of answering its open question. */
export const typedPast = (a: Asked): Asked => { const q = openAsk(a); return q ? {...a, left: q.id} : a; };

const presets = (q: Ask) => (q.options ?? []).filter(o => o.preset).map(o => o.label);

/** The choices an answer comes to: a skip is the question's presets. */
export const chosen = (q: Ask, a: AskAnswer | undefined): string[] => !a ? [] : 'skipped' in a ? presets(q) : [...a.picked, ...(a.other?.trim() ? [a.other.trim()] : [])];

/** An answer as the learner's bubble shows it. */
export const said = (q: Ask, a: AskAnswer | undefined): string => (!a ? '' : 'skipped' in a ? (presets(q).length ? `Skipped (${presets(q).join(', ')})` : 'Skipped') : chosen(q, a).join(', ') || 'Skipped');

const line = (q: Ask, a: AskAnswer) => `${q.header} (${q.prompt}): ${'skipped' in a ? `skipped${presets(q).length ? `, so take ${presets(q).join(', ')}` : ''}` : said(q, a)}`;

/** Every answer of a set as the one message the tutor gets. The thread shows the answers as bubbles, never this text. */
export function answersMessage(a: Asked, changed?: string): string {
  const rows = a.asks.flatMap(q => { const x = answerTo(a, q.id); return x && (!changed || q.id === changed) ? [line(q, x)] : []; });
  // (only a skip is something the tutor assumed: an answer they picked is never called an assumption)
  return `[${changed ? 'The learner changed an answer' : 'The learner answered by tapping choices'}. Each line is a question and its answer. An answer they gave is theirs: say you assumed something only for a line marked skipped.]\n${rows.join('\n')}`;
}

/** What rides on a message typed while a question stood open: the question left, and the answers given before it. */
export type LeftOpen = {header: string; prompt: string; sofar?: string};
export const leftOpen = (a: Asked): LeftOpen | undefined => { const q = openAsk(a); return q ? {header: q.header, prompt: q.prompt, ...(a.answers.length > 0 && {sofar: answersMessage(a)})} : undefined; };

/** That message as the tutor reads it: the answers so far, which question was left open, then their words as written.
 *  byApp: the app wrote the message (a tutor-mode stop, a skill run), so nothing was typed: the question is only closed. */
export const typedInstead = (text: string, q: LeftOpen, byApp = false): string =>
  `${q.sofar ? `${q.sofar}\n` : ''}${byApp
    ? `[The question "${q.prompt}" (${q.header}) was left unanswered and is closed. The learner typed nothing: what follows is from the app. Do not ask that question again.]`
    : `[The learner typed this instead of answering the question "${q.prompt}" (${q.header}). That question is still open: go by what they say here, and ask it again through ask_learner only if you still need the answer.]`}\n\n${text.trim()}`;

/** The kind of test, and which whiteboard: asked first, and never part of the recap line. */
const NOT_RECAPPED = new Set(['kind', 'board']);
// "In 1 to 2 weeks" reads "in 1 to 2 weeks" mid-line; "SAT", "YouTube videos" and what the learner typed stay as written
const mid = (s: string) => (/^[A-Z][a-z]/.test(s) && !/^[A-Z][a-z]+[A-Z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** set: which set of questions the answer belongs to, counted from 0 (two sets may use the same id). */
export type RecapPart = {set: number; id: string; text: string; skipped: boolean};
/** The answers so far as one compact line, a part per question: "SAT · in 1 to 2 weeks · official practice material, YouTube videos". */
export function recap(sets: Asked[]): RecapPart[] {
  return sets.flatMap((a, set) => a.asks.flatMap(q => {
    const x = answerTo(a, q.id), opts = new Set((q.options ?? []).map(o => o.label));
    if (!x || NOT_RECAPPED.has(q.id)) return [];
    const text = chosen(q, x).map(s => (opts.has(s) ? mid(s) : s)).join(', ');
    return text ? [{set, id: q.id, text, skipped: 'skipped' in x}] : [];
  }));
}

const NAMED_BY = ['exam', 'class', 'topic'];
/** What a new test's whiteboard is called, from the first answers: the exam, the class or the topic. '' when none is answered. */
export function testName(a: Asked): string {
  for (const id of NAMED_BY) {
    const q = a.asks.find(x => x.id === id), x = q && answerTo(a, id);
    if (!q || !x || 'skipped' in x) continue;
    const name = said(q, x).replace(/^An? /, '').replace(/\s+/g, ' ').trim();
    const head = name.slice(0, 48), cut = name.length > 48 ? `${head.slice(0, head.lastIndexOf(' ') > 20 ? head.lastIndexOf(' ') : 47).replace(/[\s,;:]+$/, '')}…` : name;
    if (cut) return cut[0].toUpperCase() + cut.slice(1);
  }
  return '';
}

/** What the setup card starts on: a test this week is a mock test alone, anything else lessons and a mock test. */
export function partsFor(sets: Asked[]): 'both' | 'test' {
  for (const a of sets) { const x = answerTo(a, 'date'); if (x && !('skipped' in x) && x.picked.includes(THIS_WEEK)) return 'test'; }
  return 'both';
}
export const THIS_WEEK = 'This week';

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : undefined);

const OWN_WORDS = /^(something else|other|none of (these|the above))[.…]*$/i;

/** The tutor's questions (its ask_learner call) as questions the box can show; null when they are not usable.
 *  One to three questions, two to five choices each; a question with no choices is typed. The learner can always
 *  answer in their own words, and can always skip: that is never the tutor's to allow. */
export function asAsks(raw: unknown): Ask[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > 3) return null;
  const out: Ask[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    if (!r || typeof r !== 'object') return null;
    const id = str(r.id, 40), header = str(r.header, 24), prompt = str(r.prompt, 240);
    if (!id || !header || !prompt || out.some(q => q.id === id)) return null;
    const options = Array.isArray(r.options) ? (r.options as Record<string, unknown>[]).flatMap(o => {
      const label = o && typeof o === 'object' ? str(o.label, 80) : undefined, hint = label ? str(o.hint, 160) : undefined;
      // the card has its own "Something else": a choice the tutor wrote with that meaning would sit beside it and say nothing
      return label && !OWN_WORDS.test(label) ? [{label, ...(hint && {hint}), ...(o.preset === true && {preset: true}), ...(o.right === true && {right: true})}] : [];
    }).slice(0, 5) : [];
    // (one choice is a yes the card must show: "Not now" beside it, never a card with nothing to press)
    if (options.length === 1 && !options[0].right) options.push({label: 'Not now'});
    // (a key is one right choice: with two marked there is none)
    if (options.filter(o => o.right).length !== 1) for (const o of options) delete o.right;
    const choice = options.length >= 2, multi = choice && r.multi === true;
    // pick one has one guess at most: the first preset stands
    if (choice && !multi) { let seen = false; for (const o of options) { if (o.preset && seen) delete o.preset; seen ||= !!o.preset; } }
    const quiz = (r.quiz === true || options.some(o => o.right)) && {quiz: true as const};
    out.push(choice ? {id, kind: 'choice', header, prompt, options, allowOther: true, otherHint: 'Type your answer', multi, ...quiz}
      : {id, kind: 'text', header, prompt, allowOther: false, otherHint: 'Type your answer', multi: false, ...quiz});
  }
  return out;
}

/** His tap on a question that carries its key: right or wrong, by rule. Null when there is nothing to hold it against:
 *  no key, a skip, more than one pick, or an answer in his own words (which only a grader could mark). */
export function markOf(ask: Ask, ans: AskAnswer): 'right' | 'wrong' | null {
  const key = ask.options?.find(o => o.right);
  if (!key || 'skipped' in ans || ans.other || ans.picked.length !== 1) return null;
  return ans.picked[0] === key.label ? 'right' : 'wrong';
}

const OFFER_KINDS = ['draft_map', 'open_line', 'say_back', 'skill', 'choice', 'where_next', 'start_project'] as const;
export type OfferKind = typeof OFFER_KINDS[number];
/** The tutor's offer (its offer_learner call) as the app keeps it: checked, not yet tied to a chat. */
export type TutorOffer = {kind: OfferKind; prompt: string; header?: string; options: {label: string; hint?: string; say?: string}[]; line?: string; skill?: string; topic?: string; no?: string};

const SAY_BACK_HINT = 'In a sentence or two';
/** The no a tutor's question set may carry: said once, it ends the whole set ("Just draft it"). */
export const askNo = (raw: unknown) => str(raw, 24);

/** A tutor's offer_learner call, checked; null when it is not usable. An offer to open a line names the line, one to run
 *  a skill names the skill, and a free choice names its topic, so each has something a no can be remembered under. */
export function asTutorOffer(raw: unknown): TutorOffer | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>, kind = OFFER_KINDS.find(k => k === r.kind), prompt = str(r.prompt, 160), header = str(r.header, 24);
  if (!kind || !prompt) return null;
  const options = (Array.isArray(r.options) ? r.options as Record<string, unknown>[] : []).flatMap(o => {
    const label = o && typeof o === 'object' ? str(o.label, 60) : undefined, hint = label ? str(o.hint, 120) : undefined, say = label ? str(o.say, 300) : undefined;
    return label && !OWN_WORDS.test(label) ? [{label, ...(hint && {hint}), ...(say && {say})}] : [];
  }).slice(0, kind === 'where_next' ? 5 : 2);
  const line = typeof r.line === 'string' && /^n\d{1,6}$/.test(r.line) ? r.line : undefined, skill = str(r.skill, 24), topic = str(r.topic, kind === 'start_project' ? 160 : 40), no = str(r.no, 24);
  if (!options.length || (kind === 'open_line' && !line) || (kind === 'skill' && !skill) || ((kind === 'choice' || kind === 'start_project') && !topic)) return null;
  return {kind, prompt, options, ...(header && {header}), ...(line && {line}), ...(skill && {skill}), ...(topic && {topic}), ...(no && {no})};
}

const HEADERS: Record<OfferKind, string> = {draft_map: 'Map', open_line: 'Next', say_back: 'Say it back', skill: 'Practice', choice: 'Your call', where_next: 'Next', start_project: 'Project'};

/** A tutor's offer as the prompt on the box of one chat. The kind decides what its first option does and the key a no is
 *  remembered under; where-next choices are his next move, not a request, so a no to them is not remembered. */
export function dockTutorOffer(o: TutorOffer, chat: string): Docked {
  const tell = (x: TutorOffer['options'][number]): OfferAct => ({do: 'tell', text: x.say ?? (o.kind === 'draft_map' ? 'Draft a map for what I am working on.' : x.label)});
  const first: OfferAct = o.kind === 'start_project' ? {do: 'project', aim: o.topic!} : o.kind === 'open_line' ? {do: 'open-line', nodeId: o.line!} : o.kind === 'skill' ? {do: 'skill', id: o.skill!} : o.kind === 'say_back' ? {do: 'type', hint: SAY_BACK_HINT} : tell(o.options[0]);
  const key = o.kind === 'where_next' ? undefined : o.kind === 'draft_map' ? `map:first:${chat}` : o.kind === 'open_line' ? `open-line:${chat}:${o.line}` : o.kind === 'say_back' ? `say-back:${chat}`
    : o.kind === 'skill' ? `skill:${o.skill}:${chat}` : `${o.kind === 'start_project' ? 'project' : 'choice'}:${chat}:${o.topic!.toLowerCase().replace(/\s+/g, '-')}`;
  return offerOf({id: `offer-${o.kind}`, from: 'tutor', header: o.header ?? HEADERS[o.kind], prompt: o.prompt, no: o.no ?? (o.kind === 'say_back' ? 'Skip' : 'Not now'), ...(key && {key}),
    options: o.options.map((x, i) => ({label: x.label, ...(x.hint && {hint: x.hint}), act: i === 0 ? first : tell(x)}))});
}

/** What an answer leaves standing on the box once it has ended: its last question set and its last offer, read from the
 *  requests the tutor's session wrote into the answer (actions.ts). The server keeps each as a row of the thread when it
 *  stores the answer, so the prompt is there whether or not a page was listening when the answer ended. */
export function leftStanding(answer: string): {asked?: Asked; offered?: TutorOffer}[] {
  let asked: Asked | undefined, offered: TutorOffer | undefined;
  for (const [, json] of answer.matchAll(/<pg-action>([\s\S]*?)<\/pg-action>/g)) {
    let a: {do?: unknown; questions?: unknown; no?: unknown; offer?: unknown} | null = null;
    try { a = JSON.parse(json); } catch { continue; }
    if (!a || typeof a !== 'object') continue;
    if (a.do === 'ask') { const asks = asAsks(a.questions), no = askNo(a.no); if (asks) asked = {asks, answers: [], ...(no && {no})}; }
    if (a.do === 'offer') offered = asTutorOffer(a.offer) ?? offered;
  }
  return [...(asked ? [{asked}] : []), ...(offered ? [{offered}] : [])];
}

// ---- a question asked in the answer's own text. The rule is that nothing is asked there (prompts/chat.md), and a rule
// in a prompt holds most of the time, not every time. So the stored answer is read once more: a question it ends on is
// lifted out of the text and put on the box, as a row the server writes with the answer (convex/ai/store.ts).

/** What a lifted question comes to: the question, the choices written after it if any, and the answer without both. */
export type Closing = {prompt: string; note?: string; rest: string};

const Q_END = /\?[*_)\]]*$/, Q_QUOTED = /\?[*_]*["'”’»`][*_)\]]*$/;
/** A last sentence that only spells out the choices or the way out of the question before it. */
const CHOICES = /^(?:or\b|you (?:might|could|can|may)\b|either\b|(?:just )?say\b|pick\b|choose\b|tell me\b|let me know\b)/i;
const TO_HIM = /\b(?:you|your|want|shall|should i|would)\b/i;
const ABBREV = /(?:^|[^A-Za-z])(?:Dr|Mr|Mrs|Ms|Prof|St|Sr|Jr|Fig|Eq|No|vs|etc|[A-Z])\.$/;
const NOT_PROSE = /^\s*(?:>|\||```|~~~|#{1,6}\s|[-*+]\s|\d+[.)]\s)|^(?: {4}|\t)/m;
const odd = (s: string, ch: string) => s.split(ch).length % 2 === 0;

/** The question an answer ends on, when the tutor is asking the learner: the last sentence of its last paragraph, or the
 *  one before a short last sentence that lists the choices ("You might want to ..." / "Or say skip."). Null for a
 *  question inside a quote, code, a list or a table, and for one the tutor goes on to answer itself. An answer that is
 *  nothing but the question is lifted whole (rest is empty): he never has a bare question in the text. */
export function closingQuestion(answer: string): Closing | null {
  const text = answer.replace(/\s+$/, '');
  if (!text || (text.match(/^\s*(?:```|~~~)/gm) ?? []).length % 2) return null;
  const block = text.split(/\n[ \t]*\n/).at(-1)!, head = text.slice(0, text.length - block.length);
  if (NOT_PROSE.test(block)) return null;
  // (a sentence starts after an end mark and a space, at a capital or a digit: "e.g. the" does not start one, and
  // neither does the name after a title or an initial: "Dr. Smith", "U.S. Army", "J. Preskill")
  const starts = [0, ...[...block.matchAll(/[.!?]["'”’)\]*_]*\s+(?=["'“‘(*_]*[A-Z0-9])/g)].filter(m => !ABBREV.test(block.slice(0, m.index + 1))).map(m => m.index + m[0].length)];
  const at = (i: number) => block.slice(starts[i], starts[i + 1] ?? block.length).trim(), n = starts.length, last = at(n - 1);
  const tailed = !Q_END.test(last) && n >= 2 && Q_END.test(at(n - 2)) && last.length <= 160 && CHOICES.test(last) && TO_HIM.test(at(n - 2));
  if (!Q_END.test(last) && !tailed) return null;
  const qi = tailed ? n - 2 : n - 1, q = at(qi);
  if (Q_QUOTED.test(q) || odd(q, '`') || odd(q, '"') || (q.match(/“/g) ?? []).length !== (q.match(/”/g) ?? []).length) return null;
  const prompt = q.replace(/\*\*|__/g, '').replace(/^[*_]+|[*_]+$/g, '').replace(/\s+/g, ' ').trim();
  const rest = (head + block.slice(0, starts[qi])).replace(/\s+$/, '');
  if (prompt.length < 3 || prompt.length > 240) return null;
  // ("Or say skip." is the card's own Skip; anything else written after the question is its choices)
  const note = tailed && !(/\bskip\b/i.test(last) && last.split(/\s+/).length <= 6) ? last : undefined;
  return {prompt, ...(note && {note}), rest};
}

/** The requests of an answer that put a card on the box themselves, or open something the page asks about. */
const RAISES = /<pg-action>\s*\{\s*"do"\s*:\s*"(?:ask|offer|check|open_video|open_page|make_test|build_test)"/;

/** The answer as it is stored when it ends on a question in its own text and raised no card: the text without the
 *  question, and the question as a set of one, answered in the box and skipped in one press. Null when nothing is lifted.
 *  raw: the answer with the session's requests still in it. */
export function liftClosing(raw: string, text: string): {text: string; asked: Asked} | null {
  if (RAISES.test(raw) || tutorOffered(text) || tutorOpens(text)) return null;
  const c = closingQuestion(text);
  return c && {text: c.rest, asked: {asks: [{id: 'closing', kind: 'text', header: 'Question', prompt: c.prompt, ...(c.note && {note: c.note}), allowOther: false, otherHint: 'Type your answer', multi: false}], answers: [], closing: true}};
}
