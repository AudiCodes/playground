// node --import jiti/register --test tests/trial.test.ts
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ConvexError} from 'convex/values';
import {claimWith, verdict, TRIAL_MODEL, type Store} from '../convex/trial';

type Row = {userId: string; hash?: string; at: number};

// the trials table, with reserve/record/release as the Convex mutations run them: each one whole, one at a time
function table(max = 25, rows: Row[] = []) {
  const store = (userId: string): Store => ({
    reserve: async () => {
      await new Promise(r => setTimeout(r, 1));
      const mine = rows.find(r => r.userId === userId) ?? null;
      const out = verdict({mine, count: rows.length, max, now: Date.now()});
      if (out === 'ok') mine ? (mine.at = Date.now()) : rows.push({userId, at: Date.now()});
      return out;
    },
    record: async hash => { rows.find(r => r.userId === userId)!.hash = hash; },
    release: async () => { rows.splice(rows.findIndex(r => r.userId === userId && !r.hash), 1); },
  });
  return {rows, store};
}

function openrouter(status = 201) {
  const calls: {url: string; body: Record<string, unknown>; auth: string}[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({url, body: JSON.parse(init.body as string), auth: new Headers(init.headers).get('Authorization')!});
    await new Promise(r => setTimeout(r, 5));
    return Response.json(status === 201 ? {data: {hash: `h${calls.length}`}, key: `sk-or-v1-minted${calls.length}`} : {error: {code: status, message: 'no'}}, {status});
  }) as typeof fetch;
  return {calls, f};
}

const NOW = Date.UTC(2026, 10, 8, 12, 0, 0, 123);
const code = (c: string) => (e: unknown) => e instanceof ConvexError && e.data.code === c;

test('claim mints one capped, expiring key, returns it once, and stores only its hash', async () => {
  const t = table(), or = openrouter();
  const trial = await claimWith('users_abc123456', t.store('users_abc123456'), 'mgmt', NOW, or.f);
  assert.deepEqual(trial, {key: 'sk-or-v1-minted1', provider: 'openrouter', model: TRIAL_MODEL});
  assert.equal(TRIAL_MODEL, 'deepseek/deepseek-v4-flash');
  assert.deepEqual(or.calls, [{url: 'https://openrouter.ai/api/v1/keys', auth: 'Bearer mgmt',
    body: {name: 'Playground trial 123456', limit: 1, expires_at: '2026-12-08T12:00:00Z'}}]);
  assert.deepEqual(t.rows.map(r => ({userId: r.userId, hash: r.hash})), [{userId: 'users_abc123456', hash: 'h1'}]);
  assert.ok(!JSON.stringify(t.rows).includes('sk-or'), 'the key is not stored');
  await assert.rejects(claimWith('users_abc123456', t.store('users_abc123456'), 'mgmt', NOW, or.f), code('trial_claimed'));
  assert.equal(or.calls.length, 1, 'a second claim mints nothing');
});

test('two concurrent claims (a double click) mint one key', async () => {
  const t = table(), or = openrouter();
  const results = await Promise.allSettled([1, 2].map(() => claimWith('u1', t.store('u1'), 'mgmt', NOW, or.f)));
  assert.equal(or.calls.length, 1);
  assert.deepEqual(results.map(r => r.status).sort(), ['fulfilled', 'rejected']);
  assert.ok(results.some(r => r.status === 'rejected' && code('trial_claimed')(r.reason)));
  assert.equal(t.rows.length, 1);
});

test('the cap: user 26 of 25 gets trial_full and nothing is minted', async () => {
  const t = table(25, Array.from({length: 25}, (_, i) => ({userId: `u${i}`, hash: `h${i}`, at: NOW})));
  const or = openrouter();
  await assert.rejects(claimWith('new', t.store('new'), 'mgmt', NOW, or.f), code('trial_full'));
  assert.equal(or.calls.length, 0);
  assert.equal(t.rows.length, 25);
});

test('no management key: unavailable, nothing reserved or minted', async () => {
  const t = table(), or = openrouter();
  await assert.rejects(claimWith('u1', t.store('u1'), undefined, NOW, or.f), code('trial_unavailable'));
  assert.equal(or.calls.length + t.rows.length, 0);
});

test('a failed mint releases the reservation, so the user can claim again', async () => {
  const t = table();
  await assert.rejects(claimWith('u1', t.store('u1'), 'bad', NOW, openrouter(401).f), /did not mint a trial key \(401\)/);
  assert.equal(t.rows.length, 0);
  assert.equal((await claimWith('u1', t.store('u1'), 'mgmt', NOW, openrouter().f)).key, 'sk-or-v1-minted1');
});

test('a timed-out mint keeps the claim held (a key may exist); a lost record revokes the minted key', async () => {
  const t = table();
  const hang = (async () => { throw new DOMException('timed out', 'TimeoutError'); }) as typeof fetch;
  await assert.rejects(claimWith('u1', t.store('u1'), 'mgmt', NOW, hang), /timed out/);
  assert.equal(t.rows.length, 1, 'still reserved');
  const deletes: string[] = [];
  const f = (async (url: string, init: RequestInit) => init.method === 'DELETE' ? (deletes.push(url), new Response(null, {status: 200}))
    : Response.json({data: {hash: 'h9'}, key: 'sk-or-v1-x'}, {status: 201})) as typeof fetch;
  const broken: Store = {reserve: async () => 'ok', record: async () => { throw new Error('db down'); }, release: async () => {}};
  await assert.rejects(claimWith('u2', broken, 'mgmt', NOW, f), /db down/);
  assert.deepEqual(deletes, ['https://openrouter.ai/api/v1/keys/h9']);
});

test('status verdict: available only before the cap and before this user claimed; a stale mint frees the user', () => {
  assert.equal(verdict({mine: null, count: 24, max: 25, now: NOW}), 'ok');
  assert.equal(verdict({mine: null, count: 25, max: 25, now: NOW}), 'full');
  assert.equal(verdict({mine: {hash: 'h', at: NOW}, count: 25, max: 25, now: NOW}), 'claimed');
  assert.equal(verdict({mine: {at: NOW}, count: 1, max: 25, now: NOW + 1000}), 'claimed');
  assert.equal(verdict({mine: {at: NOW}, count: 1, max: 25, now: NOW + 6 * 60_000}), 'ok');
});
