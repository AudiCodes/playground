import {test} from 'node:test';
import assert from 'node:assert/strict';
import {boundsOf, boxToScreen, boxToWorld, decode, encode, erase, fitView, gridGap, hitStroke, legacySize, moved, pack, panBy, simplify, strokesIn, toScreen, toWorld, unpack, zoomAt, zoomStep, Z_MAX, Z_MIN, type Stroke} from './inkspace';
import {heldRatio, minSize, MIN_H, MIN_W} from './dock';

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);
const line = (id: string, ...pts: number[]): Stroke => ({id, w: 2, pts});

test('screen and world points map both ways through a view', () => {
  const v = {x: 100, y: -50, z: 2};
  assert.deepEqual(toWorld(v, 0, 0), [100, -50]);
  assert.deepEqual(toScreen(v, 110, -40), [20, 20]);
  const [sx, sy] = toScreen(v, ...toWorld(v, 333, 77)); near(sx, 333); near(sy, 77);
  assert.deepEqual(boxToScreen(v, boxToWorld(v, {x: 10, y: 20, w: 30, h: 40})), {x: 10, y: 20, w: 30, h: 40});
});

test('zooming keeps the world point under the pointer where it is, and stays in range', () => {
  const v = {x: 40, y: 10, z: 1}, before = toWorld(v, 200, 150);
  for (const z of [.5, 2, 3.3]) { const n = zoomAt(v, 200, 150, z), after = toWorld(n, 200, 150); near(after[0], before[0]); near(after[1], before[1]); assert.equal(n.z, z); }
  assert.equal(zoomAt(v, 0, 0, 99).z, Z_MAX);
  assert.equal(zoomAt(v, 0, 0, .001).z, Z_MIN);
});

test('panning moves the view by screen px over the zoom', () => {
  assert.deepEqual(panBy({x: 0, y: 0, z: 2}, 100, -40), {x: 50, y: -20, z: 2});
});

test('fit shows all the content centred, never above 100%, and is home when there is none', () => {
  assert.deepEqual(fitView(null, 800, 600), {x: 0, y: 0, z: 1});
  const small = fitView({x: 1000, y: 1000, w: 100, h: 100}, 800, 600);
  assert.equal(small.z, 1);
  assert.deepEqual(toScreen(small, 1050, 1050), [400, 300]);
  const big = fitView({x: 0, y: 0, w: 4000, h: 1000}, 800, 600), b = boxToScreen(big, {x: 0, y: 0, w: 4000, h: 1000});
  assert.ok(big.z < 1 && b.x >= 47.9 && b.x + b.w <= 752.1 && b.y >= 0 && b.y + b.h <= 600);
  assert.equal(fitView({x: 0, y: 0, w: 1e6, h: 1e6}, 800, 600).z, Z_MIN);
});

test('zoom steps walk the stops and end at the limits', () => {
  assert.equal(zoomStep(1, 1), 1.5); assert.equal(zoomStep(1, -1), .75); assert.equal(zoomStep(.6, 1), .75); assert.equal(zoomStep(4, 1), 4); assert.equal(zoomStep(.1, -1), .1);
});

test('a stroke is hit near its line, not inside its bounding box, and the newest wins', () => {
  const a = line('a', 0, 0, 100, 100), b = line('b', 0, 100, 100, 0);
  assert.equal(hitStroke([a], 50, 52, 4), 'a');
  assert.equal(hitStroke([a], 80, 20, 4), null);  // inside the box, far from the line
  assert.equal(hitStroke([a, b], 50, 50, 4), 'b');
  assert.equal(hitStroke([a], 50, 60, 4 / 0.5), 'a');  // zoomed out to 50%, the same 4 screen px reach is 8 world units
  assert.deepEqual(boundsOf(a), {x: 0, y: 0, w: 100, h: 100});
});

test('a marquee takes strokes it touches: a point inside it or a segment crossing it', () => {
  const a = line('a', 0, 0, 100, 0), b = line('b', 0, 50, 100, 50), far = line('c', 500, 500, 600, 600);
  assert.deepEqual(strokesIn([a, b, far], {x: 40, y: -10, w: 20, h: 20}), ['a']);  // crosses, no point inside
  assert.deepEqual(strokesIn([a, b, far], {x: -5, y: -5, w: 10, h: 70}), ['a', 'b']);
  assert.deepEqual(strokesIn([a, b, far], {x: 200, y: 200, w: 50, h: 50}), []);
  assert.deepEqual(strokesIn([line('d', 0, 0, 100, 100)], {x: 60, y: 10, w: 20, h: 20}), []);  // the corner of its box, not the line
});

test('moving a stroke shifts every point', () => {
  assert.deepEqual(moved(line('a', 1, 2, 3, 4), 10, -5).pts, [11, -3, 13, -1]);
});

