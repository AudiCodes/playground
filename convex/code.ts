// Code steps (src/proto/shell/codeStep.ts): a project step he builds in Python in the page. The tutor writes the step
// with set_code_step and the project's goal with set_code_goal (both through /code/* in http.ts, from the local bridge,
// which has run the step's proofs in real Python first). His code, his runs and his help live here; the tutor has no
// write path to any of them.
import {v} from 'convex/values';
import {internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx} from './_generated/server';
import type {Doc, Id} from './_generated/dataModel';
import {me} from './lib';
import {putMap, roleOf, rowOf, usedIn} from './maps';
import {finishLine, nodeOfBoard, type MapNode} from '../src/proto/shell/map';
import {START, apply, clampRung, firstBlank, guardReply, parseStep, proofFailed, proofs, solution, starter, type Event, type Level, type Rung, type Start, type StepDef, type Work} from '../src/proto/shell/codeStep';

type Db = QueryCtx['db'];
const ALL = '*';  // his rung across ideas: where an idea he has not met yet starts

/** Where a whiteboard sits in a project: the project's heading, and the step it was opened for (none in the project's own channel). */
type Place = {main: Doc<'whiteboards'>; project: MapNode; key: string; step?: MapNode; index: number; total: number};
async function placeOf(db: Db, board: Doc<'whiteboards'>): Promise<Place | {error: string}> {
  const where = await roleOf(db, board);
  if (where.role !== 'channel') return {error: 'Code steps live in a project step\'s own channel. Nothing was written.'};
  const row = await rowOf(db, where.head._id), at = row && nodeOfBoard(row.map, board._id);
  if (!at) return {error: 'This channel is not a line of the map. Nothing was written.'};
  // (a line's id is unique within its map only, so a project is named by its main session too)
  if (at.node.project) return {main: where.head, project: at.node, key: `${where.head._id}:${at.node.id}`, index: 0, total: (at.node.children ?? []).filter(c => c.state !== 'cut').length};
  const project = [...at.path].reverse().find(n => n.project);
  if (!project) return {error: 'This line is not a step of a project. Nothing was written.'};
  const steps = (project.children ?? []).filter(c => c.state !== 'cut');
  return {main: where.head, project, key: `${where.head._id}:${project.id}`, step: at.node, index: steps.findIndex(s => s.id === at.node.id) + 1, total: steps.length};
}
const goalOf = (db: Db, userId: Id<'users'>, project: string) => db.query('codeGoals').withIndex('by_project', q => q.eq('userId', userId).eq('project', project)).first();
const levelOf = (db: Db, userId: Id<'users'>, idea: string) => db.query('codeLevels').withIndex('by_idea', q => q.eq('userId', userId).eq('idea', idea.toLowerCase())).first();
const stepOf = (db: Db, boardId: Id<'whiteboards'>) => db.query('codeSteps').withIndex('by_board', q => q.eq('boardId', boardId)).first();

/** Where he starts on an idea: his rung for it, else his rung across ideas, else what the project heard from him, else the fullest. */
async function rungFor(db: Db, userId: Id<'users'>, idea: string, project: string): Promise<Rung> {
  const own = await levelOf(db, userId, idea) ?? await levelOf(db, userId, ALL);
  if (own) return clampRung(own.rung);
  const start = (await goalOf(db, userId, project))?.start as Start | undefined;
  return start ? START[start] : 1;
}
async function keepLevel(ctx: MutationCtx, userId: Id<'users'>, idea: string, lv: Level) {
  for (const key of [idea.toLowerCase(), ALL]) {
    const row = await levelOf(ctx.db, userId, key);
    if (row) await ctx.db.patch(row._id, {rung: lv.rung, clean: lv.clean});
    else await ctx.db.insert('codeLevels', {userId, idea: key, rung: lv.rung, clean: lv.clean});
  }
}

// ---- from the tutor ---------------------------------------------------------------------------------------------------

