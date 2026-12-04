import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mapPageRule, sourceUrl} from './mapPage';

type Pane = {id: number; kind: string | null; src?: string; title?: string; at?: number};
const page = {tree: 'T', panes: [{id: 1, kind: 'chat'}, {id: 2, kind: 'map'}] as Pane[]};
const plus = (...more: Pane[]) => ({tree: 'T2', panes: [...page.panes, ...more]});

test('a paper the tutor opens, or a link handed in, does not land on the Map page: it comes back as a source for a channel', () => {
  const paper = mapPageRule(page, plus({id: 3, kind: 'doc', src: 'https://arxiv.org/abs/1803.10122', title: 'World Models'}));
  assert.equal(paper.state, page);
  assert.deepEqual(paper.sources, [{url: 'https://arxiv.org/abs/1803.10122', title: 'World Models'}]);
  const video = mapPageRule(page, plus({id: 3, kind: 'video', src: 'MqjvfJTCuqw', title: 'But what exactly are world models?', at: 90}));
  assert.equal(video.state, page);
  assert.deepEqual(video.sources, [{url: 'https://www.youtube.com/watch?v=MqjvfJTCuqw&t=90s', title: 'But what exactly are world models?'}]);
  assert.deepEqual(mapPageRule(page, plus({id: 3, kind: 'post', src: 'https://x.com/a/status/12345'})).sources, [{url: 'https://x.com/a/status/12345'}]);
});

test('the only new section the Map page takes is a chat: a new empty panel is one, and a second chat lands as it is', () => {
  const empty = mapPageRule(page, plus({id: 3, kind: null}));
  assert.deepEqual(empty.state.panes[2], {id: 3, kind: 'chat'});
  assert.equal(empty.state.tree, 'T2');
  const chat = plus({id: 3, kind: 'chat'});
  assert.equal(mapPageRule(page, chat).state, chat);
});

test('work with no address (a sketch, code, a brief, a reading list, an uploaded file) is refused, and the page stays as it was', () => {
  for (const kind of ['sketch', 'code', 'vscode', 'web', 'brief', 'reading']) {
    const r = mapPageRule(page, plus({id: 3, kind}));
    assert.equal(r.state, page, kind);
    assert.deepEqual([r.sources, r.refused], [[], 1], kind);
  }
  assert.equal(mapPageRule(page, plus({id: 3, kind: 'doc', src: 'kg2abc'})).refused, 1);
});

test('an empty panel left from before cannot be turned into work either', () => {
  const old = plus({id: 3, kind: null}), picked = {...old, panes: old.panes.map(p => (p.id === 3 ? {...p, kind: 'video', src: 'MqjvfJTCuqw'} : p))};
  const r = mapPageRule(old, picked);
  assert.equal(r.state, old);
  assert.equal(r.sources.length, 1);
});

test('panels a main session already holds are left alone: moved, hidden, renamed or changed, they stay', () => {
  const old = plus({id: 3, kind: 'video', src: 'MqjvfJTCuqw'}, {id: 4, kind: 'doc', src: 'https://arxiv.org/abs/1803.10122'});
  const moved = {tree: 'T3', panes: [old.panes[3], old.panes[0], old.panes[1], {...old.panes[2], at: 120}]};
  assert.equal(mapPageRule(old, moved).state, moved);
  const web = {...old, panes: old.panes.map(p => (p.id === 4 ? {...p, kind: 'web'} : p))};
  assert.equal(mapPageRule(old, web).state, web);
  const closed = {...old, panes: old.panes.slice(0, 3)};
  assert.equal(mapPageRule(old, closed).state, closed);
});

test('a source is known by a public address only', () => {
  assert.equal(sourceUrl({id: 1, kind: 'video', src: 'MqjvfJTCuqw'}), 'https://www.youtube.com/watch?v=MqjvfJTCuqw');
  assert.equal(sourceUrl({id: 1, kind: 'video', src: 'blob:made-here'}), undefined);
  assert.equal(sourceUrl({id: 1, kind: 'doc', src: 'http://localhost:3000/x'}), undefined);
  assert.equal(sourceUrl({id: 1, kind: 'doc'}), undefined);
});

// R4-CRIT: the delete dialog did not name the notes it also removes.
import {sessionLosses} from './mapPage';

test('the question asked before a main session is deleted names everything that goes: the map, the channels, the notes and the highlights', () => {
  assert.deepEqual(sessionLosses({lines: 12, channels: 4, notes: 1, highlights: 3}),
    ['Its map (12 lines)', '4 channels, with their chats and sources', '1 note you took there', '3 highlights you made there', 'The planning chat']);
  assert.deepEqual(sessionLosses({lines: 1, channels: 1, notes: 0, highlights: 1}), ['Its map (1 line)', '1 channel, with its chats and sources', '1 highlight you made there', 'The planning chat']);
  assert.deepEqual(sessionLosses({lines: 0, channels: 0, notes: 0, highlights: 0}), ['The planning chat']);
});
