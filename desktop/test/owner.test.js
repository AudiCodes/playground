const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const o = require('../lib/owner');

const ID = 'mn70ves2rvrx60rz247t7rergd8hzy6v';

test('the owner file holds one valid user id, privately', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-owner-')), file = path.join(dir, 'sub', 'owner.json');
  assert.equal(o.readOwner(file), null);
  assert.equal(o.writeOwner(file, '../etc/passwd'), false);
  assert.equal(o.readOwner(file), null);
  assert.equal(o.writeOwner(file, ID), true);
  assert.equal(o.readOwner(file), ID);
  assert.equal(fs.statSync(file).mode & 0o077, 0);
  fs.writeFileSync(file, '{"userId": 5}');
  assert.equal(o.readOwner(file), null);
  o.clearOwner(file); o.clearOwner(file);
  assert.equal(o.readOwner(file), null);
});

test('codes are only made for a repo set up against a backend on this Mac', () => {
  const local = 'CONVEX_DEPLOYMENT=anonymous:anonymous-agent # team: x\nVITE_CONVEX_URL=http://127.0.0.1:3210\nTEST_KEY=secret\n';
  assert.equal(o.localDeployment(local), true);
  assert.equal(o.localDeployment('CONVEX_DEPLOYMENT=local:me\nVITE_CONVEX_URL="http://localhost:3210"\n'), true);
  assert.equal(o.localDeployment('CONVEX_DEPLOYMENT=prod:focused-bat-631\nVITE_CONVEX_URL=https://focused-bat-631.convex.cloud\n'), false);
  assert.equal(o.localDeployment('CONVEX_DEPLOYMENT=anonymous:x\nVITE_CONVEX_URL=https://focused-bat-631.convex.cloud\n'), false);
  assert.equal(o.localDeployment('CONVEX_DEPLOYMENT=dev:x\nVITE_CONVEX_URL=http://127.0.0.1:3210\n'), false);
  assert.equal(o.localDeployment('VITE_CONVEX_URL=http://127.0.0.1.evil.example\nCONVEX_DEPLOYMENT=anonymous:x\n'), false);
  assert.equal(o.localDeployment(''), false);
  assert.equal(o.envValue(local, 'TEST'), null);  // exact names only
});

test('the limiter allows three a minute', () => {
  const allow = o.limiter(3, 60_000);
  assert.deepEqual([allow(0), allow(1), allow(2), allow(3)], [true, true, true, false]);
  assert.equal(allow(60_003), true);
});

test('a minted code is read out of the command output, or nothing is', () => {
  assert.equal(o.parseMint('{\n  "code": "ABCDE-FGHJK",\n  "for": "x",\n  "minutes": 5\n}\n'), 'ABCDEFGHJK');
  assert.equal(o.parseMint('some warning\n{"code":"ABCDE-FGHJK"}'), 'ABCDEFGHJK');
  assert.equal(o.parseMint('{"code":"<script>"}'), null);
  assert.equal(o.parseMint('Error: Sign-in codes are off'), null);
  assert.equal(o.validCode('abcde-fghjk'), null);
});

test('what the window is told when it asks to be signed in', async () => {
  const mint = async () => 'ABCDEFGHJK', ours = async () => ({ok: true});
  const base = {fromApp: true, trusted: ours, owner: ID, local: true, allow: () => true, mint};
  assert.deepEqual(await o.answer({...base, fromApp: false}), {error: 'refused'});                 // another frame or window
  assert.deepEqual(await o.answer({...base, owner: null}), {none: true});                           // nobody remembered: the sign-in page
  assert.ok((await o.answer({...base, local: false})).error);                                       // never against a hosted backend
  let minted = 0;
  const hosted = await o.answer({...base, local: false, mint: async () => { minted++; return 'x'; }});
  assert.ok(hosted.error && minted === 0);
  assert.equal((await o.answer({...base, allow: () => false})).wait, true);                         // a loop is stopped
  assert.deepEqual(await o.answer(base), {code: 'ABCDEFGHJK'});
  assert.equal((await o.answer({...base, mint: async () => null})).retry, true);                    // backend down
  assert.equal((await o.answer({...base, mint: async () => { throw new Error('x'); }})).retry, true);
});

test('no code goes to a page that is not this repo\'s dev server', async () => {
  let minted = 0;
  const base = {fromApp: true, owner: ID, local: true, allow: () => true, mint: async () => { minted++; return 'ABCDEFGHJK'; }};
  const notOurs = async () => ({ok: false, why: 'the app port is held by a program that is not running from this copy of Playground'});
  const a = await o.answer({...base, trusted: notOurs});
  assert.ok(a.error.includes('not running from this copy') && !a.code);
  assert.ok((await o.answer({...base, trusted: async () => { throw new Error('lsof'); }})).error);   // a failed check is a no
  assert.ok((await o.answer({...base, trusted: async () => undefined})).error);
  assert.equal(minted, 0);                                                                           // nothing was ever minted for it
});

test('the limiter comes first, and there is no other way to a code', async () => {
  const allow = o.limiter(3, 60_000), base = {fromApp: true, trusted: async () => ({ok: true}), owner: ID, local: true, allow, mint: async () => 'ABCDEFGHJK'};
  for (let i = 0; i < 3; i++) assert.equal((await o.answer(base)).code, 'ABCDEFGHJK');
  const fourth = await o.answer(base);
  assert.ok(fourth.wait && !fourth.code);
  // a pairing's code and a page-named owner are gone: answer takes neither, and the module offers no way to set an owner from a token or a message
  assert.equal((await o.answer({...base, allow: () => true, owner: null, pending: 'ZZZZZ22222'})).code, undefined);
  for (const gone of ['whoIs', 'validJwt', 'ownerFromAnswer', 'localUrl']) assert.equal(gone in o, false);
});

test('the shell exposes four messages to the page (sign in; which Browser tab shows; list browsers; copy sign-ins) and none that names an owner', () => {
  const pre = fs.readFileSync(path.join(__dirname, '..', 'app-preload.js'), 'utf8'), main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.deepEqual([...pre.matchAll(/ipcRenderer\.(?:invoke|send)\('([^']+)'/g)].map(m => m[1]), ['pg:signin-code', 'pg:browser-active', 'pg:signins-browsers', 'pg:signins-import']);
  assert.equal(/pg:owner|handoff|pendingCode/.test(main), false);
  assert.deepEqual([...main.matchAll(/writeOwner\(/g)].length, 0);                                    // the app itself never writes the owner
});

test('the owner file and its folder are made private on every write', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-owner-mode-')), sub = path.join(dir, 'home'), file = path.join(sub, 'owner.json');
  fs.mkdirSync(sub, {mode: 0o755}); fs.chmodSync(sub, 0o755);
  fs.writeFileSync(file, '{}', {mode: 0o644}); fs.chmodSync(file, 0o644);
  assert.equal(o.writeOwner(file, ID), true);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.statSync(sub).mode & 0o777, 0o700);
});
