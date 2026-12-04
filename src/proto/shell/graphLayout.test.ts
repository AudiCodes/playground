import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fit, FIT_ZOOM, GAP, layout, nodeAt, reveal, toWorld, zoomAt} from './graphLayout';

// three clusters of chains, plus a few loose nodes
const sample = (per: number, clusters = 3) => {
  const nodes: {id: string; cluster?: string}[] = [], edges: {from: string; to: string}[] = [];
  for (let c = 0; c < clusters; c++) for (let i = 0; i < per; i++) {
    nodes.push({id: `${c}-${i}`, cluster: `c${c}`});
    if (i) edges.push({from: `${c}-${Math.floor((i - 1) / 2)}`, to: `${c}-${i}`});
  }
  for (let i = 0; i < 3; i++) nodes.push({id: `x${i}`});
  return {nodes, edges};
};
const dist = (a: {x: number; y: number}, b: {x: number; y: number}) => Math.hypot(a.x - b.x, a.y - b.y);

test('the same graph always lands the same way', () => {
  const {nodes, edges} = sample(20);
  assert.deepEqual(layout(nodes, edges), layout(nodes, edges));
});

test('no two dots sit on top of each other, and every position is a number', () => {
  const {nodes, edges} = sample(40);
  const out = layout(nodes, edges).nodes;
  assert.equal(out.length, nodes.length);
  let closest = Infinity;
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) closest = Math.min(closest, dist(out[i], out[j]));
  assert.ok(out.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)));
  assert.ok(closest > 12, `closest pair ${closest}`);
});

test('linked nodes end up near each other', () => {
  const {nodes, edges} = sample(20);
  const at = new Map(layout(nodes, edges).nodes.map(p => [p.id, p]));
  const linked = edges.map(e => dist(at.get(e.from)!, at.get(e.to)!));
  const mean = linked.reduce((a, b) => a + b, 0) / linked.length;
  assert.ok(mean < GAP * 2, `mean link length ${mean}`);
});

test('a cluster stays together: each node is nearer its own centre than any other, and the circles hold their nodes', () => {
  const {nodes, edges} = sample(25);
  const out = layout(nodes, edges);
  assert.deepEqual(out.clusters.map(c => c.id), ['c0', 'c1', 'c2']);
  for (const p of out.nodes.filter(p => p.cluster)) {
    const own = out.clusters.find(c => c.id === p.cluster)!;
    assert.ok(dist(p, own) <= own.r);
    for (const other of out.clusters) if (other !== own) assert.ok(dist(p, own) < dist(p, other), `${p.id} strayed`);
  }
});

test('a link across clusters does not pull the clusters into one', () => {
  const {nodes, edges} = sample(25);
  const out = layout(nodes, [...edges, {from: '0-3', to: '1-4'}, {from: '1-7', to: '2-2'}]);
  const [a, b, c] = out.clusters;
  assert.ok(dist(a, b) > Math.max(a.r, b.r) && dist(b, c) > Math.max(b.r, c.r));
});

test('nothing, one node, and links to nodes that are not there are all fine', () => {
  assert.deepEqual(layout([], []), {nodes: [], clusters: [], box: {x: 0, y: 0, w: 0, h: 0}});
  const one = layout([{id: 'a', cluster: 'k'}], [{from: 'a', to: 'ghost'}, {from: 'a', to: 'a'}]);
  assert.equal(one.nodes.length, 1);
  assert.ok(Number.isFinite(one.nodes[0].x) && one.clusters[0].r > 0);
});

test('six hundred nodes lay out in well under a second', () => {
  const {nodes, edges} = sample(100, 6);
  const t = performance.now();
  layout(nodes, edges);
  assert.ok(performance.now() - t < 1000);
});

test('fit centres the whole graph in the canvas, fills the pane, and stops zooming a small graph in at FIT_ZOOM', () => {
  const v = fit({x: -500, y: -200, w: 1000, h: 400}, 800, 600);
  assert.ok(Math.abs(v.z - 0.608) < 1e-9, 'the room at the sides is 96 each: (800 - 192) / 1000');
  assert.deepEqual([Math.round(v.x + 0 * v.z), Math.round(v.y + 0 * v.z)], [400, 300]);
  assert.equal(fit({x: 0, y: 0, w: 10, h: 10}, 800, 600).z, FIT_ZOOM);
  const small = fit({x: 0, y: 0, w: 200, h: 200}, 200, 150);
  assert.ok(small.z > 0.4, 'a small pane gives up padding before it gives up the picture');
});

test('reveal moves the view only as far as it takes to bring a point inside the padding', () => {
  const v = {x: 0, y: 0, z: 2};
  assert.deepEqual(reveal(v, {x: 100, y: 100}, 800, 600), v, 'already in view: untouched');
  assert.deepEqual(reveal(v, {x: 500, y: 100}, 800, 600), {x: -260, y: 0, z: 2}, 'off the right: lands 60 in from the right edge');
  assert.deepEqual(reveal(v, {x: -10, y: -10}, 800, 600), {x: 80, y: 80, z: 2}, 'off the top left: lands 60 in from both');
});

test('zooming keeps the point under the cursor where it is, and stops at the limits', () => {
  const v = {x: 30, y: -40, z: 1};
  const before = toWorld(v, 200, 150), z = zoomAt(v, 200, 150, 1.5), after = toWorld(z, 200, 150);
  assert.equal(z.z, 1.5);
  assert.ok(Math.abs(before.x - after.x) < 1e-9 && Math.abs(before.y - after.y) < 1e-9);
  assert.equal(zoomAt(v, 0, 0, 1000).z, 8);
  assert.equal(zoomAt(v, 0, 0, 0.0001).z, 0.15);
});

test('a click finds the nearest node within reach, at any zoom, and nothing in empty space', () => {
  const nodes = [{id: 'a', x: 0, y: 0}, {id: 'b', x: 30, y: 0}];
  const v = {x: 100, y: 100, z: 2};
  assert.equal(nodeAt(nodes, v, 104, 103)?.id, 'a');
  assert.equal(nodeAt(nodes, v, 155, 100)?.id, 'b');
  assert.equal(nodeAt(nodes, v, 130, 100), undefined);
});
