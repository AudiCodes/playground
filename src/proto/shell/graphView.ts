// Pure: the Graph page's grouping rules. The server hands over propositions with the ids of the whiteboards they came
// from (convex/memory/graphView.ts); the shell already holds every whiteboard's title, so the two are joined here.

/** A subject: a field of knowledge that cuts across whiteboards and tests ("World models"), from the learner's own list
 *  (convex/memory/fields.ts, where it is called a field because a test is already a `subject` there). */
export type Field = {id: string; name: string};
/** How far an idea has got: 'seen' while the tutor only taught it, 'yours' once the learner explained it, highlighted it or
 *  got it right on a test (convex/memory/graph.ts holdOf, which is where it is worked out). */
export type Hold = 'seen' | 'yours';
/** fields: the ids of the idea's subjects, at most two; absent while it has not been sorted into any yet. */
export type GraphNode = {id: string; name: string; statement: string; aliases: string[]; boards: string[]; fields?: string[]; hold?: Hold;
  /** what he did in checks, as facts: "Right twice, 9 days apart". back: his last answer was a miss. retired: he said to stop bringing it back */
  facts?: string; back?: boolean; retired?: boolean;
  /** a thing he will be able to do, under this idea (convex/memory/planned.ts) */
  parent?: string;
  /** his answers on it, as the marks read them (ideas.ts markOf): days with a right answer, the last answer, when it is due */
  ans?: Answers};
export type Answers = {days: number; last: 'right' | 'partial' | 'wrong' | 'dontknow' | null; due: number; /** right answers, a lesson's included */ right?: number; first?: number; lastRight?: number; /** the last answer's time, and a lesson's right answer after a miss */ lastAt?: number; lessonRight?: number};
export type GraphEdge = {from: string; to: string; kind: 'requires' | 'supports'};
export type GraphData = {nodes: GraphNode[]; edges: GraphEdge[]; fields?: Field[]};

/** A whiteboard the shell lists. test: the test it sits in, when it does. */
export type Place = {id: string; title: string; kind: 'project' | 'whiteboard'; test?: {id: string; title: string}};

/** A whiteboard outside any test as the graph names it. One in a group is named with its group and filed with the pins
 *  while the group is a live pin, the way a whiteboard in a test is named with its test. */
export const loosePlace = (w: {id: string; title: string; tier?: string}, group?: {name: string; tier: string}): Place =>
  ({id: w.id, title: group ? `${group.name}: ${w.title}` : w.title, kind: (group ?? w).tier === 'project' ? 'project' : 'whiteboard'});

/** What a colour and a list heading stand for: a test (all its whiteboards together), a whiteboard outside any test, or,
 *  when the filter is on subjects, a subject. Its id is also the filter's value and the URL's (?at=graph/b:<id>).
 *  slot: which of the SLOTS series colours it wears. */
export type Cluster = {id: string; title: string; kind: 'test' | Place['kind'] | 'field'; slot: number};
export const SLOTS = 8;

/** The filter's value is one string: 'b:<whiteboard>', 's:<test>', or 'f:<subject>,<subject>' for one subject or several
 *  shown together. These read and write the last form. */
export const fieldsIn = (only: string | undefined): string[] => only?.startsWith('f:') ? only.slice(2).split(',').filter(Boolean) : [];
export const onlyFields = (ids: string[]): string | undefined => ids.length ? `f:${ids.join(',')}` : undefined;
/** A subject put into the filter or taken out of it. A filter on a whiteboard or test gives way to the subject. */
export const toggleField = (only: string | undefined, id: string): string | undefined => {
  const now = fieldsIn(only);
  return onlyFields(now.includes(id) ? now.filter(f => f !== id) : [...now, id]);
};

export type Seen = GraphNode & {cluster?: string; sessions: Place[]};
export type GraphView = {nodes: Seen[]; edges: GraphEdge[]; clusters: Cluster[]};

const clusterOf = (p: Place): Omit<Cluster, 'slot'> => p.test
  ? {id: `s:${p.test.id}`, title: p.test.title, kind: 'test'}
  : {id: `b:${p.id}`, title: p.title, kind: p.kind};

