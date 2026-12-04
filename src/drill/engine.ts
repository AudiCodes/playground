// Pure drill protocol, ported from ~/video-tutor/server.py (teaching_step, review_view, grade_pick).
// No React, no Convex: the grading action in convex/drill.ts imports it too.
// State is never stored: the next step is replayed from the task's evidence rows, oldest first.

export type Side = {case: string; verdict: string; source?: string; locator?: string};
export type Pair = {subject: string; differs_in: string; a: Side; b: Side};
export type Variant = {q: string; must_include: string[]; taught_by?: string[]};
export type Question = Variant & {rule?: string; variants: Variant[]};
export type Practice = {q: string; answer?: string; must_include?: string[]; taught_by?: string[]};
export type Media = {kind: 'image' | 'video'; src: string; alt: string; pair?: number; poster?: string; width?: number; height?: number};
export type Atom = {
  id: string; title: string; rule: string; classes: string[];
  pairs: Pair[]; questions: Question[]; practice: Practice[];
  terms?: Record<string, string>; media?: Media[];
};

export type Row = {item: string; result: 'right' | 'wrong' | 'skip'; at: number};

export const FIRM_FIRST_TRY = 0.85;
const PRACTICE_MIN = 10, PRACTICE_MAX = 30, PRACTICE_BAR = 9;
const MIX_EVERY = 3;
export const MIX_ATOMS = 2;

export type QPhase = 'first' | 'retry' | 'model' | 'again' | 'replay' | 'variant';
export type Bars = Partial<Record<'lesson' | 'questions' | 'practice', [number, number]>>;

export type Pick = {mode: 'pick'; options: string[]; answer: string};
export type Text = {mode: 'text'; points: string[]};

export type Step =
  | {kind: 'lesson'; item: string; idx: number; of: number; pair: Pair; swapped: boolean; bars: Bars}
  | ({kind: 'question'; item: string; idx: number; phase: QPhase; q: string; rule?: string; model?: string; taughtBy: string[]; bars: Bars} & Text)
  | ({kind: 'practice'; item: string; idx: number; phase: 'practice' | 'mixed'; q: string; owner: Atom; taughtBy: string[]; bars: Bars} & (Pick | Text))
  | {kind: 'outcome'; outcome: 'firm' | 'split'; why: string; firstTry?: number};

export type ReviewStep = {kind: 'review'; item: string; local: string; phase: 'review' | 'fix'; q: string; rule?: string; taughtBy: string[]} & (Pick | Text);

// Hinted steps show the rule or the model answer, so they are not cold: they log as guided (weight 0.5).
export const isCold = (s: Step | ReviewStep) =>
  s.kind === 'practice' || (s.kind === 'question' && s.phase !== 'retry' && s.phase !== 'model') || (s.kind === 'review' && s.phase === 'review');

type Entry = {kind: 'pair' | 'q' | 'variant' | 'practice'; idx: number; mixed: boolean; right: boolean; at: number};

const REVIEW = 'r:';

// Evidence items read `<atom>:<local>`, the shape the importer already writes (a1:q0, a1:pair2, a1:v0.0, a1:p4, a3:a1:p2).
export const itemKey = (atom: Atom, local: string) => `${atom.id}:${local}`;
export const reviewKey = (atom: Atom, local: string) => `${atom.id}:${REVIEW}${local}`;

function parse(atomId: string, row: Row): Entry | null {
  if (!row.item.startsWith(`${atomId}:`)) return null;
  const local = row.item.slice(atomId.length + 1);
  const base = {right: row.result === 'right', at: row.at, mixed: false};
  let m: RegExpMatchArray | null;
  // Lesson picks are ungraded: they log as skip rows that only mark the pair seen.
  if ((m = local.match(/^pair(\d+)$/))) return {...base, kind: 'pair', idx: +m[1]};
  if (row.result === 'skip') return null;
  if ((m = local.match(/^q(\d+)$/))) return {...base, kind: 'q', idx: +m[1]};
  if ((m = local.match(/^v(\d+)\.0$/))) return {...base, kind: 'variant', idx: +m[1]};
  if ((m = local.match(/^p(\d+)$/))) return {...base, kind: 'practice', idx: +m[1]};
  if ((m = local.match(/^[^:]+:p(\d+)$/)) && !local.startsWith(REVIEW)) return {...base, kind: 'practice', idx: +m[1], mixed: true};
  return null;
}

type Queued = [QPhase, number, Queued[]];

