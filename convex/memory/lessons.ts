// Pure: a lesson, its passages and its player. A lesson is a kept thing for one idea, or for one whole piece of
// material: two to four points, each an introduction, a worked example and up to two questions, written from numbered
// passages of his source so every point carries the line it rests on. No Convex imports and no model: the writer's
// reply is parsed and checked here, and the player's next step is a function of where he is and what he did.
import {parseSpec, type SketchSpec} from '../../local/sketch-spec.mjs';
import {parseFigure, type Figure} from './figures';
import {quoted, type Item} from './items';

/** What a lesson covers: one idea (by its words, and its id when it is one of his saved ideas), or the whole source. */
export type Scope = {kind: 'idea'; idea: string; nodeId?: string} | {kind: 'material'};
/** One lesson per scope per source: starting the same one again resumes it. */
export const scopeKey = (s: Scope) => (s.kind === 'material' ? 'material' : `idea:${s.nodeId ?? s.idea.toLowerCase().replace(/\s+/g, ' ').trim()}`);

/** A stretch of his source a point may rest on, numbered for the writer (P1, P2, ...). */
export type Passage = {id: string; text: string; label: string; kind: 'captions' | 'chat' | 'page'; videoId?: string; t?: number; page?: number; panelId?: string; fuzzy?: boolean};
/** A step's picture: one of the drawing forms (figures.ts), or, in lessons written before them, a graph of boxes. Laid out by code. */
export type Drawings = {intro?: SketchSpec | Figure; example?: SketchSpec | Figure};
export type Point = {
  title: string;
  /** a saved idea of his this point teaches, when there is one: a right answer here is recorded on it */
  idea?: string;
  intro: string[];
  example: {setup: string; steps: string[]};
  draw?: Drawings;
  /** the words of the passage the point rests on, and where they are */
  quote: string;
  from: Omit<Passage, 'text' | 'id'>;
  /** the passage itself, for the question writer (not sent to the page) */
  passage?: string;
  /** the first question, then the one asked after a miss */
  questions?: Item[];
  /** its questions are settled (written, or none could be): set per point, as each point's are done */
  written?: true;
};