/** The step, read and checked, with the programs the bridge must run before it is kept (dry), or kept (verified). */
export const setStep = internalMutation({
  args: {userId: v.id('users'), boardId: v.string(), raw: v.any(), results: v.optional(v.any())},
  handler: async (ctx, {userId, boardId, raw, results}): Promise<{said: string} | {error: string} | {proofs: {name: string; code: string; want: string}[]}> => {
    const id = ctx.db.normalizeId('whiteboards', boardId), board = id && await ctx.db.get(id);
    if (!id || !board || board.userId !== userId) return {error: 'That whiteboard is not yours.'};
    const place = await placeOf(ctx.db, board);
    if ('error' in place) return place;
    if (!place.step) return {error: 'This is the project\'s own channel: a code step is written in the step\'s channel, which opens when the learner presses the step. Nothing was written.'};
    const goal = await goalOf(ctx.db, userId, place.key);
    if (!goal) return {error: 'The project has no goal yet. Ask the learner what they want it to do, in their words, and call set_code_goal with it before any code. Nothing was written.'};
    const idea = typeof (raw as {idea?: unknown})?.idea === 'string' ? (raw as {idea: string}).idea.trim().toLowerCase() : '';
    const seen = idea && (await ctx.db.query('codeSteps').withIndex('by_user', q => q.eq('userId', userId)).collect()).some(s => s.boardId !== id && (s.def as StepDef).idea.toLowerCase() === idea);
    const parsed = parseStep(raw, !seen);
    if ('error' in parsed) return {error: `${parsed.error} Nothing was written.`};
    // first call: the programs to run; second call: what they did, judged here
    const want = proofs(parsed.def);
    if (!Array.isArray(results)) return {proofs: want};
    const got = new Map((results as {name?: unknown}[]).map(r => [r?.name, r as Parameters<typeof proofFailed>[1]]));
    const wrong = want.map(p => (got.has(p.name) ? proofFailed(p, {error: got.get(p.name)!.error ?? null, checks: Array.isArray(got.get(p.name)!.checks) ? got.get(p.name)!.checks : []}) : `${p.name} did not run`)).filter(Boolean);
    if (wrong.length) return {error: `Checked in real Python and not kept: ${wrong.join('; ')}. Fix the step and send it again. Nothing was written.`};
    const def = parsed.def, row = await stepOf(ctx.db, id), now = Date.now();
    if (row) {
      // a rewritten step keeps his code when he has typed in it; an untouched starter follows the new step
      // (a rewritten step is a new step: its hints start closed; his rung and his code stay)
      const work = row.work as Work, untouched = work.code === starter(row.def as StepDef, work.rung);
      await ctx.db.patch(row._id, {def, at: now, work: {...work, hints: 0, ran: false, fails: 0, retry: false, passed: false, moved: false, ...(untouched && {code: starter(def, work.rung), rev: (work.rev ?? 0) + 1})}});
    } else {
      const rung = await rungFor(ctx.db, userId, def.idea, place.key);
      const work: Work = {rev: 0, rung, code: starter(def, rung), hints: 0, ran: false, fails: 0, retry: false, passed: false, moved: false};
      await ctx.db.insert('codeSteps', {userId, boardId: id, project: place.key, step: place.step.id, def, work, at: now});
    }
    const rung = row ? (row.work as Work).rung : await rungFor(ctx.db, userId, def.idea, place.key);
    const what = {1: 'everything written but the first slot, which holds his cursor', 2: 'the structure written and every slot blank', 3: 'only your labels, as comments to write under', 4: 'an empty editor'}[rung];
    return {said: `Kept, and checked in real Python: the checks fail on the starter and pass on your solution with both sets of values. The step is on the Code panel beside this chat: the task${def.example && !seen ? ', your worked example' : ''}, the editor (${what}) and the checks, under the goal "${goal.goal}" (step ${place.index} of ${place.total}). In two short lines, say what this step makes and that the task is above the editor. Do not repeat the task word for word, do not write any of the code he writes, and never paste your solution.`};
  },
});

/** The project's goal in his words, and how much help he asked for when the tutor asked (never shown as a level). */
export const setGoal = internalMutation({
  args: {userId: v.id('users'), boardId: v.string(), raw: v.any()},
  handler: async (ctx, {userId, boardId, raw}): Promise<{said: string} | {error: string}> => {
    const id = ctx.db.normalizeId('whiteboards', boardId), board = id && await ctx.db.get(id);
    if (!id || !board || board.userId !== userId) return {error: 'That whiteboard is not yours.'};
    const place = await placeOf(ctx.db, board);
    if ('error' in place) return place;
    const r = (raw && typeof raw === 'object' ? raw : {}) as {goal?: unknown; help?: unknown};
    const goal = typeof r.goal === 'string' ? r.goal.replace(/\s+/g, ' ').trim() : '';
    if (!goal || goal.length > 160) return {error: 'The goal is one sentence of 160 characters at most, in the learner\'s words. Nothing was written.'};
    const help = typeof r.help === 'string' && r.help in START ? r.help as Start : undefined;
    const row = await goalOf(ctx.db, userId, place.key);
    // a step's channel may set a goal the project lacks; changing his goal is the project channel's, or his own by hand
    if (row && place.step) return {error: `The project's goal is already "${row.goal}". It is changed in the project's own channel, or by the learner above the editor. Nothing was written.`};
    if (row) await ctx.db.patch(row._id, {goal, ...(help && {start: help}), at: Date.now()});
    else await ctx.db.insert('codeGoals', {userId, project: place.key, goal, ...(help && {start: help}), at: Date.now()});
    return {said: `Kept. "${goal}" is pinned above the editor in every code step of this project.${help ? '' : ' You did not say how much help they want, so the first step opens with the most written for them, and it adjusts from what they do.'} Do not mention this tool.`};
  },
});

