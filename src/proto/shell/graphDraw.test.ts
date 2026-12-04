import {test} from 'node:test';
import assert from 'node:assert/strict';
import {draw, namesAt, pickLabels, sceneOf, spotsOf, type Box, type Ink, type Look} from './graphDraw';
import {layout, fit} from './graphLayout';
import {viewOf, type GraphData, type Place} from './graphView';

// a 2D context that only writes down what was asked of it; every letter is 7 wide
function pen() {
  const text: {s: string; x: number; y: number; w: number}[] = [], lines: number[][] = [], fills: string[] = [];
  let dots = 0;
  const g = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => k in t ? t[k]
      : k === 'fillText' ? (s: string, x: number, y: number) => { text.push({s, x, y, w: s.length * 7}); }
      : k === 'measureText' ? (s: string) => ({width: s.length * 7})
      : k === 'arc' ? () => { dots++; }
      : k === 'fill' ? () => { fills.push(String(t.fillStyle)); }
      : k === 'lineTo' ? (x: number, y: number) => { lines.push([x, y]); }
      : () => {},
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  return {g: g as unknown as CanvasRenderingContext2D, text, lines, fills, names: () => text.map(t => t.s).sort(), dots: () => dots};
}

const ink: Ink = {bg: 'bg', text: 'text', muted: 'muted', faint: 'faint', series: ['one', 'two', 'three']};
const places: Place[] = [{id: 'p1', title: 'Fusion startup', kind: 'project'}, {id: 'w1', title: 'Scratch', kind: 'whiteboard'}];
const node = (id: string, name: string, boards: string[]) => ({id, name, statement: '', aliases: [], boards});
const data: GraphData = {
  nodes: [node('a', 'Lawson criterion', ['p1']), node('b', 'Triple product', ['p1']), node('c', 'Confinement time', ['w1']), node('d', 'Orphan idea', ['gone'])],
  edges: [{from: 'a', to: 'b', kind: 'requires'}],
};
const W = 900, H = 600;
const sceneFor = (d: GraphData, pl = places) => { const seen = viewOf(d, pl); return sceneOf(seen, layout(seen.nodes.map(n => ({id: n.id, cluster: n.cluster})), seen.edges)); };
const frame = (look: Look = {}, zoom = 1, d = data, pl = places) => {
  const s = sceneFor(d, pl), p = pen(), v = fit(s.lay.box, W, H), z = v.z * zoom;
  draw(p.g, W, H, s, {z, x: W / 2 - (s.lay.box.x + s.lay.box.w / 2) * z, y: H / 2 - (s.lay.box.y + s.lay.box.h / 2) * z}, {fitZ: v.z, ...look}, ink);
  return p;
};
const overlap = (t: {x: number; y: number; w: number}[]) => t.some((a, i) => t.some((b, j) => j > i && a.x < b.x + b.w && b.x < a.x + a.w && Math.abs(a.y - b.y) < 12));

// 40 ideas on one whiteboard, linked in a chain: more names than the fitted view has earned
const big: GraphData = {
  nodes: Array.from({length: 40}, (_, i) => node(`n${i}`, `Proposition number ${i} with a long name`, ['p1'])),
  edges: Array.from({length: 39}, (_, i) => ({from: `n${i}`, to: `n${i + 1}`, kind: 'requires' as const})),
};

test('fitted to the pane, only where each group came from and a few of the most linked ideas are named', () => {
  const p = frame({}, 1, big);
  const names = p.names().filter(s => s.startsWith('Proposition'));
  assert.ok(names.length >= 1 && names.length <= 5, `${names.length} names`);
  assert.ok(p.names().includes('Fusion startup'));
});

test('zooming in earns more names, and no two names ever overlap', () => {
  const count = (z: number) => { const p = frame({}, z, big); assert.equal(overlap(p.text), false, `overlap at ${z}`); return p.text.length; };
  const at = [1, 1.5, 2, 3].map(count);
  assert.ok(at[0] < at[1] && at[1] <= at[2], at.join(' '));
});

test('the idea in focus and the ideas it links to are named whatever the zoom, and the rest are not', () => {
  assert.deepEqual(frame({picked: 'a'}).names(), ['Fusion startup', 'Lawson criterion', 'Scratch', 'Triple product']);
  assert.deepEqual(frame({lit: 'c'}).names(), ['Confinement time', 'Fusion startup', 'Scratch']);
  // in a crowd the picked idea is always named; a neighbour is named only if there is room, and nothing else is
  const p = frame({picked: 'n7'}, 1, big), named = p.names().filter(s => s.startsWith('Proposition')).map(s => s.slice(19, 21).trim());
  assert.ok(named.includes('7') && named.every(n => ['6', '7', '8'].includes(n)), named.join(' '));
  assert.equal(overlap(p.text), false);
});

