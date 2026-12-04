// The drill's reads and its grader. Writes go through api.memory.evidence.append and api.tasks.update.
import {getAuthUserId} from '@convex-dev/auth/server';
import {generateText} from 'ai';
import {v} from 'convex/values';
import {z} from 'zod';
import {httpAction, internalAction, internalQuery, query, type ActionCtx} from './_generated/server';
import {internal} from './_generated/api';
import type {Id} from './_generated/dataModel';
import {AiError, credsFrom, describe, fill, modelFor, parseJson, type Creds} from './ai/core';
import {mine} from './lib';
import {gradeTarget, type Atom} from '../src/drill/engine';

// Every evidence row of one subject, oldest first: the drill replays its state from them.
export const evidence = query({
  args: {subjectId: v.id('subjects')},
  handler: async (ctx, {subjectId}) => {
    const s = await mine(ctx, subjectId);
    const rows = await ctx.db.query('evidence').withIndex('by_user', q => q.eq('userId', s.userId)).collect();
    // (a built test's own rows only ever hold these three results; a check's "partly" and "I don't know" are not its steps)
    return rows.filter(e => e.subjectId === subjectId).sort((a, b) => a.at - b.at)
      .flatMap(({_id, taskId, item, source, weight, result, confidence, thinking, ms, at}) => (result === 'right' || result === 'wrong' || result === 'skip' ? [{_id, taskId, item, source, weight, result, confidence, thinking, ms, at}] : []));
  },
});

export const target = internalQuery({
  args: {userId: v.id('users'), taskId: v.string(), item: v.string()},
  handler: async (ctx, {userId, taskId, item}) => {
    const id = ctx.db.normalizeId('tasks', taskId);
    const task = id && await ctx.db.get(id);
    if (!task || task.userId !== userId || !task.atom) return null;
    const subject = await ctx.db.get(task.subjectId);
    const others = (await ctx.db.query('tasks').withIndex('by_subject', q => q.eq('subjectId', task.subjectId)).collect())
      .map(t => t.atom as Atom | null).filter((a): a is Atom => !!a);
    const t = gradeTarget(task.atom as Atom, item, others);
    return t && {...t, title: subject?.title ?? task.title};
  },
});

const Grade = z.object({hits: z.array(z.boolean()), wrong: z.string().optional()});
const Body = z.object({taskId: z.string(), item: z.string(), answer: z.string().min(1).max(8000)});

type Graded = {points: {point: string; hit: boolean}[]; wrong: string};
type Target = {q: string; points: string[]; rule: string; classes: string[]; title: string} | null;

/** One written answer checked against a key: which points it states, and any false claim in it. The drill and the mock test (ai/routes.ts) both grade with this. */
export async function gradeAgainst(creds: Creds, t: NonNullable<Target>, answer: string): Promise<Graded> {
  const prompt = fill('drill-grade', {
    title: t.title, rule: t.rule, question: t.q, answer, n: String(t.points.length), classes: t.classes.join('; '),
    points: t.points.map((p, i) => `${i + 1}. ${p}`).join('\n'),
  });
  const g = parseJson((await generateText({model: modelFor(creds), prompt, maxRetries: 1})).text, Grade);
  if (g.hits.length !== t.points.length) throw new AiError(502, 'The grader reply was not readable. Try again.');
  return {points: t.points.map((point, i) => ({point, hit: g.hits[i]})), wrong: g.wrong?.trim() ?? ''};
}

async function run(ctx: ActionCtx, userId: Id<'users'>, creds: Creds, body: z.infer<typeof Body>): Promise<Graded> {
  const t: Target = await ctx.runQuery(internal.drill.target, {userId, taskId: body.taskId, item: body.item});
  if (!t) throw new AiError(404, 'That item has no written answer to grade.');
  return gradeAgainst(creds, t, body.answer);
}

// The same grader without HTTP, for `npx convex run` checks on a local deployment. Not reachable from a browser.
// The key comes from the deployment env, never an arg: Convex logs action args.
export const gradeCheck = internalAction({
  args: {userId: v.id('users'), taskId: v.string(), item: v.string(), answer: v.string(), model: v.optional(v.string())},
  handler: (ctx, {userId, model, ...body}): Promise<Graded> =>
    run(ctx, userId, credsFrom(new Headers({'x-pg-provider': 'openrouter', 'x-pg-key': process.env.TEST_OPENROUTER_KEY ?? '', 'x-pg-model': model ?? ''})), body),
});

const ORIGINS = [/^http:\/\/((?:[a-z0-9-]+\.)?localhost|127\.0\.0\.1):\d+$/, /^https:\/\/playground-[a-z0-9-]+\.vercel\.app$/];
function cors(origin: string | null): Record<string, string> {
  if (!origin || !(ORIGINS.some(r => r.test(origin)) || origin === process.env.SITE_URL)) return {};
  return {
    'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-pg-key, x-pg-provider, x-pg-model', 'Access-Control-Max-Age': '86400',
  };
}

// POST /drill/grade {taskId, item, answer} -> {points: [{point, hit}], wrong}. Points come from the stored atom, never the client.
export const grade = httpAction(async (ctx, req) => {
  const headers = {...cors(req.headers.get('Origin')), 'Cache-Control': 'no-store'};
  let creds: Creds | undefined;
  try {
    const userId = await getAuthUserId(ctx).catch(() => null);
    if (!userId) throw new AiError(401, 'Sign in again to grade answers.');
    creds = credsFrom(req.headers);
    const body = Body.safeParse(await req.json().catch(() => undefined));
    if (!body.success) throw new AiError(400, 'Bad request.');
    return Response.json(await run(ctx, userId, creds, body.data), {headers});
  } catch (e) {
    const {status, message, code} = describe(e, creds);
    return Response.json({error: message, code}, {status, headers});
  }
});

export const gradePreflight = httpAction(async (_, req) => new Response(null, {status: 204, headers: cors(req.headers.get('Origin'))}));
