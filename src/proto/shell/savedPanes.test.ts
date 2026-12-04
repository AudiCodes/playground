import {test} from 'node:test';
import assert from 'node:assert/strict';
import {savedPanes} from './savedPanes';

type P = {id: number; kind: string; [field: string]: unknown};
const had: P[] = [
  {id: 1, kind: 'sketch', scene: '{"v":1,"els":[1]}', draw: [{n: 7}], strokes: [{id: 's'}], panelId: 'p1', live: {x: 1}},
  {id: 2, kind: 'chat', msgs: [{id: 'm1'}], panelId: 'p2'},
];

test('a field a pane was saved without is gone at once, not when the server answers', () => {
  const [sketch] = savedPanes<P>(had, [{id: 1, kind: 'sketch', scene: '{"v":1,"els":[2]}', panelId: 'p1'}, had[1]]);
  assert.equal(sketch.scene, '{"v":1,"els":[2]}');
  assert.ok(!('draw' in sketch) && !('strokes' in sketch), 'a drawn request and the old strokes do not come back');
});

test('what the server owns stays: an unsent thread, the stored panel, its live state', () => {
  const [sketch, chat] = savedPanes<P>(had, [{id: 1, kind: 'sketch'}, {id: 2, kind: 'chat'}]);
  assert.deepEqual([sketch.panelId, sketch.live], ['p1', {x: 1}]);
  assert.deepEqual([chat.msgs, chat.panelId], [[{id: 'm1'}], 'p2']);
  assert.deepEqual(savedPanes<P>(had, [{id: 2, kind: 'chat', msgs: []}])[0].msgs, [], 'a thread that was sent is the thread');
});

test('a new pane is kept as sent, and a removed one is gone', () => {
  assert.deepEqual(savedPanes<P>(had, [{id: 3, kind: 'sketch'}]), [{id: 3, kind: 'sketch'}]);
});
