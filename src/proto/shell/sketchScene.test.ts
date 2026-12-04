import {test} from 'node:test';
import assert from 'node:assert/strict';
import {NOTE_FONT, OLD_INK, SCENE_MAX, fromOld, hasOld, readScene, savedPane, toScroll, toView, typedOf, writeScene, type El} from './sketchScene';
import {unpack} from './inkspace';
import {OLD_SKETCH} from './sketchFixtures';

// elements as Excalidraw 0.18 holds them, with every default filled in
const live = {angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null,
  roundness: null, boundElements: null, link: null, locked: false, isDeleted: false, version: 7, versionNonce: 123, updated: 1700000000000, index: 'a0', seed: 42};
const RECT: El = {...live, id: 'r1', type: 'rectangle', x: 10.123456, y: 20, width: 120, height: 60, backgroundColor: '#b2f2bb', roundness: {type: 3}, boundElements: [{id: 't1', type: 'text'}, {id: 'a1', type: 'arrow'}], customData: {by: 'tutor'}};
const LABEL: El = {...live, id: 't1', type: 'text', x: 30, y: 40, width: 80, height: 20, text: 'Chi-square\ntest', originalText: 'Chi-square test', fontSize: 16, fontFamily: 5, textAlign: 'center', verticalAlign: 'middle', containerId: 'r1', autoResize: true, lineHeight: 1.25};
const ARROW: El = {...live, id: 'a1', type: 'arrow', x: 70, y: 85, width: 0, height: 80, points: [[0, 0], [0.004, 80.126]], startBinding: {elementId: 'r1', focus: 0, gap: 5}, endBinding: null, startArrowhead: null, endArrowhead: 'arrow', elbowed: false, lastCommittedPoint: null};
const PEN: El = {...live, id: 'f1', type: 'freedraw', x: 5, y: 5, width: 30, height: 12.5, points: [[0, 0], [10.04, 4.26], [20, 8], [30, 12.5]], pressures: [], simulatePressure: true, lastCommittedPoint: [30, 12.5]};
const STYLUS: El = {...PEN, id: 'f2', pressures: [0.2, 0.456789, 0.5, 0.3], simulatePressure: false};
const IMAGE: El = {...live, id: 'i1', type: 'image', x: 0, y: 0, width: 300, height: 200, fileId: 'file-a', status: 'saved', scale: [1, 1], crop: null};
const GONE: El = {...RECT, id: 'r2', isDeleted: true};
const ALL = [RECT, LABEL, ARROW, PEN, STYLUS, IMAGE, GONE];
const FILES = {'file-a': {src: 'https://storage.example/abc', type: 'image/png'}};

test('a scene comes back from storage with everything a learner would see', () => {
  const {scene, waiting, full} = writeScene(ALL, FILES);
  assert.deepEqual([waiting, full], [[], false]);
  const back = readScene(scene)!;
  assert.deepEqual(back.files, FILES);
  assert.deepEqual(back.els.map(e => e.id), ['r1', 't1', 'a1', 'f1', 'f2', 'i1'], 'in order, without the deleted one');
  const [rect, label, arrow, pen, stylus, image] = back.els;
  assert.deepEqual([rect.x, rect.width, rect.backgroundColor, rect.roundness, rect.boundElements, rect.customData], [10.12, 120, '#b2f2bb', {type: 3}, RECT.boundElements, {by: 'tutor'}]);
  assert.deepEqual([label.text, label.originalText, label.containerId, label.textAlign, label.fontSize, label.fontFamily, label.lineHeight], ['Chi-square\ntest', 'Chi-square test', 'r1', 'center', 16, 5, 1.25]);
  assert.deepEqual([arrow.points, arrow.startBinding, arrow.elbowed], [[[0, 0], [0, 80.13]], ARROW.startBinding, false]);
  assert.deepEqual([pen.points, pen.pressures, pen.simulatePressure], [[[0, 0], [10, 4.3], [20, 8], [30, 12.5]], [], true]);
  assert.deepEqual([stylus.pressures, stylus.simulatePressure], [[0.2, 0.46, 0.5, 0.3], false]);
  assert.deepEqual([image.fileId, image.status, image.width], ['file-a', 'saved', 300]);
});

test('storing twice changes nothing: what is read back writes the same scene', () => {
  const once = writeScene(ALL, FILES).scene;
  assert.deepEqual(JSON.parse(writeScene(readScene(once)!.els, FILES).scene), JSON.parse(once));
});

test('only what differs from Excalidraw\'s defaults is stored, and never its counters', () => {
  const stored = JSON.parse(writeScene([RECT, PEN], {}).scene).els as Record<string, unknown>[];
  for (const key of ['version', 'versionNonce', 'updated', 'index', 'isDeleted', 'angle', 'strokeColor', 'fillStyle', 'opacity', 'groupIds', 'locked']) assert.ok(!(key in stored[0]), key);
  assert.deepEqual(Object.keys(stored[1]).sort(), ['d', 'height', 'id', 'simulatePressure', 'type', 'width', 'x', 'y']);
  assert.equal(stored[1].d, '0 0 100 43 100 37 100 45');
});