const within = (p: Place, only: string | undefined) => !only || only === `b:${p.id}` || (!!p.test && only === `s:${p.test.id}`);

/** What the page draws. With no filter, everything, each node in the cluster of the first whiteboard it came from that
 *  still exists (a node whose whiteboards are all gone stays, in no cluster). With a filter, only what came from that
 *  one test or whiteboard, and the links between those.
 *  With a filter on subjects, every idea of those subjects wherever it was learned, coloured and grouped by subject:
 *  an idea of two chosen subjects sits with the one it names first. A subject's colour is its place in the learner's
 *  list, so choosing another subject never repaints the ones already showing.
 *  Colours are handed out in the order clusters first appear in the whole graph, oldest idea first, so a filter never
 *  repaints what is left and a new whiteboard takes the next colour without moving the others. Past SLOTS they repeat;
 *  the name beside the colour (the list heading, the title on the picture) is what tells two apart. */
export function viewOf(data: GraphData, places: Place[], only?: string): GraphView {
  const byId = new Map(places.map(p => [p.id, p]));
  const slots = new Map<string, number>();
  const clusters = new Map<string, Cluster>();
  const nodes: Seen[] = [];
  const chosen = fieldsIn(only), fields = data.fields ?? [];
  for (const n of data.nodes) {
    const sessions = n.boards.map(b => byId.get(b)).filter((p): p is Place => !!p);
    if (chosen.length) {
      const at = fields.findIndex(f => f.id === n.fields?.find(x => chosen.includes(x)));
      if (at < 0) continue;
      const id = `f:${fields[at].id}`;
      if (!clusters.has(id)) clusters.set(id, {id, title: fields[at].name, kind: 'field', slot: at % SLOTS});
      nodes.push({...n, sessions, cluster: id});
      continue;
    }
    for (const p of sessions) { const id = clusterOf(p).id; if (!slots.has(id)) slots.set(id, slots.size % SLOTS); }
    const home = sessions.find(p => within(p, only));
    if (only && !home) continue;
    // a whiteboard filter still names the whiteboard, not the test it sits in (and keeps that test's colour)
    const own = home && clusterOf(home);
    const c = own && {...(only?.startsWith('b:') ? {id: only, title: home.title, kind: home.kind} : own), slot: slots.get(own.id)!};
    if (c && !clusters.has(c.id)) clusters.set(c.id, c);
    nodes.push({...n, sessions, ...(c && {cluster: c.id})});
  }
  const kept = new Set(nodes.map(n => n.id));
  return {nodes, edges: data.edges.filter(e => kept.has(e.from) && kept.has(e.to) && e.from !== e.to), clusters: [...clusters.values()]};
}

/** One heading of the list beside the picture and the ideas under it. cluster: none for ideas whose whiteboards are all gone. */
export type IdeaGroup = {cluster?: Cluster; ideas: Seen[]};

/** The list: ideas grouped by the test or whiteboard they came from, the group holding the newest idea first and the
 *  newest idea first inside each. The server hands nodes over oldest first (convex/memory/graphView.ts reads them in
 *  the order they were made), so newest is last in `seen.nodes`; there is no date to show. Ideas from deleted
 *  whiteboards go last. query: keep only ideas whose name, statement or other phrasings hold every word of it. */
export function listOf(seen: GraphView, query = ''): IdeaGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const byCluster = new Map(seen.clusters.map(c => [c.id, c]));
  const groups = new Map<string, IdeaGroup>();
  for (let i = seen.nodes.length - 1; i >= 0; i--) {
    const n = seen.nodes[i], hay = [n.name, n.statement, ...n.aliases].join('\n').toLowerCase();
    if (!words.every(w => hay.includes(w))) continue;
    const key = n.cluster ?? '', g = groups.get(key) ?? {...(n.cluster !== undefined && {cluster: byCluster.get(n.cluster)}), ideas: []};
    g.ideas.push(n); groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => +!a.cluster - +!b.cluster);
}

