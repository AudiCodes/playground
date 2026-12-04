// A sketch the tutor asks for: a graph with no coordinates. This file is the one place such a graph is checked. The local
// bridge's draw_sketch tool (board-tools.mjs) and the whiteboard (src/proto/shell/sketchSpec.ts, actions.ts) both read it
// through parseSpec, so a spec the tool accepted is the spec the whiteboard draws. Plain JavaScript with no imports: the
// bridge cannot load TypeScript.

/** Every role a node can have and what it stands for. The tutor picks a role, never a shape or a colour.
 *  @type {{input: string, process: string, output: string, decision: string, store: string, event: string, key: string, warn: string}} */
export const ROLES = {
  input: 'where it starts, or something that goes in',
  process: 'a step that does something',
  output: 'what comes out, or a good ending',
  decision: 'a question with more than one way out',
  store: 'something held or carried between steps',
  event: 'a moment on a timeline',
  key: 'the one idea to remember',
  warn: 'a mistake, a limit or a bad ending',
};
/** @typedef {keyof typeof ROLES} Role */
/** @typedef {'down' | 'right' | 'ring'} Direction */
/** @typedef {{title?: string, direction: Direction, nodes: {id: string, label: string, role: Role}[], edges: {from: string, to: string, label?: string}[], groups?: {id: string, label: string, nodes: string[]}[]}} SketchSpec */
/** @typedef {{nodes: number, edges: number, groups: number, label: number, edgeLabel: number, title: number}} Limits */

/** @type {readonly Direction[]} */
export const DIRECTIONS = ['down', 'right', 'ring'];
/** What one tutor drawing may hold. @type {Limits} */
export const LIMITS = {nodes: 24, edges: 40, groups: 6, label: 80, edgeLabel: 40, title: 80};
/** The same for a drawing written in whole sentences (the lesson explainer). @type {Limits} */
export const PROSE_LIMITS = {...LIMITS, label: 900, edgeLabel: 80, title: 160};

/** What was sent, checked at the door: a spec the layout can trust, or null with the reasons it cannot be drawn.
 *  `problems` lists everything that was repaired or left out, in plain words.
 *  @param {unknown} input @param {Limits} [limits]
 *  @returns {{spec: SketchSpec | null, problems: string[]}} */
export function parseSpec(input, limits = LIMITS) {
  /** @type {string[]} */
  const problems = [];
  const o = /** @type {Record<string, unknown>} */ (input && typeof input === 'object' ? input : {});
  const text = (/** @type {unknown} */ v, /** @type {number} */ max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
  const list = (/** @type {unknown} */ v) => /** @type {Record<string, unknown>[]} */ (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []);
  /** @type {SketchSpec['nodes']} */
  const nodes = [];
  const seen = new Set();
  for (const n of list(o.nodes).slice(0, limits.nodes)) {
    const id = text(n.id, 40), label = text(n.label, limits.label);
    if (!id || !label) { problems.push('A node with no id or no label was left out.'); continue; }
    if (seen.has(id)) { problems.push(`Two nodes share the id "${id}"; the second was left out.`); continue; }
    const known = typeof n.role === 'string' && Object.hasOwn(ROLES, n.role);
    if (!known) problems.push(`Node "${id}" has no known role; it was drawn as "process".`);
    if (typeof n.label === 'string' && n.label.trim().replace(/\s+/g, ' ').length > limits.label) problems.push(`The label of "${id}" was cut to ${limits.label} characters.`);
    seen.add(id);
    nodes.push({id, label, role: /** @type {Role} */ (known ? n.role : 'process')});
  }
  if (list(o.nodes).length > limits.nodes) problems.push(`Only the first ${limits.nodes} nodes were drawn.`);
  if (nodes.length < 2) return {spec: null, problems: [...problems, 'A sketch needs at least two nodes.']};
  /** @type {SketchSpec['edges']} */
  const edges = [];
  for (const e of list(o.edges).slice(0, limits.edges)) {
    const from = text(e.from, 40), to = text(e.to, 40), label = text(e.label, limits.edgeLabel);
    if (!seen.has(from) || !seen.has(to)) { problems.push(`The arrow from "${from}" to "${to}" was left out: one of them is not a node.`); continue; }
    if (from === to) { problems.push(`The arrow from "${from}" to itself was left out.`); continue; }
    edges.push({from, to, ...(label && {label})});
  }
  if (list(o.edges).length > limits.edges) problems.push(`Only the first ${limits.edges} arrows were drawn.`);
  /** @type {NonNullable<SketchSpec['groups']>} */
  const groups = [];
  const grouped = new Set(), groupIds = new Set();
  for (const g of list(o.groups).slice(0, limits.groups)) {
    const id = text(g.id, 40), label = text(g.label, limits.edgeLabel);
    const members = (Array.isArray(g.nodes) ? g.nodes : []).filter(n => typeof n === 'string' && seen.has(n) && !grouped.has(n));
    if (!id || !label || !members.length || groupIds.has(id)) { problems.push(`The group "${label || id}" was left out: a group needs its own id, a label and at least one node that is in no other group.`); continue; }
    groupIds.add(id);
    members.forEach(n => grouped.add(n));
    groups.push({id, label, nodes: members});
  }
  if (list(o.groups).length > limits.groups) problems.push(`Only the first ${limits.groups} groups were drawn.`);
  const direction = DIRECTIONS.includes(/** @type {Direction} */ (o.direction)) ? /** @type {Direction} */ (o.direction) : 'down';
  if (o.direction !== undefined && direction !== o.direction) problems.push('The direction was not one of down, right or ring; it was drawn top to bottom.');
  if (direction === 'ring' && groups.length) problems.push('Groups are not drawn on a ring; the nodes were drawn without them.');
  const title = text(o.title, limits.title);
  return {spec: {...(title && {title}), direction, nodes, edges, ...(groups.length && direction !== 'ring' && {groups})}, problems};
}

const count = (/** @type {number} */ n, /** @type {string} */ one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** One line for the tutor: what a parsed spec puts on the sketch, and what was repaired or left out.
 *  @param {SketchSpec} spec @param {string[]} problems */
export function drawnLine(spec, problems) {
  const parts = [count(spec.nodes.length, 'box', 'boxes'), count(spec.edges.length, 'arrow'), ...(spec.groups?.length ? [count(spec.groups.length, 'group')] : [])];
  const how = {down: 'top to bottom', right: 'left to right', ring: 'on a ring'}[spec.direction];
  return `Drawn: ${parts.join(', ')}, laid out ${how}${spec.title ? `, under the heading "${spec.title}"` : ''}. ${problems.length ? `Left out or changed: ${problems.join(' ')}` : 'Nothing was left out.'}`;
}
