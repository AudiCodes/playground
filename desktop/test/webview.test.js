const {test} = require('node:test');
const assert = require('node:assert/strict');
const {attach, isWeb, PARTITION, privateAddress, makeResolver} = require('../lib/webview');
const nav = require('../lib/nav');

const ev = from => { const e = {sender: {getURL: () => from}, prevented: false, preventDefault() { this.prevented = true; }}; return e; };

test('the app may attach a Web panel webview, locked down', () => {
  const e = ev('http://localhost:5173/'), prefs = {preload: '/evil.js', nodeIntegration: true, contextIsolation: false};
  attach(e, prefs, {partition: PARTITION, src: 'https://www.kaggle.com/learn'}, nav);
  assert.equal(e.prevented, false);
  assert.equal(prefs.preload, undefined);
  assert.equal(prefs.nodeIntegration, false);
  assert.equal(prefs.contextIsolation, true);
  assert.equal(prefs.sandbox, true);
  assert.equal(prefs.partition, PARTITION);
});

test('any other webview is refused', () => {
  for (const [from, params] of [
    ['https://evil.example/', {partition: PARTITION, src: 'https://www.kaggle.com'}],
    ['http://localhost:5173/', {partition: 'persist:playground', src: 'https://www.kaggle.com'}],
    ['http://localhost:5173/', {partition: PARTITION, src: 'file:///etc/passwd'}],
  ]) { const e = ev(from); attach(e, {}, params, nav); assert.equal(e.prevented, true, JSON.stringify([from, params])); }
  assert.equal(isWeb('javascript:alert(1)'), false);
  // the app and its local proxies (a shell behind /__vscode) are never reachable from the panel
  for (const u of ['http://localhost:5173/__vscode/', 'http://127.0.0.1:5173/', 'http://[::1]:5173/', 'http://0.0.0.0:5173/', 'http://app.localhost/'])
    assert.equal(isWeb(u), false, u);
  assert.equal(isWeb('https://www.kaggle.com/learn'), true);
});

test('this Mac and private networks are refused in every spelling', () => {
  for (const u of ['http://[::ffff:7f00:1]:5173/', 'http://[::ffff:127.0.0.1]:5173/', 'http://[::]:5173/', 'http://localhost.:5173/', 'http://foo.localhost./', 'http://169.254.169.254/latest/meta-data/',
    'http://192.168.1.1/', 'http://10.0.0.5/', 'http://172.20.1.1/', 'http://100.64.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://printer.local/', 'http://router.lan/', 'https://user:pw@example.com/'])
    assert.equal(isWeb(u), false, u);
  for (const u of ['https://www.kaggle.com/learn', 'https://8.8.8.8/', 'https://[2606:4700:4700::1111]/', 'https://en.wikipedia.org/wiki/Pong']) assert.equal(isWeb(u), true, u);
  assert.equal(privateAddress('::ffff:10.0.0.1'), true);
  assert.equal(privateAddress('fe80::1'), true);
  assert.equal(privateAddress('93.184.216.34'), false);
  assert.equal(privateAddress('192.0.43.8'), false);  // iana.org: public, though it starts like a reserved block
});

test('a public-looking name that points at this Mac is blocked by what it resolves to', async () => {
  const asked = [];
  const lookup = async h => { asked.push(h); return h === 'localtest.me' ? [{address: '127.0.0.1'}] : h === 'mixed.test' ? [{address: '93.184.216.34'}, {address: '10.0.0.1'}] : h === 'gone.test' ? Promise.reject(new Error('ENOTFOUND')) : [{address: '93.184.216.34'}]; };
  const bad = makeResolver(lookup);
  assert.equal(await bad('localtest.me'), true);
  assert.equal(await bad('mixed.test'), true);
  assert.equal(await bad('example.com'), false);
  assert.equal(await bad('gone.test'), false);
  assert.equal(await bad('localhost'), true);
  assert.equal(await bad('example.com'), false);
  assert.equal(asked.filter(h => h === 'example.com').length, 1);  // kept, not asked again
  assert.equal(asked.includes('localhost'), false);
});
