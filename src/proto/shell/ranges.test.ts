import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RangeLoader, getLength, getRange, retryAfter, Refused, type Net} from './ranges';

const FILE = Uint8Array.from({length: 1000}, (_, i) => i % 251);
type Answer = 'drop' | 'stall' | number | {status: number; after?: string} | 'ok';
/** A server for one file. Each request takes the next answer from `script`; once it runs out, every request works. */
function server(script: Answer[], over: Partial<Net> = {}) {
  const asked: string[] = [], waits: number[] = [];
  const net: Net = {
    stallMs: 30, tries: 4, backoffMs: 1000, ...over,
    wait: async ms => { waits.push(ms); },
    fetch: (async (_url: string, init: RequestInit = {}) => {
      const range = new Headers(init.headers).get('range');
      asked.push(init.method === 'HEAD' ? 'HEAD' : range ?? 'whole');
      const a = script.shift() ?? 'ok';
      if (a === 'drop') throw new TypeError('Failed to fetch');
      if (a === 'stall') return new Promise<Response>((_, fail) => init.signal!.addEventListener('abort', () => fail(init.signal!.reason)));
      if (a !== 'ok') { const {status, after} = typeof a === 'number' ? {status: a, after: undefined} : a; return new Response(null, {status, headers: after ? {'retry-after': after} : {}}); }
      if (init.method === 'HEAD') return new Response(null, {headers: {'content-length': String(FILE.length)}});
      const [, b, e] = /bytes=(\d+)-(\d+)/.exec(range!)!;
      return new Response(FILE.slice(Number(b), Number(e) + 1), {status: 206});
    }) as typeof fetch,
  };
  return {net, asked, waits};
}
const live = () => new AbortController().signal;
const settle = () => new Promise(r => setTimeout(r, 5));

test('a range that fails twice is asked for again and arrives', async () => {
  const s = server(['drop', 'drop']);
  const got = await getRange('u', 100, 300, live(), s.net);
  assert.deepEqual(got, FILE.slice(100, 300));
  assert.deepEqual(s.asked, ['bytes=100-299', 'bytes=100-299', 'bytes=100-299']);
  assert.deepEqual(s.waits, [1000, 2000], 'each wait is twice the last');
});

test('a busy server is waited on for as long as it says, and longer than a dropped line when it does not say', async () => {
  const told = server([{status: 429, after: '7'}]);
  await getRange('u', 0, 10, live(), told.net);
  assert.deepEqual(told.waits, [7000]);
  const untold = server([429, 503]);
  await getRange('u', 0, 10, live(), untold.net);
  assert.deepEqual(untold.waits, [3000, 6000]);
});

test('a range that goes silent is cut off and asked for again', async () => {
  const s = server(['stall']);
  assert.deepEqual(await getRange('u', 0, 10, live(), s.net), FILE.slice(0, 10));
  assert.equal(s.asked.length, 2);
});

test('an answer that asking again will not change is not asked for again', async () => {
  const s = server([404]);
  await assert.rejects(getRange('u', 0, 10, live(), s.net), Refused);
  assert.equal(s.asked.length, 1);
  const whole = server([200]);  // a server that ignores the range
  await assert.rejects(getRange('u', 0, 10, live(), whole.net), Refused);
});

test('asking stops after the last try, and at once when the reader goes away', async () => {
  const s = server(['drop', 'drop', 'drop', 'drop', 'drop']);
  await assert.rejects(getRange('u', 0, 10, live(), s.net), TypeError);
  assert.equal(s.asked.length, 4);
  const gone = new AbortController(), t = server(['stall'], {stallMs: 10_000});
  const p = getRange('u', 0, 10, gone.signal, t.net);
  gone.abort();
  await assert.rejects(p);
  assert.equal(t.asked.length, 1);
});

test('the length comes from a HEAD, tried again like a range; a server that will not say gives null', async () => {
  const s = server(['drop']);
  assert.equal(await getLength('u', live(), s.net), FILE.length);
  assert.deepEqual(s.asked, ['HEAD', 'HEAD']);
  assert.equal(await getLength('u', live(), server([405]).net), null);
});

test('Retry-After is read as seconds or as a date, and held to a minute', () => {
  assert.equal(retryAfter('2'), 2000);
  assert.equal(retryAfter('Wed, 21 Oct 2026 07:28:10 GMT', Date.parse('Wed, 21 Oct 2026 07:28:00 GMT')), 10_000);
  assert.equal(retryAfter('3600'), 60_000);
  assert.equal(retryAfter(null), null);
  assert.equal(retryAfter('soon'), null);
});

test('a range that fails every try is owed, not fatal: what arrived stays, and asking again fetches only what is owed', async () => {
  const s = server([], {tries: 2});
  const got = new Map<number, Uint8Array>(), owed: boolean[] = [];
  const loader = new RangeLoader('u', (b, bytes) => got.set(b, bytes), o => owed.push(o), s.net);
  loader.request(0, 100);
  await settle();
  s.net.fetch = (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch;  // the line goes down
  loader.request(100, 200);
  loader.request(200, 300);
  await settle();
  assert.deepEqual([...got.keys()], [0], 'the first range is kept');
  assert.equal(loader.owed, true);
  assert.deepEqual(owed, [true, true]);

  const back = server([]);
  s.net.fetch = back.net.fetch;
  loader.again();
  assert.equal(loader.owed, false);
  await settle();
  assert.deepEqual([...got.keys()].sort((a, b) => a - b), [0, 100, 200]);
  assert.deepEqual(got.get(200), FILE.slice(200, 300));
  assert.deepEqual(back.asked.sort(), ['bytes=100-199', 'bytes=200-299'], 'nothing that already arrived is fetched again');
  assert.deepEqual(owed, [true, true, false]);
});

test('a reader that has gone away is not told its ranges are owed', async () => {
  const s = server(['stall'], {stallMs: 10_000});
  const owed: boolean[] = [];
  const loader = new RangeLoader('u', () => assert.fail('nothing should arrive'), o => owed.push(o), s.net);
  loader.request(0, 100);
  loader.abort();
  await settle();
  assert.deepEqual(owed, []);
});