function follow(i: number, solid: number[]): Queued[] {
  const earlier = solid.filter(j => j !== i).slice(-1);
  return [...earlier.map((j): Queued => ['replay', j, []]), ['again', i, []]];
}

function practiceLeft(P: Entry[]) {
  const r = P.map(e => e.right);
  while (!(r.length >= PRACTICE_MIN && r.slice(-10).filter(Boolean).length >= PRACTICE_BAR)) r.push(true);
  return Math.min(r.length, PRACTICE_MAX) - P.length;
}

// A fixed per-set shuffle: authored order must never carry the answer.
export function shuffle(n: number, seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const rand = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 2 ** 32;
  const a = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const answerMode = (p: Practice, owner: Atom): Pick | Text =>
  p.must_include ? {mode: 'text', points: p.must_include} : {mode: 'pick', options: owner.classes, answer: p.answer ?? ''};

export const modelAnswer = (points: string[]) => `A full answer says: ${points.join('; ')}.`;

// One set of an atom: where it stands after these entries, as the step to serve or the set's outcome.
function teachingStep(atom: Atom, E: Entry[], mix: Atom[]): Step {
  const seen = new Set(E.filter(e => e.kind === 'pair').map(e => e.idx));
  const qs = E.filter(e => e.kind === 'q');
  const P = E.filter(e => e.kind === 'practice');
  const V = E.filter(e => e.kind === 'variant');
  const done = {lesson: seen.size, questions: qs.length + V.length, practice: P.length};
  const first: Queued[] = atom.questions.map((_, i) => ['first', i, []]);
  const pending = atom.pairs.findIndex((_, n) => !seen.has(n));
  if (pending >= 0) {
    const swapped = shuffle(2, `${E[0]?.at ?? 0}:pair${pending}`)[0] === 1;
    const p = atom.pairs[pending];
    return {kind: 'lesson', item: itemKey(atom, `pair${pending}`), idx: pending, of: atom.pairs.length, swapped,
      pair: swapped ? {...p, a: p.b, b: p.a} : p, bars: {lesson: [seen.size, atom.pairs.length]}};
  }
  const split = (why: string, firstTry?: number): Step => ({kind: 'outcome', outcome: 'split', why, firstTry});
  const queue = [...first];
  const missed: number[] = [], solid: number[] = [], modeled = new Set<number>(), firsts: boolean[] = [];
  const cold = new Set<Entry>([...P, ...V]);
  for (const e of qs) {
    const head = queue.shift();
    if (!head) break;
    const [phase, i, cont] = head;
    if (phase !== 'retry' && phase !== 'model') cold.add(e);
    if (phase === 'first') {
      firsts.push(e.right);
      (e.right ? solid : missed).push(i);
      if (!e.right) queue.unshift(['retry', i, []]);
    } else if (phase === 'retry') {
      if (e.right) queue.unshift(...follow(i, solid));
      else { modeled.add(i); queue.unshift(['model', i, follow(i, solid)]); }
    } else if ((phase === 'again' || phase === 'replay') && !e.right) {
      if (modeled.has(i)) return split('You missed the same question again after seeing the model answer.');
      modeled.add(i);
      if (!missed.includes(i)) missed.push(i);
      queue.unshift(['model', i, []]);
    } else if (phase === 'model') {
      if (!e.right) return split('You missed a question with the model answer in front of you.');
      queue.unshift(...cont);
    }
  }
  const own = P.filter(e => !e.mixed);
  own.forEach((e, k) => { if (!own.slice(0, k).some(p => p.idx === e.idx)) firsts.push(e.right); });
  const right = firsts.filter(Boolean).length;
  const most = atom.questions.length + atom.practice.length;
  if ((most - (firsts.length - right)) / most < FIRM_FIRST_TRY)
    return split('You missed too many first tries to pass this round.');
  const owed = missed.filter(i => atom.questions[i].variants[0] && !V.some(v => v.idx === i));
  const qLeft = queue.reduce((n, [ph, i, cont]) => n + 1 + (ph === 'retry' ? follow(i, solid).length : ph === 'model' ? cont.length : 0), 0)
    + owed.length;
  const bar = (part: 'questions' | 'practice', left: number): Bars => ({[part]: [done[part], done[part] + left]});
  if (queue.length) {
    const [phase, i] = queue[0];
    const q = atom.questions[i];
    return {kind: 'question', item: itemKey(atom, `q${i}`), idx: i, phase, q: q.q, mode: 'text', points: q.must_include, taughtBy: q.taught_by ?? [],
      rule: phase === 'retry' || phase === 'model' ? q.rule ?? atom.rule : undefined,
      model: phase === 'model' ? modelAnswer(q.must_include) : undefined, bars: bar('questions', qLeft)};
  }
  const practiceStep = (): Step => {
    const bars = bar('practice', practiceLeft(P));
    if (mix.length && P.length % MIX_EVERY === MIX_EVERY - 1) {
      const k = P.length - own.length;
      const other = mix[k % mix.length];
      const j = Math.floor(k / mix.length) % other.practice.length;
      const p = other.practice[j];
      return {kind: 'practice', item: itemKey(atom, `${other.id}:p${j}`), idx: j, phase: 'mixed', q: p.q, owner: other, taughtBy: p.taught_by ?? [], bars, ...answerMode(p, other)};
    }
    const n = atom.practice.length;
    const idx = shuffle(n, `${E[0]?.at ?? 0}:${atom.id}`)[own.length % n];
    const p = atom.practice[idx];
    return {kind: 'practice', item: itemKey(atom, `p${idx}`), idx, phase: 'practice', q: p.q, owner: atom, taughtBy: p.taught_by ?? [], bars, ...answerMode(p, atom)};
  };
  const practiceDone = P.length >= PRACTICE_MIN && P.slice(-10).filter(e => e.right).length >= PRACTICE_BAR;
  if (!practiceDone && atom.practice.length) {
    if (P.length >= PRACTICE_MAX) return split(`You did ${PRACTICE_MAX} practice questions without getting 9 of the last 10 right.`);
    return practiceStep();
  }
  if (owed.length) {
    const i = owed[0];
    const v = atom.questions[i].variants[0];
    return {kind: 'question', item: itemKey(atom, `v${i}.0`), idx: i, phase: 'variant', q: v.q, mode: 'text', points: v.must_include,
      taughtBy: v.taught_by ?? atom.questions[i].taught_by ?? [], bars: bar('questions', qLeft)};
  }
  const rate = firsts.length ? right / firsts.length : 1;
  if (rate < FIRM_FIRST_TRY) return split(`You got ${right} of ${firsts.length} right on the first try. This round needs ${FIRM_FIRST_TRY * 100}%.`, rate);
  if (V.some(v => !v.right)) return split('You missed a question, then missed the new example on the same rule.', rate);
  // Firm needs the last cold answer right: a miss there is re-asked cold, never closed by a hinted row.
  const lastCold = E.filter(e => cold.has(e)).pop();
  if (lastCold && !lastCold.right) {
    if (atom.practice.length && P.length < PRACTICE_MAX) return practiceStep();
    return split('You missed the last question, and there is no fresh one left to ask.', rate);
  }
  return {kind: 'outcome', outcome: 'firm', why: 'first-try and every variant cleared', firstTry: rate};
}

// The nearest firm atoms before this one: interleaved practice makes the learner tell this atom's cases from theirs.
export const mixPool = (before: {atom: Atom; firm: boolean}[]) =>
  before.filter(t => t.firm && t.atom.practice?.length).map(t => t.atom).slice(-MIX_ATOMS);

// A skip row that starts a fresh set after a split: not an answer, never cold.
export const restartKey = (atom: Atom) => `${atom.id}:restart`;

// The step to serve now. Sets are cut where an outcome was reached; the rows after it start a new set.
export function nextStep(atom: Atom, rows: Row[], mix: Atom[] = []): {step: Step; setRows: number} {
  let E: Entry[] = [];
  let last: Step | null = null;
  for (const r of [...rows].sort((a, b) => a.at - b.at)) {
    if (r.item === restartKey(atom)) { E = []; last = null; continue; }
    const e = parse(atom.id, r);
    if (!e) continue;
    E.push(e);
    last = teachingStep(atom, E, mix);
    if (last.kind === 'outcome') E = [];
  }
  if (!E.length && last?.kind === 'outcome') return {step: last, setRows: 0};
  return {step: teachingStep(atom, E, mix), setRows: E.length};
}

export function reviewPool(atom: Atom) {
  return [...atom.questions.flatMap((q, qi) => q.variants.map((_, vi) => `v${qi}.${vi}`)), ...atom.practice.map((_, k) => `p${k}`)];
}

// A cold check on a firm task, a different item each time; a miss gets one hint (the rule) and the same item again.
export function reviewStep(atom: Atom, priorReviews: number, fix?: string): ReviewStep {
  const pool = reviewPool(atom);
  const local = fix ?? pool[priorReviews % pool.length];
  const base = {kind: 'review' as const, item: reviewKey(atom, local), local, phase: fix ? 'fix' as const : 'review' as const, rule: fix ? atom.rule : undefined};
  if (local.startsWith('p')) {
    const p = atom.practice[+local.slice(1)];
    return {...base, q: p.q, taughtBy: p.taught_by ?? [], ...answerMode(p, atom)};
  }
  const [qi, vi] = local.slice(1).split('.').map(Number);
  const v = atom.questions[qi].variants[vi];
  return {...base, q: v.q, mode: 'text', points: v.must_include, taughtBy: v.taught_by ?? atom.questions[qi].taught_by ?? []};
}

export const isReviewItem = (item: string) => item.includes(`:${REVIEW}`);

// What the grader checks a written answer against, from the item key alone, so the server never trusts client points.
// The class a written answer's key names, when exactly one fits: its first point is the verdict by convention.
// Quick mode asks for only this; a key that names no class (or two) has no quick form.
const bare = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
export function verdictOf(points: string[], classes: string[]): string | null {
  const first = bare(points[0] ?? '');
  if (!first) return null;
  const exact = classes.filter(c => bare(c) === first);
  if (exact.length === 1) return exact[0];
  const inside = classes.filter(c => bare(c) && first.includes(bare(c)));
  // "aligned mid-training" also contains "training": the longest class named wins, unless two of that length tie.
  const longest = Math.max(0, ...inside.map(c => bare(c).length));
  const best = inside.filter(c => bare(c).length === longest);
  return best.length === 1 ? best[0] : null;
}

// Whether a graded written answer passes. Easy: the verdict carries it, the key's first point, when that names a class;
// a key whose first point names no class has no verdict to pass on, so it is graded in full, as every answer is in normal.
export const passes = (hits: boolean[], points: string[], classes: string[], easy: boolean) =>
  easy && verdictOf([points[0] ?? ''], classes) ? hits[0] === true : hits.length > 0 && hits.every(Boolean);

export function gradeTarget(atom: Atom, item: string, others: Atom[]): {q: string; points: string[]; rule: string; classes: string[]} | null {
  const t = target(atom, item, others);
  return t && {...t, classes: t.classes ?? atom.classes};
}

function target(atom: Atom, item: string, others: Atom[]): {q: string; points: string[]; rule: string; classes?: string[]} | null {
  if (!item.startsWith(`${atom.id}:`)) return null;
  let local = item.slice(atom.id.length + 1);
  if (local.startsWith(REVIEW)) local = local.slice(REVIEW.length);
  let m: RegExpMatchArray | null;
  if ((m = local.match(/^q(\d+)$/))) { const q = atom.questions[+m[1]]; return q && {q: q.q, points: q.must_include, rule: atom.rule}; }
  if ((m = local.match(/^v(\d+)\.(\d+)$/))) { const v = atom.questions[+m[1]]?.variants[+m[2]]; return v && {q: v.q, points: v.must_include, rule: atom.rule}; }
  if ((m = local.match(/^p(\d+)$/))) { const p = atom.practice[+m[1]]; return p?.must_include ? {q: p.q, points: p.must_include, rule: atom.rule} : null; }
  if ((m = local.match(/^([^:]+):p(\d+)$/))) {
    const o = others.find(a => a.id === m![1]);
    const p = o?.practice[+m[2]];
    return o && p?.must_include ? {q: p.q, points: p.must_include, rule: o.rule, classes: o.classes} : null;
  }
  return null;
}

// The worked pairs that teach a missed item (taught_by "pair:N"); an item taught only by the rule gets the first pair.
export function reteachPairs(atom: Atom, taughtBy: string[]): {idx: number; pair: Pair}[] {
  const ids = taughtBy.map(t => t.match(/^pair:(\d+)$/)?.[1]).filter((x): x is string => x != null).map(Number).filter(i => atom.pairs[i]);
  return (ids.length ? ids : atom.pairs.length ? [0] : []).map(idx => ({idx, pair: atom.pairs[idx]}));
}

// The look-up terms a text actually uses, never a list to memorise.
export function usedTerms(atom: Atom, ...texts: string[]) {
  const all = texts.join(' ').toLowerCase();
  return Object.entries(atom.terms ?? {}).filter(([t]) => new RegExp(`\\b${t.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(all));
}
