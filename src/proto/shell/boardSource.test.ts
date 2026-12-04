import {test} from 'node:test';
import assert from 'node:assert/strict';
import {boardSource, holdsLine, shares, MIN_STUDIED, WHOLE_CAP, type SourcePane} from './boardSource';

// his whiteboard in the recording: two chats (one with side chats), VS Code, and a paper
const board: SourcePane[] = [
  {id: 1, kind: 'chat', title: 'explain i dont understand', msgs: [
    {who: 'me', text: 'Why does the hit check store old_vx first?'},
    {who: 'ai', text: 'Because step overwrites the velocity. Saving old_vx lets you see the flip from -2 to 2.4.'}]},
  {id: 2, kind: 'chat', msgs: [{who: 'me', text: 'open new cht'}, {who: 'ai', text: 'pong_data.npz holds 50,000 frames and about 210 hits.'}]},
  {id: 3, kind: 'vscode', src: '~/code/pong'},
  {id: 4, kind: 'doc', title: 'World Models', src: 'https://arxiv.org/abs/1803.10122'},
  {id: 5, kind: 'chat', under: 1, title: 'What is a latent?', msgs: [{who: 'me', text: 'What is a latent?'}, {who: 'ai', text: 'A latent is the compressed code the encoder writes for one frame.'}]},
  {id: 6, kind: 'code', src: '~/code/pong', file: 'makedataset.py'},
];
const read = new Map([[4, '[Page 1]\nWe train a generative model of the environment.'], [6, 'old_vx = ball.vx\nstep(state)']]);

test('a test on a whiteboard is written from every chat, every side chat and what the other panels hold', () => {
  const {source, about} = boardSource('Training A Worldmodel', board, read);
  for (const said of ['Saving old_vx lets you see the flip', '50,000 frames and about 210 hits', 'the compressed code the encoder writes', 'We train a generative model of the environment', 'old_vx = ball.vx'])
    assert.ok(source.includes(said), `the source holds: ${said}`);
  assert.match(source, /## Document "World Models" \(https:\/\/arxiv\.org\/abs\/1803\.10122\)/);
  assert.match(source, /## Side chat "What is a latent\?", asked beside the chat "explain i dont understand"/);
  assert.match(source, /## Code file makedataset\.py/);
  assert.equal(about, 'everything on "Training A Worldmodel"');
  assert.equal(boardSource(undefined, board).about, 'everything on this whiteboard');
});

test('the writer is told plainly that it is the whole whiteboard, and nothing calls it a chat or a conversation to test', () => {
  const {source, about} = boardSource('Training A Worldmodel', board, read);
  assert.ok(source.startsWith('This is the whole whiteboard "Training A Worldmodel": every chat on it (main chats and side chats) and what its other panels hold.'));
  assert.match(source, /never on one chat alone/);
  assert.doesNotMatch(`${about} ${source.split('\n')[0]}`, /this chat|this conversation/i);
});

test('one chat alone is not what is sent: a second chat always rides along', () => {
  const one = boardSource('T', board.slice(0, 1)).source, both = boardSource('T', board.slice(0, 2)).source;
  assert.ok(!one.includes('210 hits') && both.includes('210 hits') && both.includes('Saving old_vx'));
});

test('a panel the app cannot read is still named, and is not counted as studied text', () => {
  const {source, studied} = boardSource('T', [{id: 4, kind: 'doc', title: 'World Models', src: 'https://arxiv.org/abs/1803.10122'}, {id: 7, kind: 'video', title: 'Dreamer explained', src: 'abc123', chapters: [{title: 'The world model'}, {title: 'Imagined rollouts'}]}]);
  assert.match(source, /## Document "World Models"[^\n]*\n\(Only its name and address are known here/);
  assert.match(source, /## Video "Dreamer explained" \(https:\/\/youtu\.be\/abc123\)\nIts chapters:\n- The world model\n- Imagined rollouts/);
  assert.equal(studied, 0);
  assert.ok(studied < MIN_STUDIED);
});

test('what the tutor did behind an answer, questions the app asked and file cards are left out', () => {
  const {source} = boardSource('T', [{id: 1, kind: 'chat', msgs: [
    {who: 'me', text: 'show me'}, {who: 'ai', text: 'Here it is.\n<pg-action>{"do":"open_video","title":"X"}</pg-action>'}, {who: 'ai', text: 'Open it?', ask: true}, {who: 'me', text: '', file: {}}]}]);
  assert.ok(source.includes('Tutor: Here it is.'));
  assert.ok(!source.includes('open_video') && !source.includes('Open it?'));
});

test('over the cap every part gives way evenly: a short chat stays whole, a long chat keeps its newest part, a long paper its start', () => {
  const long = (mark: string, n: number) => `${mark}-START ${'x'.repeat(n)} ${mark}-END`;
  const panes: SourcePane[] = [
    {id: 1, kind: 'chat', title: 'Long', msgs: [{who: 'ai', text: long('CHAT', 9000)}]},
    {id: 2, kind: 'chat', title: 'Short', msgs: [{who: 'ai', text: 'The short chat is kept whole.'}]},
    {id: 3, kind: 'doc', title: 'Paper', src: 'https://example.org/p.pdf'},
  ];
  const got = boardSource('T', panes, new Map([[3, long('PAPER', 9000)]]), 4000);
  assert.ok(got.source.length <= 4000, `${got.source.length} characters fit the cap`);
  assert.equal(got.cut, 2);
  assert.ok(got.source.includes('The short chat is kept whole.'));
  assert.ok(got.source.includes('CHAT-END') && !got.source.includes('CHAT-START'));
  assert.ok(got.source.includes('PAPER-START') && !got.source.includes('PAPER-END'));
  assert.equal((got.source.match(/\[Shortened to fit\.\]/g) ?? []).length, 2);
  const whole = boardSource('T', panes, new Map([[3, long('PAPER', 9000)]]));
  assert.equal(whole.cut, 0);
  assert.ok(whole.source.length <= WHOLE_CAP);
});

test('a budget is shared evenly, and what a short part leaves goes to the longer ones', () => {
  assert.deepEqual(shares([10, 500, 500], 310), [10, 150, 150]);
  assert.deepEqual(shares([100, 100], 1000), [100, 100]);
  assert.deepEqual(shares([50], 0), [0]);
});

test('the card says what the whiteboard holds, counting only what is there', () => {
  assert.equal(holdsLine(board), '2 chats, 1 side chat, 1 document and 1 code file');
  assert.equal(holdsLine(board.slice(0, 1)), '1 chat');
  assert.equal(holdsLine([{id: 1, kind: 'chat', msgs: []}]), '');
});

test('the words on a sketch are part of the whiteboard, drawn today or stored before', () => {
  const panes: SourcePane[] = [
    {id: 1, kind: 'sketch', title: 'Photosynthesis', typed: [{text: 'Sunlight'}, {text: 'Sugar'}]},
    {id: 2, kind: 'sketch', notes: [{text: 'an older note'}]},
    {id: 3, kind: 'sketch'},
  ];
  const {source} = boardSource('Plants', panes);
  assert.match(source, /## Words on the sketch "Photosynthesis"\nSunlight\nSugar/);
  assert.match(source, /an older note/);
  assert.equal(holdsLine(panes), '2 sketches');
});
