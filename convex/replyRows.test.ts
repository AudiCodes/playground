// What the server stores when an answer ends (ai/store.ts storeReply), against a small stand-in for the database.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {MutationCtx} from './_generated/server';
import type {Id} from './_generated/dataModel';
import {storeReply} from './ai/store';

function fake() {
  const rows: Record<string, unknown>[] = [];
  const ctx = {db: {patch: async () => undefined, insert: async (_: string, r: Record<string, unknown>) => { rows.push(r); return `m${rows.length}`; }}} as unknown as MutationCtx;
  return {rows, ctx};
}
const to = {userId: 'u1' as Id<'users'>, panelId: 'p1' as Id<'panels'>, boardId: 'b1' as Id<'whiteboards'>, model: 'm'};
const ask = '<pg-action>{"do":"ask","questions":[{"id":"q1","header":"Qubit","prompt":"What does measuring do?","options":[{"label":"Collapses it"},{"label":"Copies it"}]}]}</pg-action>';

test('an answer that ends in a tap question is stored with its question, with no page there to keep it', async () => {
  // (live: the page was reloaded mid-answer; the row was stored empty and the question was gone)
  const {rows, ctx} = fake();
  const id = await storeReply(ctx, {...to, raw: ask, text: '', stopped: false});
  assert.equal(id, 'm1', 'the id sent back is the answer\'s own row');
  assert.equal(rows.length, 2);
  const [answer, question] = rows as {who: string; text: string; at: number; meta?: {asked?: {asks: {prompt: string}[]; answers: unknown[]}}}[];
  assert.deepEqual([answer.who, answer.text, question.who, question.text], ['ai', '', 'ai', '']);
  assert.equal(question.meta?.asked?.asks[0].prompt, 'What does measuring do?');
  assert.ok(question.at > answer.at, 'the question sorts after the answer it ended');
});

test('a stopped answer puts up no question, and a plain answer is one row', async () => {
  const a = fake(); await storeReply(a.ctx, {...to, raw: `Half an ans${ask}`, text: 'Half an ans', stopped: true});
  assert.deepEqual(a.rows.map(r => r.meta), [{stopped: true}]);
  const b = fake(); await storeReply(b.ctx, {...to, raw: 'Plain.', text: 'Plain.', stopped: false});
  assert.equal(b.rows.length, 1);
});

test('an answer that ends on a question in its own words is stored without it, and the question is the row after', async () => {
  // (R4 finding 11: "What's your goal with these? You might want to ..." in the chat text, and no card)
  const {rows, ctx} = fake();
  const text = "I have the four links.\n\nWhat's your goal with these? You might want to understand the ideas, build one, or read the paper properly.";
  await storeReply(ctx, {...to, raw: text, text, stopped: false});
  const [answer, question] = rows as {text: string; at: number; meta?: {asked?: {closing?: boolean; asks: {kind: string; prompt: string; note?: string}[]}}}[];
  assert.equal(rows.length, 2);
  assert.equal(answer.text, 'I have the four links.');
  assert.deepEqual([question.text, question.meta?.asked?.closing, question.meta?.asked?.asks[0].kind, question.meta?.asked?.asks[0].prompt, question.meta?.asked?.asks[0].note],
    ['', true, 'text', "What's your goal with these?", 'You might want to understand the ideas, build one, or read the paper properly.']);
  assert.ok(question.at > answer.at);
  // stopped, or already ended on a card of the tutor's own: the text is kept whole
  const s = fake(); await storeReply(s.ctx, {...to, raw: text, text, stopped: true});
  assert.deepEqual(s.rows.map(r => r.text), [text]);
  const a = fake(); await storeReply(a.ctx, {...to, raw: `${text}${ask}`, text, stopped: false});
  assert.deepEqual(a.rows.map(r => r.text), [text, '']);
});
