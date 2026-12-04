import {test} from 'node:test';
import assert from 'node:assert/strict';
import {activityOf, unread, MAX_ACTIVITY} from '../../convex/memory/activity';
import {boardsOf} from '../../convex/memory/graph';

const mark = (id: string, quote: string, note: string) => ({id, on: 'm1', quote, note, at: 1});
const board = [
  {id: 'p1', type: 'chat', state: {marks: [mark('k1', 'priors  shift\nthe answer', 'this is the base rate'), mark('k2', '', '')]}},
  {id: 'p2', type: 'sketch', state: {notes: [{id: 'n1', x: 0, y: 0, text: 'supply up, price down'}, {id: 'n2', x: 0, y: 0, text: '  '}]}},
  {id: 'p3', type: 'youtube', state: {src: 'https://youtu.be/abc', title: 'Bayes, visually'}},
  {id: 'p4', type: 'web', state: {src: 'https://a.example', title: 'A', tabs: [{src: 'https://a.example', title: 'A'}, {src: 'https://b.example'}]}},
  {id: 'p5', type: 'doc', state: {src: 'data:application/pdf;base64,AAAA', title: 'World models.pdf'}},
  {id: 'p6', type: 'code', state: {src: '/Users/me/project', file: 'main.py'}},
];

test('activity: highlights with their note, sketch notes, and what is open, each once', () => {
  const texts = activityOf(board).map((a) => `${a.kind}: ${a.text}`);
  assert.deepEqual(texts, [
    'highlight: highlighted "priors shift the answer" in the chat; wrote: this is the base rate',
    'note: wrote on a sketch: supply up, price down',
    'source: opened a video: "Bayes, visually" (https://youtu.be/abc)',
    'source: opened a web page: "A" (https://a.example)',
    'source: opened a web page: (https://b.example)',
    'source: opened a document: "World models.pdf"',
  ]);
});

test('activity: long words are cut, so one board cannot blow the budget', () => {
  const [a] = activityOf([{id: 'p', type: 'doc', state: {title: 'T', marks: [mark('k', 'q'.repeat(5000), 'n'.repeat(5000))]}}]);
  assert.ok(a.text.length < 800);
});

test('activity: what was read is not read again; an edited note is read once more', () => {
  const first = unread(activityOf(board), []);
  assert.equal(first.taken.length, 6);
  const again = unread(activityOf(board), first.keys);
  assert.deepEqual([again.taken, again.more], [[], false]);
  assert.deepEqual(again.keys, first.keys);

  const edited = board.map((p) => (p.id === 'p2' ? {...p, state: {notes: [{id: 'n1', x: 0, y: 0, text: 'supply up, price falls'}]}} : p));
  const next = unread(activityOf(edited), first.keys);
  assert.deepEqual(next.taken.map((a) => a.text), ['wrote on a sketch: supply up, price falls']);
  assert.equal(next.keys.length, 6);
  assert.ok(!next.keys.includes(first.keys[1]), 'the key of the old wording is dropped with it');
});

test('activity: a run takes at most the cap and says more is waiting; the next run takes the rest', () => {
  const many = [{id: 'p', type: 'sketch', state: {notes: Array.from({length: MAX_ACTIVITY + 5}, (_, i) => ({id: `n${i}`, text: `note ${i}`}))}}];
  const first = unread(activityOf(many), []);
  assert.deepEqual([first.taken.length, first.more], [MAX_ACTIVITY, true]);
  const second = unread(activityOf(many), first.keys);
  assert.deepEqual([second.taken.length, second.more], [5, false]);
});

test('activity: odd stored state is skipped, not thrown on', () => {
  assert.deepEqual(activityOf([{id: 'p', type: 'doc', state: null}, {id: 'q', type: 'chat', state: {marks: 'x', notes: 3}}]), []);
});

test('a node names each whiteboard it came from once, first seen first', () => {
  assert.deepEqual(boardsOf([{boardId: 'b2'}, {boardId: 'b1'}, {boardId: 'b2'}, {}, {boardId: 7}]), ['b2', 'b1']);
});

test('activity: text typed into a sketch on the Excalidraw editor counts as sketch notes do', () => {
  const texts = activityOf([{id: 'p9', type: 'sketch', state: {scene: '{"v":1,"els":[]}', typed: [{id: 't1', text: 'paired means the same people'}, {id: 't2', text: ' '}]}}]).map((a) => a.text);
  assert.deepEqual(texts, ['wrote on a sketch: paired means the same people']);
});