/** For the chat route: the reply guard for a code step still open, and the step's state for the newest message. */
export const forChat = internalQuery({
  args: {boardId: v.string()},
  handler: async (ctx, {boardId}) => {
    const id = ctx.db.normalizeId('whiteboards', boardId), board = id && await ctx.db.get(id), row = id && await stepOf(ctx.db, id);
    if (!row) {
      // a step with no code yet: this answer may write it, so it is held and checked against what it wrote (ai/routes.ts)
      const place = board && await placeOf(ctx.db, board);
      return place && !('error' in place) && place.step ? {def: null, open: true, mine: '', notes: ''} : null;
    }
    const def = row.def as StepDef, w = row.work as Work, last = row.last as Ran | undefined;
    const lines = [
      `Code step: "${def.task}" (idea: ${def.idea}). The learner sees the task, the editor and the checks on the Code panel beside this chat.`,
      `How much is written for them now: ${{1: 'all but one slot', 2: 'the structure, every slot blank', 3: 'an outline of comments', 4: 'nothing'}[w.rung]}. Never name this as a level.`,
      `Their code now:\n\`\`\`python\n${w.code.slice(0, 3000) || '(empty)'}\n\`\`\``,
      last ? `Their last Run: ${last.error ? `stopped: ${last.error}` : 'ran'}; checks: ${last.checks.map(c => `${c.ok ? 'yes' : 'no'} "${c.label}"${c.got ? ` (got ${c.got})` : ''}`).join(', ') || 'none ran'}.` : 'They have not pressed Run yet.',
      `Hints open: ${w.hints} of 4.${w.retry ? ' The step came back on new values after the worked sibling.' : ''}${w.passed ? ' The step passed and is ticked on the map: you may now show your own version beside theirs.' : ' Never write the line they are to write, in any form: explain, ask, point at a line. A reply that contains it is held back.'}`,
    ];
    return {def, open: !w.passed, mine: w.code, notes: lines.join('\n')};
  },
});

// ---- from the page ------------------------------------------------------------------------------------------------------

type Ran = {error: string | null; checks: {label: string; ok: boolean; got: string | null}[]};
const ranShape = v.object({error: v.union(v.string(), v.null()), checks: v.array(v.object({label: v.string(), ok: v.boolean(), got: v.union(v.string(), v.null())}))});

async function ownStep(ctx: QueryCtx, boardId: Id<'whiteboards'>) {
  const userId = await me(ctx), row = await stepOf(ctx.db, boardId);
  if (!row || row.userId !== userId) throw new Error('Not found');
  return row;
}

/** The step as the Code panel draws it, with the code of the steps before it (run first, silently, so his names exist). */
export const step = query({
  args: {boardId: v.id('whiteboards')},
  handler: async (ctx, {boardId}) => {
    const userId = await me(ctx), row = await stepOf(ctx.db, boardId);
    if (!row || row.userId !== userId) return null;
    const board = await ctx.db.get(boardId), place = board && await placeOf(ctx.db, board);
    if (!place || 'error' in place) return null;
    const goal = await goalOf(ctx.db, userId, row.project);
    const def = row.def as StepDef, w = row.work as Work;
    const mine = (await ctx.db.query('codeSteps').withIndex('by_user', q => q.eq('userId', userId)).collect());
    const order = (place.project.children ?? []).filter(c => c.state !== 'cut').map(c => c.id);
    const before = mine.filter(s => s.project === row.project && order.indexOf(s.step) >= 0 && order.indexOf(s.step) < order.indexOf(row.step)).sort((a, b) => order.indexOf(a.step) - order.indexOf(b.step));
    const prelude = before.map(s => { const d = s.def as StepDef, sw = s.work as Work; return `${sw.retry ? d.retry : d.given}\n${sw.passed ? sw.code : solution(d)}`; }).join('\n');
    const metBefore = mine.some(s => s._id !== row._id && s.at < row.at && (s.def as StepDef).idea.toLowerCase() === def.idea.toLowerCase());
    const steps = (place.project.children ?? []).filter(c => c.state !== 'cut'), at = steps.findIndex(c => c.id === row.step);
    const after = steps.slice(at + 1), next = after.find(c => c.state === 'open') ?? null;
    return {next: next && {id: next.id, text: next.text}, def, work: w, last: (row.last ?? null) as Ran | null, before: row.before ?? null, goal: goal?.goal ?? place.project.text, index: place.index, total: place.total,
      exampleOpen: !metBefore && w.rung <= 2, prelude, starter: starter(def, w.rung), blank: firstBlank(starter(def, w.rung))};
  },
});

