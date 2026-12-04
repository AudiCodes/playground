// Pure: a check's question as the writer drafts it, and the rules it must pass before he ever sees it
// (learning-design-v2.md 3.1 and 3.2, stage 1). No Convex imports and no model: lintItem is a function of the draft,
// the passage it was written from, and the idea it tests.
import type {Form} from './mastery';

/** What a question asks him to do. apply: use the idea on a new case. explain: say it to a named reader, or a two-idea
 *  apply. apart: one case, which of two ideas is it. plain: the same idea on a plainer case, after a miss. recall:
 *  "asked another way" at a check's end, the only place the case may come from the passage. */
export type Format = 'apply' | 'explain' | 'apart' | 'plain' | 'recall';

/** The format for an idea, from its history (3.1): never asked is a tap on a new case, a typed question explains or
 *  applies, a miss gets a plainer case. */
export const formatFor = (form: Form, s: {asked: number; last: string | null; wordsRights: number; rung: number}): Format =>
  s.last === 'wrong' || s.last === 'dontknow' ? 'plain' : form === 'words' && (s.wordsRights >= 1 || s.rung >= 2) ? 'explain' : 'apply';

/** A wrong choice: the named wrong idea a person holding it would pick, and which of his other ideas it confuses with. */
export type Wrong = {text: string; because: string; confuses?: string};
/** One fact a right typed answer states. idea: the idea it belongs to; unset or the asked idea for the first. */
export type Point = {text: string; idea?: string};
/** An answer a learner might type, with which of the points it has: one full, one partial, one fluent and wrong. */
export type Example = {answer: string; hits: boolean[]};

/** A draft in the order the writer must commit to it: the source and the answer before the question. */
export type Draft = {
  quote: string;
  model: string;
  stem: string;
  /** taps: the right choice and exactly two wrong ones */
  key?: string;
  wrong?: Wrong[];
  /** typed */
  points?: Point[];
  examples?: Example[];
  /** a typed fact (research/round6/02-grading.md A2, seat 4): the ways of writing the answer, the first as the quote
   *  has it, and for a number the share it may be off by. Marked by code (checkFact), never by a model. */
  accept?: string[];
  tol?: number;
  why: string;
};

export type LintCtx = {
  form: Form;
  format: Format;
  /** the passage of his source the item was written from; fuzzy: automatic captions, which misspell */
  passage: string;
  fuzzy?: boolean;
  idea: {id: string; name: string; aliases: string[]};
  /** earlier stems on this idea and the other stems of this run */
  earlier?: string[];
  /** the seat may be a typed fact instead of a tap, when the passage fixes one */
  fact?: boolean;
};
export type Fail = {rule: string; why: string};

const STOP = new Set('a an the and or but if then than that this these those is are was were be been being of in on at to for from by with as it its into over under about after before between during not no nor so such can could should would will may might must do does did has have had you your they their them he she his her we our what which who whom when where why how one two there here also only just very more most less each any all some both other same own up down out off again once'.split(' '));
const lower = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}%.]+/gu, ' ').replace(/\.(?!\d)/g, ' ').replace(/\s+/g, ' ').trim();
export const wordsOf = (s: string) => lower(s).split(' ').filter(Boolean);
const stem = (w: string) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w);
/** The words that carry meaning: no stop words, lightly stemmed, so "errors" and "error" are one word. */
export const contentWords = (s: string) => wordsOf(s).filter(w => !STOP.has(w) && (w.length >= 3 || /\d/.test(w))).map(stem);
const count = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** Word overlap of two texts: the content words they share over all the content words of both. 1 for a repeat, 0 for
 *  nothing shared. Two questions on one idea share its vocabulary; what makes one a repeat is sharing its case too. */
export function overlap(a: string, b: string): number {
  const x = new Set(contentWords(a)), y = new Set(contentWords(b));
  if (!x.size || !y.size) return 0;
  const both = [...x].filter(w => y.has(w)).length;
  return both / (x.size + y.size - both);
}

/** Whether a quote is in the passage, word for word once case, spacing and punctuation are set aside. fuzzy: nine in
 *  ten of its words in order in some stretch of the passage, for automatic captions. */
export function quoted(quote: string, passage: string, fuzzy = false): boolean {
  const q = wordsOf(quote), p = wordsOf(passage);
  if (q.length < 4) return false;
  if (` ${p.join(' ')} `.includes(` ${q.join(' ')} `)) return true;
  if (!fuzzy) return false;
  for (let at = 0; at + Math.floor(q.length * 0.9) <= p.length; at++) {
    let k = 0, hit = 0;
    for (const w of p.slice(at, at + q.length + 2)) if (k < q.length) { const j = q.indexOf(w, k); if (j >= 0 && j - k <= 1) { hit++; k = j + 1; } }
    if (hit / q.length >= 0.9) return true;
  }
  return false;
}

