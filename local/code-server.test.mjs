import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, readFileSync, symlinkSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import WebSocket from 'ws';
import {allowed, inside, start} from './code-server.mjs';

const SECRET = 'a'.repeat(48);
const auth = {authorization: `Bearer ${SECRET}`};
const req = {...auth, host: '127.0.0.1:8796'};  // as a request arrives: fetch sets Host itself

test('only the token, and only from the local app or no page at all', () => {
  assert.equal(allowed(req, SECRET), true);
  assert.equal(allowed({...req, origin: 'http://localhost:5173'}, SECRET), true);
  assert.equal(allowed({...req, origin: 'https://evil.example'}, SECRET), false);
  assert.equal(allowed({...req, origin: 'https://useplayground.app'}, SECRET), false);
  assert.equal(allowed({authorization: 'Bearer nope'}, SECRET), false);
  assert.equal(allowed({}, SECRET), false);
  assert.equal(allowed({...req, host: 'evil.example:5173'}, SECRET), false);  // DNS rebinding
  assert.equal(allowed(req, SECRET, {needOrigin: true}), false);  // a shell needs the app's Origin
});

test('paths stay under the root, symlinks included', () => {
  const root = mkdtempSync(join(tmpdir(), 'cs-root-')), out = mkdtempSync(join(tmpdir(), 'cs-out-'));
  mkdirSync(join(root, 'a'));
  writeFileSync(join(out, 'secret'), 'x');
  symlinkSync(out, join(root, 'link'));
  assert.ok(inside(root, 'a'));
  assert.ok(inside(root, 'a/new.py'));  // a file not made yet, in a folder that exists
  assert.equal(inside(root, '../'), null);
  assert.equal(inside(root, '/etc/passwd'), null);
  assert.equal(inside(root, 'link/secret'), null);
  assert.equal(inside(root, ''), null);
  symlinkSync(join(out, 'not-yet'), join(root, 'dangling'));
  assert.equal(inside(root, 'dangling'), null);  // a write through it would land outside
});

test('files list, read and save; a real shell answers', async () => {
  const root = mkdtempSync(join(tmpdir(), 'cs-srv-'));
  mkdirSync(join(root, 'lesson', '.venv'), {recursive: true});
  writeFileSync(join(root, 'lesson', 'ex.py'), 'x = None\n');
  const server = await start({port: 0, root, secret: SECRET});
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/files`)).status, 403);
    assert.equal((await fetch(`${base}/files`, {headers: {...auth, origin: 'https://evil.example'}})).status, 403);
    const list = await (await fetch(`${base}/files?dir=lesson`, {headers: auth})).json();
    assert.deepEqual(list.files.map(f => f.path), ['ex.py']);  // .venv is left out
    const path = encodeURIComponent(join(root, 'lesson', 'ex.py'));
    assert.equal((await (await fetch(`${base}/file?path=${path}`, {headers: auth})).json()).text, 'x = None\n');
    assert.equal((await fetch(`${base}/file?path=${path}`, {method: 'PUT', headers: auth, body: 'x = 1\n'})).status, 200);
    assert.equal(readFileSync(join(root, 'lesson', 'ex.py'), 'utf8'), 'x = 1\n');
    assert.equal((await fetch(`${base}/file?path=${encodeURIComponent('/etc/hosts')}`, {headers: auth})).status, 404);
    // a save over a file changed on disk since it was opened is refused, and the file is left alone
    const {mtime} = await (await fetch(`${base}/file?path=${path}`, {headers: auth})).json();
    writeFileSync(join(root, 'lesson', 'ex.py'), 'x = 2  # from the terminal\n');
    utimesSync(join(root, 'lesson', 'ex.py'), new Date(), new Date(Date.now() + 5000));
    assert.equal((await fetch(`${base}/file?path=${path}`, {method: 'PUT', headers: {...auth, 'x-mtime': String(mtime)}, body: 'x = 3\n'})).status, 409);
    assert.equal(readFileSync(join(root, 'lesson', 'ex.py'), 'utf8'), 'x = 2  # from the terminal\n');
    // a binary file is not opened as text
    writeFileSync(join(root, 'lesson', 'b.bin'), Buffer.from([1, 0, 2]));
    assert.equal((await fetch(`${base}/file?path=${encodeURIComponent(join(root, 'lesson', 'b.bin'))}`, {headers: auth})).status, 415);
    // a shell asked to start in a file, or with no Origin, does not crash the server
    await new Promise(ok => { const ws = new WebSocket(`${base.replace('http', 'ws')}/pty?cwd=lesson/ex.py`, {headers: {...auth, origin: 'http://localhost:5173'}}); ws.on('message', () => { ws.close(); ok(); }); ws.on('error', ok); });
    await assert.rejects(new Promise((ok, fail) => { const ws = new WebSocket(`${base.replace('http', 'ws')}/pty`, {headers: auth}); ws.on('open', ok); ws.on('error', fail); }));
    assert.equal((await fetch(`${base}/health`, {headers: auth})).status, 200);

    const seen = await new Promise((ok, fail) => {
      const ws = new WebSocket(`${base.replace('http', 'ws')}/pty?cwd=lesson`, {headers: {...auth, origin: 'http://localhost:5173'}});
      let buf = '';
      const timer = setTimeout(() => { ws.close(); fail(new Error(`no answer; got: ${buf.slice(-300)}`)); }, 15000);
      ws.on('open', () => ws.send(JSON.stringify({t: 'in', d: 'echo "pg-$((40+2))"; pwd\r'})));
      ws.on('message', d => { buf += String(d); if (buf.includes('pg-42') && buf.includes('/lesson')) { clearTimeout(timer); ws.close(); ok(buf); } });
      ws.on('error', fail);
    });
    assert.match(seen, /pg-42/);
    await assert.rejects(new Promise((ok, fail) => {
      const ws = new WebSocket(`${base.replace('http', 'ws')}/pty`, {headers: {...auth, origin: 'https://evil.example'}});
      ws.on('open', ok); ws.on('error', fail);
    }));
  } finally { server.close(); server.closeAllConnections?.(); }
});
