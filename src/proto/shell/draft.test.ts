import {test} from 'node:test';
import assert from 'node:assert/strict';
import {holds, used} from './draft';
import {hiddenDrafts, hiddenLine, newBoard, type Loose} from './data';

const p = (type: string, state: object = {}) => ({type, state: {key: 1, ...state}});
const draft = (panels: ReturnType<typeof p>[], messages = 0, board = {}) => !used(board, panels, messages);

test('a whiteboard nothing was done on is a draft: the tile picker, a picked tile, an empty chat, reader, video box, sketch or code panel', () => {
  assert.equal(draft([]), true);
  assert.equal(draft([p('empty')]), true);
  assert.equal(draft([p('chat'), p('youtube'), p('doc'), p('sketch'), p('code'), p('vscode')]), true);
  assert.equal(draft([p('chat', {effort: 'high', under: 3}), p('sketch', {view: {x: 4, y: 9, z: 1.5}}), p('doc', {live: {page: 1}})]), true);
});

test('a browser on its start page is nothing; one taken anywhere else is something', () => {
  assert.equal(draft([p('web')]), true);
  assert.equal(draft([p('web', {src: 'https://www.google.com/', title: 'Google', tabs: [{src: 'https://www.google.com/', title: 'Google'}], tab: 0})]), true);
  assert.equal(draft([p('web', {src: 'https://www.google.com/?zx=1&no_sw_cr=1', tabs: [{src: 'https://www.google.com/?zx=1&no_sw_cr=1'}]})]), true);
  assert.equal(draft([p('web', {src: 'https://www.google.com/search?q=tariffs'})]), false);
  assert.equal(draft([p('web', {src: 'https://www.google.com/', tabs: [{src: 'https://www.google.com/'}, {src: 'https://arxiv.org/abs/1706.03762'}]})]), false);
  assert.equal(draft([p('web', {tabs: 'not a list'})]), false);
});

test('a message in any chat makes it used', () => {
  assert.equal(draft([p('chat')], 1), false);
  assert.equal(draft([], 1), false);
});

test('a document, paper, video or file that was opened makes it used', () => {
  assert.equal(draft([p('doc', {src: 'https://arxiv.org/pdf/1706.03762', title: 'Attention'})]), false);
  assert.equal(draft([p('doc', {pdf: 'storage-id'})]), false);
  assert.equal(draft([p('youtube', {src: 'dQw4w9WgXcQ'})]), false);
  assert.equal(draft([p('youtube', {asked: 'a video on tariffs'})]), false);
});

test('a sketch counts once something is drawn or typed on it, in the new store or the old one', () => {
  assert.equal(draft([p('sketch', {scene: JSON.stringify({v: 1, els: []})})]), false);  // a pasted picture still uploading: an empty sketch stores no scene
  assert.equal(draft([p('sketch', {scene: JSON.stringify({v: 1, els: [{id: 'a', type: 'line', x: 0, y: 0}]})})]), false);
  assert.equal(draft([p('sketch', {scene: 'not json'})]), false);
  assert.equal(draft([p('sketch', {strokes: [{id: 's', w: 2, d: 'M0 0'}]})]), false);
  assert.equal(draft([p('sketch', {ink: 'data:image/png;base64,AAAA'})]), false);
  assert.equal(draft([p('sketch', {notes: [{id: 'n', x: 0, y: 0, text: 'hi'}]})]), false);
  assert.equal(draft([p('sketch', {draw: [{n: 1, spec: {}}]})]), false);
});

test('a code panel counts once a folder or a file is open in it', () => {
  assert.equal(draft([p('code', {read: false})]), true);
  assert.equal(draft([p('code', {file: 'engine.py'})]), false);
  assert.equal(draft([p('code', {src: '~/code/micrograd'})]), false);
});

test('a highlight, a question waiting in a side chat, and a field this file has never heard of all count', () => {
  assert.equal(draft([p('chat', {marks: [{id: 'm', on: 'x', quote: 'q', note: '', at: 1}]})]), false);
  assert.equal(draft([p('chat', {under: 1, first: 'why?'})]), false);
  assert.equal(holds(p('chat', {somethingNew: 'x'})), true);
});

test('what the learner did to the whiteboard itself makes it used, with nothing on it', () => {
  for (const board of [{named: true}, {archived: true}, {tier: 'project'}, {tier: 'done'}, {tier: 'chat'}, {groupId: 'g1'}, {purpose: 'test'}, {subjectId: 's1'},
    {contextMd: 'for the midterm'}, {claudeSession: {id: 'x', title: 'y'}}, {plan: {steps: ['a'], at: 0}}, {extractedAt: 5}, {made: 1}])
    assert.equal(draft([], 0, board), false, JSON.stringify(board));
  assert.equal(draft([], 0, {contextMd: '  ', extractedAt: 0, made: 0}), true);
});

test('a title and a time decide nothing: a renamed-looking row with nothing on it is a draft, a default-named one with a message is not', () => {
  assert.equal(draft([p('chat')], 0, {title: 'What is entropy?', createdAt: 1, updatedAt: 9} as object), true);
  assert.equal(draft([p('chat')], 1, {title: 'Whiteboard 9', createdAt: 1, updatedAt: 1} as object), false);
});

const row = (id: string, more: Partial<Loose> = {}): Loose => ({id, title: id, ...more});

test('New whiteboard on a draft stays on it; off one it makes a whiteboard numbered after the listed ones', () => {
  const on = row('d', {draft: true}), rows = [row('a'), row('b'), on, row('old', {draft: true})];
  assert.deepEqual(newBoard(rows, on), {do: 'stay'});
  assert.deepEqual(newBoard(rows, rows[0]), {do: 'make', title: 'Whiteboard 3'});
  assert.deepEqual(newBoard(rows, undefined), {do: 'make', title: 'Whiteboard 3'});
  assert.deepEqual(newBoard(rows, row('elsewhere', {draft: true})), {do: 'make', title: 'Whiteboard 3'});  // a draft in another mode
});

test('New whiteboard goes back to a draft left with nothing on it, under the next number, never to one that holds panels', () => {
  const rows = [row('a'), row('left', {draft: true}), row('clean', {draft: true, fresh: true})];
  assert.deepEqual(newBoard(rows, rows[0]), {do: 'reuse', id: 'clean', title: 'Whiteboard 2'});
});

test('the hidden line counts every draft but the one on screen', () => {
  const rows = [row('a'), row('d1', {draft: true}), row('d2', {draft: true})];
  assert.deepEqual(hiddenDrafts(rows, 'd1').map(w => w.id), ['d2']);
  assert.deepEqual(hiddenDrafts(rows, 'a').map(w => w.id), ['d1', 'd2']);
  assert.equal(hiddenLine(1), '1 empty whiteboard hidden');
  assert.equal(hiddenLine(12), '12 empty whiteboards hidden');
});

test('a whiteboard a topic was looked up on is used: its reading list is worth keeping', () => {
  const list = {type: 'reading', state: {key: 0, title: 'world models', reading: {topic: 'world models'}}};
  assert.equal(holds(list), true);
  assert.equal(used({}, [list], 0), true);
});
