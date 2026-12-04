import {test} from 'node:test';
import assert from 'node:assert/strict';
import {briefOf, CHAT, holdsQuote, isEmpty, lacking, materialOf, materialText, NO_BEAR, toMarkdown} from './brief';
import {BriefReply, briefPrompt} from './briefAsk';
import {parseJson} from './core';

const DREAMER = 'We present DreamerV3, a general algorithm that outperforms specialized methods across over 150 diverse tasks, with a single configuration.';
const GENIE = 'Genie is limited to 16 frames of memory, which makes it challenging to get consistent environments over long horizons.';
const reading = {type: 'reading', state: {key: 1, reading: {topic: 'world models',
  papers: [
    {arxivId: '2301.04104', title: 'Mastering Diverse Domains through World Models', authors: ['Danijar Hafner', 'Jurgis Pasukonis', 'Jimmy Ba', 'Timothy Lillicrap'], published: '2023-01-10', summary: DREAMER},
    {arxivId: '2402.15391', title: 'Genie: Generative Interactive Environments', authors: ['Jake Bruce'], published: '2024-02-23', summary: GENIE},
    {arxivId: '1803.10122', title: 'World Models', authors: ['David Ha', 'Jurgen Schmidhuber'], published: '2018-03-27', summary: 'We explore building generative neural network models of popular reinforcement learning environments.'},
  ],
  videos: [{id: 'dQw4w9WgXcQ', title: 'World models explained', channel: 'Some Channel', length: '12:01'}, {id: 'aaaaaaaaaaa', title: 'JEPA in ten minutes', channel: 'Another', length: '10:00'}],
}}};
const dreamer = {type: 'doc', state: {key: 2, src: 'https://arxiv.org/abs/2301.04104', title: 'Mastering Diverse Domains through World Models',
  marks: [{id: 'm1', on: '3', quote: 'learns a world model from experience and uses it to plan', note: 'this is the core loop', at: 1}]}};
const genie = {type: 'doc', state: {key: 3, src: 'https://arxiv.org/abs/2402.15391v2', title: 'Genie: Generative Interactive Environments'}};
const video = {type: 'youtube', state: {key: 4, src: 'dQw4w9WgXcQ', title: 'World models explained'}};
const chat = {type: 'chat', state: {key: 5}};
const board = {title: 'Whiteboard 3'};
const ideas = [{name: 'Imagination training', statement: 'A world model lets an agent train on imagined rollouts instead of real ones.'}];
const full = () => materialOf(board, [reading, dreamer, genie, video, chat], ideas, 4);

test('the material is what the whiteboard holds: opened sources, their abstracts, highlights, ideas, and what was not opened', () => {
  const m = full();
  assert.equal(m.topic, 'world models');
  assert.deepEqual(m.sources.map(s => [s.id, s.kind, s.title]), [
    ['s1', 'paper', 'Mastering Diverse Domains through World Models'], ['s2', 'paper', 'Genie: Generative Interactive Environments'],
    ['s3', 'video', 'World models explained'], [CHAT, 'chat', 'Your notes and chats here']]);
  assert.equal(m.sources[0].by, 'Danijar Hafner, Jurgis Pasukonis, Jimmy Ba and others');
  assert.deepEqual(m.sources[0].open, {kind: 'doc', src: 'https://arxiv.org/abs/2301.04104'});
  assert.equal(m.abstracts.s1, DREAMER);
  assert.equal(m.abstracts.s2, GENIE, 'a versioned link is the same paper as the one on the list');
  assert.deepEqual(m.highlights, [{source: 's1', quote: 'learns a world model from experience and uses it to plan', note: 'this is the core loop'}]);
  assert.deepEqual(m.unopened.map(s => [s.id, s.title]), [['r1', 'World Models'], ['r2', 'JEPA in ten minutes']]);
  assert.deepEqual(m.unopened[1].open, {kind: 'video', src: 'aaaaaaaaaaa'});
});

test('with no reading list the whiteboard is named by its title, and a paper opened twice is one source', () => {
  const m = materialOf({title: 'Fusion startups'}, [dreamer, {...dreamer, state: {...dreamer.state, key: 9, marks: [{quote: 'a second passage of it', note: ''}]}}], [], 0);
  assert.equal(m.topic, 'Fusion startups');
  assert.equal(m.sources.length, 1);
  assert.equal(m.highlights.length, 2);
  assert.ok(m.highlights.every(h => h.source === 's1'));
});

