// A sketch the tutor asks for is a graph with no coordinates (local/sketch-spec.mjs checks it). This file places it (dagre,
// or a ring when it is a cycle) and turns it into Excalidraw element skeletons: one fixed palette by role, labels owned
// by their shapes, arrows bound to the shapes they join.
// Pure: no DOM. The caller hands in how wide a string draws, so the same code runs under a test.
import dagre from '@dagrejs/dagre';
import {DIRECTIONS, LIMITS, PROSE_LIMITS, ROLES, drawnLine, parseSpec} from '../../../local/sketch-spec.mjs';
import type {Direction, Role, SketchSpec} from '../../../local/sketch-spec.mjs';

export {DIRECTIONS, LIMITS, PROSE_LIMITS, ROLES, drawnLine, parseSpec};
export type {Direction, Role, SketchSpec};

type Shape = 'rectangle' | 'ellipse' | 'diamond';
/** The one way each role is drawn. */
export const LOOKS: Record<Role, {shape: Shape; fill: string; stroke: string}> = {
  input: {shape: 'ellipse', fill: '#a5d8ff', stroke: '#1971c2'},
  process: {shape: 'rectangle', fill: '#e9ecef', stroke: '#495057'},
  output: {shape: 'rectangle', fill: '#b2f2bb', stroke: '#2f9e44'},
  decision: {shape: 'diamond', fill: '#fff3bf', stroke: '#f08c00'},
  store: {shape: 'rectangle', fill: '#d0bfff', stroke: '#6741d9'},
  event: {shape: 'rectangle', fill: '#ffd8a8', stroke: '#e8590c'},
  key: {shape: 'rectangle', fill: '#c3fae8', stroke: '#0c8599'},
  warn: {shape: 'rectangle', fill: '#ffc9c9', stroke: '#e03131'},
};

export const MIN_FONT = 16, MIN_W = 120, MIN_H = 60;
/** How wide a label runs before it wraps: a short label, and one written in whole sentences. */
export const WRAP = 190, PROSE_WRAP = 340;
const TITLE_FONT = 28, TITLE_MIN_W = 520, INK = '#1e1e1e', GROUP_STROKE = '#868e96';
const PAD_X = 22, PAD_Y = 16, LINE = 1.35, GROUP_PAD = 22, GROUP_HEAD = 34;
/** What marks an element as drawn by the tutor: a later drawing may replace these, never the learner's own. */
export const BY_TUTOR = {by: 'tutor'} as const;

/** A loose Excalidraw element skeleton: what convertToExcalidrawElements takes. */
export type Skeleton = {id: string; type: string; x: number; y: number} & Record<string, unknown>;
export type Measure = (text: string, fontSize: number) => number;
type Box = {x: number; y: number; w: number; h: number; shape: Shape};
type Pt = {x: number; y: number};

function wrapLines(text: string, width: number, measure: Measure, font = MIN_FONT): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && measure(next, font) > width) { lines.push(line); line = word; } else line = next;
  }
  return [...lines, line];
}

// Excalidraw gives a label only part of its shape: all of a rectangle, the inner 71% of an ellipse, half of a diamond.
const ROOM: Record<Shape, number> = {rectangle: 1, ellipse: Math.SQRT1_2, diamond: 0.5};

function sizeOf(label: string, shape: Shape, measure: Measure, wrap: number): {w: number; h: number} {
  const lines = wrapLines(label, wrap, measure);
  const textW = Math.max(...lines.map(l => measure(l, MIN_FONT))), textH = lines.length * MIN_FONT * LINE;
  const w = Math.ceil((textW + PAD_X * 2) / ROOM[shape]), h = Math.ceil((textH + PAD_Y * 2) / ROOM[shape]);
  return {w: Math.max(MIN_W, w), h: Math.max(MIN_H, h)};
}

/** Where the line from a shape's centre toward a point leaves the shape, pushed out by a small gap. */
function edgeOf(b: Box, toward: Pt, gap = 5): Pt {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, dx = toward.x - cx, dy = toward.y - cy;
  const len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, a = b.w / 2, c = b.h / 2;
  const t = b.shape === 'ellipse' ? 1 / Math.hypot(ux / a, uy / c)
    : b.shape === 'diamond' ? 1 / (Math.abs(ux) / a + Math.abs(uy) / c)
    : Math.min(ux ? a / Math.abs(ux) : Infinity, uy ? c / Math.abs(uy) : Infinity);
  return {x: cx + ux * (t + gap), y: cy + uy * (t + gap)};
}

