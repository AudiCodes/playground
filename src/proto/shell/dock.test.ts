import {test} from 'node:test';
import assert from 'node:assert/strict';
import {addLeaf, drop, hide, leaves, show, split, stalest, MAX_HIDDEN, type Tree} from './dock';

const P = (...ids: number[]) => ids.map(id => ({id}));
const four: Tree = {dir: 'col', ratio: .5, a: {dir: 'row', ratio: .5, a: 1, b: 2}, b: {dir: 'row', ratio: .5, a: 3, b: 4}};

test('a board saved before hiding existed has nothing hidden', () => {
  const s = split({panes: P(1, 2, 3, 4), tree: four});
  assert.deepEqual(s.shown.map(p => p.id), [1, 2, 3, 4]);
  assert.deepEqual(s.hidden, []);
});

test('hiding keeps the panel on the board, out of the layout, last in the row', () => {
  const b = hide({panes: P(1, 2, 3, 4), tree: four}, 2)!;
  assert.deepEqual(leaves(b.tree), [1, 3, 4]);
  assert.deepEqual(b.panes.map(p => p.id), [1, 3, 4, 2]);
  assert.deepEqual(split(b).hidden.map(p => p.id), [2]);
  const c = hide(b, 1)!;
  assert.deepEqual(split(c).hidden.map(p => p.id), [2, 1]);
});

test('the only panel showing cannot be hidden, nor one that is already hidden, nor past the cap', () => {
  assert.equal(hide({panes: P(1), tree: 1}, 1), null);
  assert.equal(hide({panes: P(1, 2, 3), tree: {dir: 'row', ratio: .5, a: 1, b: 2}}, 3), null);
  const many = P(1, 2, ...Array.from({length: MAX_HIDDEN}, (_, i) => 10 + i));
  assert.equal(hide({panes: many, tree: {dir: 'row', ratio: .5, a: 1, b: 2}}, 1), null);
});

test('showing with room splits the largest panel across its longer side', () => {
  const b = show({panes: P(1, 2, 9), tree: {dir: 'row', ratio: .7, a: 1, b: 2}}, {id: 9}, 1000, 600);
  assert.deepEqual(leaves(b.tree), [1, 9, 2]);
  assert.deepEqual(b.tree, {dir: 'row', ratio: .7, a: {dir: 'row', ratio: .5, a: 1, b: 9}, b: 2});
  assert.deepEqual(addLeaf(1, 2, 400, 900), {dir: 'col', ratio: .5, a: 1, b: 2});
});

test('showing with four on screen takes the place of the stalest, which is hidden in turn', () => {
  const b = show({panes: [...P(1, 2, 3, 4), {id: 9}], tree: four}, {id: 9}, 1000, 600, 3);
  assert.deepEqual(leaves(b.tree), [1, 2, 9, 4]);
  assert.deepEqual(split(b).hidden.map(p => p.id), [3]);
  assert.equal(b.panes.length, 5);
  const fresh = show({panes: P(1, 2, 3, 4), tree: four}, {id: 7}, 1000, 600, 1);  // a panel not on the board yet
  assert.deepEqual(leaves(fresh.tree), [7, 2, 3, 4]);
  assert.deepEqual(split(fresh).hidden.map(p => p.id), [1]);
});

test('the stalest panel is the one used longest ago, never one that must stay', () => {
  const used = new Map([[1, 50], [2, 10], [3, 30]]);
  assert.equal(stalest([1, 2, 3, 4], used), 4);  // never used
  assert.equal(stalest([1, 2, 3], used), 2);
  assert.equal(stalest([1, 2, 3], used, [2]), 3);
  assert.equal(stalest([1], used, [1]), undefined);
});

test('deleting the last panel showing brings the newest hidden one up', () => {
  const picker = {id: 99};
  const b = drop({panes: P(1, 5, 6), tree: 1}, 1, picker);
  assert.equal(b.tree, 6);
  assert.deepEqual(split(b).hidden.map(p => p.id), [5]);
  const c = drop({panes: P(1, 2, 5), tree: {dir: 'row', ratio: .5, a: 1, b: 2}}, 5, picker);  // a hidden one deleted from its chip
  assert.deepEqual(leaves(c.tree), [1, 2]);
  assert.deepEqual(c.panes.map(p => p.id), [1, 2]);
});

test('deleting the last panel of a whiteboard leaves the panel picker alone on it, never a chat', () => {
  type Pane = {id: number; kind: 'chat' | 'video' | null; under?: number};
  const picker: Pane = {id: 9, kind: null};
  for (const last of [{id: 1, kind: 'chat'}, {id: 1, kind: 'video'}] as Pane[]) {
    const b = drop({panes: [last], tree: 1}, 1, picker);
    assert.deepEqual(split(b).shown, [picker]);
    assert.equal(b.panes.some(p => p.kind === 'chat'), false);
  }
  // a chat's side chats go with it, so they do not keep the board from being empty
  const sides = drop<Pane>({panes: [{id: 1, kind: 'chat'}, {id: 2, kind: 'chat', under: 1}], tree: 1}, 1, picker);
  assert.deepEqual(sides.panes, [picker]);
  // with another panel still on the board, deleting one opens nothing
  const two = drop<Pane>({panes: [{id: 1, kind: 'video'}, {id: 2, kind: 'video'}], tree: {dir: 'row', ratio: .5, a: 1, b: 2}}, 1, picker);
  assert.deepEqual(two.panes, [{id: 2, kind: 'video'}]);
});