test('too little material: fewer than two sources opened, or two with no highlight, no idea and no chat', () => {
  assert.match(lacking(materialOf(board, [reading], [], 0))!, /at least two papers or videos.*none are/);
  assert.match(lacking(materialOf(board, [reading, dreamer, chat], ideas, 6))!, /one is so far/);
  assert.match(lacking(materialOf(board, [reading, genie, video], [], 0))!, /highlights, notes and chats/);
  assert.equal(lacking(materialOf(board, [reading, genie, video], [], 1)), null, 'they asked the tutor something');
  assert.equal(lacking(materialOf(board, [reading, genie, video], ideas, 0)), null, 'an idea was saved from a chat');
  assert.equal(lacking(materialOf(board, [reading, dreamer, video], [], 0)), null, 'a passage is highlighted');
  for (const m of [materialOf(board, [reading], [], 0), materialOf(board, [reading, genie, video], [], 0)]) assert.ok(!lacking(m)!.includes('\n'), 'one line');
});

test('a quote counts only when its source holds those words as one run', () => {
  assert.ok(holdsQuote(DREAMER, 'outperforms specialized methods across over 150 diverse tasks'));
  assert.ok(holdsQuote(DREAMER, '"Outperforms  specialized methods\nacross over 150 diverse tasks…"'), 'case, spacing and wrapping marks do not matter');
  assert.ok(!holdsQuote(DREAMER, 'outperforms specialized methods across over 200 diverse tasks'), 'a changed number is not a quote');
  assert.ok(!holdsQuote(DREAMER, 'We present DreamerV3 ... with a single configuration'), 'two places stitched together are not one');
  assert.ok(!holdsQuote(DREAMER, 'a general'), 'a few characters prove nothing');
  assert.ok(!holdsQuote(undefined, 'outperforms specialized methods'));
});

const reply = () => parseJson(JSON.stringify({
  what: [{text: 'A world model is a learned simulator an agent can plan inside.', source: 's1'}, {text: 'They were invented in 1990.', source: 's9'}],
  ideas: [
    {text: 'One configuration works across many tasks.', source: 's1'},
    {text: 'Agents can train on imagined rollouts.', source: CHAT},
    {text: 'JEPA predicts in latent space.', source: 'r2'},
    {text: 'It scales with compute.'},
  ],
  bull: [
    {text: 'It generalises without tuning.', quote: 'outperforms specialized methods across over 150 diverse tasks', source: 's1'},
    {text: 'It beats humans at everything.', quote: 'surpasses human performance on every benchmark', source: 's1'},
    {text: 'Right words, wrong paper.', quote: 'outperforms specialized methods across over 150 diverse tasks', source: 's2'},
  ],
  bear: [{text: 'Memory is short.', quote: 'limited to 16 frames of memory', source: 's2'}],
  questions: ['How much real data does it still need?', '  '],
  next: [{source: 'r1', why: 'The original paper: it may say where the idea came from.'}, {source: 's1', why: 'Already open.'}, {source: 'r1'}, {source: 'r7'}],
}), BriefReply);

test('a point whose source is not on the whiteboard is dropped, not shown', () => {
  const b = briefOf(reply(), full(), 1000);
  assert.deepEqual(b.what, [{text: 'A world model is a learned simulator an agent can plan inside.', source: 's1'}]);
  assert.deepEqual(b.ideas.map(p => p.source), ['s1', CHAT], 'an unopened item and a point with no source are not sources of an idea');
  assert.deepEqual(b.bull, [{text: 'It generalises without tuning.', quote: 'outperforms specialized methods across over 150 diverse tasks', source: 's1'}],
    'a quote the source does not hold, and a quote that belongs to another source, both go');
  assert.deepEqual(b.bear, [{text: 'Memory is short.', quote: 'limited to 16 frames of memory', source: 's2'}]);
  assert.equal(b.bearGap, undefined);
  assert.equal(b.dropped, 5);
  assert.deepEqual(b.questions, ['How much real data does it still need?']);
  assert.deepEqual(b.next, [{source: 'r1', why: 'The original paper: it may say where the idea came from.'}], 'read next is only what is listed and unopened, once each');
  const ids = new Set(b.sources.map(s => s.id));
  for (const p of [...b.what, ...b.ideas, ...b.bull, ...b.bear, ...b.next]) assert.ok(ids.has(p.source), `${p.source} is kept with the brief`);
  assert.ok(!isEmpty(b));
});

