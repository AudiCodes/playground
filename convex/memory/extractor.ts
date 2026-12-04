import {v} from 'convex/values';
import {embedMany} from 'ai';
import {createOpenAI} from '@ai-sdk/openai';
import {internalAction, internalMutation, internalQuery} from '../_generated/server';
import {internal} from '../_generated/api';
import type {Id} from '../_generated/dataModel';
import {modelFor, type Creds} from '../ai/core';
import {activityOf, unread} from './activity';
import {edgeFits, matchByName, mergeNode, misconceptionCandidate, nearestPlanned, normalize, SAME_NODE_SCORE, type Provenance} from './graph';
import {roleOf, rowOf} from '../maps';
import {extractNodes, nameMisconceptions, oldestWindow, rollDigest, type Msg} from './llm';
import {inline} from './markdown';
import {sortInto} from './sorter';
import {refreshLearner, syncMastery} from './sync';
import type {MutationCtx} from '../_generated/server';
import type {Doc} from '../_generated/dataModel';
import {lineIdeasOf, plannedCameUp, plannedNodes} from './lineNodes';

const MAX_MESSAGES = 200;
const creds = {provider: v.union(v.literal('anthropic'), v.literal('openai'), v.literal('openrouter'), v.literal('claude')), key: v.string(), model: v.string()};

// the keys kept per whiteboard: this run's first (everything still on the board), then older ones, so a note edited
// hundreds of times cannot grow the list without end
const MAX_KEYS = 600;

type Ev = {_id: string; result: string; confidence?: number; thinking?: string; item: string; subjectId?: string; misAskedAt?: number};

/** The wrong answers to ask the model to name a misconception for: confident ones with reasoning, of this board's subject,
 *  that no misconception cites yet and that were never asked about (an answer the model left unnamed stays unnamed). */
export const wrongsToAsk = (evidence: Ev[], cited: Set<string>, subjectId?: string) => evidence
  .filter((e) => misconceptionCandidate(e) && !cited.has(e._id) && !e.misAskedAt && (!subjectId || e.subjectId === subjectId))
  .map((e) => ({id: e._id, item: e.item, thinking: e.thinking!}));

/** Which model calls one extraction makes: ideas from what is new on the board, a misconception for each wrong answer not
 *  yet asked about, and the "where you left off" note when there are new messages. Nothing new, no call. */
export const callsFor = (a: {messages: unknown[]; activity: unknown[]; wrongs: unknown[]}) =>
  ({extract: a.messages.length > 0 || a.activity.length > 0, misconceptions: a.wrongs.length > 0, digest: a.messages.length > 0});

export const input = internalQuery({
  args: {userId: v.id('users'), boardId: v.id('whiteboards')},
  handler: async (ctx, {userId, boardId}) => {
    const board = await ctx.db.get(boardId);
    if (!board || board.userId !== userId) throw new Error('Not found');
    const since = board.extractedAt ?? 0;
    const panels = await ctx.db.query('panels').withIndex('by_board', (q) => q.eq('boardId', boardId)).collect();
    const messages = [];
    // (a turn still under way: its question and the answer being written are read on a later run, never half done)
    let began = Infinity;
    for (const p of panels.filter((p) => p.type === 'chat')) {
      for (const t of await ctx.db.query('turns').withIndex('by_panel', (q) => q.eq('panelId', p._id)).collect()) if (Date.now() - t.startedAt < 10 * 60_000) began = Math.min(began, t.startedAt);
    }
    for (const p of panels.filter((p) => p.type === 'chat')) {
      messages.push(...(await ctx.db.query('messages').withIndex('by_panel', (q) => q.eq('panelId', p._id).gt('at', since)).collect()).filter((m) => m.at < began - 60_000));
    }
    const {taken, through} = oldestWindow(messages, MAX_MESSAGES, since);
    const activity = unread(activityOf(panels.map((p) => ({id: p._id, type: p.type, state: p.state}))), board.extractedKeys ?? []);
    const nodes = await ctx.db.query('nodes').withIndex('by_user', (q) => q.eq('userId', userId)).collect();
    const cited = new Set(
      (await ctx.db.query('misconceptions').withIndex('by_user', (q) => q.eq('userId', userId)).collect()).flatMap((m) => m.evidenceIds as string[]),
    );
    const evidence = await ctx.db.query('evidence').withIndex('by_user', (q) => q.eq('userId', userId)).order('desc').take(100);
    const subject = board.subjectId ? await ctx.db.get(board.subjectId) : null;
    const fields = await ctx.db.query('fields').withIndex('by_user', (q) => q.eq('userId', userId)).collect();
    return {
      goal: subject?.goal ?? '',
      digest: board.digestMd,
      through,
      // (a quiet row is what the app wrote for the tutor, such as the ideas a chat was opened on from the Graph page:
      // read as a message, it would be saved again as something this whiteboard taught)
      messages: taken.filter((m) => !(m.meta as {quiet?: boolean} | undefined)?.quiet).map((m): Msg => ({id: m._id, who: m.who, text: m.text})),
      activity: activity.taken.map((x) => ({key: x.key, text: x.text})),
      keys: activity.keys,
      known: nodes.filter((n) => !n.parentId).map((n) => ({name: n.name, aliases: n.aliases})),
      line: (await lineIdeasOf(ctx.db, board)).map((i) => `${i.name}${i.can.length ? `: ${i.can.join('; ')}` : ''}`),
      fields: fields.map((f) => f.name),
      wrongs: wrongsToAsk(evidence, cited, board.subjectId),
    };
  },
});