/** The longest path that comes back to where it began, as node ids in order; empty when the graph has no loop. */
function longestLoop(spec: SketchSpec): string[] {
  const out = new Map<string, string[]>();
  for (const e of spec.edges) out.set(e.from, [...(out.get(e.from) ?? []), e.to]);
  let best: string[] = [], steps = 0;  // each start gets its own budget, so one dense corner cannot starve the rest
  const walk = (start: string, at: string, path: string[]) => {
    if (++steps > 4000) return;
    for (const next of out.get(at) ?? []) {
      if (next === start && path.length > best.length && path.length > 1) best = [...path];
      else if (!path.includes(next)) walk(start, next, [...path, next]);
    }
  };
  for (const v of spec.nodes) { steps = 0; walk(v.id, v.id, [v.id]); }
  return best;
}

function place(spec: SketchSpec, sizes: Map<string, {w: number; h: number}>, measure: Measure): {boxes: Map<string, Box>; routes: Pt[][]} {
  const shapeOf = (id: string) => LOOKS[spec.nodes.find(n => n.id === id)!.role].shape;
  const boxes = new Map<string, Box>();
  if (spec.direction === 'ring') {
    // the longest loop sits on the ring; whatever feeds it or comes out of it stands outside, next to the node it touches
    const loop = longestLoop(spec), on = loop.length ? loop : spec.nodes.map(v => v.id), n = on.length;
    const span = (id: string) => Math.max(sizes.get(id)!.w, sizes.get(id)!.h);
    const r = Math.max(190, on.reduce((s, id) => s + span(id) + 150, 0) / (2 * Math.PI));
    const angle = new Map(on.map((id, i) => [id, -Math.PI / 2 + (i / n) * 2 * Math.PI]));
    const put = (id: string, at: number, far: number) => { const s = sizes.get(id)!; boxes.set(id, {x: far * Math.cos(at) - s.w / 2, y: far * Math.sin(at) - s.h / 2, ...s, shape: shapeOf(id)}); };
    on.forEach(id => put(id, angle.get(id)!, r));
    const taken = new Map<string, number>();
    for (const v of spec.nodes) {
      if (angle.has(v.id)) continue;
      const link = spec.edges.find(e => (e.from === v.id && angle.has(e.to)) || (e.to === v.id && angle.has(e.from)));
      const anchor = link ? (link.from === v.id ? link.to : link.from) : on[0], k = taken.get(anchor) ?? 0;
      taken.set(anchor, k + 1);
      const at = angle.get(anchor)! + (k ? (k % 2 ? 0.5 : -0.5) * Math.ceil(k / 2) : 0);
      const reach = (id: string) => Math.abs(Math.cos(at)) * sizes.get(id)!.w / 2 + Math.abs(Math.sin(at)) * sizes.get(id)!.h / 2;
      put(v.id, at, r + reach(anchor) + reach(v.id) + 90);
    }
    const mid = (id: string) => { const b = boxes.get(id)!; return {x: b.x + b.w / 2, y: b.y + b.h / 2}; };
    return {boxes, routes: spec.edges.map(e => {
      const a = mid(e.from), b = mid(e.to), i = on.indexOf(e.from), j = on.indexOf(e.to);
      if (i < 0 || j < 0 || (Math.abs(i - j) !== 1 && Math.abs(i - j) !== n - 1)) return [a, b];
      const m = {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2}, d = Math.hypot(m.x, m.y) || 1;
      return [a, {x: m.x / d * (r + 10), y: m.y / d * (r + 10)}, b];
    })};
  }
  const g = new dagre.graphlib.Graph({compound: true, multigraph: true});
  g.setGraph({rankdir: spec.direction === 'right' ? 'LR' : 'TB', nodesep: 56, ranksep: 84, edgesep: 28, marginx: 0, marginy: 0});
  g.setDefaultEdgeLabel(() => ({}));
  for (const v of spec.nodes) { const s = sizes.get(v.id)!; g.setNode(v.id, {width: s.w, height: s.h}); }
  for (const grp of spec.groups ?? []) { g.setNode(`\0group:${grp.id}`, {}); for (const id of grp.nodes) g.setParent(id, `\0group:${grp.id}`); }
  spec.edges.forEach((e, i) => g.setEdge(e.from, e.to, {labelpos: 'c', width: e.label ? measure(e.label, MIN_FONT) + 16 : 0, height: e.label ? MIN_FONT * LINE + 8 : 0}, `e${i}`));
  dagre.layout(g);
  for (const v of spec.nodes) { const p = g.node(v.id), s = sizes.get(v.id)!; boxes.set(v.id, {x: p.x - s.w / 2, y: p.y - s.h / 2, ...s, shape: shapeOf(v.id)}); }
  return {boxes, routes: spec.edges.map((e, i) => (g.edge(e.from, e.to, `e${i}`).points ?? []).map((p: Pt) => ({x: p.x, y: p.y})))};
}