test('a quote that runs from the end of one passage into the start of the next is not a quote', () => {
  const m = full(), stitched = {text: 'Stitched.', quote: 'with a single configuration. learns a world model from experience', source: 's1'};
  assert.deepEqual(briefOf({...reply(), bull: [stitched]}, m, 1).bull, []);
});

test('with nothing skeptical the bear case says so in one line, and nothing is invented', () => {
  const none = briefOf({...reply(), bear: [], bearMissing: 'Nothing you opened argues against it. A benchmark where world models lose would fill this.'}, full(), 1);
  assert.deepEqual(none.bear, []);
  assert.equal(none.bearGap, 'Nothing you opened argues against it. A benchmark where world models lose would fill this.');
  const made = briefOf({...reply(), bear: [{text: 'Critics say it is hype.', quote: 'world models are widely considered overhyped', source: 's1'}], bearMissing: undefined}, full(), 1);
  assert.deepEqual(made.bear, [], 'an invented doubt has no quote in the source');
  assert.equal(made.bearGap, NO_BEAR);
});

test('a reply in a broken shape loses its bad parts, not the brief; one that cites nothing is empty', () => {
  const odd = parseJson('```json\n{"what": [{"text": "It is a simulator.", "source": "s1"}, "stray"], "ideas": "none", "bull": [{"text": 5}], "next": null}\n```', BriefReply);
  const b = briefOf(odd, full(), 1);
  assert.equal(b.what.length, 1);
  assert.deepEqual([b.ideas, b.bull, b.bear, b.questions], [[], [], [], []]);
  assert.deepEqual(b.next.map(n => n.source), ['r1', 'r2'], 'with none picked, the unopened items are listed as they stand');
  assert.ok(isEmpty(briefOf(parseJson('{"what": [{"text": "From memory.", "source": "wikipedia"}]}', BriefReply), full(), 1)));
});

test('the prompt holds the material under source ids and says to add nothing from outside it', () => {
  const m = full(), p = briefPrompt(m), t = materialText(m);
  assert.match(t.sources, /^\[s1\] paper: "Mastering Diverse Domains through World Models" by Danijar Hafner/);
  assert.ok(p.includes(`Abstract: ${DREAMER}`));
  assert.ok(p.includes('Highlighted: "learns a world model from experience and uses it to plan". Their note: this is the core loop'));
  assert.ok(p.includes('Saved idea: A world model lets an agent train on imagined rollouts instead of real ones.'));
  assert.ok(p.includes('[r1] paper: "World Models" by David Ha, Jurgen Schmidhuber'));
  assert.match(p, /Do not add a fact, a number, a name or a date from your own knowledge/);
  assert.match(p, /must name the \[id\] of the source/);
  assert.ok(!p.includes('{{'));
});

test('copied as Markdown: the six sections in order, each source a link', () => {
  const md = toMarkdown(briefOf({...reply(), bear: []}, full(), 1));
  assert.deepEqual(md.match(/^##? .*$/gm), ['# Field brief: world models', '## What it is', '## Key ideas', '## Bull case', '## Bear case', '## Open questions', '## Read next']);
  assert.ok(md.includes('- One configuration works across many tasks. ([Mastering Diverse Domains through World Models](https://arxiv.org/abs/2301.04104))'));
  assert.ok(md.includes('- Agents can train on imagined rollouts. (Your notes and chats here)'));
  assert.ok(md.includes('  > "outperforms specialized methods across over 150 diverse tasks" ([Mastering Diverse Domains through World Models](https://arxiv.org/abs/2301.04104))'));
  assert.ok(md.includes(`## Bear case\n${NO_BEAR}`));
  assert.ok(md.includes('- [World Models](https://arxiv.org/abs/1803.10122): The original paper: it may say where the idea came from.'));
  assert.ok(!md.includes('—'));
});
