// The writing pass end to end (checkWrite.ts write), with the three model calls stood in for and the database a stub.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {ActionCtx} from './_generated/server';
import type {Id} from './_generated/dataModel';
import {write, type Say} from './checkWrite';
import type {Job} from './checks';
import {F, I1, TAP} from './memory/fixtureF';

const job: Job = {seat: 0, form: 'tap', format: 'apply', idea: {...I1, statement: 'The number of gates that fit is T2 over the gate time.'}, passage: {kind: 'chat', text: F, label: 'the chat'}, said: [], earlier: [], near: []};
function fake() {
  const put: {rows: {seat: number; state: string; fails?: string[]; item?: unknown}[]}[] = [];
  const ctx = {runQuery: async () => [job], runMutation: async (_: unknown, a: {rows: {seat: number; state: string}[]}) => { put.push(a); }} as unknown as ActionCtx;
  return {put, ctx};
}
const body = {boardId: 'b1', run: 'run-12345678', seats: [{seat: 0, idea: 'i1', form: 'tap', format: 'apply'}]};
const creds = {} as Parameters<typeof write>[0]['creds'];

test('a question whose quote is not in the passage is never stored as ready: one rewrite, then the seat is dropped', async () => {
  // (this was proven live through a CHECK_FORCE_FAIL switch in product code; the switch is gone and this is its proof)
  const {put, ctx} = fake(), asked: string[] = [];
  const say: Say = async role => { asked.push(role); return JSON.stringify({items: [{...TAP, quote: 'This sentence was never in the passage.'}]}); };
  const got = await write({ctx, userId: 'u1' as Id<'users'>, creds, body, say});
  assert.deepEqual(got.seats, [{seat: 0, ok: false}]);
  assert.deepEqual(asked, ['chat', 'chat'], 'the writer is asked twice and no reader ever sees the draft');
  const rows = put.flatMap(p => p.rows);
  assert.deepEqual(rows.map(r => r.state), ['rejected', 'rejected', 'dropped']);
  assert.ok(rows[0].fails![0].includes('L1'));
  assert.ok(!rows.some(r => r.item), 'nothing he could be shown');
});

test('a question that passes the rules and the reader takes its seat', async () => {
  const {put, ctx} = fake();
  const say: Say = async (role, prompt) => {
    if (role === 'chat') return JSON.stringify({items: [TAP]});
    // the reader sees the choices in a fresh shuffle: it picks the letter the key sits at
    const letter = /^([ABC])\. About 100, since everything must end/m.exec(prompt)![1];
    return JSON.stringify({checks: [{pick: letter, also: []}]});
  };
  const got = await write({ctx, userId: 'u1' as Id<'users'>, creds, body, say});
  assert.deepEqual(got.seats, [{seat: 0, ok: true}]);
  assert.deepEqual(put.flatMap(p => p.rows).map(r => r.state), ['ready']);
});

test('a test\'s seats are written side by side, and a question too close to one kept before it is rewritten, then dropped', async () => {
  const jobs = [0, 1, 2].map(seat => ({...job, seat}));
  const put: {rows: {seat: number; state: string; fails?: string[]}[]}[] = [];
  const ctx = {runQuery: async () => jobs, runMutation: async (_: unknown, a: (typeof put)[number]) => { put.push(a); }} as unknown as ActionCtx;
  let now = 0, peak = 0;
  const say: Say = async (role, prompt) => {
    if (role === 'chat') { now++; peak = Math.max(peak, now); await new Promise(go => setTimeout(go, 30)); now--; return JSON.stringify({items: [TAP]}); }
    const letter = /^([ABC])\. About 100, since everything must end/m.exec(prompt)![1];
    return JSON.stringify({checks: [{pick: letter, also: []}]});
  };
  const got = await write({ctx, userId: 'u1' as Id<'users'>, creds, body: {...body, seats: [0, 1, 2].map(seat => ({seat, idea: 'i1', form: 'tap', format: 'apply'}))}, say});
  assert.equal(peak, 3, 'all three writer calls were in flight at once');
  assert.deepEqual(got.seats, [{seat: 0, ok: true}, {seat: 1, ok: false}, {seat: 2, ok: false}]);
  assert.ok(put.flatMap(p => p.rows).filter(r => r.state === 'rejected').every(r => r.fails![0] === 'L9'), 'the repeats fail as too close to a question already asked');
});