// The http routes check the board here first, so a bad id fails before anything carries the key.
export const ownedBoard = internalQuery({
  args: {userId: v.id('users'), boardId: v.string()},
  handler: async (ctx, {userId, boardId}) => {
    const id = ctx.db.normalizeId('whiteboards', boardId);
    const board = id && (await ctx.db.get(id));
    return board && board.userId === userId ? board._id : null;
  },
});

const Prop = v.object({name: v.string(), statement: v.string(), aliases: v.array(v.string()), messageIds: v.array(v.string()), said: v.optional(v.array(v.string())), subjects: v.optional(v.array(v.string())), embedding: v.optional(v.array(v.float64())), matchId: v.optional(v.id('nodes'))});

export const apply = internalMutation({
  args: {
    userId: v.id('users'),
    boardId: v.id('whiteboards'),
    through: v.number(),
    keys: v.optional(v.array(v.string())),
    nodes: v.array(Prop),
    edges: v.array(v.object({from: v.string(), to: v.string(), kind: v.union(v.literal('requires'), v.literal('supports'))})),
    misconceptions: v.array(v.object({evidenceId: v.string(), text: v.string()})),
    // the wrong answers this run asked about, named or not: none is asked twice
    asked: v.optional(v.array(v.string())),
    digest: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    const board = (await ctx.db.get(a.boardId))!;
    const subjectId = board.subjectId;
    // (a thing under an idea, memory/planned.ts, is never an idea the model names: it takes its idea's provenance below)
    const userNodes = (await ctx.db.query('nodes').withIndex('by_user', (q) => q.eq('userId', a.userId)).collect()).filter((n) => !n.parentId);
    const idByName = new Map(userNodes.map((n) => [normalize(n.name), n._id]));
    let usedAny = false;
    const props = a.nodes.map((p) => ({...p, name: inline(p.name), statement: inline(p.statement), aliases: p.aliases.map(inline).filter(Boolean)})).filter((p) => p.name);
    // A main session's chat plans the map: it is no source. An idea it touches that he already has keeps his own words
    // on it (the shadow row below), and nothing else is stored from it: its ideas belong to the lines that teach them.
    const where = await roleOf(ctx.db, board), planning = where.role === 'main' && !!(await rowOf(ctx.db, board._id));
    // On a line's channel, an idea that restates one the map planned for the line, or one of its things, is that idea.
    const lineIdeas = planning ? [] : await lineIdeasOf(ctx.db, board);
    const planned = plannedNodes(lineIdeas, userNodes).map((n) => ({n, words: [n.name, ...(lineIdeas.find((i) => normalize(i.name) === normalize(n.name))?.can ?? [])].join(' ')}));
    for (const p of props) {
      const prov: Provenance = {boardId: a.boardId, messageIds: p.messageIds, at: a.through, ...(p.said?.length && {said: p.said})};
      const match = (p.matchId && userNodes.find((n) => n._id === p.matchId)) || matchByName(p, userNodes) || nearestPlanned(p, planned)?.n;
      if (planning) {
        if (match && p.said?.length) { await ctx.db.insert('evidence', {userId: a.userId, nodeId: match._id, ...(subjectId && {subjectId}), item: 'Used it in his own words', source: 'used', weight: 0, result: 'right', at: a.through}); usedAny = true; }
        continue;
      }
      if (match) {
        const seen = match.provenance.some((x: Provenance) => x.boardId === prov.boardId && x.messageIds.join() === prov.messageIds.join());
        // Shadow: he used an idea he already had, unasked, in his own message. Logged for the idea and applied to
        // nothing (memory/mastery.ts apply): it makes the idea his, which the provenance above already says.
        if (!seen && p.said?.length) { await ctx.db.insert('evidence', {userId: a.userId, nodeId: match._id, ...(subjectId && {subjectId}), item: 'Used it in his own words', source: 'used', weight: 0, result: 'right', at: a.through}); usedAny = true; }
        const merged = mergeNode(match, p, subjectId, prov);
        await ctx.db.patch(match._id, {...merged, subjectIds: merged.subjectIds as Id<'subjects'>[], provenance: seen ? match.provenance : merged.provenance});
        // (the things under it came up where it came up; whatever he said is his on the idea, not on each thing)
        if (!seen) for (const t of await ctx.db.query('nodes').withIndex('by_parent', (q) => q.eq('parentId', match._id)).collect()) await ctx.db.patch(t._id, {provenance: [...t.provenance, {boardId: prov.boardId, messageIds: prov.messageIds, at: prov.at}]});
        idByName.set(normalize(p.name), match._id);
      } else {
        const id = await ctx.db.insert('nodes', {
          userId: a.userId, name: p.name, statement: p.statement, aliases: p.aliases,
          subjectIds: subjectId ? [subjectId] : [], embedding: p.embedding ?? [], provenance: [prov],
        });
        idByName.set(normalize(p.name), id);
        userNodes.push((await ctx.db.get(id))!);
      }
    }
    // A map line's channel teaches the ideas the map planned for that line (memory/planned.ts). The model often names
    // what came up in its own words ("Noise limits NISQ circuit size" for "Noise and NISQ devices"), and a planned idea
    // it never names would stay bare, so no test could ever ask its things. Whatever was read here is where they came up;
    // a question is still written only when a passage of the source says it (checks.ts askable).
    if (props.length) await plannedCameUp(ctx, a.userId, board, {boardId: a.boardId, messageIds: [...new Set(props.flatMap(p => p.messageIds))], at: a.through});
    // a new idea takes the fields the model named; one that already has fields keeps them (memory/fields.ts)
    await sortInto(ctx, a.userId, userNodes, props.flatMap((p) => { const id = idByName.get(normalize(p.name)); return id && p.subjects?.length ? [{id: id as string, names: p.subjects}] : []; }));
    for (const e of planning ? [] : a.edges) {
      const from = idByName.get(normalize(e.from));
      const to = idByName.get(normalize(e.to));
      if (!from || !to || from === to) continue;
      const have = await ctx.db.query('edges').withIndex('by_user', (q) => q.eq('userId', a.userId)).collect();
      if (have.some((h) => h.from === from && h.to === to && h.kind === e.kind)) continue;
      // (a "requires" that reverses one already held or closes a loop is a guess against the graph: it is not kept)
      if (e.kind === 'requires' && !edgeFits(have, from, to)) continue;
      await ctx.db.insert('edges', {userId: a.userId, from, to, kind: e.kind});
    }
    const open = (await ctx.db.query('misconceptions').withIndex('by_user', (q) => q.eq('userId', a.userId)).collect()).filter((m) => !m.resolved);
    for (const m of a.misconceptions) {
      const ev = await ctx.db.get(m.evidenceId as Id<'evidence'>);
      if (!ev || ev.userId !== a.userId) continue;
      const same = open.find((o) => normalize(o.text) === normalize(m.text) && o.taskId === ev.taskId && o.nodeId === ev.nodeId);
      if (same && !same.evidenceIds.includes(ev._id)) await ctx.db.patch(same._id, {evidenceIds: [...same.evidenceIds, ev._id]});
      else if (!same) await ctx.db.insert('misconceptions', {userId: a.userId, nodeId: ev.nodeId, taskId: ev.taskId, text: m.text, evidenceIds: [ev._id], resolved: false});
    }
    const now = Date.now();
    for (const id of a.asked ?? []) {
      const ev = await ctx.db.get(id as Id<'evidence'>);
      if (ev && ev.userId === a.userId && !ev.misAskedAt) await ctx.db.patch(ev._id, {misAskedAt: now});
    }
    if (a.digest?.trim() && a.digest !== board.digestMd) {
      await ctx.db.insert('changelog', {userId: a.userId, file: 'digest', subjectId, boardId: a.boardId, before: board.digestMd, after: a.digest, reason: 'Updated where you left off', evidenceIds: [], at: Date.now(), status: 'applied'});
      await ctx.db.patch(a.boardId, {digestMd: a.digest});
    }
    await ctx.db.patch(a.boardId, {extractedAt: Math.max(board.extractedAt ?? 0, a.through), ...(a.keys && {extractedKeys: [...new Set([...a.keys, ...(board.extractedKeys ?? [])])].slice(0, MAX_KEYS)})});  // a union, so a slower overlapping run cannot unread what a faster one stored; the next read prunes it
    if (usedAny) await syncMastery(ctx, a.userId);
    await refreshLearner(ctx, a.userId);
  },
});

