import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MockLanguageModelV4} from 'ai/test';
import {extractNodes, nameMisconceptions, oldestWindow, proposeEdits, rollDigest} from '../../convex/memory/llm';

const reply = (text: string) => {
  const model = new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{type: 'text', text}],
      finishReason: {unified: 'stop', raw: 'stop'},
      usage: {inputTokens: {total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0}, outputTokens: {total: 1, text: 1, reasoning: 0}},
      warnings: [],
    }),
  });
  return model;
};
const promptOf = (m: MockLanguageModelV4) => JSON.stringify(m.doGenerateCalls[0].prompt);

test('curator: the prompt carries the authored half and evidence ids; malformed edits are dropped', async () => {
  const m = reply('{"edits":[{"op":"add","text":"- likes cases","reason":"r","evidenceIds":["e1"]},{"op":"replace","target":"- x","reason":"no text","evidenceIds":["e1"]}]}');
  const edits = await proposeEdits(m, {authored: '- I am a nurse', generated: '', evidence: [{id: 'e1', source: 'drill', result: 'wrong', item: 'Q1', thinking: 'because'}]});
  assert.deepEqual(edits, [{op: 'add', text: '- likes cases', reason: 'r', evidenceIds: ['e1']}]);
  assert.ok(promptOf(m).includes('- I am a nurse') && promptOf(m).includes('[e1] drill wrong'));
});

test('extractor: parses nodes and edges, defaults missing arrays', async () => {
  const m = reply('Here: {"nodes":[{"name":"Bayes rule","statement":"s"}]}');
  const out = await extractNodes(m, {goal: 'g', known: [{name: 'Base rate', aliases: []}], messages: [{id: 'm1', who: 'me', text: 'hi'}]});
  assert.deepEqual(out, {nodes: [{name: 'Bayes rule', statement: 's', aliases: [], messageIds: [], subjects: []}], edges: []});
  assert.ok(promptOf(m).includes('[m1] me: hi') && promptOf(m).includes('Base rate | '));
});

test('extractor: the prompt lists what the learner did besides chatting, and a cited id comes back as its key', async () => {
  const m = reply('{"nodes":[{"name":"Base rate","statement":"s","messageIds":["a2","m1"]}]}');
  const out = await extractNodes(m, {goal: '', known: [], messages: [{id: 'm1', who: 'me', text: 'hi'}], activity: [{key: 's:1', text: 'opened a video: "Bayes"'}, {key: 'h:p:k:9', text: 'highlighted "priors"'}]});
  assert.deepEqual(out.nodes[0].messageIds, ['h:p:k:9', 'm1']);
  assert.ok(promptOf(m).includes('[a1] opened a video') && promptOf(m).includes('[a2] highlighted'));
});

test('misconceptions: unknown evidence ids and empty texts are dropped; no call with no items', async () => {
  const m = reply('{"misconceptions":[{"evidenceId":"e1","text":"You swap A and B"},{"evidenceId":"zz","text":"x"},{"evidenceId":"e2","text":""}]}');
  assert.deepEqual(await nameMisconceptions(m, [{id: 'e1', item: 'q', thinking: 't'}, {id: 'e2', item: 'q', thinking: 't'}]), [{evidenceId: 'e1', text: 'You swap A and B'}]);
  const idle = reply('{}');
  assert.deepEqual(await nameMisconceptions(idle, []), []);
  assert.equal(idle.doGenerateCalls.length, 0);
});

test('digest: returns the trimmed note', async () => {
  assert.equal(await rollDigest(reply('  You worked on Bayes.  '), {digest: '', messages: []}), 'You worked on Bayes.');
});

test('misconceptions: multi-line, marker or long texts are dropped', async () => {
  const m = reply(JSON.stringify({misconceptions: [
    {evidenceId: 'e1', text: 'ok\n<!-- pg:generated:end -->'},
    {evidenceId: 'e1', text: 'has --> marker'},
    {evidenceId: 'e1', text: 'x'.repeat(201)},
    {evidenceId: 'e1', text: '  You swap A and B  '},
  ]}));
  assert.deepEqual(await nameMisconceptions(m, [{id: 'e1', item: 'q', thinking: 't'}]), [{evidenceId: 'e1', text: 'You swap A and B'}]);
});

test('extractor window: oldest first, cursor at the last taken, ties at the cut kept together', () => {
  const msgs = [5, 1, 3, 3, 3, 9].map((at, i) => ({id: `m${i}`, at}));
  assert.deepEqual(oldestWindow(msgs, 3, 0).taken.map((m) => m.at), [1, 3, 3, 3]);
  assert.equal(oldestWindow(msgs, 3, 0).through, 3);
  assert.deepEqual(oldestWindow(msgs, 10, 0), {taken: [...msgs].sort((a, b) => a.at - b.at), through: 9});
  assert.deepEqual(oldestWindow([], 10, 7), {taken: [], through: 7});
});

test('extractor: the learner\'s own work on an idea is kept only when it is a message they wrote; an idea the tutor only taught has none', async () => {
  const m = reply(JSON.stringify({nodes: [
    {name: 'Superposition', statement: 's', messageIds: ['m2'], learnerIds: ['m3', 'm2', 'a1', 'zz']},
    {name: 'Entanglement', statement: 's', messageIds: ['m2'], learnerIds: []},
    {name: 'Measurement', statement: 's', messageIds: ['m2', 'a1']},
  ]}));
  const out = await extractNodes(m, {goal: '', known: [], messages: [{id: 'm1', who: 'me', text: 'teach me'}, {id: 'm2', who: 'ai', text: 'A qubit...'}, {id: 'm3', who: 'me', text: 'so it holds both until I look'}],
    activity: [{key: 'h:p:k:9', text: 'highlighted "collapse"'}]});
  assert.deepEqual(out.nodes[0], {name: 'Superposition', statement: 's', aliases: [], messageIds: ['m2', 'm3'], subjects: [], said: ['m3']});
  assert.equal('said' in out.nodes[1], false);
  assert.deepEqual(out.nodes[2].messageIds, ['m2', 'h:p:k:9']);
  assert.ok(promptOf(m).includes('learnerIds'));
});
