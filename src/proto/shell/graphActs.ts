// Pure: what the Graph page's actions work on, and the words they hand over. "Test me on this" and "Explain how these
// connect" both open a chat on a set of ideas; which set, and the message that carries it, are decided here so they can
// be tested without a chat.
import {subjectsLabel, type GraphData, type GraphEdge, type GraphView, type Seen} from './graphView';

/** The ideas an action is for, and how the page names them. */
export type Target = {ideas: Seen[]; what: string; picked?: true};

/** What "this" is, most deliberate first: the ideas picked by hand; else the ideas a search left; else everything the
 *  filter shows. With no filter, no search and nothing picked there is no target: "test me on everything" is not offered. */
export function targetOf(data: GraphData, seen: GraphView, o: {only?: string; title?: string; query?: string; keep: Set<string> | null; picks: Set<string>}): Target | null {
  const some = (ideas: Seen[], what: string) => ideas.length ? {ideas, what} : null;
  if (o.picks.size) { const ideas = seen.nodes.filter(n => o.picks.has(n.id)); const t = some(ideas, `${ideas.length} picked idea${ideas.length === 1 ? '' : 's'}`); return t && {...t, picked: true}; }
  if (o.keep) return some(seen.nodes.filter(n => o.keep!.has(n.id)), `ideas matching “${(o.query ?? '').trim()}”`);
  if (!o.only) return null;
  return some(seen.nodes, subjectsLabel(data, o.only) || o.title || 'this whiteboard');
}

const SAY = 160;  // characters of a statement that ride along
const lines = (ideas: Seen[]) => ideas.map(n => `- ${n.name}${n.statement ? `: ${n.statement.length > SAY ? `${n.statement.slice(0, SAY - 1).trimEnd()}…` : n.statement}` : ''}`).join('\n');
// how the learner's own line names the set: a filter by its name and size, picked ideas by their number alone
const said = (t: Target) => { const n = `${t.ideas.length} idea${t.ideas.length === 1 ? '' : 's'}`; return t.picked ? `${t.ideas.length === 1 ? 'this idea' : `these ${n}`} from my graph` : `${t.what} (${n} from my graph)`; };
const named = (t: Target) => t.picked ? `${t.ideas[0].name}${t.ideas.length > 1 ? ` and ${t.ideas.length - 1} more` : ''}` : t.what;
const title = (s: string) => s.length > 60 ? `${s.slice(0, 57).trimEnd()}…` : s;

/** A chat opened from the graph: the whiteboard's name, the one line the learner is shown as having said, and what the
 *  tutor reads (the ideas themselves, which the thread does not print). */
export type GraphAsk = {title: string; say: string; tell: string};

/** "Test me on this": the test is to be on exactly these ideas. */
export function testAsk(t: Target): GraphAsk {
  const n = t.ideas.length;
  return {
    title: title(`Test: ${named(t)}`),
    say: `Test me on ${said(t)}.`,
    tell: `[The learner asked for this from their Graph page, where the app keeps the ideas they have studied. Make the test on exactly the ${n} idea${n === 1 ? '' : 's'} below: every question tests one of them, and nothing outside them is tested. They have studied these already, so do not ask what the test is about or for material. Each line is an idea's name, then what it says.]\n${lines(t.ideas)}`,
  };
}

/** "Explain how these connect": the ideas and the links the graph already holds between them. */
export function connectAsk(t: Target, edges: GraphEdge[]): GraphAsk {
  const name = new Map(t.ideas.map(n => [n.id, n.name]));
  const links = edges.filter(e => name.has(e.from) && name.has(e.to)).map(e => `- ${name.get(e.from)} ${e.kind === 'requires' ? 'is needed for' : 'supports'} ${name.get(e.to)}`);
  const n = t.ideas.length;
  return {
    title: title(`How it connects: ${named(t)}`),
    say: `Explain how these connect: ${said(t)}.`,
    tell: `[The learner asked for this from their Graph page, where the app keeps the ideas they have studied and the links between them. Explain how the ${n} idea${n === 1 ? '' : 's'} below connect: the few threads that run through them, which ideas the others rest on, and where two fields meet. Go by the links listed, and say so when you add a link that is not there.]\nIdeas, each as name, then what it says:\n${lines(t.ideas)}\n\nLinks the graph holds between them:\n${links.join('\n') || '(none yet)'}`,
  };
}