/** slot: a subject's colour, as the picture draws it. */
export type FilterGroup = {label: string; options: {id: string; title: string; count: number; slot?: number}[]};
const GROUPS: [Cluster['kind'], string][] = [['project', 'Projects'], ['test', 'Tests'], ['whiteboard', 'Whiteboards']];
export const SUBJECTS = 'Subjects';

/** The subjects that hold an idea, the biggest first: the filter's Subjects group. Each id is 'f:<subject>'. */
export function subjectsOf(data: GraphData): FilterGroup['options'] {
  const count = new Map<string, number>();
  for (const n of data.nodes) for (const f of n.fields ?? []) count.set(f, (count.get(f) ?? 0) + 1);
  return (data.fields ?? []).map((f, i) => ({id: `f:${f.id}`, title: f.name, count: count.get(f.id) ?? 0, slot: i % SLOTS})).filter(o => o.count)
    .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title));
}

/** The filter's choices. First the subjects, by size, of which several can be chosen together. Then where things were
 *  learned: every test and whiteboard the graph holds something from, with how much, grouped by kind. A whiteboard
 *  inside a test is listed under that test's name, after the test itself. */
export function filtersOf(data: GraphData, places: Place[]): FilterGroup[] {
  const subjects = subjectsOf(data);
  return [...(subjects.length ? [{label: SUBJECTS, options: subjects}] : []), ...placesOf(data, places)];
}

function placesOf(data: GraphData, places: Place[]): FilterGroup[] {
  const byId = new Map(places.map(p => [p.id, p]));
  const rows = new Map<string, {id: string; title: string; count: number; kind: Cluster['kind']; order: string}>();
  const bump = (id: string, title: string, kind: Cluster['kind'], order: string) => {
    const r = rows.get(id) ?? {id, title, count: 0, kind, order};
    r.count++; rows.set(id, r);
  };
  for (const n of data.nodes) {
    const tests = new Set<string>();
    for (const p of n.boards.map(b => byId.get(b)).filter((p): p is Place => !!p)) {
      if (!p.test) { bump(`b:${p.id}`, p.title, p.kind, p.title); continue; }
      const head = `${p.test.title}\n${p.test.id}`;
      if (!tests.has(p.test.id)) { tests.add(p.test.id); bump(`s:${p.test.id}`, p.test.title, 'test', head); }
      bump(`b:${p.id}`, `${p.test.title}: ${p.title}`, 'test', `${head}\n${p.title}`);
    }
  }
  const all = [...rows.values()].sort((a, b) => a.order.localeCompare(b.order) || a.id.localeCompare(b.id));
  return GROUPS.map(([kind, label]) => ({label, options: all.filter(r => r.kind === kind).map(({id, title, count}) => ({id, title, count}))})).filter(g => g.options.length);
}


/** "2 of 7 yours": how many of these ideas the learner has done something with. */
export const yoursLine = (nodes: {hold?: Hold}[]) => `${nodes.filter(n => n.hold === 'yours').length} of ${nodes.length} yours`;

/** A whiteboard's title bar: how many ideas were saved from it, and how many of them are the learner's once any are.
 *  Never "N of M": the sidebar beside it counts the map's lines done that way, and the two were read as one thing. */
export const ideasSaved = (nodes: {hold?: Hold}[]) => {
  const yours = nodes.filter(n => n.hold === 'yours').length;
  return `${nodes.length} ${nodes.length === 1 ? 'idea' : 'ideas'}${yours ? ` · ${yours} yours` : ''}`;
};

/** The ideas the graph holds from one whiteboard. */
export const ideasFrom = (data: GraphData | undefined, boardId: string) => (data?.nodes ?? []).filter(n => n.boards.includes(boardId));

/** How many ideas have not been sorted into a subject yet. */
export const unsortedIn = (data: GraphData | undefined) => (data?.nodes ?? []).filter(n => !n.fields).length;

