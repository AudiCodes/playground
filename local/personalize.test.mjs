import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EventEmitter} from 'node:events';
import {allowed, busy, ended, follow, fresh, read, start, toEvents} from './personalize.mjs';

const page = {host: 'localhost:5173', 'sec-fetch-site': 'same-origin'};
const post = {...page, origin: 'http://localhost:5173', 'content-type': 'application/json'};

test('only this app\'s own pages on this Mac\'s own address get in', () => {
  assert.equal(allowed('GET', page), true);
  assert.equal(allowed('POST', post), true);
  assert.equal(allowed('GET', {...page, 'sec-fetch-site': 'cross-site'}), false, 'another site\'s page');
  assert.equal(allowed('GET', {...page, 'sec-fetch-site': 'same-site'}), false);
  assert.equal(allowed('GET', {...page, 'sec-fetch-site': 'none'}), false, 'a typed address');
  assert.equal(allowed('GET', {host: 'localhost:5173'}), false, 'no browser marking at all (curl, a script)');
  assert.equal(allowed('GET', {...page, host: 'evil.com:5173'}), false, 'DNS rebinding');
  assert.equal(allowed('POST', {...post, origin: 'http://evil.com'}), false);
  assert.equal(allowed('POST', {...post, origin: 'http://localhost:9999'}), false, 'another local server\'s page');
  assert.equal(allowed('POST', {...post, origin: undefined}), false);
  assert.equal(allowed('POST', {...post, 'content-type': 'text/plain'}), false, 'a form cannot send JSON');
  assert.equal(allowed('DELETE', post), false);
});

test('a raw line becomes what the page shows', () => {
  const seen = {text: false};
  assert.deepEqual(toEvents('{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi"}}}', seen), [{t: 'Hi'}]);
  assert.deepEqual(toEvents('{"type":"stream_event","event":{"type":"content_block_start","content_block":{"type":"text"}}}', seen), [{t: '\n\n'}], 'a second block of prose starts a new paragraph');
  assert.deepEqual(toEvents('{"type":"assistant","message":{"content":[{"type":"text","text":"Hi"},{"type":"tool_use","name":"Edit","input":{"file_path":"/x/Board.tsx"}}]}}'), [{tool: 'Edit', what: '/x/Board.tsx'}]);
  assert.deepEqual(toEvents('{"type":"stream_event","parent_tool_use_id":"t1","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"sub"}}}'), [], 'a subagent\'s words are not shown');
  assert.deepEqual(toEvents('{"type":"result","is_error":false,"result":"ok"}'), [{done: true}]);
  assert.deepEqual(toEvents('{"type":"result","is_error":true,"result":"boom"}'), [{done: true, error: 'boom'}]);
  assert.deepEqual(toEvents('{"type":"result","subtype":"error_during_execution","is_error":true}'), [{done: true, stopped: true}], 'a stopped turn is not an error');
  assert.deepEqual(toEvents('not json'), []);
});

const fake = (pid = process.pid) => { const calls = []; const run = (bin, args, o) => { calls.push({bin, args, o}); const c = new EventEmitter(); c.pid = pid; c.stdin = {end: t => { calls.at(-1).text = t; }, on() {}}; c.unref = () => {}; return c; }; return {run, calls}; };

