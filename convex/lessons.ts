// A lesson's server half (memory/lessons.ts holds the shape and the player). A lesson lives on the whiteboard of the
// source it was written from: one per scope there, so starting it again resumes it. Writing it is lessonWrite.ts; this
// file stores it, hands it to the page without the keys of what he has not answered, and moves his place. A right
// answer on a point that teaches one of his saved ideas is one `lesson` row in the ledger, which shows the idea once
// and never more (memory/mastery.ts LESSON). A miss in a lesson records nothing: the explanation is the point of it.
import {v} from 'convex/values';
import {internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx} from './_generated/server';
import type {Doc, Id} from './_generated/dataModel';
import {me, mine} from './lib';
import {boardsOf} from './memory/graph';
import type {Item} from './memory/items';
import {papersOn} from './paperText';
import {captionPassages, cleanBack, pagePassages, freshPlace, scopeKey, step, type Act, type Passage, type Place, type Point, type Scope} from './memory/lessons';
import {refreshLearner, syncMastery} from './memory/sync';
import {withHelp} from './ai/practice';
import {cameUp, lessonIdeas, lineIdeasOf, plannedNodes, pointIdeas, thingFor} from './memory/lineNodes';

type Db = QueryCtx['db'];
const scopeV = v.union(v.object({kind: v.literal('idea'), idea: v.string(), nodeId: v.optional(v.string())}), v.object({kind: v.literal('material')}));
type Answer = {pick: number; right: boolean; at: number; help?: true};
const qKey = (k: number, j: number) => `${k}:${j}`;
const questionsOf = (points: Point[]) => points.map(p => p.questions?.length ?? 0);

// Start a lesson on this source, or the one already here for the same scope. A failed one is written again.
export const start = mutation({
  args: {boardId: v.id('whiteboards'), scope: scopeV},
  handler: async (ctx, {boardId, scope}): Promise<{id: Id<'lessons'>; made: boolean}> => {
    const userId = await me(ctx), board = await mine(ctx, boardId), key = scopeKey(scope as Scope);
    const had = (await ctx.db.query('lessons').withIndex('by_board', q => q.eq('boardId', boardId)).collect()).find(l => l.userId === userId && l.key === key);
    if (had) {
      if (had.state === 'failed') await ctx.db.patch(had._id, {state: 'writing', why: undefined, claimedAt: undefined, openedAt: Date.now()});
      else await ctx.db.patch(had._id, {openedAt: Date.now()});
      return {id: had._id, made: had.state === 'failed'};
    }
    const title = scope.kind === 'idea' ? scope.idea.slice(0, 120) : (board.title ?? 'This source');
    return {id: await ctx.db.insert('lessons', {userId, boardId, key, scope, title, state: 'writing', at: Date.now(), openedAt: Date.now()}), made: true};
  },
});

// A lesson on one of his saved ideas, wherever he is (a missed test question lines one up): it runs on the source the
// idea came from, the one he watched first that has a video, else the first. Null when the idea is gone or was never
// saved from a source.
export const forIdea = mutation({
  args: {nodeId: v.string()},
  handler: async (ctx, {nodeId}): Promise<{id: Id<'lessons'>; boardId: Id<'whiteboards'>} | null> => {
    const userId = await me(ctx), nid = ctx.db.normalizeId('nodes', nodeId), node = nid && await ctx.db.get(nid);
    if (!node || node.userId !== userId) return null;
    const boards: Doc<'whiteboards'>[] = [];
    for (const b of boardsOf(node.provenance)) { const id = ctx.db.normalizeId('whiteboards', b), board = id && await ctx.db.get(id); if (board && board.userId === userId) boards.push(board); }
    let at: Doc<'whiteboards'> | undefined;
    for (const b of boards) if ((await ctx.db.query('panels').withIndex('by_board', q => q.eq('boardId', b._id)).collect()).some(p => p.type === 'youtube')) { at = b; break; }
    at ??= boards[0];
    if (!at) return null;
    const scope: Scope = {kind: 'idea', idea: node.name, nodeId: node._id}, key = scopeKey(scope);
    const had = (await ctx.db.query('lessons').withIndex('by_board', q => q.eq('boardId', at!._id)).collect()).find(l => l.userId === userId && l.key === key);
    if (had) { await ctx.db.patch(had._id, {openedAt: Date.now(), ...(had.state === 'failed' && {state: 'writing' as const, why: undefined, claimedAt: undefined})}); return {id: had._id, boardId: at._id}; }
    return {id: await ctx.db.insert('lessons', {userId, boardId: at._id, key, scope, title: node.name.slice(0, 120), state: 'writing', at: Date.now(), openedAt: Date.now()}), boardId: at._id};
  },
});

