// Pure: node dedupe and merge, and which evidence can carry a misconception.

export const SAME_NODE_SCORE = 0.9;
export const HIGH_CONFIDENCE = 0.7;

/** said: the ids among messageIds of the learner's own messages that put the idea in their words or answered about it. */
export type Provenance = {boardId: string; messageIds: string[]; at: number; said?: string[]};

/** How far an idea has got with the learner. "seen": the tutor taught it and nothing more. "yours": the learner did
 *  something with it. Never stored: it is read off the evidence each time, so it cannot drift from what happened. */
export type Hold = 'seen' | 'yours';

// a highlight's key (memory/activity.ts). A note typed on a sketch is left out: the tutor's own drawings are typed text too.
const HIGHLIGHT = /^h:/;

/** An idea is the learner's when they explained or answered it in the chat (said), highlighted a passage it came from,
 *  or showed it in a check (answered: memory/mastery.ts ownedBy, a typed answer or right on two different days). */
export const holdOf = (provenance: {messageIds?: unknown; said?: unknown}[], answered = false): Hold =>
  answered || provenance.some((p) => (Array.isArray(p?.said) && p.said.length > 0) || (Array.isArray(p?.messageIds) && p.messageIds.some((id) => typeof id === 'string' && HIGHLIGHT.test(id))))
    ? 'yours' : 'seen';

/** The ids a model named as the learner's own work on an idea, held to what can be: messages the learner wrote. */
export const saidBy = (claimed: string[], messages: {id: string; who: string}[]): string[] => {
  const mine = new Set(messages.filter((m) => m.who === 'me').map((m) => m.id));
  return [...new Set(claimed)].filter((id) => mine.has(id));
};

export type NodeLike = {name: string; aliases: string[]; statement: string; subjectIds: string[]; provenance: Provenance[]};

export type Proposition = {name: string; statement: string; aliases: string[]};

export const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const namesOf = (n: {name: string; aliases: string[]}) => new Set([n.name, ...n.aliases].map(normalize).filter(Boolean));

export function matchByName<N extends {name: string; aliases: string[]}>(p: Proposition, existing: N[]): N | undefined {
  const mine = namesOf(p);
  return existing.find((n) => [...namesOf(n)].some((x) => mine.has(x)));
}

export function mergeNode(n: NodeLike, p: Proposition, subjectId: string | undefined, prov: Provenance): Pick<NodeLike, 'aliases' | 'subjectIds' | 'provenance'> {
  const have = namesOf(n);
  const aliases = [...n.aliases];
  for (const a of [p.name, ...p.aliases]) {
    if (normalize(a) && !have.has(normalize(a))) {
      aliases.push(a);
      have.add(normalize(a));
    }
  }
  const subjectIds = subjectId && !n.subjectIds.includes(subjectId) ? [...n.subjectIds, subjectId] : n.subjectIds;
  return {aliases, subjectIds, provenance: [...n.provenance, prov]};
}

/** The whiteboards a node came from, each once, in the order it first came up there. */
export const boardsOf = (provenance: {boardId?: unknown}[]): string[] => [
  ...new Set(provenance.map((p) => p?.boardId).filter((b): b is string => typeof b === 'string' && !!b)),
];

// Confidence is 0..1. A misconception needs a wrong answer the learner was sure of and their reasoning.
export const misconceptionCandidate = (e: {result: string; confidence?: number; thinking?: string}) =>
  e.result === 'wrong' && (e.confidence ?? 0) >= HIGH_CONFIDENCE && !!e.thinking?.trim();

/** A link between two ideas (prompts/memory-extractor.md): "requires" means "to" cannot be understood without "from",
 *  so "from" is what "to" leans on. */
type Edge = {from: string; to: string; kind: 'requires' | 'supports'};

/** For each idea in scope, the ideas it leans on. */
export function needsOf(edges: Edge[], mine: ReadonlySet<string>): Map<string, string[]> {
  const needs = new Map<string, string[]>();
  for (const e of edges) if (e.kind === 'requires' && mine.has(e.to)) needs.set(e.to, [...(needs.get(e.to) ?? []), e.from]);
  return needs;
}

/** Whether "to requires from" can be added to the "requires" links already held: never onto itself, never the reverse
 *  of a link already there, and never one that closes a loop (to already leads to from). */
export function edgeFits(have: Edge[], from: string, to: string): boolean {
  if (from === to) return false;
  const next = new Map<string, string[]>();
  for (const e of have) if (e.kind === 'requires') next.set(e.from, [...(next.get(e.from) ?? []), e.to]);
  const seen = new Set<string>(), stack = [to];
  while (stack.length) {
    const at = stack.pop()!;
    if (at === from) return false;
    if (seen.has(at)) continue;
    seen.add(at);
    stack.push(...(next.get(at) ?? []));
  }
  return true;
}

/** The ids in the order given, moved only as far as needed so none comes before an idea of the list it leans on. A loop
 *  in the links is broken at the first idea still waiting. */
export function leanOrder(ids: string[], edges: Edge[]): string[] {
  const inList = new Set(ids), needs = needsOf(edges.filter(e => inList.has(e.from)), inList);
  const out: string[] = [], placed = new Set<string>(), left = [...ids];
  while (left.length) {
    const k = left.findIndex(id => (needs.get(id) ?? []).every(n => placed.has(n) || n === id));
    const [id] = left.splice(k < 0 ? 0 : k, 1);
    out.push(id); placed.add(id);
  }
  return out;
}

// words that say nothing of which idea a phrase is about: the verbs a planned thing starts with, and the small words
const PLAIN = new Set('the and for with from into than that this these those its are was were been has have had how why what when which who say explain name work out describe tell show give use can will each one two more most very about over under between their there them they you your'.split(' '));
/** The words of a phrase that tell ideas apart, cut to their first four letters so "noisy" meets "noise". */
export const keyWords = (s: string) => new Set(normalize(s).split(' ').filter((w) => w.length > 2 && !PLAIN.has(w)).map((w) => w.slice(0, 4)));

/** Of the ideas a map line planned (each with its things in `words`), the one an idea the memory read on that line's
 *  channel restates, by the words they share: two at least. The model is asked to reuse the planned name; this catches
 *  the ones it named in its own words ("Noise limits NISQ circuit size" for "Noise and NISQ devices"). */
export function nearestPlanned<P extends {words: string}>(p: Proposition, planned: P[]): P | undefined {
  // (its name and aliases only: a whole statement shares two common words with almost any plan)
  const mine = keyWords([p.name, ...p.aliases].join(' '));
  let best: P | undefined, score = 1;
  for (const x of planned) { const n = [...keyWords(x.words)].filter((w) => mine.has(w)).length; if (n > score) { best = x; score = n; } }
  return best;
}