const list = (xs: string[]) => xs.length <= 1 ? xs[0] ?? '' : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The subjects a filter names, as words: "World models", "World models and Robotics", "3 subjects". */
export function subjectsLabel(data: GraphData, only: string | undefined): string {
  const names = fieldsIn(only).flatMap(id => data.fields?.find(f => f.id === id)?.name ?? []);
  return names.length > 2 ? `${names.length} subjects` : list(names);
}

/** The count line under a subject filter: "63 ideas in World models, from 5 whiteboards". Whiteboards that were deleted are not counted. */
export function subjectLine(data: GraphData, seen: GraphView, only: string | undefined): string {
  const boards = new Set(seen.nodes.flatMap(n => n.sessions.map(p => p.id))).size;
  return `${count(seen.nodes.length, 'idea')} in ${subjectsLabel(data, only)}${boards ? `, from ${count(boards, 'whiteboard')}` : ''}`;
}

/** An idea that links two subjects, which is the thing a graph shows that a list cannot. links: how many of its links
 *  cross between the two, plus one when the idea itself belongs to both. */
export type Bridge = {id: string; name: string; between: [Field, Field]; links: number};

/** The bridges among the ideas showing, the most linked first. An idea is a bridge when a link joins it to an idea of
 *  another subject (the two sharing none), or when it belongs to two subjects itself. With several subjects chosen,
 *  only bridges between two of those; with one, bridges from it to any other subject, whose far ends are not on the
 *  picture; with none, every bridge among what is showing. An idea is listed once, for the pair it bridges most. */
export function bridgesOf(data: GraphData, seen: GraphView, only?: string): Bridge[] {
  const fields = data.fields ?? [], at = new Map(fields.map((f, i) => [f.id, i])), chosen = fieldsIn(only);
  const of = new Map(data.nodes.map(n => [n.id, (n.fields ?? []).filter(f => at.has(f))]));
  const showing = new Map(seen.nodes.map(n => [n.id, n.name]));
  const tally = new Map<string, Map<string, number>>();
  const bump = (id: string, a: string, b: string) => {
    if (!showing.has(id)) return;
    const key = at.get(a)! < at.get(b)! ? `${a} ${b}` : `${b} ${a}`, mine = tally.get(id) ?? new Map<string, number>();
    mine.set(key, (mine.get(key) ?? 0) + 1); tally.set(id, mine);
  };
  // the pair a link (or an idea of two subjects) stands for, given what is chosen; none when it is not between chosen subjects
  const pair = (A: string[], B: string[]): [string, string] | null => {
    if (chosen.length > 1) { const a = A.find(f => chosen.includes(f)), b = B.find(f => chosen.includes(f) && f !== a); return a && b ? [a, b] : null; }
    if (chosen.length === 1) return A.includes(chosen[0]) ? [chosen[0], B[0]] : B.includes(chosen[0]) ? [A[0], chosen[0]] : null;
    return [A[0], B[0]];
  };
  for (const e of data.edges) {
    const A = of.get(e.from) ?? [], B = of.get(e.to) ?? [];
    if (e.from === e.to || !A.length || !B.length || A.some(f => B.includes(f))) continue;
    const p = pair(A, B);
    if (p) { bump(e.from, p[0], p[1]); bump(e.to, p[0], p[1]); }
  }
  for (const [id, F] of of) {
    if (F.length < 2) continue;
    const p = pair([F[0]], [F[1]]);
    if (p) bump(id, p[0], p[1]);
  }
  return [...tally].map(([id, mine]) => {
    const rank = (key: string) => { const [a, b] = key.split(' '); return at.get(a)! * fields.length + at.get(b)!; };  // a tie goes to the subjects earlier in the learner's list
    const [key, links] = [...mine].sort((a, b) => b[1] - a[1] || rank(a[0]) - rank(b[0]))[0], [a, b] = key.split(' ');
    return {id, name: showing.get(id)!, between: [fields[at.get(a)!], fields[at.get(b)!]] as [Field, Field], links};
  }).sort((a, b) => b.links - a.links || a.name.localeCompare(b.name));
}
