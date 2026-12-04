import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deleteQuestion, putBack, type Deletable} from './panelDelete';

const said = (n: number) => Array.from({length: n}, (_, i) => ({who: i % 2 ? 'ai' : 'me', text: `message ${i + 1}`}));
const chat = (n: number, more: Partial<Deletable> = {}): Deletable => ({id: 1, kind: 'chat', msgs: said(n), ...more});

test('deleting a chat that holds a conversation says what will be lost', () => {
  assert.equal(deleteQuestion(chat(14), [], 'Chat'), 'Delete this chat and its 14 messages?');
  assert.equal(deleteQuestion(chat(1), [], 'Chat'), 'Delete this chat and its 1 message?');
});

test('its side chats are counted in what will be lost', () => {
  const sides = [chat(2, {id: 2, under: 1}), chat(3, {id: 3, under: 1})];
  assert.equal(deleteQuestion(chat(14), sides, 'Chat'), 'Delete this chat, its 14 messages and 2 side chats?');
  assert.equal(deleteQuestion(chat(4), sides.slice(0, 1), 'Chat'), 'Delete this chat, its 4 messages and 1 side chat?');
});

test('a panel with nothing to lose asks the same short question as before', () => {
  assert.equal(deleteQuestion(chat(0), [], 'Chat'), 'Delete this Chat panel?');
  assert.equal(deleteQuestion({id: 4, kind: null}, [], null), 'Delete this empty panel?');
  assert.equal(deleteQuestion({id: 5, kind: 'web'}, [], 'Browser'), 'Delete this Browser panel?');
  // a row with nothing in it (an offer to open a file that was never answered in words) is not a message to lose
  assert.equal(deleteQuestion({id: 6, kind: 'chat', msgs: [{text: ''}]}, [], 'Chat'), 'Delete this Chat panel?');
  // a set of questions the learner answered is something to lose, though its row holds no text
  assert.equal(deleteQuestion({id: 7, kind: 'chat', msgs: [{text: '', asked: {}}]}, [], 'Chat'), 'Delete this chat and its 1 message?');
});

test('Undo puts a deleted chat back where it was, with its messages and side chats, as a panel to be saved anew', () => {
  const web: Deletable = {id: 2, kind: 'web'}, pane = {...chat(3), panelId: 'p1'}, side = chat(2, {id: 3, under: 1, panelId: 'p3'});
  const before = {tree: {dir: 'row' as const, ratio: .5, a: 1, b: 2}, panes: [pane, web, side]}, after = {tree: 2, panes: [web]};
  const back = putBack(after, {before, after, pane, sides: [side]});
  assert.deepEqual(back.tree, before.tree);
  assert.deepEqual(back.panes.map(p => [p.id, p.msgs?.length ?? 0, p.panelId]), [[1, 3, undefined], [2, 0, undefined], [3, 2, undefined]]);
});

test('Undo after the board changed brings the chat back minimized and leaves the new layout alone', () => {
  const web: Deletable = {id: 2, kind: 'web'}, pane = chat(3), added: Deletable = {id: 9, kind: 'sketch'};
  const before = {tree: {dir: 'row' as const, ratio: .5, a: 1, b: 2}, panes: [pane, web]}, after = {tree: 2, panes: [web]};
  const now = {tree: {dir: 'row' as const, ratio: .5, a: 2, b: 9}, panes: [web, added]};
  const back = putBack(now, {before, after, pane, sides: []});
  assert.deepEqual(back.tree, now.tree);
  assert.deepEqual(back.panes.map(p => p.id), [2, 9, 1]);
  assert.equal(putBack(back, {before, after, pane, sides: []}), back, 'a second Undo changes nothing');
});
