import {test} from 'node:test';
import assert from 'node:assert/strict';
import {timed} from './lineTimes';
import {walk, type LearnMap, type MapNode} from './map';

const map = (nodes: MapNode[]): LearnMap => ({goal: 'Quantum computing', nodes, seq: 9, at: 0});
const line = (m: LearnMap, id: string) => walk(m.nodes).find(p => p.node.id === id)!.node;
const start = map([
  {id: 'n1', text: 'Cut talk', state: 'cut'},
  {id: 'n2', text: '3Blue1Brown', url: 'https://youtu.be/x', state: 'open'},
  {id: 'h', text: 'A project', state: 'open', project: true, children: [{id: 'n3', text: 'Store a qubit', state: 'open'}]},
]);

test('a line records when it was first opened and marked done, with its place on the map then; nothing else moves', () => {
  const opened = timed(start, map([start.nodes[0], {...start.nodes[1], boardId: 'b2'}, start.nodes[2]]), 1000);
  assert.deepEqual([line(opened, 'n2').openedAt, line(opened, 'n2').openedPos], [1000, 1], 'first of the lines not cut');
  assert.equal(line(opened, 'n3').openedAt, undefined);
  const done = timed(opened, map([opened.nodes[0], {...opened.nodes[1], state: 'done'}, opened.nodes[2]]), 5000);
  assert.deepEqual([line(done, 'n2').openedAt, line(done, 'n2').doneAt, line(done, 'n2').donePos], [1000, 5000, 1], 'opened time kept, done stamped');
  const again = timed(done, map([done.nodes[0], {...done.nodes[1], boardId: 'other'}, done.nodes[2]]), 9000);
  assert.deepEqual([line(again, 'n2').openedAt, line(again, 'n2').doneAt], [1000, 5000], 'a second opening or a rewrite keeps the first times');
});

test('a step under a heading gets its own place; a rewrite that drops the times gets them back; undoing done clears it', () => {
  const step = timed(start, map([start.nodes[0], start.nodes[1], {...start.nodes[2], children: [{id: 'n3', text: 'Store a qubit', state: 'open', boardId: 'b3'}]}]), 2000);
  assert.deepEqual([line(step, 'n3').openedAt, line(step, 'n3').openedPos], [2000, 3]);
  const rewritten = timed(step, map([{id: 'n2', text: '3Blue1Brown, first part', url: 'https://youtu.be/x', state: 'open'}, {...start.nodes[2], children: [{id: 'n3', text: 'Store a qubit', state: 'done', boardId: 'b3'}]}]), 3000);
  assert.equal(line(rewritten, 'n3').openedAt, 2000, 'the tutor sent the map without the times');
  assert.deepEqual([line(rewritten, 'n3').doneAt, line(rewritten, 'n3').donePos], [3000, 3]);
  const undone = timed(rewritten, map([rewritten.nodes[0], {...rewritten.nodes[1], children: [{...line(rewritten, 'n3'), state: 'open'}]}]), 4000);
  assert.equal(line(undone, 'n3').doneAt, undefined);
});

test('a line that was open before times were kept is not given a made-up time', () => {
  const old = map([{id: 'n2', text: 'Old', url: 'https://youtu.be/x', state: 'done', boardId: 'b2'}]);
  const n = line(timed(old, old, 7000), 'n2');
  assert.deepEqual([n.openedAt, n.doneAt], [undefined, undefined]);
});
