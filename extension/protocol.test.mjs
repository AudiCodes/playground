import {test} from 'node:test';
import assert from 'node:assert/strict';
import {VERBS, CODES, CODE_ROUNDS, nonce, isNonce, proofOf, tokenFrom, codeKey, same, cleanCode, cleanPort, cleanArgs, cleanCommand, cleanResult, cleanState, cleanEntry, cleanBrowser} from './protocol.js';

test('every verb reads: there is no click, type, submit or screenshot to ask for', () => {
  assert.deepEqual(VERBS, ['list_tabs', 'open', 'read', 'read_focused', 'close', 'stop']);
  for (const verb of ['click', 'type', 'submit', 'navigate', 'eval', 'screenshot', 'fetch', 'download'])
    assert.equal(cleanCommand({t: 'cmd', id: 'a1', verb, args: {}}), null, verb);
});

test('each side proves the key by signing both nonces, and a proof for one side or one pair of nonces is no use for another', async () => {
  const s = nonce(), c = nonce();
  assert.ok(isNonce(s) && isNonce(c) && s !== c);
  const ext = await proofOf('KEY', 'ext', s, c);
  assert.match(ext, /^[0-9a-f]{64}$/);
  assert.equal(ext, await proofOf('KEY', 'ext', s, c));
  assert.notEqual(ext, await proofOf('KEY', 'srv', s, c));      // the extension's proof cannot be played back as the companion's
  assert.notEqual(ext, await proofOf('KEY', 'ext', nonce(), c)); // nor reused on a later connection
  assert.notEqual(ext, await proofOf('OTHER', 'ext', s, c));
  const token = await tokenFrom('ABCDEFGH', s, c);
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.notEqual(token, await tokenFrom('ABCDEFGJ', s, c));
  assert.ok(same(ext, ext) && !same(ext, ext.slice(1)) && !same(ext, undefined) && !same(ext, `${ext.slice(0, -1)}0`.replace(ext, 'x')));
});

test('a pairing code never signs as it is: it is stretched first, and tied to the connection it was typed for', async () => {
  const s = nonce(), c = nonce(), key = await codeKey('ABCDEFGH', s, c);
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(key, await codeKey('ABCDEFGH', s, c));
  assert.notEqual(key, await codeKey('ABCDEFGJ', s, c));
  assert.notEqual(key, await codeKey('ABCDEFGH', nonce(), c));  // work spent guessing against one recorded handshake is no use on another
  assert.ok(CODE_ROUNDS >= 100_000);
});

test('a pairing code is read as typed, and only this computer\'s ports are taken', () => {
  assert.equal(cleanCode('abcd-efgh'), 'ABCDEFGH');
  assert.equal(cleanCode(' ABCD EFGH '), 'ABCDEFGH');
  for (const bad of ['ABCD-EFG', 'ABCD-EFGHJ', 'ABCD-EFG1', 'ABCD-EFGO', '', null]) assert.equal(cleanCode(bad), null, String(bad));
  assert.equal(cleanPort('8795'), 8795);
  for (const bad of ['80', '70000', 'abc', '8795.5', '127.0.0.1:8795', 'evil.example:8795']) assert.equal(cleanPort(bad), null, bad);
});

test('a command keeps only the fields its verb knows, and a malformed one is not a command', () => {
  assert.deepEqual(cleanCommand({t: 'cmd', id: 'a1', verb: 'open', args: {url: 'https://x.edu/a', wait: 5000, active: true, script: 'alert(1)'}}), {id: 'a1', verb: 'open', args: {url: 'https://x.edu/a', wait: 5000}});
  assert.deepEqual(cleanCommand({t: 'cmd', id: 'a1', verb: 'read', args: {tab: 7, from: 20000, selector: 'input'}}), {id: 'a1', verb: 'read', args: {tab: 7, from: 20000}});
  assert.deepEqual(cleanArgs('close', {}), {});
  assert.deepEqual(cleanArgs('close', {tab: 3}), {tab: 3});
  assert.deepEqual(cleanArgs('read_focused', {wait: 999999}), {});
  for (const bad of [
    {t: 'cmd', id: 'a1', verb: 'open', args: {url: 'javascript:alert(1)'}}, {t: 'cmd', id: 'a1', verb: 'open', args: {url: 'file:///etc/passwd'}}, {t: 'cmd', id: 'a1', verb: 'open', args: {}},
    {t: 'cmd', id: 'a1', verb: 'read', args: {tab: '7'}}, {t: 'cmd', id: 'a1', verb: 'read', args: {}}, {t: 'cmd', id: 'a1', verb: 'close', args: {tab: -1}},
    {t: 'cmd', id: '', verb: 'list_tabs'}, {t: 'cmd', id: 'a b', verb: 'list_tabs'}, {t: 'result', id: 'a1', verb: 'list_tabs'}, null, 'cmd',
  ]) assert.equal(cleanCommand(bad), null, JSON.stringify(bad));
});

test('what the extension sends back is bounded and typed before the companion keeps it', () => {
  assert.deepEqual(cleanResult({t: 'result', id: 'a1', ok: true, data: {tab: 1}}), {id: 'a1', ok: true, data: {tab: 1}});
  assert.deepEqual(cleanResult({t: 'result', id: 'a1', ok: false, error: {code: 'graded', message: 'no', what: 'a quiz', extra: 1}}), {id: 'a1', ok: false, error: {code: 'graded', message: 'no', what: 'a quiz'}});
  assert.equal(cleanResult({t: 'result', id: 'a1', ok: false, error: {code: 'made-up'}}).error.code, 'failed');
  assert.equal(cleanResult({t: 'result', ok: true}), null);
  assert.ok(CODES.includes('needs_permission') && CODES.includes('paused'));
  const state = cleanState({paused: 1, tabs: [{id: 3, url: 'u'.repeat(5000), title: 't', busy: true}, {id: 'x'}, null], pending: [{site: 'a.edu', kind: 'site'}, {kind: 'this'}, {}], sites: ['a.edu', 7]});
  assert.equal(state.paused, false);  // only true is paused
  assert.deepEqual(state.tabs.map(t => [t.id, t.url.length, t.busy]), [[3, 2000, true]]);
  assert.deepEqual(state.pending, [{site: 'a.edu', kind: 'site'}, {site: '', kind: 'this'}]);
  assert.deepEqual(state.sites, ['a.edu']);
  assert.deepEqual(cleanEntry({at: 5, verb: 'read', where: 'a.edu/x', outcome: 'ok', text: 'the page words'}), {at: 5, verb: 'read', where: 'a.edu/x', outcome: 'ok'});
  assert.equal(cleanEntry({at: 5, verb: 'click', where: 'a.edu', outcome: 'ok'}), null);
  assert.deepEqual(cleanBrowser({name: 'Google Chrome<script>', version: '157'}), {name: 'Google Chromescript', version: '157'});
  assert.deepEqual(cleanBrowser(null), {name: 'A Chromium browser', version: ''});
});