/** The length limits as the lint holds them. The writer is asked for 50, 16, 14 and 25 words; a draft a few words over
 *  is no less fair, and throwing it away costs a rewrite (two more calls and about ten seconds), so each has some slack. */
export const LIMIT = {stem: 60, choice: 20, point: 18, why: 35} as const;
const BANNED = /\b(the (talk|slide|slides|figure|author|authors|speaker|lecture|video|paper|passage|text|excerpt|transcript|source)|above|as (shown|stated|mentioned|described|discussed))\b/i;
const ABS = /\b(always|never)\b/i;
const run8 = (a: string, b: string) => { const x = wordsOf(a), y = ` ${wordsOf(b).join(' ')} `; for (let i = 0; i + 8 <= x.length; i++) if (y.includes(` ${x.slice(i, i + 8).join(' ')} `)) return true; return false; };
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** A writer's reply for one job as a draft: the boundary where a model's loose shapes are settled (a key given as
 *  {text}, a point given as a bare string). Anything else wrong with it is the lint's to name. */
export function asDraft(raw: unknown): Draft | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>, text = (v: unknown) => (typeof v === 'string' ? v : v && typeof v === 'object' && typeof (v as {text?: unknown}).text === 'string' ? (v as {text: string}).text : '');
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {quote: str(r.quote), model: str(r.model), stem: str(r.stem), why: str(r.why),
    ...(r.key !== undefined && {key: text(r.key)}),
    ...(Array.isArray(r.wrong) && {wrong: r.wrong.map(w => ({text: text(w), because: str((w as {because?: unknown})?.because), ...(typeof (w as {confuses?: unknown})?.confuses === 'string' && (w as {confuses: string}).confuses && {confuses: (w as {confuses: string}).confuses})}))}),
    ...(Array.isArray(r.points) && {points: r.points.map(p => ({text: text(p), ...(typeof (p as {idea?: unknown})?.idea === 'string' && {idea: (p as {idea: string}).idea})}))}),
    ...(Array.isArray(r.accept) && {accept: r.accept.filter((a): a is string => typeof a === 'string')}),
    ...(typeof r.tol === 'number' && Number.isFinite(r.tol) && {tol: r.tol}),
    ...(Array.isArray(r.examples) && {examples: r.examples.map(e => ({answer: str((e as {answer?: unknown})?.answer), hits: Array.isArray((e as {hits?: unknown})?.hits) ? ((e as {hits: unknown[]}).hits).map(h => h === true) : []}))})};
}

/** Stage 1 of the check on a question: every rule a function can hold. The rules it fails, none when it passes.
 *  L1 the quote is in the passage. L2 three choices, one right, no two alike. L3 the right choice is not the longest
 *  by more than a fifth, and every choice is within 0.6 to 1.6 of the median length. L4 no "all/none of the above",
 *  no NOT or EXCEPT, no "always" or "never" on one side of the key only. L5 no content word shared by the stem and the
 *  right choice alone. L6 the stem does not name the idea. L7 the stem is a new case: no run of eight words from the
 *  passage and at least four content words the passage lacks. L8 nothing he cannot see ("the slide"). L9 not a repeat
 *  of an earlier stem. L10 a typed key is one to three single facts, the first on this idea, with three examples.
 *  L11 the length limits. */
