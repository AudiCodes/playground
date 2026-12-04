import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, appendFileSync, utimesSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'scrawl-'));
process.env.SCRAWL_LOG = join(dir, 'scrawl.log');
process.env.SCRAWL_CAPTURES = join(dir, 'captures');
const {last, capture, state, begin, finish} = await import('./scrawl.mjs');
const log = s => appendFileSync(process.env.SCRAWL_LOG, s + '\n');

test('no log: not recording', () => { assert.equal(last(), null); assert.equal(state().recording, false); });

test('the last event in the log says whether it is recording', () => {
  log('[1000] hid_poller: cmd=false'); log('[2000] start_recording_with_target invoked: mode=Display');
  assert.deepEqual(last(), {at: 2000, on: true});
  log('[3000] finish_recording invoked'); log('[3100] hid_poller: cmd=true');
  assert.deepEqual(last(), {at: 3000, on: false});
});

test('capture: the newest summary written since the recording began, never an older one', () => {
  const mk = (name, text, ms) => { const d = join(process.env.SCRAWL_CAPTURES, name); mkdirSync(d, {recursive: true}); writeFileSync(join(d, 'summary.md'), text); utimesSync(join(d, 'summary.md'), ms / 1000, ms / 1000); };
  mk('a.scrawl', 'old', 5000); mk('b.scrawl', '[scrawl new]', 9000); mk('c.notscrawl', 'x', 9500); mkdirSync(join(process.env.SCRAWL_CAPTURES, 'd.scrawl'));
  assert.equal(capture(8000), '[scrawl new]');
  assert.equal(capture(9001), null);
  assert.equal(state(8000).text, '[scrawl new]');
});

test('begin presses the shortcut and waits for Scrawl to say it started; finish presses it again', async () => {
  let presses = 0;
  const started = await begin({press: async () => { presses++; log(`[${Date.now()}] start_recording_with_target invoked`); }, wait: 1000});
  assert.equal(presses, 1); assert.ok(started.since);
  assert.deepEqual(await begin({press: async () => { presses++; }}), {since: started.since}, 'already recording: no second press');
  assert.equal(presses, 1);
  assert.deepEqual(await finish({press: async () => { presses++; log(`[${Date.now()}] finish_recording invoked`); }, wait: 1000}), {ok: true});
  assert.equal(presses, 2);
  assert.deepEqual(await finish({press: async () => { presses++; }}), {ok: true}, 'not recording: nothing to press');
  assert.equal(presses, 2);
});

test('begin reports when Scrawl never starts', async () => {
  const r = await begin({press: async () => {}, wait: 300});
  assert.match(r.error, /did not start/);
});