const straight = (pts: Pt[]) => pts.length < 3 || pts.slice(1, -1).every(p => {
  const a = pts[0], b = pts[pts.length - 1], len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len < 6;
});

/** The whole drawing as Excalidraw skeletons, top-left at (0, 0). `tag` keeps one drawing's ids apart from the next. */
export function layoutSketch(spec: SketchSpec, measure: Measure, opts: {fontFamily: number; tag?: string; wrap?: number}): Skeleton[] {
  const tag = opts.tag ?? 's', id = (s: string) => `${tag}:${s}`;
  const sizes = new Map(spec.nodes.map(v => [v.id, sizeOf(v.label, LOOKS[v.role].shape, measure, opts.wrap ?? WRAP)]));
  const {boxes, routes} = place(spec, sizes, measure);
  const style = {roughness: 1, strokeWidth: 2, fillStyle: 'solid', opacity: 100};
  const label = (text: string) => ({text, fontSize: MIN_FONT, fontFamily: opts.fontFamily, strokeColor: INK});

  const groups: Skeleton[] = (spec.direction === 'ring' ? [] : spec.groups ?? []).flatMap(grp => {
    const inside = grp.nodes.map(n => boxes.get(n)!);
    const x = Math.min(...inside.map(b => b.x)) - GROUP_PAD, y = Math.min(...inside.map(b => b.y)) - GROUP_PAD - GROUP_HEAD;
    const w = Math.max(...inside.map(b => b.x + b.w)) + GROUP_PAD - x, h = Math.max(...inside.map(b => b.y + b.h)) + GROUP_PAD - y;
    const together = [id(`g:${grp.id}`)];
    return [
      {id: id(`g:${grp.id}`), type: 'rectangle', x, y, width: w, height: h, ...style, strokeWidth: 1, strokeStyle: 'dashed', strokeColor: GROUP_STROKE, backgroundColor: 'transparent', roundness: {type: 3}, groupIds: together},
      {id: id(`gl:${grp.id}`), type: 'text', x: x + 14, y: y + 10, text: grp.label, fontSize: MIN_FONT, fontFamily: opts.fontFamily, strokeColor: GROUP_STROKE, groupIds: together},
    ];
  });

  const nodes: Skeleton[] = spec.nodes.map(v => {
    const b = boxes.get(v.id)!, look = LOOKS[v.role];
    return {id: id(`n:${v.id}`), type: look.shape, x: b.x, y: b.y, width: b.w, height: b.h, ...style, strokeColor: look.stroke, backgroundColor: look.fill,
      ...(look.shape === 'rectangle' && {roundness: {type: 3}}), label: label(v.label)};
  });

  const arrows: Skeleton[] = spec.edges.map((e, i) => {
    const a = boxes.get(e.from)!, b = boxes.get(e.to)!, route = routes[i];
    const inner = straight(route) ? [] : route.slice(1, -1);
    const centre = (bx: Box) => ({x: bx.x + bx.w / 2, y: bx.y + bx.h / 2});
    const start = edgeOf(a, inner[0] ?? centre(b)), end = edgeOf(b, inner[inner.length - 1] ?? centre(a));
    const pts = [start, ...inner, end];
    return {id: id(`e:${i}`), type: 'arrow', x: start.x, y: start.y, points: pts.map(p => [p.x - start.x, p.y - start.y]), ...style, strokeColor: INK,
      ...(pts.length > 2 && {roundness: {type: 2}}), start: {id: id(`n:${e.from}`)}, end: {id: id(`n:${e.to}`)}, ...(e.label && {label: label(e.label)})};
  });

  const all = [...groups, ...nodes];
  const left = Math.min(...all.map(s => s.x)), top = Math.min(...all.map(s => s.y));
  // (a long step title wraps to the drawing's width, never narrower than TITLE_MIN_W, so it stays on the board)
  const right = Math.max(...all.map(s => s.x + Number(s.width ?? 0))), heads = spec.title ? wrapLines(spec.title, Math.max(right - left, TITLE_MIN_W), measure, TITLE_FONT) : [];
  const title: Skeleton[] = spec.title ? [{id: id('title'), type: 'text', x: left, y: top - TITLE_FONT * LINE * heads.length - 26, text: heads.join('\n'), fontSize: TITLE_FONT, fontFamily: opts.fontFamily, strokeColor: INK}] : [];
  const out = [...groups, ...nodes, ...arrows, ...title];
  const ox = Math.min(...out.map(s => s.x)), oy = Math.min(...out.map(s => s.y));
  return out.map(s => ({...s, x: s.x - ox, y: s.y - oy, customData: BY_TUTOR}));
}
