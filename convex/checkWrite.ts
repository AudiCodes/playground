// Writing and checking a check's questions, and grading a typed answer (learning-design-v2.md 3.1, 3.2, 3.5). Three
// small direct model calls, never a tutor turn: the writer (prompts/check-item.md) drafts an item from a passage of his
// source, the rules (memory/items.ts lintItem) and then a reader without the key (prompts/check-read.md) decide whether
// he ever sees it, and the grader (prompts/check-grade.md) marks a typed answer point by point. Everything that decides
// is code: the lint, the reader's verdict, the quote check and the verdict on an answer.
import {generateText} from 'ai';
import {z} from 'zod';
import type {ActionCtx} from './_generated/server';
import {internal} from './_generated/api';
import type {Id} from './_generated/dataModel';
import {AiError, fill, modelFor, parseJson, type Creds} from './ai/core';
import type {Job} from './checks';
import {agrees, settle, verdictOf, type Graded} from './memory/grade';
import {asDraft, checkFact, lintItem, overlap, toItem, type Draft, type Example, type Item} from './memory/items';
import {sameClaim} from './ai/practice';
import {PROMPTS} from './ai/prompts.gen';

// These are short structured calls, not reasoning tasks: on the Claude bridge each is run at low effort (it reads the
// OpenAI-style field), which is the difference between a first question in about ten seconds and in twenty.
const QUICK = {openai: {reasoningEffort: 'low' as const}};
// The larger model writes and the small one reads (a different model, as the round trip wants). Measured on the bridge at
// low effort: the larger model writes an item in 8 to 11 s and the small one in 10 to 17 s (it thinks for longer), while
// reading takes either about 2 s.
const WRITER = 'chat' as const, READER = 'fast' as const;
/** One small model call: who is asked (the larger model writes, the small one reads and grades), the prompt and the
 *  system prompt; the text that came back. A test stands in for it; everywhere else it is the bridge. */
