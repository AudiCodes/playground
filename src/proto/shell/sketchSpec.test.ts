import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LIMITS, MIN_FONT, MIN_H, MIN_W, PROSE_LIMITS, PROSE_WRAP, drawnLine, layoutSketch, parseSpec, type Skeleton, type SketchSpec} from './sketchSpec';
import {FIXTURES, MARKET_EXPLAINER} from './sketchFixtures';
import {explainerSpec} from './explainer';
import {LIBRARY} from './sketchLibrary';

const measure = (text: string, size: number) => text.length * size * 0.55;  // every character as wide as the last: enough for layout rules
const draw = (spec: SketchSpec, wrap?: number) => layoutSketch(spec, measure, {fontFamily: 5, ...(wrap && {wrap})});
const TWO = [{id: 'a', label: 'One', role: 'input'}, {id: 'b', label: 'Two', role: 'output'}];

test('a good spec comes through unchanged, with nothing reported', () => {
  for (const {spec} of Object.values(FIXTURES)) assert.deepEqual(parseSpec(spec), {spec, problems: []});
});

test('a spec is repaired where it can be, and each repair is said', () => {
  const {spec, problems} = parseSpec({
    direction: 'sideways', title: '  Water   cycle ',
    nodes: [...TWO, {id: 'a', label: 'Again', role: 'input'}, {id: 'c', label: 'Odd role', role: 'constructor'}, {id: '', label: 'No id'}, {id: 'd', label: 'x'.repeat(200), role: 'key'}],
    edges: [{from: 'a', to: 'b', label: 'then'}, {from: 'a', to: 'ghost'}, {from: 'b', to: 'b'}],
    groups: [{id: 'g', label: 'Pair', nodes: ['a', 'b']}, {id: 'g', label: 'Same id', nodes: ['c']}, {id: 'h', label: 'Taken', nodes: ['a']}],
  });
  assert.ok(spec);
  assert.equal(spec.direction, 'down');
  assert.equal(spec.title, 'Water cycle');
  assert.deepEqual(spec.nodes.map(n => [n.id, n.role]), [['a', 'input'], ['b', 'output'], ['c', 'process'], ['d', 'key']]);
  assert.equal(spec.nodes[3].label.length, LIMITS.label);
  assert.deepEqual(spec.edges, [{from: 'a', to: 'b', label: 'then'}]);
  assert.deepEqual(spec.groups, [{id: 'g', label: 'Pair', nodes: ['a', 'b']}]);
  const said = problems.join(' ');
  for (const part of ['share the id "a"', 'no known role', 'no id or no label', 'cut to 80', '"ghost"', 'to itself', '"Same id"', '"Taken"', 'direction']) assert.match(said, new RegExp(part));
});

test('what cannot be drawn is refused with the reason', () => {
  for (const bad of [null, 'a flowchart', {}, {nodes: [TWO[0]], edges: [{from: 'a', to: 'ghost'}]}, {nodes: 'many'}]) {
    const {spec, problems} = parseSpec(bad);
    assert.equal(spec, null);
    assert.match(problems.at(-1)!, /at least two nodes/);
  }
});

test('a spec over the limits is cut to them, and the cut is said', () => {
  const nodes = Array.from({length: 30}, (_, i) => ({id: `n${i}`, label: `Node ${i}`, role: 'process'}));
  const {spec, problems} = parseSpec({nodes, edges: Array.from({length: 50}, (_, i) => ({from: `n${i % 20}`, to: `n${(i + 1) % 20}`}))});
  assert.equal(spec!.nodes.length, LIMITS.nodes);
  assert.equal(spec!.edges.length, LIMITS.edges);
  assert.match(problems.join(' '), /first 24 nodes.*first 40 arrows/);
});

test('a ring has no groups, and says so', () => {
  const {spec, problems} = parseSpec({direction: 'ring', nodes: TWO, edges: [{from: 'a', to: 'b'}, {from: 'b', to: 'a'}], groups: [{id: 'g', label: 'Both', nodes: ['a', 'b']}]});
  assert.equal(spec!.groups, undefined);
  assert.match(problems.join(' '), /Groups are not drawn on a ring/);
});

test('a lesson written in whole sentences keeps them under the prose limits', () => {
  const spec = explainerSpec(MARKET_EXPLAINER);
  assert.deepEqual(parseSpec(spec, PROSE_LIMITS), {spec, problems: []});
  assert.ok(spec.nodes.some(n => n.label.length > LIMITS.label), 'the fixture is longer than a tutor label, so the limits matter');
});

test('the tool result names what was drawn and what was left out', () => {
  const {spec, problems} = parseSpec({title: 'T', direction: 'right', nodes: TWO, edges: [{from: 'a', to: 'b'}, {from: 'a', to: 'zz'}]});
  assert.equal(drawnLine(spec!, problems), 'Drawn: 2 boxes, 1 arrow, laid out left to right, under the heading "T". Left out or changed: The arrow from "a" to "zz" was left out: one of them is not a node.');
  assert.match(drawnLine(parseSpec(FIXTURES.market.spec).spec!, []), /^Drawn: 7 boxes, 7 arrows, 2 groups, laid out top to bottom.*Nothing was left out\.$/);
});

