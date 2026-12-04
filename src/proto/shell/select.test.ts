import {test} from 'node:test';
import assert from 'node:assert/strict';
import {addAll, addBlob, addBlobsIn, boxOfMask, clampMove, emptyMask, has, inBox, inkNear, rectOf, removeBlob, shifted, touches} from './select';

// a bitmap from rows of text: '#' is ink
const bmp = (rows: string[]) => {
  const h = rows.length, w = rows[0].length, rgba = new Uint8ClampedArray(w * h * 4);
  rows.forEach((r, y) => [...r].forEach((c, x) => { if (c === '#') rgba[(y * w + x) * 4 + 3] = 255; }));
  return {rgba, w, h};
};
const PIC = bmp([
  '##......#.',
  '.#......#.',
  '..#.....#.',
  '..........',
  '....###...',
]);

test('a click selects the whole blob it lands on, diagonals included, and nothing else', () => {
  const m = emptyMask(PIC.w, PIC.h);
  assert.equal(addBlob(PIC.rgba, m, 0, 0), true);
  assert.deepEqual(m.box, {x: 0, y: 0, w: 3, h: 3});
  assert.equal(has(m, 2, 2), true);
  assert.equal(has(m, 8, 0), false);
  assert.equal(addBlob(PIC.rgba, m, 0, 0), false);  // already selected
  assert.equal(addBlob(PIC.rgba, m, 5, 0), false);  // not ink
});

test('a click near a thin stroke finds it; one too far away does not', () => {
  assert.deepEqual(inkNear(PIC.rgba, PIC.w, PIC.h, 6, 1, 2), [8, 1]);
  assert.equal(inkNear(PIC.rgba, PIC.w, PIC.h, 5, 1, 2), null);
});

test('the marquee selects every blob it touches, whole', () => {
  const m = emptyMask(PIC.w, PIC.h);
  assert.equal(addBlobsIn(PIC.rgba, m, {x: 6, y: 2, w: 3, h: 2.5}), 2);  // the tip of the bar and the end of the line
  assert.equal(has(m, 8, 0), true);
  assert.equal(has(m, 4, 4), true);
  assert.equal(has(m, 0, 0), false);
  assert.deepEqual(m.box, {x: 4, y: 0, w: 5, h: 5});
  assert.equal(addBlobsIn(PIC.rgba, emptyMask(PIC.w, PIC.h), {x: 4, y: 0, w: 2, h: 2}), 0);
});

test('shift-click takes one blob back out and the box shrinks to what is left', () => {
  const m = emptyMask(PIC.w, PIC.h);
  addAll(PIC.rgba, m);
  assert.deepEqual(m.box, {x: 0, y: 0, w: 9, h: 5});
  removeBlob(PIC.rgba, m, 8, 1);
  assert.equal(has(m, 8, 1), false);
  assert.deepEqual(m.box, {x: 0, y: 0, w: 7, h: 5});
  removeBlob(PIC.rgba, m, 0, 0); removeBlob(PIC.rgba, m, 5, 4);
  assert.equal(boxOfMask(m), null);
});

test('a moved selection keeps its shape, and a move is held inside the bitmap', () => {
  const m = emptyMask(PIC.w, PIC.h);
  addBlob(PIC.rgba, m, 8, 0);
  const s = shifted(m, -3, 1);
  assert.deepEqual(s.box, {x: 5, y: 1, w: 1, h: 3});
  assert.equal(has(s, 5, 3), true);
  assert.equal(has(s, 8, 0), false);
  assert.deepEqual(clampMove(m.box, PIC.w, PIC.h, 5, 9), [1, 2]);
  assert.deepEqual(clampMove(m.box, PIC.w, PIC.h, -20, -4), [-8, 0]);
  assert.deepEqual(clampMove(null, PIC.w, PIC.h, 5, 9), [5, 9]);
});

test('rectangles: a drag in any direction, touching, and a padded hit', () => {
  assert.deepEqual(rectOf([5, 9], [2, 3]), {x: 2, y: 3, w: 3, h: 6});
  assert.equal(touches({x: 0, y: 0, w: 2, h: 2}, {x: 2, y: 2, w: 1, h: 1}), true);
  assert.equal(touches({x: 0, y: 0, w: 2, h: 2}, {x: 3, y: 0, w: 1, h: 1}), false);
  assert.equal(inBox({x: 2, y: 2, w: 2, h: 2}, 1, 1, 1), true);
  assert.equal(inBox({x: 2, y: 2, w: 2, h: 2}, 0, 0, 1), false);
});

import {anyInk, capHistory, clampPoint, padBox, softEdge} from './select';

test('the faint edge around a selection is found, so a lift leaves no ghost; a far faint pixel and other ink are left alone', () => {
  // one row: faint(8) faint(8) INK INK faint(8) clear faint(8) clear INK
  const alpha = [8, 8, 255, 255, 8, 0, 8, 0, 255], w = alpha.length;
  const rgba = new Uint8ClampedArray(w * 4); alpha.forEach((a, i) => { rgba[i * 4 + 3] = a; });
  const m = emptyMask(w, 1);
  addBlob(rgba, m, 2, 0);
  assert.deepEqual(m.box, {x: 2, y: 0, w: 2, h: 1});
  const r = padBox(m.box!, 2, w, 1);
  assert.deepEqual(r, {x: 0, y: 0, w: 6, h: 1});
  const region = rgba.slice(r.x * 4, (r.x + r.w) * 4);
  assert.deepEqual([...softEdge(region, r, m)], [1, 1, 0, 0, 1, 0]);  // both sides within reach; the selected pixels are not edge
  assert.equal(anyInk(rgba), true);
  assert.equal(anyInk(new Uint8ClampedArray([0, 0, 0, 8, 0, 0, 0, 15])), false);  // only faint residue: not ink
});

test('a padded box stays inside the bitmap', () => {
  assert.deepEqual(padBox({x: 1, y: 0, w: 3, h: 2}, 2, 5, 3), {x: 0, y: 0, w: 5, h: 3});
});

test('undo history keeps the newest steps that fit the byte budget, at least one, at most the step limit', () => {
  const s = (n: number, bytes: number) => ({n, bytes});
  assert.deepEqual(capHistory([s(1, 40), s(2, 40), s(3, 40)], 100).map(x => x.n), [2, 3]);
  assert.deepEqual(capHistory([s(1, 40), s(2, 500)], 100).map(x => x.n), [2]);  // one oversized step is still kept
  assert.deepEqual(capHistory(Array.from({length: 9}, (_, i) => s(i, 1)), 100).map(x => x.n), [3, 4, 5, 6, 7, 8]);
  assert.deepEqual(capHistory([], 100), []);
});

test('a moved note is kept on the sketch', () => {
  assert.deepEqual(clampPoint(-30, 500, 400, 300), [0, 276]);
  assert.deepEqual(clampPoint(50, 60, 400, 300), [50, 60]);
});
