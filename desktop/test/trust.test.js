const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const t = require('../lib/trust');

const REPO = '/Users/someone/playground';

test('lsof output is read into listeners and a working directory', () => {
  const out = 'p27654\nf17\ntIPv6\nPTCP\nn[::1]:5173\np300\nf9\ntIPv4\nPTCP\nn127.0.0.1:5173\nf10\ntIPv6\nPTCP\nn*:5173\n';
  assert.deepEqual(t.parseListeners(out), [{pid: 27654, type: 'IPv6', name: '[::1]:5173'}, {pid: 300, type: 'IPv4', name: '127.0.0.1:5173'}, {pid: 300, type: 'IPv6', name: '*:5173'}]);
  assert.deepEqual(t.parseListeners(''), []);
  assert.deepEqual(t.parseListeners('pabc\nf1\ntIPv4\nnx\n'), []);          // a pid that is not a number names nothing
  assert.equal(t.parseCwd('p27654\nfcwd\nn/Users/someone/playground\n'), REPO);
  assert.equal(t.parseCwd('p1\nf3\nn/etc/passwd\n'), null);                 // only the cwd entry counts
  assert.equal(t.parseCwd(''), null);
});

test('the page is ours only when everything holding the port runs from the repo', () => {
  const v6 = {pid: 1, type: 'IPv6', name: '[::1]:5173'}, ok = {listeners: [v6], cwds: {1: REPO}, repo: REPO, answering: {v4: false, v6: true}};
  assert.deepEqual(t.decide(ok), {ok: true});
  assert.equal(t.decide({...ok, listeners: []}).ok, false);                                    // nothing visible: not proven
  assert.equal(t.decide({...ok, cwds: {1: '/Users/someone/other-app'}}).ok, false);            // another project's dev server
  assert.equal(t.decide({...ok, cwds: {}}).ok, false);                                         // a listener whose folder cannot be read
  assert.equal(t.decide({...ok, repo: null}).ok, false);
  // ours on IPv6, and something unseen answering on IPv4 (another user's program does not show in lsof)
  assert.equal(t.decide({...ok, answering: {v4: true, v6: true}}).ok, false);
  // a second visible listener from elsewhere
  assert.equal(t.decide({...ok, listeners: [v6, {pid: 2, type: 'IPv4', name: '127.0.0.1:5173'}], cwds: {1: REPO, 2: '/tmp/rogue'}, answering: {v4: true, v6: true}}).ok, false);
  // ours on the IPv6 wildcard serves both addresses
  assert.deepEqual(t.decide({listeners: [{pid: 1, type: 'IPv6', name: '*:5173'}], cwds: {1: REPO}, repo: REPO, answering: {v4: true, v6: true}}), {ok: true});
  assert.deepEqual(t.decide({listeners: [{pid: 1, type: 'IPv4', name: '127.0.0.1:5173'}], cwds: {1: REPO}, repo: REPO, answering: {v4: true, v6: false}}), {ok: true});
});

test('the whole check, with stand-ins for lsof and the port', async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-trust-')), real = fs.realpathSync(repo);
  const calls = [];
  const exec = cwd => async args => { calls.push(args); return args.includes('-d') ? `p5\nfcwd\nn${cwd}\n` : 'p5\nf17\ntIPv6\nPTCP\nn[::1]:5173\n'; };
  const up = async host => host === '::1';
  assert.deepEqual(await t.devServerIsOurs({port: 5173, repo, exec: exec(real), up}), {ok: true});
  assert.deepEqual(calls[0], ['-nP', '-iTCP:5173', '-sTCP:LISTEN', '-FpPtn']);                 // fixed arguments and a number, nothing else
  assert.deepEqual(calls[1], ['-a', '-p', '5', '-d', 'cwd', '-Fn']);
  assert.equal((await t.devServerIsOurs({port: 5173, repo, exec: exec('/tmp'), up})).ok, false);
  assert.equal((await t.devServerIsOurs({port: 5173, repo, exec: exec(real), up: async () => true})).ok, false);
  assert.equal((await t.devServerIsOurs({port: '5173; rm -rf', repo, exec: exec(real), up})).ok, false);
  assert.equal((await t.devServerIsOurs({port: 5173, repo, exec: async () => { throw new Error('no lsof'); }, up})).ok, false);
});
