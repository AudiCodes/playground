// The memory model calls with no Convex in them: prompt in, parsed shape out.
import {generateText, type LanguageModel} from 'ai';
import {z} from 'zod';
import {fill, parseJson} from '../ai/core';
import type {LineEdit} from './edits';
import {saidBy} from './graph';
import {isOneLine} from './markdown';

const ask = async <T>(model: LanguageModel, prompt: string, schema: z.ZodType<T>) =>
  parseJson((await generateText({model, prompt, maxRetries: 1})).text, schema);

const lines = (xs: string[]) => xs.join('\n') || '(none)';

export type Msg = {id: string; who: 'me' | 'ai'; text: string};

const Edit = z.object({
  op: z.enum(['add', 'replace', 'remove']),
  target: z.string().optional(),
  text: z.string().optional(),
  reason: z.string(),
  evidenceIds: z.array(z.string()),
});

export async function proposeEdits(
  model: LanguageModel,
  a: {authored: string; generated: string; evidence: {id: string; source: string; result: string; confidence?: number; item: string; thinking?: string}[]},
): Promise<LineEdit[]> {
  const {edits} = await ask(
    model,
    fill('memory-curator', {
      authored: a.authored || '(empty)',
      generated: a.generated || '(empty)',
      evidence: lines(a.evidence.map((e) => `[${e.id}] ${e.source} ${e.result} ${e.confidence ?? '-'}: ${e.item}${e.thinking ? `\n  ${e.thinking}` : ''}`)),
    }),
    z.object({edits: z.array(Edit)}),
  );
  return edits.flatMap((e): LineEdit[] => {
    const base = {reason: e.reason, evidenceIds: e.evidenceIds};
    if (e.op === 'add') return e.text ? [{op: 'add', text: e.text, ...base}] : [];
    if (e.op === 'remove') return e.target ? [{op: 'remove', target: e.target, ...base}] : [];
    return e.target && e.text ? [{op: 'replace', target: e.target, text: e.text, ...base}] : [];
  });
}

const Edges = z.array(z.object({from: z.string(), to: z.string(), kind: z.enum(['requires', 'supports'])})).default([]);
const Idea = z.object({name: z.string().min(1), statement: z.string(), aliases: z.array(z.string()).default([]), messageIds: z.array(z.string()).default([]), subjects: z.array(z.string()).default([])});
// what the model answers: learnerIds is its word for which messages were the learner's own work on the idea
const Answer = z.object({nodes: z.array(Idea.extend({learnerIds: z.array(z.string()).default([])})), edges: Edges});
/** said: the learner's own messages that explained or answered the idea (graph.ts Provenance); absent when there are none. */
export const Extracted = z.object({nodes: z.array(Idea.extend({said: z.array(z.string()).optional()})), edges: Edges});
export type Extracted = z.infer<typeof Extracted>;

// The oldest `max` messages after the cursor, plus any that tie the last one's time, so the next run can read
// strictly after `through` and never skip a message.
export function oldestWindow<M extends {at: number}>(msgs: M[], max: number, since: number): {taken: M[]; through: number} {
  const sorted = [...msgs].sort((a, b) => a.at - b.at);
  if (!sorted.length) return {taken: [], through: since};
  let n = Math.min(max, sorted.length);
  while (n < sorted.length && sorted[n].at === sorted[n - 1].at) n++;
  return {taken: sorted.slice(0, n), through: sorted[n - 1].at};
}

const msgLines = (msgs: Msg[]) => lines(msgs.map((m) => `[${m.id}] ${m.who}: ${m.text}`));

// Activity keys are long, so the prompt names each a1, a2, ... and the ids a node cites are turned back into keys.
export async function extractNodes(
  model: LanguageModel,
  a: {goal: string; known: {name: string; aliases: string[]}[]; line?: string[]; messages: Msg[]; activity?: {key: string; text: string}[]; fields?: string[]},
): Promise<Extracted> {
  const activity = a.activity ?? [];
  const keyOf = new Map(activity.map((x, i) => [`a${i + 1}`, x.key]));
  const out = await ask(
    model,
    fill('memory-extractor', {
      goal: a.goal || '(none)',
      known: lines(a.known.map((n) => `${n.name} | ${n.aliases.join(', ')}`)),
      line: lines(a.line ?? []),
      subjects: lines(a.fields ?? []),
      messages: msgLines(a.messages),
      activity: lines(activity.map((x, i) => `[a${i + 1}] ${x.text}`)),
    }),
    Answer,
  );
  return {...out, nodes: out.nodes.map(({learnerIds, ...n}) => {
    // a message named as the learner's work is cited by the idea, whether or not the model listed it twice
    const said = saidBy(learnerIds, a.messages);
    const messageIds = [...new Set([...n.messageIds.map((id) => keyOf.get(id) ?? id), ...said])];
    return {...n, messageIds, ...(said.length && {said})};
  })};
}

// The backfill's call: which subjects each idea belongs to. Ids are long, so the prompt names the ideas i1, i2, ...
// An idea the model left out, or an id it made up, is not in the answer.
export async function sortIdeas(
  model: LanguageModel,
  a: {fields: {name: string; count: number}[]; ideas: {id: string; name: string; statement: string}[]},
): Promise<{id: string; names: string[]}[]> {
  const idOf = new Map(a.ideas.map((x, i) => [`i${i + 1}`, x.id]));
  const {ideas} = await ask(
    model,
    fill('memory-sorter', {
      subjects: lines(a.fields.map((f) => `${f.name} (${f.count})`)),
      ideas: lines(a.ideas.map((x, i) => `[i${i + 1}] ${x.name}: ${x.statement}`)),
    }),
    z.object({ideas: z.array(z.object({id: z.string(), subjects: z.array(z.string()).default([])}))}),
  );
  return ideas.flatMap((x) => {
    const id = idOf.get(x.id.replace(/^\[|\]$/g, ''));
    return id ? [{id, names: x.subjects}] : [];
  });
}

export async function nameMisconceptions(model: LanguageModel, items: {id: string; item: string; thinking: string}[]) {
  if (!items.length) return [];
  const {misconceptions} = await ask(
    model,
    fill('memory-misconception', {items: lines(items.map((i) => `[${i.id}] ${i.item}\n  ${i.thinking}`))}),
    z.object({misconceptions: z.array(z.object({evidenceId: z.string(), text: z.string()}))}),
  );
  const ids = new Set(items.map((i) => i.id));
  return misconceptions.map((m) => ({...m, text: m.text.trim()})).filter((m) => ids.has(m.evidenceId) && m.text && isOneLine(m.text));
}

export async function rollDigest(model: LanguageModel, a: {digest: string; messages: Msg[]}) {
  const {text} = await generateText({model, prompt: fill('memory-digest', {digest: a.digest || '(empty)', messages: msgLines(a.messages)}), maxRetries: 1});
  return text.trim();
}