test('simplify drops points on the line and keeps corners and ends', () => {
  const straight: number[] = []; for (let i = 0; i <= 100; i++) straight.push(i, 0);
  assert.deepEqual(simplify(straight, .3), [0, 0, 100, 0]);
  const corner = [0, 0, 50, 0, 100, 0, 100, 50, 100, 100];
  assert.deepEqual(simplify(corner, .3), [0, 0, 100, 0, 100, 100]);
  const wave: number[] = []; for (let i = 0; i <= 200; i++) wave.push(i, Math.sin(i / 10) * 20);
  const s = simplify(wave, .35);
  assert.ok(s.length < wave.length / 2 && s.length > 8);
  for (let i = 0; i < wave.length; i += 2) assert.ok(hitStroke([{id: 'w', w: 0, pts: s}], wave[i], wave[i + 1], .36) === 'w');  // never more than eps off
});

test('the eraser cuts a stroke where it passes, even between two far points, and leaves the rest alone', () => {
  let n = 0; const id = () => `n${++n}`;
  const a = line('a', 0, 0, 300, 0), other = line('o', 0, 200, 300, 200);
  const out = erase([a, other], 150, -20, 150, 20, 9, id);
  assert.equal(out.length, 3);
  assert.equal(out.at(-1), other);  // untouched strokes are the same objects
  const [left, right] = out;
  assert.equal(left.id, 'a'); assert.equal(right.id, 'n1');
  assert.ok(boundsOf(left).w > 130 && boundsOf(left).x === 0 && boundsOf(left).x + boundsOf(left).w < 141);
  assert.ok(boundsOf(right).x > 159 && boundsOf(right).x + boundsOf(right).w === 300);
  assert.deepEqual(erase([a], 150, -200, 150, -100, 9, id), [a]);  // it never reached the stroke
  assert.deepEqual(erase([line('dot', 5, 5, 5.01, 5)], 0, 0, 10, 10, 9, id), []);  // a dot under it is gone
});

test('points survive storing to a tenth of a unit, and a broken string decodes to what it can', () => {
  const pts = [12.34, -5.67, 12.44, -5.07, 300, 1e4];
  const back = decode(encode(pts));
  assert.equal(back.length, pts.length);
  back.forEach((v, i) => near(v, pts[i], .051));
  assert.equal(encode([1, 2, 1.5, 2.5]), '10 20 5 5');
  assert.deepEqual(decode(''), []);
  assert.deepEqual(decode('10 20 x 5'), [1, 2]);
  assert.deepEqual(unpack([{id: 'a', w: 2, d: '10 20 5 5'}, {id: 'bad', w: 2, d: ''}]).map(s => s.id), ['a']);
  assert.deepEqual(unpack(undefined), []);
});

test('a sketch over its budget is stored coarser, and says so when even that does not fit', () => {
  const wave: number[] = []; for (let i = 0; i <= 2000; i++) wave.push(i, Math.sin(i / 3) * 4 + Math.sin(i * 7) * .5);
  const s = [{id: 'w', w: 2, pts: wave}];
  const whole = pack(s);
  assert.equal(whole.full, false);
  const tight = pack(s, whole.stored[0].d.length - 1);
  assert.equal(tight.full, false);
  assert.ok(tight.stored[0].d.length < whole.stored[0].d.length);
  assert.equal(pack(s, 10).full, true);
  assert.equal(pack([s[0], s[0]], 1e9, 1).full, true);
});

test('a drawing stored as a picture keeps its on-screen size at the origin', () => {
  assert.deepEqual(legacySize(1600, 1000, 2), {w: 800, h: 500});
  assert.deepEqual(legacySize(800, 500, 1), {w: 800, h: 500});
  assert.deepEqual(legacySize(800, 500, 0), {w: 800, h: 500});
});

test('the dot grid never gets tighter than 14px', () => {
  assert.equal(gridGap(1), 22); assert.equal(gridGap(2), 44);
  for (const z of [.1, .25, .5, .6]) assert.ok(gridGap(z) >= 14);
});

test('a split holds both sides at their minimum, shares by need when there is no room, and leaves the ratio alone with no size', () => {
  const two = {dir: 'col' as const, ratio: .05, a: 1, b: 2};
  near(heldRatio(two, 1000), MIN_H / 1000);
  near(heldRatio({...two, ratio: .99}, 1000), 1 - MIN_H / 1000);
  assert.equal(heldRatio({...two, ratio: .4}, 1000), .4);
  assert.equal(heldRatio(two, 200), .5);
  assert.equal(heldRatio(two, 0), .05);
  const nested = {dir: 'col' as const, ratio: .9, a: 1, b: {dir: 'col' as const, ratio: .5, a: 2, b: 3}};
  assert.deepEqual(minSize(nested), {w: MIN_W, h: MIN_H * 3});
  near(heldRatio(nested, 900), 1 - MIN_H * 2 / 900);
  assert.deepEqual(minSize({dir: 'row', ratio: .5, a: 1, b: nested}), {w: MIN_W * 2, h: MIN_H * 3});
});
