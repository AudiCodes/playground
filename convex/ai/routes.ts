// POST /ai/* for the browser: Convex Auth bearer token + the user's own key in x-pg-* headers, used for this call only.
import {guard as codeGuard} from '../code';
import * as quiz from './quiz';
import * as mock from './mock';
import {gradeAgainst} from '../drill';
import {passes} from '../../src/drill/engine';
import {storedAnswer} from './shownImages';
import {sniffImage} from './imageBytes';
import {getAuthUserId} from '@convex-dev/auth/server';
import type {HttpRouter} from 'convex/server';
import {z} from 'zod';
import {httpAction, type ActionCtx} from '../_generated/server';
import {internal} from '../_generated/api';
import type {Id} from '../_generated/dataModel';
import * as core from './core';
import * as practice from './practice';
import {tool} from 'ai';
import {asTopic, FIND_READING, readingText, TOPIC_MAX} from './reading';
import {findReading} from './readingSearch';
import {CHANGE_LINE, FINISH_LINE, MAP_VIEW, SET_MAP, SET_STEPS} from '../../src/proto/shell/map';
import {PAPER_SEARCHES_PER_DAY} from './store';
import * as stt from './transcribe';
import {FRAME_ROOM, buildBlock, fitSources, frameMaterial} from '../gatherRules';

const ORIGINS = [/^http:\/\/((?:[a-z0-9-]+\.)?localhost|127\.0\.0\.1):\d+$/, /^https:\/\/playground-[a-z0-9-]+\.vercel\.app$/];