test('a searched list names only what matches', () => {
  const p = frame({keep: new Set(['c'])});
  assert.deepEqual(p.names().filter(s => !['Fusion startup', 'Scratch'].includes(s)), ['Confinement time']);
});

test('every node gets a dot in the colour of its cluster, and the app\'s faint ink when it has none', () => {
  const p = frame();
  assert.equal(p.dots(), 4);
  assert.deepEqual([...new Set(p.fills)].sort(), ['faint', 'one', 'two']);
});

test('an idea the tutor only taught is a ring on the page\'s own surface; the learner\'s ideas are filled in their colour', () => {
  const held: GraphData = {...data, nodes: data.nodes.map((n, i) => ({...n, hold: i === 0 ? 'yours' as const : 'seen' as const}))};
  const p = frame({}, 1, held);
  assert.equal(p.dots(), 4);
  assert.deepEqual([...new Set(p.fills)].sort(), ['bg', 'one']);
  assert.deepEqual(frame({}, 1, {...data, nodes: data.nodes.map(n => ({...n, hold: 'yours' as const}))}).fills.includes('bg'), false);
});

test('a link is one line with a two-stroke arrowhead at the conclusion', () => {
  const s = sceneFor(data), p = frame(), v = fit(s.lay.box, W, H);
  assert.equal(p.lines.length, 3);
  const tip = p.lines[0], b = s.at.get('b')!, a = s.at.get('a')!;
  const to = (n: {x: number; y: number}) => Math.hypot(n.x * v.z + v.x - tip[0], n.y * v.z + v.y - tip[1]);
  assert.ok(to(b) < 12 && to(a) > to(b), 'the line ends at the node the edge points to');
});

test('an empty scene and a missing scene draw nothing and do not throw', () => {
  const p = pen();
  draw(p.g, W, H, null, {x: 0, y: 0, z: 1}, {}, ink);
  draw(p.g, W, H, sceneOf({nodes: [], edges: [], clusters: []}, layout([], [])), {x: 0, y: 0, z: 1}, {picked: 'ghost'}, ink);
  assert.deepEqual([p.text, p.dots()], [[], 0]);
});

test('names are handed out by how linked an idea is: a few when fitted, all of them at twice that zoom', () => {
  assert.deepEqual([namesAt(80, 1, 1), namesAt(80, 1.5, 1), namesAt(80, 2, 1), namesAt(80, 9, 1), namesAt(80, 0.5, 1)], [10, 45, 80, 80, 10]);
  assert.deepEqual([namesAt(12, 0.6, 0.6), namesAt(2, 1, 1), namesAt(0, 1, 1)], [3, 2, 0]);
  assert.deepEqual(sceneFor(big).rank.slice(-2).sort(), ['n0', 'n39'], 'the two ends of the chain have one link each, so they are named last');
});

test('a name takes the first free spot around its dot, and is left out when there is none', () => {
  const dot: Box = {x: 95, y: 95, w: 10, h: 10};
  const spots = spotsOf(100, 100, 60, 5);
  assert.deepEqual(pickLabels([{id: 'a', spots}], [dot]).get('a'), spots[0], 'under the dot when nothing is in the way');
  const under: Box = {x: 80, y: 110, w: 40, h: 10};
  assert.deepEqual(pickLabels([{id: 'a', spots}], [dot, under]).get('a'), spots[1], 'over it when something sits under');
  const both = pickLabels([{id: 'a', spots}, {id: 'b', spots}], [dot]);
  assert.deepEqual([both.get('a'), both.get('b')], [spots[0], spots[1]], 'the second of two on one dot moves; the first keeps the best spot');
  const wall: Box = {x: 0, y: 0, w: 300, h: 300};
  assert.equal(pickLabels([{id: 'a', spots}], [wall]).size, 0);
  const tight = pickLabels([{id: 'a', spots: [spots[0]]}, {id: 'b', spots: [spots[0]]}, {id: 'c', spots: [{...spots[0], y: 400}]}]);
  assert.deepEqual([...tight.keys()], ['a', 'c'], 'earlier wins: the order is the priority');
});