test('the first turn names a new session, later ones resume it, and one runs at a time', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pg-pers-')), {run, calls} = fake();
  const a = start('make the sidebar pink', {dir, run, cwd: dir});
  assert.ok(a.id);
  const s = read(dir);
  assert.equal(calls[0].text, 'make the sidebar pink');
  assert.deepEqual(calls[0].args.slice(-2), ['--session-id', s.session]);
  assert.ok(calls[0].args.includes('bypassPermissions'));
  assert.equal(calls[0].o.env.ANTHROPIC_API_KEY, undefined, 'never an API key: it bills the subscription');
  assert.equal(busy(s, dir)?.id, a.id);
  assert.deepEqual(start('again', {dir, run, cwd: dir}), {error: 'busy'});
  assert.deepEqual(fresh(dir), {error: 'busy'});
  writeFileSync(join(dir, `${a.id}.jsonl`), `{"type":"system","subtype":"init","session_id":"${s.session}"}\n{"type":"result","is_error":false}\n`);
  assert.equal(busy(read(dir), dir), null, 'a turn that wrote its ending is over');
  const b = start('and blue', {dir, run, cwd: dir});
  assert.deepEqual(calls[1].args.slice(-2), ['--resume', s.session]);
  assert.equal(read(dir).turns.length, 2);
  writeFileSync(join(dir, `${b.id}.jsonl`), '{"type":"result","is_error":false}\n');
  assert.deepEqual(fresh(dir), {ok: true});
  assert.deepEqual(read(dir), {session: null, turns: []});
});

test('following a turn replays its file and ends at its result; a dead turn with no ending is reported stopped', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pg-pers-')), {run} = fake(999_999_999);  // a pid that is not running
  const {id} = start('x', {dir, run, cwd: dir});
  const sink = () => { const r = new EventEmitter(); r.out = ''; r.write = s => { r.out += s; }; r.end = () => { r.writableEnded = true; r.emit('finish'); }; return r; };
  writeFileSync(join(dir, `${id}.jsonl`), '{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Done."}}}\n{"type":"result","is_error":false}\n');
  const a = sink(), aDone = new Promise(r => a.on('finish', r)); follow(id, a, {dir, every: 5}); await aDone;
  assert.equal(a.out, '{"t":"Done."}\n{"done":true}\n');
  writeFileSync(join(dir, `${id}.jsonl`), '{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Half"}}}\n');
  const b = sink(), bDone = new Promise(r => b.on('finish', r)); follow(id, b, {dir, every: 5}); await bDone;
  assert.equal(b.out, '{"t":"Half"}\n{"done":true,"stopped":true}\n');
  assert.equal(readFileSync(join(dir, 'state.json'), 'utf8').includes('"ask":"x"'), true);
});

test('a character split across two reads of the file is not broken, and a pid that now belongs to another process is not this turn', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pg-pers-')), {run} = fake(999_999_999);
  const {id} = start('x', {dir, run, cwd: dir}), file = join(dir, `${id}.jsonl`);
  const line = Buffer.from('{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"caf\u00e9 \u2014 ok"}}}\n'.replace('\\u00e9', 'é').replace('\\u2014', '—'));
  const cut = line.indexOf(Buffer.from('é')) + 1;  // in the middle of the two-byte é
  writeFileSync(file, line.subarray(0, cut));
  const r = new EventEmitter(); r.out = ''; r.write = s => { r.out += s; }; r.end = () => { r.writableEnded = true; r.emit('finish'); };
  const done = new Promise(ok => r.on('finish', ok));
  follow(id, r, {dir, every: 5});
  await new Promise(ok => setTimeout(ok, 20));
  writeFileSync(file, Buffer.concat([line.subarray(cut), Buffer.from('{"type":"result","is_error":false}\n')]), {flag: 'a'});
  await done;
  assert.equal(JSON.parse(r.out.split('\n')[0]).t, 'café — ok');
  assert.equal(ended(file), true);
  writeFileSync(file, '{"x":1}\n{"duration_ms":5,"stop_reason":"end_turn","type":"result","is_error":false}\n');
  assert.equal(ended(file), true, 'the result line is known by its type, wherever that key sits');
  writeFileSync(file, '{"type":"assistant","message":{"content":[{"type":"text","text":"the \\"type\\":\\"result\\" line"}]}}\n');
  assert.equal(ended(file), false);
  // the last turn's pid is alive (it is this test's own) but was started at another time than the turn recorded: not busy
  const s = read(dir); writeFileSync(file, 'no ending\n');
  writeFileSync(join(dir, 'state.json'), JSON.stringify({...s, turns: [{...s.turns[0], pid: process.pid, started: 'Mon Jan  1 00:00:00 2001'}]}));
  assert.equal(busy(read(dir), dir), null);
});