// Only OpenAI keys embed here (the schema's index is 1536 wide: text-embedding-3-small). Others dedupe by name and alias.
async function embedder(c: Creds) {
  if (c.provider !== 'openai') return null;
  const model = createOpenAI({apiKey: c.key}).textEmbeddingModel('text-embedding-3-small');
  return async (values: string[]) => (await embedMany({model, values, maxRetries: 1})).embeddings;
}

export const run = internalAction({
  args: {userId: v.id('users'), boardId: v.id('whiteboards'), ...creds},
  handler: async (ctx, {userId, boardId, ...c}): Promise<{messages: number; activity: number; nodes: number; misconceptions: number}> => {
    const a = await ctx.runQuery(internal.memory.extractor.input, {userId, boardId});
    const calls = callsFor(a);
    if (!calls.extract && !calls.misconceptions) return {messages: 0, activity: 0, nodes: 0, misconceptions: 0};
    const model = modelFor(c as Creds);
    const [extracted, misconceptions, digest] = await Promise.all([
      calls.extract ? extractNodes(model, a) : {nodes: [], edges: []},
      calls.misconceptions ? nameMisconceptions(model, a.wrongs) : [],
      calls.digest ? rollDigest(model, a) : undefined,
    ]);
    const embed = await embedder(c as Creds);
    const vectors = embed && extracted.nodes.length ? await embed(extracted.nodes.map((n) => `${n.name}: ${n.statement}`)) : null;
    const nodes = await Promise.all(
      extracted.nodes.map(async (n, i) => {
        if (!vectors) return n;
        const [hit] = await ctx.vectorSearch('nodes', 'by_embedding', {vector: vectors[i], limit: 1, filter: (q) => q.eq('userId', userId)});
        return {...n, embedding: vectors[i], ...(hit && hit._score >= SAME_NODE_SCORE ? {matchId: hit._id} : {})};
      }),
    );
    await ctx.runMutation(internal.memory.extractor.apply, {userId, boardId, through: a.through, keys: a.keys, nodes, edges: extracted.edges, misconceptions, asked: a.wrongs.map((w) => w.id), digest});
    return {messages: a.messages.length, activity: a.activity.length, nodes: nodes.length, misconceptions: misconceptions.length};
  },
});
