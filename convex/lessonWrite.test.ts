// A lesson's questions (lessonWrite.ts questionsFor), with the model calls stood in for and the database a stub.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Id} from './_generated/dataModel';
import type {Say} from './checkWrite';
import {questionsFor} from './lessonWrite';
import type {Point} from './memory/lessons';
import {F, TAP} from './memory/fixtureF';

const point = (title: string): Point => ({title, intro: ['The number of gates that fit is T2 over the gate time.'], example: {setup: 'A qubit lasts 100 us.', steps: ['Divide.']}, quote: 'x', from: {kind: 'chat', label: 'the chat'}, passage: F});
const reader: Say = async (_r, prompt) => JSON.stringify({checks: [...prompt.matchAll(/^([ABC])\. About 100, since everything must end/gm)].map(m => ({pick: m[1], also: []}))});

// (four stems far enough apart that none is a near-repeat of another)
const STEMS = [TAP.stem, 'A lab qubit stays coherent for 100 microseconds; its gates take 1 microsecond each. About how many gates can a circuit use?',
  'Suppose phase survives 100 microseconds while one gate costs a microsecond. What gate budget does that leave a program?', 'An engineer sees T2 of 100 microseconds and 1 microsecond gates. How long may her circuit be, in gates?'];
const item = (k: number) => ({...TAP, stem: STEMS[(k - 1) % 4]});

test('each point\'s pair is one writer call, stored the moment it is settled, so the first point\'s do not wait on a slow later one', async () => {
  const t0 = Date.now(), saved: {k: number; at: number; n: number}[] = [], writes: number[] = [];
  const ctx = {runMutation: async (_: unknown, a: {k?: number; questions?: unknown[]}) => { if (a.k !== undefined) saved.push({k: a.k, at: Date.now() - t0, n: a.questions!.length}); }};
  const say: Say = async (role, prompt, system) => {
    if (role !== 'chat') return reader(role, prompt);
    assert.ok(system && !prompt.includes(system.slice(0, 80)), 'the rules go once, as the system prompt');
    const slow = prompt.includes('Idea (id point-2)');
    writes.push((prompt.match(/^Job \d+\./gm) ?? []).length);
    await new Promise(go => setTimeout(go, slow ? 300 : 20));
    return JSON.stringify({items: slow ? [item(3), item(4)] : [item(1), item(2)]});
  };
  await questionsFor(ctx as never, {} as never, 'l1' as Id<'lessons'>, [point('Quick point'), point('Slow point')], say, 0);
  const first = saved.find(s => s.k === 0)!, second = saved.find(s => s.k === 1)!;
  assert.deepEqual(writes, [2, 2], 'one writer call a point, for its two questions');
  assert.ok(first.at < 200, `point 1's questions were stored at ${first.at} ms`);
  assert.equal(first.n, 2);
  assert.ok(second.at >= 300);
});

test('a question that fails is rewritten on its own', async () => {
  const saved: {k: number; n: number}[] = [], writes: number[] = [];
  const say: Say = async (role, prompt) => {
    if (role !== 'chat') return reader(role, prompt);
    const jobs = (prompt.match(/^Job \d+\./gm) ?? []).length;
    writes.push(jobs);
    // (the writer gives the second question no item; its rewrite does)
    return JSON.stringify({items: jobs === 2 ? [item(1)] : [item(2)]});
  };
  await questionsFor({runMutation: async (_: unknown, a: {k?: number; questions?: unknown[]}) => { if (a.k !== undefined) saved.push({k: a.k, n: a.questions!.length}); }} as never, {} as never, 'l1' as Id<'lessons'>, [point('A')], say, 0);
  assert.deepEqual(writes, [2, 1]);
  assert.deepEqual(saved, [{k: 0, n: 2}]);
});

test('a point already settled is not written again', async () => {
  const writes: number[] = [];
  const say: Say = async (role, prompt) => { if (role !== 'chat') return reader(role, prompt); writes.push((prompt.match(/^Job \d+\./gm) ?? []).length); return JSON.stringify({items: [item(1), item(2)]}); };
  await questionsFor({runMutation: async () => undefined} as never, {} as never, 'l1' as Id<'lessons'>, [{...point('Done'), written: true}, point('Left')], say, 0);
  assert.deepEqual(writes, [2], 'one call, for the unsettled point\'s two questions');
});