export const save = mutation({
  args: {boardId: v.id('whiteboards'), code: v.string()},
  handler: async (ctx, {boardId, code}) => {
    const row = await ownStep(ctx, boardId);
    await ctx.db.patch(row._id, {work: {...(row.work as Work), code: code.slice(0, 20_000)}});
  },
});

async function act(ctx: MutationCtx, row: Doc<'codeSteps'>, e: Event) {
  const def = row.def as StepDef, w = row.work as Work;
  const had = await levelOf(ctx.db, row.userId, def.idea), lv = had ?? {rung: w.rung, clean: 0};
  const next = apply(w, {rung: clampRung(lv.rung), clean: lv.clean}, e);
  // (the first thing he does on an idea is kept even when it moves nothing: it is where the next step starts)
  if (!had || next.level.rung !== lv.rung || next.level.clean !== lv.clean) await keepLevel(ctx, row.userId, def.idea, next.level);
  return next.work;
}

/** A Run and what its checks said. A pass ticks the step on the map, with no press of his. */
export const ran = mutation({
  args: {boardId: v.id('whiteboards'), run: ranShape},
  handler: async (ctx, {boardId, run}) => {
    const row = await ownStep(ctx, boardId);
    const ok = !run.error && run.checks.length > 0 && run.checks.every(c => c.ok);
    const was = (row.work as Work).passed, work = await act(ctx, row, {do: 'run', ok});
    await ctx.db.patch(row._id, {work, last: run});
    if (ok && !was) {
      const board = (await ctx.db.get(boardId))!, where = await roleOf(ctx.db, board);
      const map = where.role === 'channel' ? await rowOf(ctx.db, where.head._id) : null;
      const done = map && finishLine(map.map, boardId, undefined, Date.now(), await usedIn(ctx.db, boardId));
      if (map && done && !('error' in done) && done.map !== map.map) await putMap(ctx.db, map, done.map);
    }
    return {passed: work.passed};
  },
});

export const hint = mutation({
  args: {boardId: v.id('whiteboards')},
  handler: async (ctx, {boardId}) => { const row = await ownStep(ctx, boardId); await ctx.db.patch(row._id, {work: await act(ctx, row, {do: 'hint'})}); },
});

/** More help or Less help: a new starter at the next rung. What he had written is kept, one press from coming back. */
export const help = mutation({
  args: {boardId: v.id('whiteboards'), more: v.boolean(), code: v.string()},
  handler: async (ctx, {boardId, more, code}) => {
    const row = await ownStep(ctx, boardId), def = row.def as StepDef, w = row.work as Work;
    if ((more && w.rung === 1) || (!more && w.rung === 4)) return;
    const work = await act(ctx, row, {do: 'help', more});
    const typed = code !== starter(def, w.rung) && code.trim();
    await ctx.db.patch(row._id, {work: {...work, code: starter(def, work.rung), rev: (w.rev ?? 0) + 1}, ...(typed && {before: code.slice(0, 20_000)})});
  },
});

export const restore = mutation({
  args: {boardId: v.id('whiteboards')},
  handler: async (ctx, {boardId}) => {
    const row = await ownStep(ctx, boardId);
    const w = row.work as Work;
    if (row.before) await ctx.db.patch(row._id, {work: {...w, code: row.before, rev: (w.rev ?? 0) + 1}, before: undefined});
  },
});

export const editGoal = mutation({
  args: {boardId: v.id('whiteboards'), goal: v.string()},
  handler: async (ctx, {boardId, goal}) => {
    const row = await ownStep(ctx, boardId), g = await goalOf(ctx.db, row.userId, row.project), text = goal.replace(/\s+/g, ' ').trim().slice(0, 160);
    if (!text) return;
    if (g) await ctx.db.patch(g._id, {goal: text, at: Date.now()});
    else await ctx.db.insert('codeGoals', {userId: row.userId, project: row.project, goal: text, at: Date.now()});
  },
});

/** The guard, run by the chat route on a reply in a code step before it is shown (ai/routes.ts). */
export const guard = (c: {def: StepDef | null; open: boolean; mine: string} | null, text: string) => (c?.def ? guardReply(text, c.def, c.open, c.mine) : {text, held: null});
