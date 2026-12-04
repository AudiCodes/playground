// A Tutor mode stop's answer in the ledger (checks.ts stopEvidence), against a small stand-in for the database.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {MutationCtx} from './_generated/server';
import type {Id} from './_generated/dataModel';
import {stopEvidence} from './checks';

function fake(owner = 'u1') {
  const evidence: Record<string, unknown>[] = [];
  const asked = {asks: [
    {id: 'q1', kind: 'choice', header: 'Chapter', prompt: 'What does the blockade stop?', options: [{label: 'Two atoms excited at once', right: true}, {label: 'Any atom being excited'}]},
    {id: 'q2', kind: 'choice', header: 'Goal', prompt: 'What for?', options: [{label: 'Work'}, {label: 'Fun'}]}], answers: []};
  const messages = [{_id: 'm1', who: 'ai', text: 'older', meta: undefined}, {_id: 'm2', who: 'ai', text: '', meta: {asked}}];
  const docs: Record<string, unknown> = {p1: {_id: 'p1', userId: owner, boardId: 'b1'}, b1: {_id: 'b1', userId: owner, subjectId: 's1', kind: 'guided'}};
  const ctx = {db: {get: async (id: string) => docs[id] ?? null, insert: async (_: string, r: Record<string, unknown>) => { evidence.push(r); return `e${evidence.length}`; },
    query: (table: string) => ({withIndex: () => ({collect: async () => (table === 'messages' ? messages : evidence), order: () => ({take: async () => [...evidence].reverse()})})})}} as unknown as MutationCtx;
  return {evidence, ctx};
}
const at = {panelId: 'p1' as Id<'panels'>, messageId: 'm2', askId: 'q1'};

test('a tap on a Tutor mode stop\'s question is a chapter row of the ledger, graded against the key the question was stored with', async () => {
  const {evidence, ctx} = fake();
  assert.equal(await stopEvidence(ctx, 'u1' as Id<'users'>, {...at, picked: 'Any atom being excited'}), 'wrong');
  assert.equal(evidence.length, 1);
  const {at: _at, ...row} = evidence[0];
  assert.deepEqual(row, {userId: 'u1', subjectId: 's1', item: 'What does the blockade stop?', source: 'chapter', weight: 1, result: 'wrong', form: 'tap', graded: 'app', itemId: 'm2:q1', thinking: 'Any atom being excited'});
  // (tied to no idea: it is on record and moves no date)
  assert.ok(!('nodeId' in row));
  // answered twice (a changed answer, a reload): the first row stands
  assert.equal(await stopEvidence(ctx, 'u1' as Id<'users'>, {...at, picked: 'Two atoms excited at once'}), 'wrong');
  assert.equal(evidence.length, 1);
});

test('nothing is recorded without a key, for a choice the question never had, or in someone else\'s chat', async () => {
  const a = fake();
  assert.equal(await stopEvidence(a.ctx, 'u1' as Id<'users'>, {...at, askId: 'q2', picked: 'Work'}), null);
  assert.equal(await stopEvidence(a.ctx, 'u1' as Id<'users'>, {...at, picked: 'Something he typed'}), null);
  assert.equal(await stopEvidence(a.ctx, 'u1' as Id<'users'>, {...at, messageId: 'nope', picked: 'Two atoms excited at once'}), null);
  const b = fake('someone-else');
  assert.equal(await stopEvidence(b.ctx, 'u1' as Id<'users'>, {...at, picked: 'Two atoms excited at once'}), null);
  assert.equal(a.evidence.length + b.evidence.length, 0);
  const c = fake();
  assert.equal(await stopEvidence(c.ctx, 'u1' as Id<'users'>, {...at, picked: 'Two atoms excited at once'}), 'right');
});