test('a pasted image is stored as an address, never inline, and waits until its file is in storage', () => {
  const pasted: El = {...IMAGE, id: 'i2', fileId: 'file-b'};
  const before = writeScene([RECT, IMAGE, pasted], FILES);
  assert.deepEqual(before.waiting, ['file-b']);
  assert.deepEqual(readScene(before.scene)!.els.map(e => e.id), ['r1', 'i1']);
  assert.ok(!/base64|dataURL/.test(before.scene));
  const after = writeScene([RECT, IMAGE, pasted], {...FILES, 'file-b': {src: 'https://storage.example/def', type: 'image/jpeg'}});
  assert.deepEqual([after.waiting, readScene(after.scene)!.els.length, Object.keys(readScene(after.scene)!.files)], [[], 3, ['file-a', 'file-b']]);
  assert.deepEqual(readScene(writeScene([RECT], FILES).scene)!.files, {}, 'a file no image uses is not kept');
});

test('a sketch over its budget is reported full', () => {
  const many = Array.from({length: 40}, (_, i) => ({...PEN, id: `f${i}`, points: Array.from({length: 400}, (_, k) => [k * 3.1, Math.sin(k) * 40])}));
  assert.equal(writeScene(many, {}).full, false);
  assert.equal(writeScene(many, {}, 20_000).full, true);
  assert.ok(SCENE_MAX < 1024 * 1024, 'under the 1 MiB a stored record may be');
});

test('what is not a scene reads as none', () => {
  for (const bad of [undefined, '', 'not json', '{"v":2,"els":[]}', '{"v":1}', '[]']) assert.equal(readScene(bad), null);
  assert.deepEqual(readScene('{"v":1,"els":[{"id":"x","type":"rectangle","x":1,"y":2},{"id":"y"},null]}')!.els.map(e => e.id), ['x']);
});

test('typed text is listed for the tutor: short, with labels, without deleted text', () => {
  assert.deepEqual(typedOf([RECT, LABEL, {...LABEL, id: 't2', text: '  '}, {...LABEL, id: 't3', isDeleted: true}, {...LABEL, id: 't4', text: 'x'.repeat(500)}]).map(t => [t.id, t.text.length]), [['t1', 15], ['t4', 200]]);
});

test('the stored view is the same part of the canvas in Excalidraw\'s terms', () => {
  assert.deepEqual(toScroll({x: 120, y: -40, z: 0.5}), {scrollX: -120, scrollY: 40, zoom: 0.5});
  assert.deepEqual(toView({scrollX: -120, scrollY: 40, zoom: 0.5}), {x: 120, y: -40, z: 0.5});
});

// ---- a sketch stored before the scene existed (the fixture is the old stored shape)

test('an old sketch is recognised by its old fields', () => {
  assert.equal(hasOld(OLD_SKETCH), true);
  assert.equal(hasOld({}), false);
  assert.equal(hasOld({marks: OLD_SKETCH.marks, inkAt: {x: 1, y: 1}}), false);
});

test('every old stroke becomes a pen stroke through the same points', () => {
  const {els} = fromOld({...OLD_SKETCH, ink: 'data:image/png;base64,AAAA'}), strokes = unpack(OLD_SKETCH.strokes);
  const pens = els.filter(e => e.type === 'freedraw');
  assert.equal(pens.length, strokes.length);
  for (const s of strokes) {
    const pen = pens.find(e => e.id === `old-${s.id}`)!, pts = (pen.points as number[][]).map(p => [p[0] + pen.x, p[1] + pen.y]);
    assert.deepEqual(pts[0], [s.pts[0], s.pts[1]], 'starts where it started');
    assert.deepEqual(pts.at(-1), s.pts.slice(-2), 'ends where it ended');
    for (let i = 0; i < s.pts.length; i += 2) assert.ok(pts.some(p => Math.hypot(p[0] - s.pts[i], p[1] - s.pts[i + 1]) < 0.01), 'passes through every old point');
    for (let i = 1; i < pts.length; i++) assert.ok(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) <= 6.01, 'no long gap for Excalidraw to cut a corner across');
    assert.equal((pen.pressures as number[]).length, pts.length);
    assert.equal(pen.simulatePressure, false);
    assert.equal(pen.width, Math.max(...pts.map(p => p[0])) - pen.x);
  }
  assert.deepEqual(pens.map(p => p.strokeWidth), [1, 1, 1, 2, 1], 'the heavier old line stays heavier');
});