export type Say = (role: 'chat' | 'fast', prompt: string, system?: string) => Promise<string>;
export const sayWith = (creds: Creds): Say => async (role, prompt, system) => (await generateText({model: modelFor(creds, role), ...(system && {system}), prompt, maxRetries: 1, providerOptions: QUICK})).text;
// The writer's rules go as the system prompt, the same bytes on every call, and the jobs follow as the message: on the
// bridge the rules are then read from the prompt cache on every call after the first (prompts/check-item.md), so calls
// made side by side cost about their own jobs (scripts/perf/tokens.mjs).
const [WRITER_RULES, WRITER_ASK] = PROMPTS['check-item'].split('{{jobs}}').map(s => s.replace(/\n{3,}/g, '\n\n').trim());
const writerAsk = (jobs: Job[], redo: Map<number, {draft: unknown; why: string}>) => `${jobs.map((j, k) => jobBlock(j, k, redo.get(j.seat))).join('\n\n')}\n\n${WRITER_ASK}`;
const LETTERS = ['A', 'B', 'C'];
const shuffled = () => { const o = [0, 1, 2]; for (let i = 2; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return o; };

/** One job as the writer reads it. redo: the draft that failed and why, for the one rewrite. */
export function jobBlock(j: Job, k: number, redo?: {draft: unknown; why: string}): string {
  const p = j.passage!;
  return [
    `Job ${k + 1}. form: ${j.fact ? 'fact-or-tap' : j.form}. format: ${j.format}.`,
    `Idea (id ${j.idea.id}): ${j.idea.name}. ${j.idea.statement}${j.idea.aliases.length ? ` Other names: ${j.idea.aliases.join(', ')}.` : ''}`,
    j.other && `Tell it apart from (id ${j.other.id}): ${j.other.name}. ${j.other.statement}`,
    j.goal && `The goal of their map: ${j.goal}`,
    `Passage (from ${p.label}${p.kind === 'chat' ? ', the tutor\'s explanation' : ''}):\n"""\n${p.text}\n"""`,
    j.said.length && `Their own words on it: ${j.said.map(s => `"${s}"`).join(' / ')}`,
    j.earlier.length && `Earlier questions on it: ${j.earlier.map(s => `"${s}"`).join(' / ')}`,
    j.wrongModel && `A wrong picture on record: ${j.wrongModel}`,
    j.mustWrong && `A wrong idea they held in the chat, which the tutor corrected. Make it one of the two wrong choices, in these words or very nearly: "${j.mustWrong}"`,
    j.near.length && `Neighbouring ideas: ${j.near.map(n => `(id ${n.id}) ${n.name}: ${n.statement}`).join(' / ')}`,
    redo && `Your last draft for this job was thrown away: ${redo.why}. Write a new one that fixes exactly that and still obeys every rule. The draft was: ${JSON.stringify(redo.draft)}`,
  ].filter(Boolean).join('\n');
}

type Tally = {writer: number; reader: number; grade: number; t: {writer: number; reader: number; grade: number}};
type Out = {seat: number; nodeId: string; state: 'ready' | 'rejected' | 'dropped'; item?: Item; passage?: unknown; fails?: string[]; claim?: string};

const Drafts = z.object({items: z.array(z.unknown())});
const Reads = z.object({checks: z.array(z.object({answer: z.string().optional(), pick: z.string().optional(), also: z.array(z.string()).optional(), supported: z.array(z.boolean()).optional()}))});
const Grades = z.object({answers: z.array(z.unknown())});

/** The grader on one or more answers to one typed question, each settled against the key and his own words. One call. */
export async function gradeAnswers(creds: Creds, q: {stem: string; model: string; points: string[]; examples?: Example[]}, answers: string[], say: Say = sayWith(creds)): Promise<Graded[]> {
  const prompt = fill('check-grade', {
    question: q.stem, model: q.model, points: q.points.map((p, i) => `${i + 1}. ${p}`).join('\n'),
    examples: q.examples?.length ? `\nScored examples for this question, to show how the points apply:\n${q.examples.map(e => `- "${e.answer}" has ${e.hits.some(Boolean) ? `point ${e.hits.flatMap((h, i) => (h ? [i + 1] : [])).join(' and ')}` : 'no point'}${e.hits.every(Boolean) ? '' : e.hits.some(Boolean) ? ' only' : ''}.`).join('\n')}\n` : '',
    answers: answers.map((a, i) => `Answer ${i + 1}: <answer>${a.replace(/<\/?answer>/gi, ' ')}</answer>`).join('\n'),
  });
  let raw: unknown[];
  try { raw = parseJson(await say('fast', prompt), Grades).answers; }
  catch (e) { if (e instanceof AiError && e.status === 502) raw = []; else throw e; }
  return answers.map((a, i) => settle(raw[i], q.points, a));
}

type Settled = Map<number, {item: Item} | {draft: unknown; why: string; rule: string}>;
/** Puts the writer's rules in the prompt cache, so writer calls made side by side after it all read them (a lesson asks
 *  for this while its points are written). One small call; nothing waits on it. */
export const warmWriter = (say: Say) => say(WRITER, 'Reply with {} and nothing else.', WRITER_RULES).catch(() => undefined);

/** One pass: the writer drafts each job, the rules run, the reader answers what passed without the key, and a typed
 *  item's examples go to the grader. Returns, per job, the item or why it was thrown away (with the draft, for a rewrite). */
export async function pass(creds: Creds, jobs: Job[], tally: Tally, redo: Map<number, {draft: unknown; why: string}>, stems: string[], say: Say = sayWith(creds)): Promise<Settled> {
  tally.writer++;
  let drafts: unknown[] = [], t0 = Date.now();
  try { drafts = parseJson(await say(WRITER, writerAsk(jobs, redo), WRITER_RULES), Drafts).items; }
  catch (e) { if (!(e instanceof AiError && e.status === 502)) throw e; }
  const out: Settled = new Map();
  const live: {job: Job; draft: Draft; order: number[]; read: number[]}[] = [];
  jobs.forEach((job, k) => {
    const raw = drafts[k] as {skip?: unknown} | undefined, d = asDraft(raw);
    if (!raw || !d) return void out.set(job.seat, {draft: null, why: 'the writer gave no item', rule: 'writer'});
    if (typeof raw.skip === 'string') return void out.set(job.seat, {draft: raw, why: `the writer found no fair question: ${raw.skip.slice(0, 160)}`, rule: 'skip'});
    // (the wrong idea the chat corrected is one of the choices, whatever the writer did with it: practice.ts)
    if (job.mustWrong && job.form === 'tap' && d.wrong?.length === 2 && !d.wrong.some(w => sameClaim(w.text, job.mustWrong!))) d.wrong[1] = {text: job.mustWrong, because: 'it is the wrong idea from the chat'};
    const fails = lintItem(d, {form: job.form, format: job.format, ...(job.fact && {fact: true}), passage: job.passage!.text, fuzzy: job.passage!.fuzzy, idea: job.idea, earlier: [...job.earlier, ...stems, ...live.map(l => l.draft.stem)]});
    if (fails.length) return void out.set(job.seat, {draft: d, why: fails.map(f => f.why).join('; '), rule: fails.map(f => f.rule).join(',')});
    live.push({job, draft: d, order: shuffled(), read: shuffled()});
  });
  tally.t.writer += Date.now() - t0;
  if (!live.length) return out;
  // the round trip: the reader gets the passage, the stem and the choices in a fresh shuffle, and no key
  tally.reader++; t0 = Date.now();
  const questions = live.map((l, k) => {
    const isFact = !!(l.job.fact && l.draft.accept?.length);
    const all = l.job.form === 'tap' && !isFact ? [l.draft.key!, ...l.draft.wrong!.map(w => w.text)] : [], shown: string[] = [];
    all.forEach((t, i) => { shown[l.read[i]] = t; });
    if (isFact) return [`Question ${k + 1}. form: fact.`, `Passage:\n"""\n${l.job.passage!.text}\n"""`, `Question: ${l.draft.stem}`].join('\n');
    return [`Question ${k + 1}. form: ${l.job.form}.`, `Passage:\n"""\n${l.job.passage!.text}\n"""`, `Question: ${l.draft.stem}`,
      l.job.form === 'tap' ? shown.map((t, i) => `${LETTERS[i]}. ${t}`).join('\n') : `Quote the key rests on: "${l.draft.quote}"\nPoints:\n${l.draft.points!.map((p, i) => `${i + 1}. ${p.text}`).join('\n')}`].join('\n');
  }).join('\n\n');
  let reads: z.infer<typeof Reads>['checks'] = [];
  try { reads = parseJson(await say(READER, fill('check-read', {questions})), Reads).checks; }
  catch (e) { if (!(e instanceof AiError && e.status === 502)) throw e; }
  tally.t.reader += Date.now() - t0;
  for (const [k, l] of live.entries()) {
    const r = reads[k], bad = (why: string, rule: string) => void out.set(l.job.seat, {draft: l.draft, why, rule});
    if (!r) { bad('the reader gave no verdict', 'reader'); continue; }
    if (l.job.fact && l.draft.accept?.length) {
      // the reader types its own answer from the passage; code marks it against the accepted answers, as it will his
      const fact = {accept: l.draft.accept, ...(l.draft.tol && {tol: l.draft.tol})};
      if (!r.answer || !checkFact(r.answer, fact)) { bad(`a reader with the passage and no key answered "${(r.answer ?? 'nothing').slice(0, 80)}", which your accepted answers do not take`, 'R1'); continue; }
      out.set(l.job.seat, {item: toItem(l.draft, 'tap', l.job.format, undefined, true)});
      continue;
    }
    if (l.job.form === 'tap') {
      const keyLetter = LETTERS[l.read[0]], text = (letter: string) => { const at = LETTERS.indexOf(letter.trim().toUpperCase().slice(0, 1)); return at < 0 ? letter : [l.draft.key!, ...l.draft.wrong!.map(w => w.text)][l.read.indexOf(at)]; };
      const pick = (r.pick ?? '').trim().toUpperCase().slice(0, 1), also = (r.also ?? []).map(a => a.trim().toUpperCase().slice(0, 1)).filter(a => LETTERS.includes(a) && a !== pick);
      if (pick !== keyLetter) { bad(`a reader with the passage and no key picked "${text(r.pick ?? 'none')}", not your key`, 'R1'); continue; }
      if (also.length) { bad(`a reader found a second choice defensible from the passage: "${text(also[0])}"`, 'R2'); continue; }
      out.set(l.job.seat, {item: toItem(l.draft, 'tap', l.job.format, l.order)});
      continue;
    }
    const sup = r.supported ?? [];
    if (sup.length !== l.draft.points!.length || !sup.every(Boolean)) { bad(`the quote does not support point ${sup.findIndex(s => !s) + 1} of the key`, 'R3'); continue; }
    tally.grade++; t0 = Date.now();
    const graded = await gradeAnswers(creds, {stem: l.draft.stem, model: l.draft.model, points: l.draft.points!.map(p => p.text)}, l.draft.examples!.map(e => e.answer), say);
    tally.t.grade += Date.now() - t0;
    const off = l.draft.examples!.findIndex((e, i) => !agrees(graded[i], e.hits));
    if (off >= 0) {
      const g = graded[off], seen = g.cant ? 'could not tell' : `found ${g.points.some(p => p.hit) ? `point ${g.points.flatMap((p, i) => (p.hit ? [i + 1] : [])).join(' and ')}` : 'no point'} in it`;
      bad(`a grader given only your points ${seen} where you marked your example "${l.draft.examples![off].answer.slice(0, 120)}" as ${JSON.stringify(l.draft.examples![off].hits)}; make each point one plain fact an answer either states or does not, and make the examples match`, 'R4'); continue;
    }
    out.set(l.job.seat, {item: toItem(l.draft, 'words', l.job.format)});
  }
  return out;
}

const Body = z.object({
  boardId: z.string(), run: z.string().min(8).max(64).optional(), source: z.enum(['check', 'sayback', 'chapter']).default('check'), tag: z.literal('retest').optional(),
  seats: z.array(z.object({seat: z.number().int().min(0).max(20), idea: z.string(), form: z.enum(['tap', 'words']), format: z.string(), other: z.string().optional(), fact: z.boolean().optional(), wrong: z.string().max(200).optional()})).max(10).default([]),
  /** no seats: write the one question the next check here would ask first, and keep it ready */
  chamber: z.boolean().optional(),
  /** with chamber: every question of a kept test made on this whiteboard (madeTests.ts nextSeats) */
  kept: z.boolean().optional(),
  spares: z.array(z.object({idea: z.string(), form: z.enum(['tap', 'words']), format: z.string()})).max(10).default([]),
});

// POST /check/write {boardId, run?, seats, spares?} -> {seats: [{seat, ok}], calls, ms}. Writes and checks the item for
// each seat of a check, each on its own, and stores each the moment it is settled; the page reads them through checks.run. With no run it writes one
// item to keep ready for the next check.
//   A seat with a ready item takes it with no call. A seat whose idea has no passage of his source is not asked.
//   A draft that fails gets one rewrite with the failure named, and every check runs again. A second failure drops
//   the idea and a spare takes its seat. Nothing passes: the seat is dropped, and the check is shorter.
export async function write({ctx, userId, creds, body, say = sayWith(creds)}: {ctx: ActionCtx; userId: Id<'users'>; creds: Creds; body: unknown; say?: Say}) {
  const b = Body.safeParse(body);
  if (!b.success) throw new AiError(400, 'Bad request.');
  if (b.data.chamber) {
    const where = {userId, boardId: b.data.boardId as Id<'whiteboards'>};
    const next = b.data.kept ? await ctx.runQuery(internal.madeTests.nextSeats, where) : [await ctx.runQuery(internal.checks.nextUp, where)].filter(s => s !== null);
    if (!next.length) return {seats: [], calls: {writer: 0, reader: 0, grade: 0}, ms: 0};
    b.data.seats = next.map((s, k) => ({seat: k, ...s})); b.data.run = undefined;
  }
  if (!b.data.seats.length) throw new AiError(400, 'Bad request.');
  const t0 = Date.now(), boardId = b.data.boardId as Id<'whiteboards'>, run = b.data.run;
  const tallyOf = (): Tally => ({writer: 0, reader: 0, grade: 0, t: {writer: 0, reader: 0, grade: 0}}), tallies: Tally[] = [];
  const all: Job[] = await ctx.runQuery(internal.checks.jobs, {userId, boardId, ...(run && {run}), seats: [...b.data.seats, ...b.data.spares.map((s, k) => ({...s, seat: 100 + k, spare: true}))]});
  const main = all.filter(j => !j.spare), spare = all.filter(j => j.spare && j.passage && !j.ready);
  const done = new Set<number>(), stems: string[] = [];
  const put = (rows: Out[], tally: Tally, from: number) => (rows.length ? ctx.runMutation(internal.checks.putItems, {userId, boardId, ...(run && {run}), source: b.data.source, ...(b.data.tag && {tag: b.data.tag}),
    calls: {writer: tally.writer, reader: tally.reader, grade: tally.grade}, t: tally.t, ms: Date.now() - from, rows: run ? rows : rows.filter(r => r.state !== 'dropped')}) : Promise.resolve(null));
  // (a question too close to one kept before it is rewritten like any other that fails)
  const distinct = (r: {item: Item} | {draft: unknown; why: string; rule: string}) =>
    ('item' in r && stems.some(s => overlap(r.item.stem, s) >= 0.6) ? {draft: r.item, why: 'too close to a question already asked', rule: 'L9'} : r);
  // Each seat is its own chain, all at once (the bridge runs four at a time): draft, one rewrite if it fails, then a
  // spare idea, and it is saved the moment it is settled. So the first question is on the page as soon as the quickest
  // seat is written, and a seat that needs a rewrite holds up no other.
  const chain = async (j: Job) => {
    const tally = tallyOf(), from = Date.now(), rows: Out[] = [];
    tallies.push(tally);
    const keep = (job: Job, item: Item) => { const {text: _t, ...p} = job.passage!; rows.push({seat: j.seat, nodeId: job.idea.id, state: 'ready', item, passage: {...p, text: ''}}); stems.push(item.stem); done.add(j.seat); };
    const reject = (job: Job, r: {why: string; rule: string}) => rows.push({seat: j.seat, nodeId: job.idea.id, state: 'rejected', fails: [r.rule, r.why.slice(0, 300)]});
    let redo: {draft: unknown; why: string} | undefined;
    for (let round = 0; round < 2; round++) {
      const r = distinct((await pass(creds, [j], tally, new Map(redo ? [[j.seat, redo]] : []), stems, say)).get(j.seat)!);
      if ('item' in r) { keep(j, r.item); break; }
      reject(j, r); redo = r;
      // (a writer that says the passage cannot carry a question is believed: no rewrite)
      if (r.rule === 'skip') break;
    }
    // still empty: the next spare idea takes the seat, one try
    const s = done.has(j.seat) ? undefined : spare.shift();
    if (s) {
      const sub = {...s, seat: j.seat}, r = distinct((await pass(creds, [sub], tally, new Map(), stems, say)).get(j.seat)!);
      if ('item' in r) keep(sub, r.item); else reject(sub, r);
    }
    if (!done.has(j.seat)) rows.push({seat: j.seat, nodeId: j.idea.id, state: 'dropped'});
    await put(rows, tally, from);
  };
  const first: Out[] = [];
  for (const j of main) if (j.ready) { first.push({seat: j.seat, nodeId: j.idea.id, state: 'ready', claim: j.ready}); done.add(j.seat); }
  for (const j of main) if (!j.ready && !j.passage) first.push({seat: j.seat, nodeId: j.idea.id, state: 'dropped'});
  for (const s of b.data.seats) if (!main.some(j => j.seat === s.seat)) first.push({seat: s.seat, nodeId: s.idea, state: 'dropped'});
  await put(first, tallyOf(), t0);
  await Promise.all(main.filter(j => !j.ready && j.passage).map(chain));
  const ms = Date.now() - t0, tally = tallies.reduce((a, x) => ({writer: a.writer + x.writer, reader: a.reader + x.reader, grade: a.grade + x.grade, t: {writer: a.t.writer + x.t.writer, reader: a.t.reader + x.t.reader, grade: a.t.grade + x.t.grade}}), tallyOf());
  return {seats: b.data.seats.map(s => ({seat: s.seat, ok: done.has(s.seat)})), calls: tally, ms};
}

const GradeBody = z.object({id: z.string(), answer: z.string().min(1).max(4000), ms: z.number().optional(), open: z.boolean().optional()});

// POST /check/grade {id, answer} -> {result}. One typed answer against the stored key: the grader proposes a hit per
// point with his words for it, code checks the words are in his answer and computes the verdict. A reply that cannot
// be trusted is "I can't tell" and nothing is recorded. One grader run.
export async function grade({ctx, userId, creds, body}: {ctx: ActionCtx; userId: Id<'users'>; creds: Creds; body: unknown}) {
  const b = GradeBody.safeParse(body);
  if (!b.success) throw new AiError(400, 'Bad request.');
  const row = await ctx.runQuery(internal.checks.itemFor, {userId, id: b.data.id});
  if (!row || row.item.form !== 'words' || !row.item.points?.length) throw new AiError(404, 'That question has no typed answer to grade.');
  if (row.answer) return {result: row.answer.result};
  const said = b.data.answer.trim();
  const [g] = await gradeAnswers(creds, {stem: row.item.stem, model: row.item.model, points: row.item.points.map(p => p.text), examples: row.item.examples}, [said]);
  const v = verdictOf(g), result = g.cant ? 'cant' as const : v.result;
  const ans = await ctx.runMutation(internal.checks.saveGrade, {userId, id: b.data.id as Id<'checkItems'>, said, result, contra: !g.cant && v.contra, graded: g, ...(b.data.ms !== undefined && {ms: b.data.ms}), ...(b.data.open !== undefined && {open: b.data.open})});
  return {result: ans?.result ?? result};
}
