const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {start, run, allowed} = require('../lib/browser');
const {isWeb} = require('../lib/webview');

// a tab that records what was done to it
function fakeTab(page = {title: 'A', text: 'x'.repeat(30000), length: 30000}, answers = []) {
  const did = [];
  return {did, id: 1, isDestroyed: () => false, isLoading: () => false, getURL: () => 'https://a.test/', on() {}, once() {}, removeListener() {},
    executeJavaScript: async js => { did.push(['js', js]); return answers.length && !js.includes('document.title') ? answers.shift() : page; },
    loadURL: async u => { did.push(['load', u]); }, insertText: async t => { did.push(['insert', t]); }, sendInputEvent: e => { did.push(['key', e.type]); }};
}

test('only a call from this Mac with the token is answered', () => {
  const ok = {method: 'POST', url: '/browser', headers: {host: '127.0.0.1:5000', 'content-type': 'application/json', authorization: 'Bearer tok'}};
  assert.equal(allowed(ok, 5000, 'tok'), true);
  assert.equal(allowed({...ok, headers: {...ok.headers, authorization: 'Bearer nope'}}, 5000, 'tok'), false);
  assert.equal(allowed({...ok, headers: {...ok.headers, authorization: undefined}}, 5000, 'tok'), false);
  assert.equal(allowed({...ok, headers: {...ok.headers, host: 'evil.example:5000'}}, 5000, 'tok'), false);  // a name pointed at 127.0.0.1
  assert.equal(allowed({...ok, headers: {...ok.headers, origin: 'https://evil.example'}}, 5000, 'tok'), false);  // a web page's own request
  assert.equal(allowed({...ok, headers: {...ok.headers, 'content-type': 'text/plain'}}, 5000, 'tok'), false);
  assert.equal(allowed({...ok, method: 'GET'}, 5000, 'tok'), false);
});

test('read gives a part of the page and says how long it is', async () => {
  const r = await run(fakeTab(), {do: 'read', from: 12000}, {isWeb});
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.url, r.body.from, r.body.text.length, r.body.length], ['https://a.test/', 12000, 12000, 30000]);
});

test('open goes only to the public web', async () => {
  for (const url of ['file:///etc/passwd', 'http://localhost:5173/__vscode/', 'http://127.0.0.1:8795/', 'javascript:alert(1)', '']) {
    const tab = fakeTab(), r = await run(tab, {do: 'open', url}, {isWeb});
    assert.equal(r.status, 400, url);
    assert.deepEqual(tab.did, [], url);
  }
});

test('the caller\'s words reach the page as data, never as code', async () => {
  const tab = fakeTab(undefined, [{ok: true, clicked: 'Next'}]);
  await run(tab, {do: 'click', text: '"); alert(1); ("'}, {isWeb});
  assert.ok(tab.did[0][1].includes(JSON.stringify('"); alert(1); ("')));
});

test('a password field is never typed into, and a missing thing says what is there', async () => {
  const pw = fakeTab(undefined, [{ok: false, password: true}]);
  const r = await run(pw, {do: 'type', text: 'hunter2', field: 'password'}, {isWeb});
  assert.equal(r.status, 403);
  assert.equal(pw.did.some(d => d[0] === 'insert'), false);
  const miss = await run(fakeTab(undefined, [{ok: false, near: ['Sign in', 'Next']}]), {do: 'click', text: 'Buy'}, {isWeb});
  assert.deepEqual([miss.status, miss.body.clickable], [404, ['Sign in', 'Next']]);
  const typed = fakeTab(undefined, [{ok: true, field: 'search'}]);
  const t = await run(typed, {do: 'type', text: 'pong', submit: true}, {isWeb});
  assert.equal(t.status, 200);
  assert.deepEqual(typed.did.filter(d => d[0] !== 'js'), [['insert', 'pong'], ['key', 'keyDown'], ['key', 'char'], ['key', 'keyUp']]);
});

test('with no Browser panel open every call says so', async () => {
  assert.equal((await run(null, {do: 'read'}, {isWeb})).status, 409);
});

test('a tab that takes a moment to come (a Browser panel opening by itself) is waited for', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pg-browser-')), 'browser.json');
  const ctl = await start({tab: () => new Promise(r => setTimeout(() => r(fakeTab({title: 'A', text: 'late', length: 4})), 50)), isWeb, file});
  const r = await fetch(`http://127.0.0.1:${ctl.port}/browser`, {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: `Bearer ${ctl.token}`}, body: JSON.stringify({do: 'read'})});
  assert.equal(r.status, 200);
  assert.equal((await r.json()).text, 'late');
  ctl.stop();
});

test('the server answers over 127.0.0.1 with its token, keeps its file owner-only, and removes it when stopped', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pg-browser-')), 'browser.json');
  const ctl = await start({tab: () => fakeTab({title: 'A', text: 'hello', length: 5}), isWeb, file});
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {port: ctl.port, token: ctl.token});
  const call = (token, body) => fetch(`http://127.0.0.1:${ctl.port}/browser`, {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`}, body: JSON.stringify(body)});
  assert.equal((await call('wrong', {do: 'read'})).status, 403);
  const r = await call(ctl.token, {do: 'read'});
  assert.deepEqual([r.status, (await r.json()).text], [200, 'hello']);
  ctl.stop();
  assert.equal(fs.existsSync(file), false);
});

test('an address that fails to load is reported, not answered with the old page', async () => {
  const tab = fakeTab();
  tab.loadURL = async () => { throw Object.assign(new Error('blocked'), {code: 'ERR_BLOCKED_BY_CLIENT'}); };
  assert.equal((await run(tab, {do: 'open', url: 'https://example.com/'}, {isWeb})).status, 502);
});
