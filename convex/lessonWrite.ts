// Writing a lesson (lessons.ts stores it). Small direct model calls, never a tutor turn: the writer (prompts/lesson-
// write.md) turns numbered passages of his source into two to four points with their drawings, and code keeps only the
// points whose quote is in the passage they name. The lesson is stored at once so he can start reading, and then each
// point's two questions (the first, and the one asked after a miss) are written and checked by the same writer, rules
// and keyless reader as a check's (checkWrite.ts pass). A question that fails twice is left out, never shown unchecked.
import {z} from 'zod';
import type {ActionCtx} from './_generated/server';
import {internal} from './_generated/api';
import type {Id} from './_generated/dataModel';
import {AiError, fill, parseJson, type Creds} from './ai/core';
import {pass, sayWith, warmWriter, type Say} from './checkWrite';
import type {Job} from './checks';
import type {Item} from './memory/items';
import {passageBlock, pickPassages, readWritten, type Point, type Scope} from './memory/lessons';

const Written = z.object({title: z.string().optional(), points: z.array(z.unknown())});
const Body = z.object({id: z.string()});

/** The writer's brief for this scope. */
export function brief(scope: Scope, sourceTitle: string, ideas: {id: string; name: string; statement: string}[]) {
  const idea = scope.kind === 'idea';
  return {
    scope: idea ? `one idea from ${sourceTitle || 'their source'}: "${scope.idea}". Every point is a part of this one idea, from what it is to how it is used.` : `the whole of ${sourceTitle || 'their source'}, its main ideas in the order the source gives them.`,
    count: idea ? 'two or three' : 'three or four',
    order: idea ? 'Start from what the idea is and end with using it.' : 'Follow the order of the passages: the first point comes from early passages, the last from late ones.',
    ideas: ideas.length ? `The learner's saved ideas from this source (id: name. statement):\n${ideas.slice(0, 20).map(i => `${i.id}: ${i.name}. ${i.statement}`).join('\n')}` : 'The learner has no saved ideas from this source yet: leave "idea" out.',
  };
}

// POST /lesson/write {id} -> {state}. Writes a lesson that is waiting to be written: its points first (stored, so the
// page can start), then its questions. A second request while one is at work changes nothing.
export async function write({ctx, userId, creds, body, say = sayWith(creds)}: {ctx: ActionCtx; userId: Id<'users'>; creds: Creds; body: unknown; say?: Say}) {
  const b = Body.safeParse(body);
  if (!b.success) throw new AiError(400, 'Bad request.');
  const id = b.data.id as Id<'lessons'>;
  const m = await ctx.runQuery(internal.lessons.material, {userId, id});
  if (!m) throw new AiError(404, 'That lesson is gone.');
  if (m.state !== 'writing' && m.state !== 'reading') return {state: m.state};
  const ps = pickPassages(m.passages, m.scope, m.ideaText);
  // (a video opened a moment ago has no captions stored yet: the page asks again shortly)
  if (m.state === 'writing' && !ps.length) return {state: 'writing' as const, wait: m.passages.length ? 'nothing-on-it' : 'no-source'};
  if (!await ctx.runMutation(internal.lessons.claim, {id})) return {state: m.state, wait: 'busy'};
  let stored = false;
  try {
    // (points written by a request that was cut off before its questions: only the questions are written now)
    if (m.state === 'reading') { stored = true; return await questionsFor(ctx, creds, id, m.points, say, 0); }
    // (each point's questions are written side by side once the points are in: the writer's rules are cached meanwhile)
    void warmWriter(say);
    let t0 = Date.now(), calls = 0, got = {title: '', points: [] as Point[], problems: [] as string[]};
    const vars = {...brief(m.scope, m.title, m.ideas), passages: passageBlock(ps)};
    for (let round = 0; round < 2 && got.points.length < 2; round++) {
      calls++;
      const redo = round && got.problems.length ? `\n\nYour last reply was thrown away because: ${got.problems.slice(0, 4).join('; ')}. Write it again and fix exactly that.` : '';
      let raw: unknown = null;
      try { raw = parseJson(await say('chat', fill('lesson-write', vars) + redo), Written); } catch (e) { if (!(e instanceof AiError && e.status === 502)) throw e; got.problems = ['the reply was not the JSON asked for']; continue; }
      got = readWritten(raw, ps, m.ideas);
    }
    if (got.points.length < 2) { await ctx.runMutation(internal.lessons.fail, {id, why: 'No lesson could be written that rests on this source line by line.'}); return {state: 'failed' as const}; }
    const pointsMs = Date.now() - t0;
    await ctx.runMutation(internal.lessons.putPoints, {id, title: got.title, points: got.points, calls, ms: pointsMs});
    stored = true;

    return await questionsFor(ctx, creds, id, got.points, say, calls, pointsMs);
  } catch (e) {
    // (points he may be reading stay: their questions are asked for again by the page)
    if (stored) { await ctx.runMutation(internal.lessons.release, {id}); throw e; }
    await ctx.runMutation(internal.lessons.fail, {id, why: e instanceof AiError ? e.message : 'The lesson could not be written. Try again.'});
    throw e;
  }
}