// ---- layout: the rules every drawing keeps, whatever the graph

const shapes = (s: Skeleton[]) => s.filter(e => e.id.includes(':n:'));
const box = (e: Skeleton) => ({x: e.x, y: e.y, w: e.width as number, h: e.height as number});
const DRAWINGS: [string, Skeleton[]][] = [
  ...Object.entries(FIXTURES).map(([name, f]) => [name, draw(f.spec)] as [string, Skeleton[]]),
  ['explainer', draw(explainerSpec(MARKET_EXPLAINER), PROSE_WRAP)],
];

for (const [name, drawn] of DRAWINGS) {
  test(`${name}: no two boxes overlap`, () => {
    const all = shapes(drawn).map(box);
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      assert.ok(!(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h), `boxes ${i} and ${j} overlap`);
    }
  });
  test(`${name}: every arrow is bound to a box at both ends`, () => {
    const ids = new Set(shapes(drawn).map(e => e.id)), arrows = drawn.filter(e => e.type === 'arrow');
    assert.ok(arrows.length > 0);
    for (const a of arrows) assert.ok(ids.has((a.start as {id: string}).id) && ids.has((a.end as {id: string}).id), `${a.id} is bound`);
  });
  test(`${name}: no text is under ${MIN_FONT}px, no box under ${MIN_W}x${MIN_H}, and every label fits its box`, () => {
    const sizes = drawn.flatMap(e => [e.fontSize, (e.label as {fontSize?: number} | undefined)?.fontSize]).filter((n): n is number => typeof n === 'number');
    assert.ok(sizes.length > 0 && Math.min(...sizes) >= MIN_FONT);
    for (const e of shapes(drawn)) {
      const {w, h} = box(e), text = (e.label as {text: string}).text, room = e.type === 'rectangle' ? 1 : e.type === 'ellipse' ? Math.SQRT1_2 : 0.5;
      assert.ok(w >= MIN_W && h >= MIN_H, `${e.id} is ${w}x${h}`);
      const longestWord = Math.max(...text.split(' ').map(t => measure(t, MIN_FONT)));
      assert.ok(longestWord <= w * room, `${e.id} is wide enough for its longest word`);
    }
  });
  test(`${name}: every element is marked as the tutor's and starts at the origin`, () => {
    assert.ok(drawn.every(e => (e.customData as {by?: string}).by === 'tutor'));
    assert.equal(Math.min(...drawn.map(e => e.x)), 0);
    assert.equal(Math.min(...drawn.map(e => e.y)), 0);
  });
}

test('a group is drawn round its members, and a heading above everything', () => {
  const drawn = draw(FIXTURES.market.spec), group = drawn.find(e => e.id.endsWith(':g:demand'))!, g = box(group);
  for (const id of ['d1', 'd2']) { const m = box(drawn.find(e => e.id.endsWith(`:n:${id}`))!); assert.ok(m.x >= g.x && m.y >= g.y && m.x + m.w <= g.x + g.w && m.y + m.h <= g.y + g.h); }
  const title = drawn.find(e => e.id.endsWith(':title'))!;
  assert.ok(shapes(drawn).every(e => e.y > title.y));
});

test('a cycle sits on a ring: its loop nodes are the same distance from one centre', () => {
  const drawn = draw(FIXTURES.photosynthesis.spec), on = ['lr', 'carriers', 'calvin', 'spent'].map(id => box(drawn.find(e => e.id.endsWith(`:n:${id}`))!));
  const mid = on.map(b => [b.x + b.w / 2, b.y + b.h / 2]), cx = mid.reduce((s, m) => s + m[0], 0) / 4, cy = mid.reduce((s, m) => s + m[1], 0) / 4;
  const far = mid.map(m => Math.hypot(m[0] - cx, m[1] - cy));
  assert.ok(Math.max(...far) - Math.min(...far) < 1);
});

test('the shape library holds the shapes asked for, each closed outline ending where it began', () => {
  const names = LIBRARY.map(s => s.name);
  for (const want of ['Triangle', 'Star', 'Hexagon', 'Cloud', 'Cylinder', 'Speech bubble', 'Graph axes', 'Number line']) assert.ok(names.includes(want), want);
  for (const name of ['Triangle', 'Star', 'Hexagon', 'Cloud', 'Speech bubble']) {
    const pts = LIBRARY.find(s => s.name === name)!.els[0].points as number[][];
    assert.deepEqual(pts[0], pts.at(-1), `${name} is closed`);
  }
  assert.ok(LIBRARY.every(s => s.els.length > 0 && new Set(s.els.map(e => e.id)).size === s.els.length));
});

test('a long title wraps to the drawing and never runs past it', () => {
  const long = 'Entangled qubits are qubits whose states are linked to each other no matter how far apart they sit';
  const drawn = draw({direction: 'right', title: long, nodes: TWO, edges: [{from: 'a', to: 'b'}]} as SketchSpec);
  const t = drawn.find(e => e.id.endsWith(':title'))!, lines = String(t.text).split('\n');
  assert.ok(lines.length > 1, 'wrapped');
  assert.equal(lines.join(' '), long);
  for (const l of lines) assert.ok(measure(l, 28) <= 520 || !l.includes(' '), l);
});