/** A question as the page sees it: before he answers, the question and choices only. */
export type QuestionView = {stem: string; choices: string[]; answer?: {pick: number; right: boolean; key: number; why: string; because?: string}};
export type PointView = Omit<Point, 'questions' | 'passage'> & {questions: QuestionView[]};
export type LessonView = {id: Id<'lessons'>; boardId: Id<'whiteboards'>; scope: Scope; title: string; state: Doc<'lessons'>['state']; why?: string; points: PointView[]; place: Place | null; scene?: string; said?: {text: string; at: number}; skippedBack?: boolean};

function viewOf(l: Doc<'lessons'>): LessonView {
  const answers = (l.answers ?? {}) as Record<string, Answer>, points = (l.points ?? []) as Point[];
  return {id: l._id, boardId: l.boardId, scope: l.scope as Scope, title: l.title, state: l.state, ...(l.why && {why: l.why}), place: (l.place as Place | undefined) ?? null, ...(l.scene && {scene: l.scene}), ...(l.said && {said: l.said}), ...(l.skippedBack && {skippedBack: true}),
    points: points.map(({questions = [], passage: _p, ...p}, k) => ({...p, questions: questions.map((q, j) => {
      const a = answers[qKey(k, j)], choices = (q.choices ?? []).map(c => c.text);
      return a ? {stem: q.stem, choices, answer: {pick: a.pick, right: a.right, key: q.right ?? -1, why: q.why, ...(!a.right && q.choices?.[a.pick]?.because && {because: q.choices[a.pick].because})}} : {stem: q.stem, choices};
    })}))};
}

export const get = query({
  args: {id: v.id('lessons')},
  handler: async (ctx, {id}): Promise<LessonView | null> => {
    const userId = await me(ctx), l = await ctx.db.get(id);
    return l && l.userId === userId ? viewOf(l) : null;
  },
});

/** The lessons kept on one source, newest first: what the page offers to resume. */
export const onBoard = query({
  args: {boardId: v.id('whiteboards')},
  handler: async (ctx, {boardId}) => {
    const userId = await me(ctx);
    return (await ctx.db.query('lessons').withIndex('by_board', q => q.eq('boardId', boardId)).order('desc').collect()).filter(l => l.userId === userId)
      .map(l => { const place = l.place as Place | undefined; return {id: l._id, key: l.key, title: l.title, state: l.state, points: (l.points as Point[] | undefined)?.length ?? 0, done: place?.done ?? false, through: place?.kps.filter(k => k.status !== 'todo').length ?? 0, openedAt: l.openedAt ?? l.at}; });
  },
});