/** Two questions a point. Each point's pair is one writer call and one reader call (the point's passage is sent once),
 *  all points at once, with one rewrite for a question that fails, and the pair is stored the moment it is settled: the
 *  first point's are ready while he reads it, and no point waits on another's. Points already settled (a request cut
 *  off part way) are not written again. */
export async function questionsFor(ctx: Pick<ActionCtx, 'runMutation'>, creds: Creds, id: Id<'lessons'>, points: Point[], say: Say, calls: number, pointsMs = 0) {
  const t0 = Date.now();
  const tally = {writer: 0, reader: 0, grade: 0, t: {writer: 0, reader: 0, grade: 0}}, stems: string[] = [];
  const near = points.map((p, k) => ({id: p.idea ?? `point-${k + 1}`, name: p.title, statement: p.intro.join(' ').slice(0, 240)}));
  const jobOf = (p: Point, k: number, j: number): Job => ({
    seat: k * 2 + j, form: 'tap' as const, format: j ? 'plain' as const : 'apply' as const,
    idea: {id: near[k].id, name: p.title, statement: near[k].statement, aliases: []},
    passage: {kind: p.from.kind, text: p.passage!, label: p.from.label, ...(p.from.fuzzy && {fuzzy: true})},
    said: [], earlier: [`${p.example.setup} ${p.example.steps.join(' ')}`], near: near.filter((_, x) => x !== k).slice(0, 3),
  });
  await Promise.all(points.map(async (p, k) => {
    if (p.written) return;
    const items = new Map<number, Item>(), redo = new Map<number, {draft: unknown; why: string}>();
    let todo = [0, 1].map(j => jobOf(p, k, j));
    for (let round = 0; round < 2 && todo.length; round++) {
      const out = await pass(creds, todo, tally, redo, stems, say);
      for (const j of todo) { const r = out.get(j.seat); if (r && 'item' in r) { items.set(j.seat, r.item); stems.push(r.item.stem); } else if (r) redo.set(j.seat, r); }
      todo = todo.filter(j => !items.has(j.seat) && (out.get(j.seat) as {rule?: string} | undefined)?.rule !== 'skip');
    }
    await ctx.runMutation(internal.lessons.putPointQuestions, {id, k, questions: [0, 1].flatMap(j => items.get(k * 2 + j) ?? [])});
  }));
  const used = tally.writer + tally.reader + tally.grade;
  await ctx.runMutation(internal.lessons.putQuestions, {id, calls: used, ms: Date.now() - t0});
  return {state: 'ready' as const, calls: calls + used, ms: {points: pointsMs, questions: Date.now() - t0}};
}