const CLOCK = (t: number) => { const s = Math.max(0, Math.floor(t)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
export const CHUNK = 700, MATERIAL_MAX = 14000, IDEA_MAX = 5000;

/** A video's captions as passages of about CHUNK characters, in order, each labelled with where it starts. */
export function captionPassages(v: {title: string; cues: {t: number; text: string}[]; auto?: boolean; videoId: string}): Passage[] {
  const out: Passage[] = [];
  let text = '', t = 0;
  const push = () => { if (text.trim()) out.push({id: '', text: squash(text), label: `${CLOCK(t)} in ${v.title}`, kind: 'captions', videoId: v.videoId, t: Math.floor(t), ...(v.auto && {fuzzy: true})}); text = ''; };
  for (const c of v.cues) {
    if (!c.text.trim()) continue;
    if (!text) t = c.t;
    text += ` ${c.text}`;
    if (text.length >= CHUNK) push();
  }
  push();
  return out;
}

/** A paper's pages (what the app read when it was opened) as passages of about CHUNK characters, each labelled with its page. */
export function pagePassages(paper: {title: string; pages: {page: number; text: string}[]; panelId?: string}): Passage[] {
  const out: Passage[] = [];
  for (const g of paper.pages) {
    let text = '';
    const push = () => { if (text.trim()) out.push({id: '', text: squash(text), label: `page ${g.page} of ${paper.title}`, kind: 'page', page: g.page, ...(paper.panelId && {panelId: paper.panelId})}); text = ''; };
    for (const s of squash(g.text).split(/(?<=[.!?])\s+/)) { text += ` ${s}`; if (text.length >= CHUNK) push(); }
    push();
  }
  return out;
}

const words = (s: string) => new Set(s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter(w => w.length > 3));
/** The passages a lesson is written from, numbered. material: all of them, in order; when the whole is longer than the
 *  writer is given, evenly spaced ones so the lesson still covers the source start to end. idea: the stretches that
 *  share the most words with the idea, in their order in the source. */
export function pickPassages(all: Passage[], scope: Scope, ideaText = ''): Passage[] {
  const fit = (ps: Passage[], max: number) => { const out: Passage[] = []; let n = 0; for (const p of ps) { if (n + p.text.length > max) break; out.push(p); n += p.text.length; } return out; };
  let chosen: Passage[];
  if (scope.kind === 'material') {
    const total = all.reduce((n, p) => n + p.text.length, 0);
    if (total <= MATERIAL_MAX) chosen = all;
    else { const keep = Math.max(1, Math.floor(MATERIAL_MAX / CHUNK)), step = all.length / keep; chosen = Array.from({length: keep}, (_, i) => all[Math.floor(i * step)]); }
    chosen = fit(chosen, MATERIAL_MAX);
  } else {
    const want = words(ideaText);
    const score = (p: Passage) => { const w = words(p.text); return [...want].filter(x => w.has(x)).length; };
    const ranked = all.map((p, i) => ({p, i, s: score(p)})).filter(r => r.s > 0).sort((a, b) => b.s - a.s || a.i - b.i);
    chosen = fit(ranked.map(r => r.p), IDEA_MAX).sort((a, b) => all.indexOf(a) - all.indexOf(b));
  }
  return chosen.map((p, i) => ({...p, id: `P${i + 1}`}));
}

/** The passages as the writer reads them. */
export const passageBlock = (ps: Passage[]) => ps.map(p => `${p.id} (${p.label}):\n"""\n${p.text}\n"""`).join('\n\n');

export const LIMIT = {points: 4, intro: 80, setup: 45, step: 30, steps: 4, title: 12} as const;
const count = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const str = (v: unknown) => (typeof v === 'string' ? squash(v) : '');
const strs = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : typeof v === 'string' && v.trim() ? [squash(v)] : []);
const drawing = (v: unknown): SketchSpec | Figure | undefined => { if (!v) return undefined; const fig = parseFigure(v); if (fig) return fig; const {spec} = parseSpec(v); return spec && spec.nodes.length >= 2 && spec.nodes.length <= 9 ? spec : undefined; };

/** The writer's reply as points, each checked: a passage it names, a quote found in that passage word for word, an
 *  introduction and a worked example within their lengths, and drawings that parse (one that does not is left off, the
 *  point stays). Points that fail are dropped with the reason, so the caller can ask once more or give up. */
export function readWritten(raw: unknown, ps: Passage[], ideas: {id: string}[] = []): {title: string; points: Point[]; problems: string[]} {
  const r = (raw && typeof raw === 'object' ? raw : {}) as {title?: unknown; points?: unknown};
  const problems: string[] = [], points: Point[] = [];
  const known = new Set(ideas.map(i => i.id));
  for (const [k, x] of (Array.isArray(r.points) ? r.points : []).slice(0, LIMIT.points).entries()) {
    const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>, bad = (why: string) => problems.push(`point ${k + 1}: ${why}`);
    const p = ps.find(q => q.id === str(o.passage).toUpperCase()), quote = str(o.quote), title = str(o.title);
    const intro = strs(o.intro), ex = (o.example && typeof o.example === 'object' ? o.example : {}) as Record<string, unknown>, setup = str(ex.setup), steps = strs(ex.steps);
    if (!title || count(title) > LIMIT.title) { bad('the title is missing or over 12 words'); continue; }
    if (!p) { bad(`"${str(o.passage)}" is not one of the passages`); continue; }
    if (!quoted(quote, p.text, p.fuzzy)) { bad(`the quote is not in ${p.id} word for word`); continue; }
    if (!intro.length || count(intro.join(' ')) > LIMIT.intro) { bad('the introduction is missing or over 80 words'); continue; }
    if (!setup || count(setup) > LIMIT.setup || !steps.length || steps.length > LIMIT.steps || steps.some(s => count(s) > LIMIT.step)) { bad('the worked example needs a setup and one to four short steps'); continue; }
    const d = (o.draw && typeof o.draw === 'object' ? o.draw : {}) as Record<string, unknown>, draw: Drawings = {...(drawing(d.intro) && {intro: drawing(d.intro)}), ...(drawing(d.example) && {example: drawing(d.example)})};
    const idea = str(o.idea);
    const {text, id: _id, ...from} = p;
    points.push({title, ...(known.has(idea) && {idea}), intro, example: {setup, steps}, ...((draw.intro || draw.example) && {draw}), quote, from, passage: text});
  }
  return {title: str(r.title) || points[0]?.title || 'Lesson', points, problems};
}

// ---- the player

export type Stage = 'intro' | 'example' | 'ask' | 'explain';
/** done: a question on it answered right. known: he said he knows it, unchecked. left: moved on without a right answer,
 *  after a miss on each question asked, or because no question could be written for it. */
export type PointLog = {status: 'todo' | 'done' | 'known' | 'left'; misses: number; asked: number};
/** Where he is. asked: which question of the point is up. pick: his wrong pick, while its explanation shows. */
export type Place = {at: number; stage: Stage; asked: number; pick: number | null; kps: PointLog[]; done: boolean; right?: boolean};
export type Act = {t: 'go'} | {t: 'pick'; i: number; right: boolean} | {t: 'another'} | {t: 'known'} | {t: 'jump'; k: number} | {t: 'reset'};

export const freshPlace = (n: number): Place => ({at: 0, stage: 'intro', asked: 0, pick: null, kps: Array.from({length: n}, () => ({status: 'todo' as const, misses: 0, asked: 0})), done: false});

const setKp = (s: Place, k: number, patch: Partial<PointLog>): Place => ({...s, kps: s.kps.map((x, i) => (i === k ? {...x, ...patch} : x))});
/** On to the next point not yet done (after this one, then wrapping round), or the end. */
const advance = (s: Place): Place => {
  const order = [...s.kps.keys()].filter(k => k > s.at).concat([...s.kps.keys()].filter(k => k < s.at));
  const next = order.find(k => s.kps[k].status === 'todo');
  return next === undefined ? {...s, done: true, pick: null, stage: 'intro'} : {...s, at: next, stage: 'intro', asked: 0, pick: null};
};

/** His sequence: introduction, Continue, worked example, Continue, a question. Right moves on to the next point. Wrong
 *  shows the explanation, then one more question on the same point; a second miss shows its explanation and moves on.
 *  questions: how many questions each point has (a point whose questions are still being written has 0). */
export function step(s: Place, a: Act, questions: number[]): Place {
  const {right: _was, ...rest} = s;
  s = rest;
  switch (a.t) {
    case 'go':
      if (s.done) return s;
      if (s.stage === 'intro') return {...s, stage: 'example', pick: null};
      // (a point read again after its questions were answered: Continue moves on, as it stood)
      if (s.stage === 'example') return s.kps[s.at].asked >= (questions[s.at] ?? 0) && (questions[s.at] ?? 0) > 0 ? advance(s) : {...s, stage: 'ask', asked: s.kps[s.at].asked, pick: null};
      // a point no fair question could be written for: Continue moves on and leaves it open
      if (s.stage === 'ask' && !(questions[s.at] ?? 0)) return advance(setKp(s, s.at, {status: 'left'}));
      if (s.stage === 'ask' && s.asked >= (questions[s.at] ?? 0)) return advance(s);
      return s;
    case 'pick': {
      if (s.stage !== 'ask') return s;
      if (a.right) return {...advance(setKp(s, s.at, {status: 'done', asked: s.kps[s.at].asked + 1})), right: true};
      return {...setKp(s, s.at, {misses: s.kps[s.at].misses + 1}), stage: 'explain', pick: a.i};
    }
    case 'another': {
      if (s.stage !== 'explain') return s;
      const asked = s.kps[s.at].asked + 1;
      if (asked < (questions[s.at] ?? 0)) return {...setKp(s, s.at, {asked}), stage: 'ask', asked, pick: null};
      return advance(setKp(s, s.at, {status: 'left', asked}));
    }
    case 'known': return s.done ? s : advance(setKp(s, s.at, {status: 'known'}));
    case 'jump': {
      if (!Number.isInteger(a.k) || a.k < 0 || a.k >= s.kps.length) return s;
      // (leaving a missed question's explanation counts it as asked: the point's next question is the one waiting)
      const left = s.stage === 'explain' ? (() => { const asked = s.kps[s.at].asked + 1; return setKp(s, s.at, {asked, ...(asked >= (questions[s.at] ?? 0) && {status: 'left' as const})}); })() : s;
      return {...left, done: false, at: a.k, stage: 'intro', asked: 0, pick: null};
    }
    case 'reset': return freshPlace(s.kps.length);
  }
}

/** What he did on a point, as a fact. Never that he knows it. */
export const factOf = (k: PointLog) => k.status === 'done' ? (k.misses ? `Right after ${k.misses === 1 ? 'one explanation' : `${k.misses} explanations`}` : 'Right first time')
  : k.status === 'known' ? 'You said you know this. Not checked.' : k.status === 'left' ? (k.misses ? `Missed ${k.misses === 1 ? 'once' : 'twice'}, explained` : 'Read. No question could be written for it') : 'Not started';

// ---- after the last point: one optional card, closed book, to say the lesson back in his own words

/** What he kept of it: his words (unmarked, unscored), or that he skipped it. Both live on the lesson. */
export type Back = {said?: {text: string; at: number}; skipped?: boolean};
export const BACK_MAX = 4000;
/** What the end of a lesson shows. ask: the card (the lesson's points are off screen). saved: his words beside the
 *  lesson's points. none: nothing; the lesson is as done as it was. Never before the last point; never again once
 *  skipped; never when he has turned it off for every lesson. His words once kept always show. */
export function backStage(done: boolean, kept: Back, off: boolean): 'ask' | 'saved' | 'none' {
  if (!done) return 'none';
  if (kept.said) return 'saved';
  return kept.skipped || off ? 'none' : 'ask';
}
/** His words as kept: trimmed, capped, and nothing when there is nothing. */
export const cleanBack = (raw: unknown): string | null => {
  const t = typeof raw === 'string' ? raw.replace(/\r\n/g, '\n').trim().slice(0, BACK_MAX).trim() : '';
  return t || null;
};