// One move of the player. A pick is marked here against the stored key, so the key never has to reach the page first.
export const act = mutation({
  args: {id: v.id('lessons'), act: v.any()},
  handler: async (ctx, {id, act: a0}): Promise<LessonView | null> => {
    const userId = await me(ctx), l = await ctx.db.get(id);
    if (!l || l.userId !== userId || !l.points) return null;
    const points = l.points as Point[], qs = questionsOf(points), place = (l.place as Place | undefined) ?? freshPlace(points.length), answers = {...(l.answers ?? {}) as Record<string, Answer>};
    const a = a0 as Act | {t: 'pick'; i: number};
    let next: Place;
    if (a.t === 'pick') {
      const k = place.at, j = place.asked, q = points[k]?.questions?.[j];
      if (place.stage !== 'ask' || !q || !Number.isInteger(a.i) || !q.choices?.[a.i] || answers[qKey(k, j)]) return viewOf(l);
      const right = a.i === q.right, help = withHelp(l.helped?.[qKey(k, j)], Date.now());
      // (a right answer after he asked the chat about this question is kept with help, and lights no mark: practice.ts)
      answers[qKey(k, j)] = {pick: a.i, right, at: Date.now(), ...(help && {help: true as const})};
      next = step(place, {t: 'pick', i: a.i, right}, qs);
      if (right && !help && points[k].idea) await shown(ctx.db, userId, l, points[k], q, `lesson:${l._id}:${k}:${j}`);
    } else if (['go', 'another', 'known', 'jump', 'reset'].includes(a.t)) {
      // (past a point with no question only once its questions are all written: until then the page waits on it)
      if (a.t === 'go' && place.stage === 'ask' && l.state !== 'ready' && !points[place.at]?.written) return viewOf(l);
      next = step(place, a as Act, qs);
      if (a.t === 'reset') { for (const key of Object.keys(answers)) delete answers[key]; }
    } else return viewOf(l);
    await ctx.db.patch(id, {place: next, answers, openedAt: Date.now()});
    if (next.done && !place.done) await finished(ctx, userId, l, points);
    if (a.t === 'pick' && answers[qKey(place.at, place.asked)].right && !answers[qKey(place.at, place.asked)].help && points[place.at].idea) { await syncMastery(ctx, userId); await refreshLearner(ctx, userId); }
    return viewOf({...l, place: next, answers});
  },
});

/** A lesson just finished: what it taught is in the memory now, as having come up on this source, so a test can ask it
 *  straight after with no chat. The line's planned ideas (a lesson on the whole source covers them all) and each
 *  point's idea; a point that teaches none of them is a new idea of its own. */
async function finished(ctx: MutationCtx, userId: Id<'users'>, l: Doc<'lessons'>, points: Point[]) {
  const board = await ctx.db.get(l.boardId);
  if (!board) return;
  const all = (await ctx.db.query('nodes').withIndex('by_user', q => q.eq('userId', userId)).collect()).filter(n => !n.retired);
  const prov = {boardId: l.boardId, messageIds: [`l:${l._id}`], at: Date.now()};
  const scope = l.scope as Scope, lineIdeas = plannedNodes(await lineIdeasOf(ctx.db, board), all);
  if (scope.kind === 'idea') {
    const {ids} = lessonIdeas(points, all), planned = all.filter(n => n._id === scope.nodeId);
    await cameUp(ctx, [...planned, ...all.filter(n => ids.includes(n._id) && !planned.includes(n))], all, prov);
    return;
  }
  // A lesson on the whole source: every point is tied to one idea (a planned one where one is left, else its own), and
  // the lesson keeps which, so a test asks each from the passage it was taught from (checks.ts sourcesOf, "l:").
  const ideaOf = pointIdeas(points, lineIdeas, all);
  for (const [k, p] of points.entries()) if (!ideaOf[k]) ideaOf[k] = await ctx.db.insert('nodes', {userId, name: p.title.slice(0, 80), statement: (p.intro[0] ?? p.title).slice(0, 300), aliases: [], subjectIds: board.subjectId ? [board.subjectId] : [], embedding: [], provenance: [prov]});
  await cameUp(ctx, [...lineIdeas, ...all.filter(n => ideaOf.includes(n._id) && !lineIdeas.includes(n))], all, prov);
  await ctx.db.patch(l._id, {points: points.map((p, k) => ({...p, idea: ideaOf[k]!}))});
}