export function lintItem(d: Draft, c: LintCtx): Fail[] {
  const fails: Fail[] = [], fail = (rule: string, why: string) => { fails.push({rule, why}); };
  const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const quote = s(d.quote), model = s(d.model), stemText = s(d.stem), why = s(d.why);
  if (!quoted(quote, c.passage, c.fuzzy)) fail('L1', 'the quote is not in the passage word for word');

  if (c.form === 'tap' && c.fact && d.accept) {
    const accept = d.accept.map(a => s(a)).filter(Boolean);
    if (accept.length < 1 || accept.length > 4) fail('L12', 'a typed fact needs one to four accepted answers');
    else {
      if (accept.some(a => count(a) > 6)) fail('L12', 'an accepted answer is over six words');
      if (!checkFact(quote, {accept: [accept[0]], tol: d.tol}, true)) fail('L12', 'the first accepted answer is not in the quote');
      if (accept.some(a => contentWords(stemText).join(' ').includes(contentWords(a).join(' ')) && contentWords(a).length)) fail('L12', 'the stem gives the answer away');
    }
    if (d.tol !== undefined && (d.tol < 0 || d.tol > 0.25)) fail('L12', 'a number may be off by a quarter at most');
  } else if (c.form === 'tap') {
    const key = s(d.key), wrong = (Array.isArray(d.wrong) ? d.wrong : []).map(w => ({...w, text: s(w?.text), because: s(w?.because)}));
    const all = [key, ...wrong.map(w => w.text)];
    if (!key || wrong.length !== 2 || all.some(t => !t)) fail('L2', 'a tap needs one right choice and exactly two wrong ones');
    else {
      if (all.some((a, i) => all.some((b, j) => j > i && (lower(a) === lower(b) || overlap(a, b) >= 0.9)))) fail('L2', 'two choices say the same thing');
      if (wrong.some(w => !w.because)) fail('L2', 'each wrong choice names the wrong idea behind it');
      const lens = all.map(t => t.length), longestWrong = Math.max(...lens.slice(1)), mid = median(lens);
      if (lens[0] > longestWrong * 1.2) fail('L3', 'the right choice is the longest by more than a fifth');
      if (lens.some(l => l < mid * 0.6 || l > mid * 1.6)) fail('L3', 'one choice is much shorter or longer than the others');
      if (all.some(t => /\b(all|none|both|neither) of the (above|these|choices)\b/i.test(t))) fail('L4', '"all of the above" style choices');
      if (ABS.test(key) !== wrong.some(w => ABS.test(w.text))) fail('L4', '"always" or "never" on one side of the key only');
      const inStem = new Set(contentWords(stemText).filter(w => !/^\d/.test(w))), elsewhere = new Set(wrong.flatMap(w => contentWords(w.text)));
      const echo = [...new Set(contentWords(key))].filter(w => inStem.has(w) && !elsewhere.has(w));
      if (echo.length) fail('L5', `only the right choice repeats the stem's "${echo[0]}"`);
      if (all.some(t => count(t) > LIMIT.choice)) fail('L11', 'a choice is over 16 words');
    }
  } else {
    const points = Array.isArray(d.points) ? d.points : [], examples = Array.isArray(d.examples) ? d.examples : [];
    if (points.length < 1 || points.length > 3) fail('L10', 'a typed key is one to three points');
    else {
      if (points.some(p => !s(p?.text) || count(p.text) > LIMIT.point)) fail('L10', 'each point is one fact of at most 14 words');
      if (points.some(p => /;| and (?:also|then) /i.test(p.text))) fail('L10', 'a point joins two facts');
      if (points[0].idea && points[0].idea !== c.idea.id) fail('L10', 'the first point is not on the idea being asked');
      const shape = examples.length === 3 && examples.every(e => s(e?.answer) && Array.isArray(e.hits) && e.hits.length === points.length);
      const kinds = shape ? examples.map(e => (e.hits.every(Boolean) ? 'full' : e.hits.some(Boolean) ? 'partial' : 'none')) : [];
      if (!shape || !kinds.includes('full') || !kinds.includes('none') || (points.length > 1 && !kinds.includes('partial'))) fail('L10', 'three example answers are needed: one full, one partial, one fluent and wrong');
    }
  }
  if (/\b(NOT|EXCEPT)\b/.test(stemText) || /\bexcept\b|which (of these )?is not\b/i.test(stemText)) fail('L4', 'a NOT or EXCEPT question');

  const named = [c.idea.name, ...c.idea.aliases].map(lower).filter(n => n.length >= 4);
  if (c.format !== 'apart' && c.format !== 'explain' && named.some(n => ` ${lower(stemText)} `.includes(` ${n} `))) fail('L6', 'the stem names the idea it tests');
  if (c.format !== 'recall') {
    if (run8(stemText, c.passage)) fail('L7', 'the stem repeats eight words in a row from the passage');
    const inPassage = new Set(contentWords(c.passage));
    if (new Set(contentWords(stemText).filter(w => !inPassage.has(w))).size < 4) fail('L7', 'the stem holds no new case: fewer than four content words the passage lacks');
  }
  const seen = BANNED.exec(stemText);
  if (seen) fail('L8', `"${seen[0]}" points at something he cannot see`);
  if ((c.earlier ?? []).some(e => overlap(stemText, e) >= 0.6)) fail('L9', 'too close to a question already asked');
  if (!stemText || count(stemText) > LIMIT.stem) fail('L11', 'the stem is missing or over 50 words');
  if (!model || count(model) > 60) fail('L11', 'the full answer is missing or over two sentences');
  if (!why || count(why) > LIMIT.why) fail('L11', 'the one-line reason is missing or over 25 words');
  if (count(quote) > 70) fail('L11', 'the quote is over two sentences');
  return fails;
}