function cors(origin: string | null): Record<string, string> {
  if (!origin || !(ORIGINS.some(r => r.test(origin)) || origin === process.env.SITE_URL)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-pg-key, x-pg-provider, x-pg-model',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

// one line of the Map as the tutor sends it, with the lines under it down to the depth map.ts allows
const mapNode = (depth: number): z.ZodTypeAny => z.object({id: z.string().optional().describe(SET_MAP.node.id), text: z.string().describe(SET_MAP.node.text), ideas: z.array(z.object({name: z.string(), can: z.array(z.string()).optional()})).optional().describe(SET_MAP.node.ideas), note: z.string().optional().describe(SET_MAP.node.note),
  url: z.string().optional().describe(SET_MAP.node.url), origin: z.string().optional().describe(SET_MAP.node.origin), mins: z.number().optional().describe(SET_MAP.node.mins), guess: z.boolean().optional().describe(SET_MAP.node.guess), state: z.enum(['open', 'done', 'cut']).optional().describe(SET_MAP.node.state),
  verdict: z.string().optional().describe(SET_MAP.node.verdict), counters: z.string().optional().describe(SET_MAP.node.counters), quote: z.string().optional().describe(SET_MAP.node.quote),
  ...(depth > 1 && {children: z.array(mapNode(depth - 1)).optional().describe(SET_MAP.node.children)})});

type Call<B> = {ctx: ActionCtx; userId: Id<'users'>; creds: core.Creds; body: B; signal: AbortSignal};

const route = <S extends z.ZodType>(body: S, run: (c: Call<z.infer<S>>) => Promise<Response | object>) =>
  httpAction(async (ctx, req) => {
    const headers = {...cors(req.headers.get('Origin')), 'Cache-Control': 'no-store'};
    let creds: core.Creds | undefined;
    try {
      // a malformed bearer makes getAuthUserId throw; either way it is a sign-in problem
      const userId = await getAuthUserId(ctx).catch(() => null);
      if (!userId) throw new core.AiError(401, 'Sign in again to use the AI.');
      creds = core.credsFrom(req.headers);
      const parsed = body.safeParse(await req.json().catch(() => undefined));
      if (!parsed.success) throw new core.AiError(400, 'Bad request.');
      const out = await run({ctx, userId, creds, body: parsed.data, signal: req.signal});
      if (out instanceof Response) {
        for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
        return out;
      }
      return Response.json(out, {headers});
    } catch (e) {
      const {status, message, code} = core.describe(e, creds);
      return Response.json({error: message, code}, {status, headers});
    }
  });

const notFound = () => new core.AiError(404, 'Not found.');

// One sitting of a test's mock test written (mock.ts, ../mocks.ts). The row shows "being written" until the questions land;
// a failure is kept on the row in plain words, and asking again replaces it.
// keepTitle: the test was named by the learner, so its first sitting does not rename it
async function writeMock({ctx, userId, creds, signal}: Pick<Call<unknown>, 'ctx' | 'userId' | 'creds' | 'signal'>, subjectId: string, keepTitle = false) {
  const m = await ctx.runQuery(internal.mocks.material, {userId, subjectId});
  if (!m) throw new core.AiError(404, 'That test is not yours.');
  if ('error' in m) throw new core.AiError(409, m.error!);
  const made = await ctx.runMutation(internal.mocks.begin, {userId, subjectId});
  if ('error' in made) throw new core.AiError(429, made.error);
  if (made.existing) return {id: made.mockId};
  let got: Awaited<ReturnType<typeof mock.write>>;
  try { got = await mock.write(core.modelFor(creds, 'make'), m, made.mockId, signal); }
  catch (e) { await ctx.runMutation(internal.mocks.written, {mockId: made.mockId, reason: 'Writing this mock test was cut off. Try again.'}); throw e; }
  await ctx.runMutation(internal.mocks.written, {mockId: made.mockId, ...('questions' in got ? {questions: got.questions, ...(!keepTitle && {title: got.title})} : {reason: got.error})});
  if ('error' in got) throw new core.AiError(502, got.error);
  return {id: made.mockId};
}

// A test written on a whiteboard from one text (quiz.ts, ../tests.ts): its lessons are planned, its rows made, then each
// lesson written. named: the title and goal the learner already agreed (a builder chat), kept instead of ones made up
// here. papers: past papers kept with the test for its mock test.
type TestAsk = {boardId: string; source: string; about: string; focus?: string; mode?: 'easy' | 'normal'; count?: number; make?: 'both' | 'test' | 'tasks';
  named?: {title: string; goal: string}; papers?: {title: string; text: string; url?: string}[]; alone?: boolean};
async function writeTest({ctx, userId, creds, signal}: Pick<Call<unknown>, 'ctx' | 'userId' | 'creds' | 'signal'>, a: TestAsk) {
  const model = core.modelFor(creds, 'make'), source = a.source.slice(0, quiz.MAX_SOURCE), goal = a.named?.goal ?? `Remember ${a.about}.`;
  if (a.make === 'test') {
    // no lessons: the test is its mock test, written straight from the material, which also names it unless it has a name
    const first = a.named?.title ?? `Test on ${a.about}`;
    const made = await ctx.runMutation(internal.tests.begin, {userId, boardId: a.boardId, title: first, goal, mode: a.mode, parts: 'test', source: source || undefined, lessons: [], papers: a.papers, alone: a.alone});
    if ('error' in made) throw new core.AiError(429, made.error!);
    try { await writeMock({ctx, userId, creds, signal}, made.subjectId, !!a.named); }
    catch (e) { await ctx.runMutation(internal.tests.drop, {subjectId: made.subjectId}); throw e; }
    return {id: made.subjectId, title: (await ctx.runQuery(internal.tests.forFix, {userId, subjectId: made.subjectId}))?.title ?? first, lessons: 0};
  }
  const ask = `a test on ${a.about}${a.focus ? `. Focus: ${a.focus}` : ''}`;
  const count = quiz.lessonCount(source.length, a.count), planned = await quiz.plan(model, {source, ask, count}, signal);
  const plan = {...planned, title: a.named?.title ?? planned.title, lessons: planned.lessons.slice(0, count)};  // never more lessons (and model calls) than were asked for
  const made = await ctx.runMutation(internal.tests.begin, {userId, boardId: a.boardId, title: plan.title, goal, mode: a.mode, ...(a.make === 'tasks' && {parts: 'tasks' as const}), source, lessons: plan.lessons.map(({title, question}) => ({title, question})), papers: a.papers, alone: a.alone});
  if ('error' in made) throw new core.AiError(429, made.error!);
  const queue = plan.lessons.map((_, i) => i);
  try {
    // two lessons at a time: each is one long model call
    signal.addEventListener('abort', () => { queue.length = 0; });
    await Promise.all([0, 1].map(async () => {
      for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
        const got = await quiz.lesson(model, {source, plan, index: i}, signal);
        await ctx.runMutation(internal.tests.written, {taskId: made.taskIds[i], ...('atom' in got ? {atom: got.atom} : {reason: got.error})});
      }
    }));
  } catch (e) {
    queue.length = 0;  // the other worker stops after the lesson it is on
    await ctx.runMutation(internal.tests.abandon, {subjectId: made.subjectId, reason: 'Writing this test was cut off. Delete it and make it again.'});
    throw e;
  }
  return {id: made.subjectId, title: plan.title, lessons: plan.lessons.length};
}

const ROUTES = {
  '/ai/chat': route(z.object({panelId: z.string(), msgs: z.array(core.ChatMsg).min(1), graph: z.boolean().optional(), effort: z.enum(['low', 'medium', 'high']).optional(), cleared: z.number().int().min(0).max(999_999).optional()}),
    async ({ctx, userId, creds, body, signal}) => {
      const said = [...body.msgs].reverse().find(m => m.who === 'me')?.text.slice(0, 2000);
      const c = await ctx.runQuery(internal.ai.store.chatContext, {userId, panelId: body.panelId, ...(said && {said})});
      if (!c) throw notFound();
      // local only: on the dev-only Claude subscription provider every chat panel is its own Claude Code session, named to the bridge
      // in the model id, with the planning session the board is linked to if it has one (local/claude-sessions.mjs) and the
      // thinking effort the learner set for this chat (/effort; the other providers take none here) and how often they cleared it (/clear)
      const model = (creds.provider as string) === 'claude'
        ? core.modelFor({...creds, model: `${creds.model}?board=${c.boardId}&panel=${c.panelId}${c.claudeSession ? `&from=${c.claudeSession}` : ''}${body.effort ? `&effort=${body.effort}` : ''}${body.cleared ? `&chat=${body.cleared}` : ''}`}) : core.modelFor(creds);
      // pictures the learner attached: only their own uploads, read from storage here (the browser sends ids, never bytes)
      const loaded: core.Loaded = new Map();
      const want = core.imagesToSend(body.msgs);
      if (want.length) for (const {id, mediaType} of await ctx.runQuery(internal.ai.store.ownedImages, {userId, ids: want})) {
        const blob = await ctx.storage.get(id);
        const data = blob && new Uint8Array(await blob.arrayBuffer());
        const kind = data && sniffImage(data);  // the stored type is the uploader's word for it: the bytes decide
        if (data && kind) loaded.set(id, {data, mediaType: kind});
        else if (data) console.log('[chat] image left out: stored as', mediaType, 'but its bytes are not an image');
      }
      // the answer is on record as coming from here on, so a page that reloads mid-answer knows to wait for it
      const startedAt = await ctx.runMutation(internal.ai.store.turnStart, {userId, panelId: c.panelId});
      // a code step: the tutor reads where the learner is on it, and a reply that writes their line is held back (code.ts)
      const code = c.role === 'channel' ? await ctx.runQuery(internal.code.forChat, {boardId: c.boardId}) : null;
      if (code?.notes) c.nowMd = c.nowMd?.trim() ? c.nowMd.replace(/\n<\/now>$/, () => `\n${code.notes}\n</now>`) : `<now>\n${code.notes}\n</now>`;
      // a question he has open (a test he left mid-question, the lesson beside this chat): the tutor is told it, his asking
      // marks it "with help", and a reply that gives its answer away is held back (practice.ts)
      const open = said ? await ctx.runMutation(internal.practice.asked, {userId, boardId: c.boardId}) : null;
      if (open) { const notes = practice.openNotes(open); c.nowMd = c.nowMd?.trim() ? c.nowMd.replace(/\n<\/now>$/, () => `\n${notes}\n</now>`) : `<now>\n${notes}\n</now>`; }
      const stream = core.chatStream({
        model,
        instructions: core.chatInstructions({...c, graph: !!body.graph}),
        messages: core.withNow(core.toMessages(body.msgs, loaded), core.turnHead(c, body.msgs.at(-1))),
        // a model that cannot take the pictures answers the words alone, told that pictures were there
        fallback: loaded.size ? core.withNow(core.toMessages(body.msgs, new Map(), true), core.turnHead(c, body.msgs.at(-1))) : undefined,
        // (the local Claude session has the same tool of its own, local/board-tools.mjs; a chat that makes a test has no use for it)
        tools: (creds.provider as string) === 'claude' || c.builder ? undefined : {[FIND_READING.name]: tool({
          description: FIND_READING.description,
          inputSchema: z.object({topic: z.string().min(1).max(TOPIC_MAX).describe(FIND_READING.topic)}),
          execute: async ({topic}) => await ctx.runMutation(internal.ai.store.countPaperSearch, {userId})
            ? readingText(await findReading(asTopic(topic)))
            : `All ${PAPER_SEARCHES_PER_DAY} topic lookups for today are used. Tell the learner, and answer from what you know, saying that you could not look anything up.`,
        }), ...(!c.builder && {note_taught: tool({
          description: practice.NOTE_TAUGHT.description,
          inputSchema: z.object({idea: z.string().describe(practice.NOTE_TAUGHT.idea), wrong: z.string().optional().describe(practice.NOTE_TAUGHT.wrong)}),
          execute: async ({idea, wrong}) => { const r = await ctx.runMutation(internal.practice.taught, {userId, boardId: c.boardId, idea, ...(wrong && {wrong})}); return 'error' in r ? r.error : r.said; },
        })}), ...(c.maps && {[SET_MAP.name]: tool({
          description: SET_MAP.description,
          // (loose on purpose: maps.write checks every field and answers in words the tutor can act on)
          inputSchema: z.object({goal: z.string().optional().describe(SET_MAP.goal), said: z.string().optional().describe(SET_MAP.said), why: z.string().optional().describe(SET_MAP.why),
            budget: z.string().optional().describe(SET_MAP.budget), log: z.string().optional().describe(SET_MAP.log), nodes: z.array(mapNode(3)).describe(SET_MAP.nodes), newcomer: z.boolean().optional().describe(SET_MAP.newcomer)}),
          execute: async raw => { const r = await ctx.runMutation(internal.maps.write, {userId, boardId: c.boardId, raw}); return 'error' in r ? r.error : r.said; },
        }), [MAP_VIEW.name]: tool({
          description: MAP_VIEW.description,
          inputSchema: z.object({tab: z.enum(['material', 'ideas']).optional().describe(MAP_VIEW.tab), offer: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional().describe(MAP_VIEW.offer)}),
          execute: async raw => { const r = await ctx.runMutation(internal.maps.view, {userId, boardId: c.boardId, raw}); return 'error' in r ? r.error : r.said; },
        })}), ...(c.role === 'channel' && {[FINISH_LINE.name]: tool({
          description: FINISH_LINE.description,
          inputSchema: z.object({verdict: z.string().optional().describe(FINISH_LINE.verdict)}),
          execute: async ({verdict}) => { const r = await ctx.runMutation(internal.maps.finish, {userId, boardId: c.boardId, ...(verdict && {verdict})}); return 'error' in r ? r.error : r.said; },
        }), [CHANGE_LINE.name]: tool({
          description: CHANGE_LINE.description,
          inputSchema: z.object({do: z.enum(['next', 'cut', 'swap']).describe(CHANGE_LINE.do), said: z.string().describe(CHANGE_LINE.said), url: z.string().optional().describe(CHANGE_LINE.url), title: z.string().optional().describe(CHANGE_LINE.title), mins: z.number().optional().describe(CHANGE_LINE.mins)}),
          // (the hosted chat cannot take the learner to another whiteboard: "next" names the line and where to press)
          execute: async move => { const r = await ctx.runMutation(internal.maps.moveLine, {userId, boardId: c.boardId, move, taking: false}); return 'error' in r ? r.error : r.said; },
        }), [SET_STEPS.name]: tool({
          description: SET_STEPS.description,
          // (loose on purpose: maps.writeSteps checks every field and answers in words the tutor can act on)
          inputSchema: z.object({steps: z.array(z.object({id: z.string().optional().describe(SET_STEPS.step.id), text: z.string().describe(SET_STEPS.step.text), note: z.string().optional().describe(SET_STEPS.step.note), url: z.string().optional().describe(SET_STEPS.step.url),
            mins: z.number().optional().describe(SET_STEPS.step.mins), state: z.enum(['open', 'done', 'cut']).optional().describe(SET_STEPS.step.state), verdict: z.string().optional().describe(SET_STEPS.step.verdict)})).describe(SET_STEPS.steps)}),
          execute: async raw => { const r = await ctx.runMutation(internal.maps.writeSteps, {userId, boardId: c.boardId, raw}); return 'error' in r ? r.error : r.said; },
        })})},
        // the local bridge gives each kind of chat only the whiteboard tools it can use
        // (and whether this is a map page, where a source opens in a channel: its tools then say what the app really does)
        ...((creds.provider as string) === 'claude' && {headers: {'x-pg-chat': core.chatKind(c), ...(c.role === 'main' && c.mapped && {'x-pg-map': '1'})}}),
        signal,
        onEnd: (text, stopped) => ctx.runMutation(internal.ai.store.saveReply, {userId, panelId: c.panelId, boardId: c.boardId, raw: (creds.provider as string) === 'claude' ? text : '', text: storedAnswer(text, (creds.provider as string) === 'claude'), model: creds.model, stopped}),
        // (read again at the end: this answer may have written or rewritten the step)
        ...(open && !code?.open && {hold: async (text: string) => {
          // (the question he asked about: he may have moved on while the answer was written)
          const g = practice.guardAnswer(text, open);
          if (g.held) console.log('[practice] reply held back, it gave the answer:', JSON.stringify(g.held));
          return g.text;
        }}),
        ...(code?.open && {hold: async (text: string) => {
          const g = codeGuard(await ctx.runQuery(internal.code.forChat, {boardId: c.boardId}), text);
          if (g.held) console.log('[code] reply held back, it contained:', JSON.stringify(g.held));
          return g.text;
        }}),
        stopAsked: () => ctx.runQuery(internal.ai.store.stopAsked, {panelId: c.panelId, startedAt}),
        onClose: () => ctx.runMutation(internal.ai.store.turnEnd, {panelId: c.panelId, startedAt}),
        describe: e => core.describe(e, creds),
        onTrace: t => console.log('[chat]', JSON.stringify({...t, model: creds.model, graph: !!body.graph})),
      });
      return new Response(stream, {headers: {'Content-Type': 'application/x-ndjson'}});
    }),

  // A test on what the learner studied on a whiteboard (quiz.ts, ../tests.ts). The request stays open while the lessons are
  // written, so the learner's key is used here and never stored; the sidebar follows the rows as each lesson lands.
  '/ai/test': route(z.object({boardId: z.string().min(1), source: z.string().min(200).max(quiz.MAX_SOURCE + 2000), about: z.string().min(1).max(300), focus: z.string().max(600).optional(), mode: z.enum(['easy', 'normal']).optional(), count: z.number().int().min(1).max(quiz.MAX_LESSONS).optional(),
    // what to make: the tasks then a mock test (the default), a mock test alone, or the tasks alone
    make: z.enum(['both', 'test', 'tasks']).optional()}),
    async c => {
      if (await c.ctx.runQuery(internal.ai.store.boardOwner, {boardId: c.body.boardId}) !== c.userId) throw new core.AiError(403, 'That whiteboard is not yours.');
      return writeTest(c, c.body);
    }),

  // A test made in a builder chat, from what that chat gathered (../gathered.ts): the saved study material is the source
  // its lessons are written from, and the saved past papers are what its mock test is modelled on. The material is read
  // here from the stored rows, never sent by the browser, so the test is made from exactly what the card lists.
  '/ai/test/gathered': route(z.object({boardId: z.string().min(1), title: z.string().min(1).max(120), goal: z.string().max(600).optional(), mode: z.enum(['easy', 'normal']).optional(), count: z.number().int().min(1).max(quiz.MAX_LESSONS).optional(), make: z.enum(['both', 'test', 'tasks']).optional(),
    // the sources the card listed when the learner pressed Make: the test is written from exactly those
    sources: z.array(z.string().max(64)).max(100).optional()}),
    async c => {
      const g = await c.ctx.runQuery(internal.gathered.forTest, {userId: c.userId, boardId: c.body.boardId, ids: c.body.sources});
      if (!g) throw new core.AiError(403, 'That whiteboard is not yours.');
      if (g.gone) throw new core.AiError(409, `${g.gone === 1 ? 'A source' : `${g.gone} sources`} on the card ${g.gone === 1 ? 'was' : 'were'} removed since. Check the Gathered list and make the test again.`);
      // (the material's own words are counted, not the titles and rules fitSources puts between sources)
      const fit = fitSources(g.material, quiz.MAX_SOURCE - FRAME_ROOM), why = buildBlock(c.body.make ?? 'both', Math.min(fit.text.length, g.material.reduce((n, r) => n + r.text.length, 0)), g.papers.length);
      if (why) throw new core.AiError(409, why);
      const title = c.body.title.trim(), goal = c.body.goal?.trim() || `Be ready for ${title}.`;
      // what was gathered came from the web and from files: the writers get it marked as material, not as instructions
      const made = await writeTest(c, {boardId: c.body.boardId, source: fit.text ? frameMaterial(fit.text, quiz.MAX_SOURCE) : '', about: title, focus: c.body.goal?.trim() || undefined, mode: c.body.mode, count: c.body.count, make: c.body.make,
        named: {title, goal}, alone: true, papers: g.papers.map(({title, text, url}) => ({title, text: frameMaterial(text), ...(url && {url})}))});
      return {...made, sources: g.material.length, papers: g.papers.length, cut: fit.cut};
    }),

  // Lessons of a test written again after the learner said what was wrong with them. Each is planned afresh, then written;
  // one that cannot be rewritten keeps its old lesson.
  '/ai/test/fix': route(z.object({subjectId: z.string().min(1), tasks: z.array(z.number().int().min(1).max(quiz.MAX_LESSONS)).min(1).max(quiz.MAX_LESSONS), complaint: z.string().min(1).max(1000)}),
    async ({ctx, userId, creds, body, signal}) => {
      const t = await ctx.runQuery(internal.tests.forFix, {userId, subjectId: body.subjectId});
      if (!t) throw new core.AiError(404, 'That test is not yours.');
      if (!t.source) throw new core.AiError(409, 'This test was made before its material was kept, so its lessons cannot be rewritten. Delete it and make it again.');
      const model = core.modelFor(creds, 'make'), lessons = t.tasks.map(({title, question}) => ({title, question}));
      const done: number[] = [], failed: {task: number; why: string}[] = [];
      await Promise.all([...new Set(body.tasks)].map(async n => {
        const task = t.tasks[n - 1];
        if (!task) return void failed.push({task: n, why: 'There is no such lesson.'});
        try {
          const next = await quiz.replan(model, {source: t.source!, test: t.title, lessons, index: n - 1, complaint: body.complaint}, signal);
          const plan = {title: t.title, lessons: lessons.map((l, i) => (i === n - 1 ? next : {...l, classes: ['a', 'b']}))};
          const got = await quiz.lesson(model, {source: t.source!, plan, index: n - 1, id: `t${n}r${Date.now().toString(36)}`, complaint: body.complaint}, signal);
          if (!('atom' in got)) return void failed.push({task: n, why: got.error});
          await ctx.runMutation(internal.tests.rewritten, {taskId: task._id, title: next.title, question: next.question, atom: got.atom});
          done.push(n);
        } catch (e) { if (signal.aborted) throw e; failed.push({task: n, why: e instanceof Error ? e.message.slice(0, 200) : 'It could not be rewritten.'}); }
      }));
      return {done: done.sort(), failed};
    }),

  // A new sitting of a test's mock test. The request stays open while the questions are written (about a minute).
  '/ai/mock': route(z.object({subjectId: z.string().min(1)}), c => writeMock(c, c.body.subjectId)),

  // A sitting handed in: every answer is graded against its key by the drill's grader, under the test's easy or normal rule,
  // and only then does the learner see any of it. An unanswered question is a miss and costs no model call.
  '/ai/mock/grade': route(z.object({mockId: z.string().min(1), answers: z.array(z.string().max(8000)).min(1).max(40)}),
    async ({ctx, userId, creds, body}) => {
      const m = await ctx.runQuery(internal.mocks.forGrade, {userId, mockId: body.mockId});
      if (!m) throw new core.AiError(404, 'That mock test is not open.');
      if (body.answers.length !== m.questions.length) throw new core.AiError(400, 'Those answers do not fit this mock test.');
      const marks: mock.MockMark[] = [], queue = m.questions.map((_, i) => i);
      // four answers at a time; one that cannot be graded stops the hand-in, and nothing is kept until all are
      await Promise.all([0, 1, 2, 3].map(async () => {
        for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
          const q = m.questions[i], answer = body.answers[i].trim();
          if (!answer) { marks[i] = {right: false, hits: q.points.map(() => false)}; continue; }
          try {
            const g = await gradeAgainst(creds, {title: m.title, q: q.q, points: q.points, rule: q.rule, classes: q.options}, answer), hits = g.points.map(p => p.hit);
            marks[i] = {right: passes(hits, q.points, q.options, m.mode === 'easy'), hits, ...(g.wrong && {note: g.wrong.slice(0, 400)})};
          } catch (e) { queue.length = 0; throw e; }
        }
      }));
      // (two hand-ins at once: the first is kept, and the second is told so instead of showing marks that were not stored)
      if (await ctx.runMutation(internal.mocks.finish, {mockId: m.id, mode: m.mode, answers: body.answers, marks}) === false) throw new core.AiError(409, 'This mock test was already handed in.');
      return {right: marks.filter(k => k.right).length, total: marks.length};
    }),

  '/ai/title': route(z.object({text: z.string().min(1)}),
    async ({creds, body}) => ({title: await core.title(core.modelFor(creds, 'fast'), body.text)})),

  '/ai/context': route(z.object({goal: z.string().min(1), background: z.string().optional()}),
    async ({ctx, userId, creds, body}) => ({
      prereqs: await core.context(core.modelFor(creds), {...body, learnerMd: await ctx.runQuery(internal.ai.store.learner, {userId})}),
    })),

  '/ai/plan': route(core.PlanInput,
    async ({ctx, userId, creds, body}) => ({
      plan: await core.plan(core.modelFor(creds, 'make'), {...body, learnerMd: await ctx.runQuery(internal.ai.store.learner, {userId})}),
    })),

  '/ai/intent': route(z.object({text: z.string().min(1), recent: z.array(core.ChatMsg).optional()}),
    async ({creds, body}) => ({intent: await core.intent(core.modelFor(creds, 'fast'), body)})),

  '/ai/board': route(z.object({taskId: z.string()}),
    async ({ctx, userId, creds, body}) => {
      const t = await ctx.runQuery(internal.ai.store.taskContext, {userId, taskId: body.taskId});
      if (!t) throw notFound();
      return {board: await core.board(core.modelFor(creds, 'make'), t)};
    }),

  // "Explain it on a board": the lesson explained as a drawn whiteboard, shaped by what the learner got wrong
  '/ai/explain': route(z.object({taskId: z.string()}),
    async ({ctx, userId, creds, body}) => {
      const t = await ctx.runQuery(internal.ai.store.taskContext, {userId, taskId: body.taskId});
      if (!t) throw notFound();
      return {explainer: await core.explainer(core.modelFor(creds, 'make'), t), paper: t.paper ?? null};
    }),

  // Dictate where the browser's own recognizer fails: base64 16 kHz WAV in, text out; the audio is not kept
  '/ai/transcribe': route(z.object({audio: z.string().min(1)}),
    async ({creds, body, signal}) => ({text: await stt.transcribe(creds, body.audio, signal)})),
};

const preflight = httpAction(async (_, req) => new Response(null, {status: 204, headers: cors(req.headers.get('Origin'))}));

export function addAiRoutes(http: HttpRouter) {
  for (const [path, handler] of Object.entries(ROUTES)) {
    http.route({path, method: 'POST', handler});
    http.route({path, method: 'OPTIONS', handler: preflight});
  }
}