/** The ledger row for a right answer in a lesson: on the idea the point teaches, weight 0, source lesson. */
async function shown(db: MutationCtx['db'], userId: Id<'users'>, l: Doc<'lessons'>, p: Point, q: Item, itemId: string) {
  const node = db.normalizeId('nodes', p.idea!), n = node && await db.get(node);
  if (!n || n.userId !== userId) return;
  const board = await db.get(l.boardId);
  // (an idea with things shows their marks, not its own: the thing this point teaches takes the row too, so it moves at once)
  const things = await db.query('nodes').withIndex('by_parent', q => q.eq('parentId', n._id)).collect();
  const thing = thingFor([p.title, ...p.intro, q.stem].join(' '), things);
  for (const id of [n._id, ...(thing ? [thing._id] : [])])
    await db.insert('evidence', {userId, nodeId: id, ...(board?.subjectId && {subjectId: board.subjectId}), item: q.stem, source: 'lesson', weight: 0, result: 'right', form: 'tap', graded: 'app', itemId, at: Date.now()});
}

// After the last point: his words, kept with the lesson. Nothing marks them. Only once the lesson is done.
export const sayBack = mutation({
  args: {id: v.id('lessons'), text: v.string()},
  handler: async (ctx, {id, text}) => {
    const userId = await me(ctx), l = await ctx.db.get(id), t = cleanBack(text);
    if (!l || l.userId !== userId || !t || !(l.place as Place | undefined)?.done) return;
    await ctx.db.patch(id, {said: {text: t, at: Date.now()}});
  },
});

// "Skip": the card never comes back for this lesson.
export const skipBack = mutation({
  args: {id: v.id('lessons')},
  handler: async (ctx, {id}) => {
    const userId = await me(ctx), l = await ctx.db.get(id);
    if (l && l.userId === userId && !l.skippedBack) await ctx.db.patch(id, {skippedBack: true});
  },
});

// A lesson run with drawings keeps its sketch board with it.
export const setScene = mutation({
  args: {id: v.id('lessons'), scene: v.string()},
  handler: async (ctx, {id, scene}) => {
    const userId = await me(ctx), l = await ctx.db.get(id);
    if (!l || l.userId !== userId || scene.length > 700_000) return;
    await ctx.db.patch(id, {scene});
  },
});

// ---- what the writer is given, and what it wrote