/** The stored question, as it is shown: a tap's choices in a fixed shuffled order with the right one's place. */
export type Item = {
  form: Form; format: Format; quote: string; model: string; stem: string; why: string;
  choices?: {text: string; because?: string; confuses?: string}[];
  right?: number;
  /** a typed fact in place of choices: what counts as right (checkFact) */
  fact?: {accept: string[]; tol?: number};
  points?: Point[];
  examples?: Example[];
};

/** A draft that passed, as an item. order: the places of [key, wrong 1, wrong 2], any permutation of 0..2. */
/** fact: the job was a fact seat and the draft passed L12; only then is an `accept` list kept as a typed fact. */
export function toItem(d: Draft, form: Form, format: Format, order: number[] = [0, 1, 2], fact = false): Item {
  const base = {form, format, quote: d.quote.trim(), model: d.model.trim(), stem: d.stem.trim(), why: d.why.trim()};
  if (form === 'tap' && fact && d.accept?.length) return {...base, fact: {accept: d.accept.map(a => a.trim()), ...(d.tol && {tol: d.tol})}};
  if (form === 'words') return {...base, points: d.points!.map(p => ({text: p.text.trim(), ...(p.idea && {idea: p.idea})})), examples: d.examples!.map(e => ({answer: e.answer.trim(), hits: e.hits.map(Boolean)}))};
  const all = [{text: d.key!.trim()}, ...d.wrong!.map(w => ({text: w.text.trim(), because: w.because.trim(), ...(w.confuses && {confuses: w.confuses})}))];
  const choices: Item['choices'] = [];
  all.forEach((c, i) => { choices[order[i]] = c; });
  return {...base, choices, right: order[0]};
}

/** The writer said the idea's passage cannot carry a fair question, and nothing has been written for it since: for a
 *  week the idea is not picked, so no check opens by paying to hear that again. items: the idea's stored items, newest first. */
export function foundUnfair(items: {state: string; fails?: string[]; at: number}[], now: number, days = 7): boolean {
  const last = items.find(i => i.state !== 'dropped');
  return !!last && last.state === 'rejected' && last.fails?.[0] === 'skip' && now - last.at < days * 86_400_000;
}

/** The kind of question an item is, for the page: pick one of three, type one fact, or (not in a kept test) say it. */
export type QuestionKind = 'pick' | 'fact' | 'say';
export const kindOf = (i: Pick<Item, 'form' | 'fact'>): QuestionKind => (i.fact ? 'fact' : i.form === 'tap' ? 'pick' : 'say');

const SCALE: Record<string, number> = {k: 1e3, thousand: 1e3, million: 1e6, billion: 1e9};
/** The numbers written in a text: "10,000", "1.5 million", "10k". */
export function numbersIn(text: string): number[] {
  return [...text.toLowerCase().replace(/(\d),(?=\d{3}\b)/g, '$1').matchAll(/(\d+(?:\.\d+)?)\s*(k|thousand|million|billion)?\b/g)].map(m => Number(m[1]) * (m[2] ? SCALE[m[2]] : 1));
}
const norm = (s: string) => ` ${contentWords(s).join(' ')} `;
/** A typed fact against its accepted answers, by code alone. A number is right within the share `tol` (exact by
 *  default); words are right when the answer holds an accepted answer's meaningful words in order. within: the answer
 *  may hold other words too (the quote check); otherwise it may hold at most four words besides. */
export function checkFact(answer: string, fact: {accept: string[]; tol?: number}, within = false): boolean {
  const got = numbersIn(answer), said = norm(answer);
  return fact.accept.some(a => {
    const want = numbersIn(a);
    // (one number, and not much else: "between 3 and 900" or a sentence around it is not an answer of 3)
    const short = within || contentWords(answer).length - contentWords(a).length <= 4;
    if (want.length === 1) return short && (within ? got.some(n => Math.abs(n - want[0]) <= Math.abs(want[0]) * (fact.tol ?? 0)) : got.length === 1 && Math.abs(got[0] - want[0]) <= Math.abs(want[0]) * (fact.tol ?? 0));
    const w = norm(a);
    return w.trim() !== '' && said.includes(w) && short;
  });
}