test('every old note becomes text at the same place, as wide as it was', () => {
  const {els} = fromOld(OLD_SKETCH), texts = els.filter(e => e.type === 'text');
  assert.deepEqual(texts.map(t => [t.id, t.x, t.y, t.text]), OLD_SKETCH.notes!.map(n => [`old-${n.id}`, n.x, n.y, n.text]));
  assert.deepEqual(texts.map(t => [t.autoResize, t.autoResize ? null : t.width]), [[false, 292], [false, 292], [true, null]]);
  assert.ok(texts.every(t => t.fontFamily === NOTE_FONT && t.fontSize === 15));
  assert.equal(fromOld({notes: [{id: 'n', x: 0, y: 0, text: 'word '.repeat(40)}]}).els[0].width, 360, 'a long note with no width wraps at the old 360');
  assert.deepEqual(fromOld({notes: [{id: 'n', x: 0, y: 0, text: '   '}]}).els, [], 'an emptied note is not carried over');
});

test('the old bitmap becomes one image where it sat, and only when there is one', () => {
  const {els} = fromOld({...OLD_SKETCH, ink: 'data:image/png;base64,AAAA'});
  assert.deepEqual(els.filter(e => e.type === 'image').map(e => [e.id, e.fileId, e.x, e.y]), [[OLD_INK, OLD_INK, 40, 380]]);
  assert.equal(els[0].type, 'image', 'under the strokes, as it was drawn');
  assert.equal(fromOld(OLD_SKETCH).els.some(e => e.type === 'image'), false);
});

test('a comment written on a mark is kept beside its note; a highlight alone is dropped', () => {
  const {comments} = fromOld(OLD_SKETCH);
  assert.deepEqual(comments.map(c => c.text), ['"who was recorded": people or robots', 'Ask this before counting hours']);
  assert.ok(comments.every(c => c.x === 42 + 292 + 28));
  assert.ok(comments[1].y - comments[0].y >= 150, 'two comments do not sit on each other');
});

test('a converted sketch stores and reads back like any other', () => {
  const {els} = fromOld(OLD_SKETCH), back = readScene(writeScene(els, {}).scene)!;
  assert.deepEqual(back.els.map(e => [e.id, e.type]), els.map(e => [e.id, e.type]));
  const pen = els.find(e => e.id === 'old-wave0001')!, again = back.els.find(e => e.id === 'old-wave0001')!;
  assert.equal((again.points as number[][]).length, (pen.points as number[][]).length);
  assert.deepEqual(again.pressures, pen.pressures);
});

// ---- what a save writes to the pane

test('a save writes the scene and the typed text, and leaves a pane that never had old fields alone', () => {
  const write = savedPane([RECT, LABEL, GONE], {}, {})!;
  assert.deepEqual(Object.keys(write).sort(), ['scene', 'typed']);
  assert.deepEqual(readScene(write.scene)!.els.map(e => e.id), ['r1', 't1']);
  assert.deepEqual(write.typed, [{id: 't1', text: 'Chi-square test'}]);
  assert.deepEqual(savedPane([GONE], {}, {}), {scene: undefined, typed: undefined}, 'an emptied sketch stores no scene');
});

test('the first save of an old sketch takes its old fields off the pane', () => {
  const {els} = fromOld(OLD_SKETCH), write = savedPane(els, {}, OLD_SKETCH)!;
  for (const key of ['strokes', 'notes', 'marks', 'ink', 'inkAt'] as const) { assert.ok(key in write, key); assert.equal(write[key], undefined); }
  assert.ok(readScene(write.scene)!.els.length >= 8);
});

test('the old bitmap stays on the pane until its copy is in file storage, or it was removed from the sketch', () => {
  const pane = {...OLD_SKETCH, ink: 'data:image/png;base64,AAAA'}, {els} = fromOld(pane);
  const waiting = savedPane(els, {}, pane)!;
  assert.deepEqual([waiting.ink, waiting.inkAt, waiting.strokes], [pane.ink, pane.inkAt, undefined]);
  assert.ok(!readScene(waiting.scene)!.els.some(e => e.type === 'image'), 'and the scene does not point at a file that is not there');
  const landed = savedPane(els, {[OLD_INK]: {src: 'https://storage.example/ink', type: 'image/png'}}, pane)!;
  assert.deepEqual([landed.ink, landed.inkAt], [undefined, undefined]);
  assert.ok(readScene(landed.scene)!.els.some(e => e.id === OLD_INK));
  const removed = savedPane(els.filter(e => e.id !== OLD_INK), {}, pane)!;
  assert.equal(removed.ink, undefined);
});

test('a sketch over its budget writes nothing, so what was stored before stays', () => {
  assert.equal(savedPane(fromOld(OLD_SKETCH).els, {}, OLD_SKETCH, 500), null);
});

test('a turned shape comes back at the angle it was turned to', () => {
  const back = readScene(writeScene([{...RECT, angle: Math.PI / 2}], {}).scene)!.els[0];
  assert.ok(Math.abs((back.angle as number) - Math.PI / 2) < 1e-4);
});