/** His source on this whiteboard as passages: the captions of its videos and the pages of its papers, else the tutor's own messages there. */
async function passagesOn(db: Db, boardId: Id<'whiteboards'>): Promise<Passage[]> {
  const panels = await db.query('panels').withIndex('by_board', q => q.eq('boardId', boardId)).collect(), out: Passage[] = [];
  for (const p of panels) {
    const st = p.state as {src?: string; title?: string} | undefined;
    if (p.type !== 'youtube' || !st?.src) continue;
    const kept = await db.query('captions').withIndex('by_video', q => q.eq('videoId', st.src!)).first();
    if (kept && !kept.none && kept.cues.length) out.push(...captionPassages({title: st.title || 'the video', cues: kept.cues, auto: kept.auto, videoId: st.src}));
  }
  for (const paper of await papersOn(db, boardId)) out.push(...pagePassages({...paper, panelId: paper.panelId as string | undefined}));
  if (out.length) return out;
  for (const p of panels) {
    if (p.type !== 'chat') continue;
    for (const m of await db.query('messages').withIndex('by_panel', q => q.eq('panelId', p._id)).collect()) {
      if (m.who !== 'ai') continue;
      for (const para of m.text.replace(/```[\s\S]*?```/g, ' ').split(/\n\s*\n/).map(s => s.replace(/[*_#>`]+/g, ' ').replace(/\s+/g, ' ').trim()).filter(s => s.split(' ').length >= 12))
        out.push({id: '', text: para, label: 'the chat', kind: 'chat'});
    }
  }
  return out;
}

export const material = internalQuery({
  args: {userId: v.id('users'), id: v.id('lessons')},
  handler: async (ctx, {userId, id}) => {
    const l = await ctx.db.get(id);
    if (!l || l.userId !== userId) return null;
    const board = await ctx.db.get(l.boardId);
    // (his saved ideas from this source, and the ideas the map plans for its line: a point that teaches one says so, so
    // a right answer on it lands on that idea at once)
    const nodes = (await ctx.db.query('nodes').withIndex('by_user', q => q.eq('userId', userId)).collect()).filter(n => !n.retired);
    const planned = board ? plannedNodes(await lineIdeasOf(ctx.db, board), nodes) : [];
    const ideas = [...planned, ...nodes.filter(n => !n.parentId && boardsOf(n.provenance).includes(l.boardId) && !planned.includes(n))]
      .map(n => ({id: n._id as string, name: n.name, statement: n.statement}));
    const scope = l.scope as Scope, node = scope.kind === 'idea' && scope.nodeId ? ideas.find(i => i.id === scope.nodeId) : undefined;
    return {state: l.state, points: (l.points ?? []) as Point[], scope, title: board?.title ?? '', ideas, ideaText: scope.kind === 'idea' ? [scope.idea, node?.name, node?.statement].filter(Boolean).join(' ') : '', passages: await passagesOn(ctx.db, l.boardId)};
  },
});

const CLAIM_MS = 2 * 60_000;
/** The one writer of a lesson: true when this request may write it now. */
export const claim = internalMutation({
  args: {id: v.id('lessons')},
  handler: async (ctx, {id}) => {
    const l = await ctx.db.get(id);
    if (!l || (l.state !== 'writing' && l.state !== 'reading') || (l.claimedAt && Date.now() - l.claimedAt < CLAIM_MS)) return false;
    await ctx.db.patch(id, {claimedAt: Date.now()});
    return true;
  },
});

export const release = internalMutation({
  args: {id: v.id('lessons')},
  handler: async (ctx, {id}) => { if (await ctx.db.get(id)) await ctx.db.patch(id, {claimedAt: undefined}); },
});

export const putPoints = internalMutation({
  args: {id: v.id('lessons'), title: v.string(), points: v.any(), calls: v.number(), ms: v.number()},
  handler: async (ctx, {id, title, points, calls, ms}) => {
    const l = await ctx.db.get(id);
    // (a late writer whose claim ran out never writes over points he may be reading)
    if (!l || l.state !== 'writing') return;
    const ps = points as Point[];
    await ctx.db.patch(id, {state: 'reading', title: (l.scope as Scope).kind === 'idea' ? l.title : title.slice(0, 120), points: ps, place: freshPlace(ps.length), answers: {}, calls, ms: {points: ms, questions: 0}, claimedAt: Date.now()});
  },
});

// One point's questions, stored the moment they are settled, so he can answer them while later points' are written.
export const putPointQuestions = internalMutation({
  args: {id: v.id('lessons'), k: v.number(), questions: v.array(v.any())},
  handler: async (ctx, {id, k, questions}) => {
    const l = await ctx.db.get(id);
    // (a late writer whose claim ran out never replaces questions he may be answering)
    if (!l?.points || l.state !== 'reading' || (l.points as Point[])[k]?.written) return;
    const points = (l.points as Point[]).map((p, x) => (x === k ? {...p, questions: questions as Item[], written: true as const} : p));
    await ctx.db.patch(id, {points});
  },
});

// Every point's questions are settled: the lesson is ready. (A point no fair question could be written for is still
// taught: its question step says so and moves on.)
export const putQuestions = internalMutation({
  args: {id: v.id('lessons'), calls: v.number(), ms: v.number()},
  handler: async (ctx, {id, calls, ms}) => {
    const l = await ctx.db.get(id);
    if (!l?.points || l.state !== 'reading') return;
    await ctx.db.patch(id, {state: 'ready', calls: (l.calls ?? 0) + calls, ms: {points: l.ms?.points ?? 0, questions: ms}, claimedAt: undefined});
  },
});

export const fail = internalMutation({
  args: {id: v.id('lessons'), why: v.string()},
  handler: async (ctx, {id, why}) => { if (await ctx.db.get(id)) await ctx.db.patch(id, {state: 'failed', why, claimedAt: undefined}); },
});