const readerPicksKey: Say = async (_role, prompt) => JSON.stringify({checks: [{pick: /^([ABC])\. About 100, since everything must end/m.exec(prompt)![1], also: []}]});
const other = {...TAP, stem: 'A qubit holds its state for 20 microseconds and a gate takes 200 nanoseconds; about how many gates fit before the state fades?'};

test('each question is saved the moment it is written: a quick one is on the page while a slower one is still being written', async () => {
  const jobs = [0, 1].map(seat => ({...job, seat}));
  const put: {at: number; rows: {seat: number; state: string}[]}[] = [];
  const t0 = Date.now();
  const ctx = {runQuery: async () => jobs, runMutation: async (_: unknown, a: {rows: {seat: number; state: string}[]}) => { put.push({at: Date.now() - t0, rows: a.rows}); }} as unknown as ActionCtx;
  const say: Say = async (role, prompt) => {
    if (role !== 'chat') return readerPicksKey(role, prompt);
    const slow = prompt.includes('seat-one');
    await new Promise(go => setTimeout(go, slow ? 300 : 20));
    return JSON.stringify({items: [slow ? other : TAP]});
  };
  const seatOne = {...job, seat: 1, idea: {...job.idea, statement: `${job.idea.statement} seat-one`}};
  jobs[1] = seatOne;
  await write({ctx, userId: 'u1' as Id<'users'>, creds, body: {...body, seats: [0, 1].map(seat => ({seat, idea: 'i1', form: 'tap', format: 'apply'}))}, say});
  const first = put.find(p => p.rows.some(r => r.seat === 0 && r.state === 'ready'))!, second = put.find(p => p.rows.some(r => r.seat === 1 && r.state === 'ready'))!;
  assert.ok(first && second, 'both seats were written');
  assert.ok(first.at < 200, `seat 0 was saved at ${first.at} ms, before seat 1's writer came back`);
  assert.ok(second.at >= 300);
});

test('a question that fails its first draft is rewritten without holding the others', async () => {
  const jobs = [0, 1].map(seat => ({...job, seat, idea: {...job.idea, statement: `${job.idea.statement} seat-${seat}`}}));
  const savedAt: Record<string, number> = {}, t0 = Date.now();
  const ctx = {runQuery: async () => jobs, runMutation: async (_: unknown, a: {rows: {seat: number; state: string}[]}) => { for (const r of a.rows) savedAt[`${r.seat}:${r.state}`] ??= Date.now() - t0; }} as unknown as ActionCtx;
  let drafts0 = 0;
  const say: Say = async (role, prompt) => {
    if (role !== 'chat') return readerPicksKey(role, prompt);
    if (prompt.includes('seat-0')) { drafts0++; await new Promise(go => setTimeout(go, 50)); return JSON.stringify({items: [drafts0 === 1 ? {...TAP, quote: 'This sentence was never in the passage.'} : other]}); }
    await new Promise(go => setTimeout(go, 80));
    return JSON.stringify({items: [TAP]});
  };
  const got = await write({ctx, userId: 'u1' as Id<'users'>, creds, body: {...body, seats: [0, 1].map(seat => ({seat, idea: 'i1', form: 'tap', format: 'apply'}))}, say});
  assert.deepEqual(got.seats, [{seat: 0, ok: true}, {seat: 1, ok: true}]);
  assert.ok(savedAt['1:ready'] < 100, `seat 1 was saved at ${savedAt['1:ready']} ms, before seat 0's rewrite came back (${savedAt['0:ready']} ms)`);
});
