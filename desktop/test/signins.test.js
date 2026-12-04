const {test, after} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const signins = require('../lib/signins');

// Everything here runs on a made-up home folder with a made-up browser profile and a known password. Nothing touches the
// real Keychain, a real browser profile or a real Electron session.
const mac = process.platform === 'darwin' && fs.existsSync('/usr/bin/sqlite3');
const PASSWORD = 'test-password', NOW = Date.UTC(2026, 10, 17);
const micros = ms => String((BigInt(ms) + 11644473600000n) * 1000n);  // a 1970 time as Chromium stores it
const DAY = 86_400_000;

const ROWS = [
  {host_key: '.example.com', name: 'sid', value: 'domain-secret', path: '/', is_secure: 1, is_httponly: 1, samesite: 1, expires: NOW + 30 * DAY},
  {host_key: 'app.example.com', name: '__Host-token', value: 'host-only-secret', path: '/', is_secure: 1, is_httponly: 0, samesite: 2, expires: NOW + DAY},
  {host_key: 'www.example.com', name: 'tab', value: 'until-quit', path: '/a', is_secure: 0, is_httponly: 0, samesite: -1, expires: 0},
  {host_key: '.old.example.org', name: 'gone', value: 'expired', path: '/', is_secure: 1, is_httponly: 0, samesite: 0, expires: NOW - DAY},
  {host_key: 'localhost', name: 'dev', value: 'local', path: '/', is_secure: 0, is_httponly: 0, samesite: 0, expires: NOW + DAY},
  {host_key: '192.168.1.1', name: 'router', value: 'private', path: '/', is_secure: 0, is_httponly: 0, samesite: 0, expires: NOW + DAY},
  {host_key: '.plain.example.net', name: 'old', value: 'not-encrypted', path: '/', is_secure: 1, is_httponly: 0, samesite: 0, expires: NOW + DAY, plain: true},
];

const homes = [];
after(() => { for (const h of homes) fs.rmSync(h, {recursive: true, force: true}); });

/** A home folder with one browser in it: its profiles, each with a cookie file in Chromium's layout. */
function makeHome({version = 24, partitions = true, dir = 'Aside', profiles = {Default: ROWS}, place = 'Network/Cookies', lastUsed, password = PASSWORD} = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-signins-test-')), root = path.join(home, 'Library/Application Support', dir);
  const key = signins.keyFrom(password), q = s => `'${String(s).replace(/'/g, "''")}'`;
  for (const [profile, rows] of Object.entries(profiles)) {
    const file = path.join(root, profile, place);
    fs.mkdirSync(path.dirname(file), {recursive: true});
    const sql = [
      'create table meta(key text primary key, value text);', `insert into meta values('version', '${version}');`,
      `create table cookies(host_key text, name text, value text, encrypted_value blob, path text, expires_utc integer, is_secure integer, is_httponly integer, has_expires integer, samesite integer${partitions ? ", top_frame_site_key text not null default ''" : ''});`,
      ...rows.map(r => `insert into cookies values(${q(r.host_key)}, ${q(r.name)}, ${q(r.plain ? r.value : '')}, X'${r.plain ? '' : signins.encrypt(r.value, key, r.host_key, version).toString('hex')}', ${q(r.path)}, ${r.expires ? micros(r.expires) : 0}, ${r.is_secure}, ${r.is_httponly}, ${r.expires ? 1 : 0}, ${r.samesite}${partitions ? ', ' + q(r.partition ?? '') : ''});`),
    ].join('\n');
    execFileSync('/usr/bin/sqlite3', [file], {input: sql});
  }
  if (lastUsed) fs.writeFileSync(path.join(root, 'Local State'), JSON.stringify({profile: {last_used: lastUsed}}));
  homes.push(home);
  const tmp = path.join(home, 'tmp');
  fs.mkdirSync(tmp);
  return {home, tmp, root};
}
const fakeSession = (refuse = () => false) => { const set = []; return {set, cookies: {set: async c => { if (refuse(c)) throw new Error('refused'); set.push(c); }, flushStore: async () => undefined}}; };
const opts = (h, session, more = {}) => ({session, home: h.home, tmp: h.tmp, now: () => NOW, password: async () => PASSWORD, defaultBrowser: async () => '', ...more});
const byName = (session, name) => session.set.find(c => c.name === name);

test('a value survives the round trip in both layouts, and a wrong key or wrong host opens nothing', () => {
  const key = signins.keyFrom(PASSWORD);
  assert.equal(key.length, 16);
  for (const version of [18, 23, 24, 25]) {
    const enc = signins.encrypt('héllo=1; world', key, '.example.com', version);
    assert.equal(enc.subarray(0, 3).toString(), 'v10');
    assert.equal(signins.decrypt(enc, key, '.example.com', version), 'héllo=1; world', `version ${version}`);
  }
  const enc = signins.encrypt('v', key, '.example.com', 24);
  assert.equal(enc.length, 3 + 48);  // 32 bytes of host hash + 1 of text, padded to the block
  assert.equal(signins.decrypt(enc, key, '.evil.example', 24), null);  // a value moved to another host is refused
  assert.equal(signins.decrypt(enc, signins.keyFrom('other'), '.example.com', 24), null);
  assert.equal(signins.decrypt(Buffer.from('v11abcdefghijklmnop'), key, 'a.com', 24), null);
  assert.equal(signins.decrypt(Buffer.alloc(0), key, 'a.com', 24), null);
  // the same bytes Chromium's own scheme gives: PBKDF2-SHA1, 'saltysalt', 1003 rounds, 16 bytes
  assert.equal(signins.keyFrom('peanuts').toString('hex'), require('node:crypto').pbkdf2Sync('peanuts', 'saltysalt', 1003, 16, 'sha1').toString('hex'));
});

test('Chromium time (microseconds from 1601) becomes seconds from 1970', () => {
  assert.equal(signins.toUnixSeconds('11644473600000000'), 0);
  assert.equal(signins.toUnixSeconds('13370000000000000'), 1725526400);
  assert.equal(signins.toUnixSeconds(micros(NOW)), NOW / 1000);
  assert.equal(signins.toUnixSeconds(micros(NOW + 1500)), NOW / 1000 + 1.5);
});

test('a row maps to the cookie Electron takes', () => {
  const now = NOW / 1000, row = {host_key: '.example.com', name: 'sid', path: '/x', is_secure: 1, is_httponly: 1, samesite: 1, has_expires: 1, expires_utc: micros(NOW + DAY)};
  assert.deepEqual(signins.toCookie(row, 'v', now), {url: 'https://example.com/x', name: 'sid', value: 'v', path: '/x', secure: true, httpOnly: true, sameSite: 'lax', domain: '.example.com', expirationDate: now + 86400});
  const hostOnly = signins.toCookie({...row, host_key: 'example.com', is_secure: 0, is_httponly: 0, samesite: -1, has_expires: 0, expires_utc: '0'}, 'v', now);
  assert.deepEqual(hostOnly, {url: 'http://example.com/x', name: 'sid', value: 'v', path: '/x', secure: false, httpOnly: false, sameSite: 'unspecified'});
  assert.equal(signins.toCookie({...row, samesite: 0}, 'v', now).sameSite, 'no_restriction');
  assert.equal(signins.toCookie({...row, samesite: 2}, 'v', now).sameSite, 'strict');
  assert.equal(signins.toCookie({...row, expires_utc: micros(NOW - 1000)}, 'v', now), null);
  assert.equal(signins.toCookie({...row, expires_utc: micros(NOW)}, 'v', now), null);
  for (const host of ['localhost', '.localhost', '127.0.0.1', '10.0.0.5', '192.168.1.1', '.printer.local', 'router.lan', '[::1]', '169.254.169.254', '', 'a b', 'evil.com/@x'])
    assert.equal(signins.toCookie({...row, host_key: host}, 'v', now), null, host || '(empty)');
});

test('the browser that opens https links is read from what macOS prints', () => {
  const text = `(\n        {\n        LSHandlerPreferredVersions =         {\n            LSHandlerRoleAll = "-";\n        };\n        LSHandlerRoleAll = "com.apple.mail";\n        LSHandlerURLScheme = mailto;\n    },\n        {\n        LSHandlerModificationDate = 814138671;\n        LSHandlerPreferredVersions =         {\n            LSHandlerRoleAll = "-";\n        };\n        LSHandlerRoleAll = "At.Studio.AsideBrowser";\n        LSHandlerURLScheme = https;\n    },\n        {\n        LSHandlerRoleAll = "com.google.chrome";\n        LSHandlerURLScheme = http;\n    }\n)`;
  assert.equal(signins.httpsHandler(text), 'at.studio.asidebrowser');
  assert.equal(signins.httpsHandler('(\n {\n LSHandlerRoleAll = "com.apple.mail";\n LSHandlerURLScheme = mailto;\n }\n)'), '');
  assert.equal(signins.httpsHandler(''), '');
  assert.equal(signins.httpsHandler(undefined), '');
});

test('only browsers with a cookie file are listed, the default one first and marked', {skip: !mac}, async () => {
  const h = makeHome({dir: 'Google/Chrome', place: 'Cookies'});
  fs.mkdirSync(path.join(h.home, 'Library/Application Support/Arc/User Data/Default'), {recursive: true});  // installed, never signed in anywhere
  assert.deepEqual(await signins.browsers({home: h.home, defaultBrowser: async () => 'com.google.chrome'}), [{id: 'chrome', name: 'Google Chrome', isDefault: true}]);
  assert.deepEqual(await signins.browsers({home: h.home, defaultBrowser: async () => 'com.apple.safari'}), [{id: 'chrome', name: 'Google Chrome', isDefault: false}]);
  assert.deepEqual(await signins.browsers({home: h.home, defaultBrowser: async () => { throw new Error('no'); }}), [{id: 'chrome', name: 'Google Chrome', isDefault: false}]);
  const two = makeHome();
  fs.cpSync(path.join(h.home, 'Library/Application Support/Google'), path.join(two.home, 'Library/Application Support/Google'), {recursive: true});
  assert.deepEqual((await signins.browsers({home: two.home, defaultBrowser: async () => 'com.google.chrome'})).map(b => [b.id, b.isDefault]), [['chrome', true], ['aside', false]]);
  assert.deepEqual(await signins.browsers({home: path.join(h.home, 'nobody')}), []);
});

for (const version of [23, 24]) test(`an import copies what is live and public, and removes its copy (cookie file version ${version})`, {skip: !mac}, async () => {
  const h = makeHome({version}), session = fakeSession();
  const got = await signins.importFrom('aside', opts(h, session));
  assert.deepEqual(got, {ok: true, count: 4, sites: 3});  // example.com, app.example.com, plain.example.net (www. counts as its site)
  assert.deepEqual(session.set.map(c => c.name).sort(), ['__Host-token', 'old', 'sid', 'tab']);
  assert.deepEqual(byName(session, 'sid'), {url: 'https://example.com/', name: 'sid', value: 'domain-secret', path: '/', secure: true, httpOnly: true, sameSite: 'lax', domain: '.example.com', expirationDate: (NOW + 30 * DAY) / 1000});
  assert.equal(byName(session, '__Host-token').value, 'host-only-secret');
  assert.equal(byName(session, '__Host-token').domain, undefined);
  assert.equal(byName(session, 'tab').expirationDate, undefined);
  assert.equal(byName(session, 'tab').url, 'http://www.example.com/a');
  assert.equal(byName(session, 'old').value, 'not-encrypted');
  assert.deepEqual(fs.readdirSync(h.tmp), []);
});

test('a cookie set inside another site (partitioned) is left behind, and never replaces the site\'s own', {skip: !mac}, async () => {
  const rows = [ROWS[0], {...ROWS[0], value: 'embedded-in-other-site', partition: 'https://other.example'}, {...ROWS[1], partition: 'https://other.example'}];
  const h = makeHome({profiles: {Default: rows}}), session = fakeSession();
  assert.deepEqual(await signins.importFrom('aside', opts(h, session)), {ok: true, count: 1, sites: 1});
  assert.equal(byName(session, 'sid').value, 'domain-secret');
  // a cookie file from before partitions existed has no such column, and is read all the same
  const old = makeHome({version: 16, partitions: false}), b = fakeSession();
  assert.equal((await signins.importFrom('aside', opts(old, b))).count, 4);
});

test('the older place for the cookie file is read too', {skip: !mac}, async () => {
  const h = makeHome({place: 'Cookies'}), session = fakeSession();
  assert.equal((await signins.importFrom('aside', opts(h, session))).count, 4);
});

test('with several profiles, the one used last is copied', {skip: !mac}, async () => {
  const one = [{...ROWS[0], value: 'from-default'}], two = [{...ROWS[0], value: 'from-profile-2'}];
  const named = makeHome({profiles: {Default: one, 'Profile 2': two}, lastUsed: 'Profile 2'}), a = fakeSession();
  await signins.importFrom('aside', opts(named, a));
  assert.equal(byName(a, 'sid').value, 'from-profile-2');
  // no word from the browser: the profile whose cookies changed last
  const byTime = makeHome({profiles: {Default: one, 'Profile 2': two}}), b = fakeSession();
  fs.utimesSync(path.join(byTime.root, 'Default/Network/Cookies'), new Date(NOW), new Date(NOW));
  fs.utimesSync(path.join(byTime.root, 'Profile 2/Network/Cookies'), new Date(NOW - DAY), new Date(NOW - DAY));
  await signins.importFrom('aside', opts(byTime, b));
  assert.equal(byName(b, 'sid').value, 'from-default');
  assert.equal(signins.pickProfile(path.join(byTime.home, 'nothing-here')), null);
});

test('a wrong password gives a plain error, sets nothing and removes its copy', {skip: !mac}, async () => {
  for (const version of [23, 24]) {
    const h = makeHome({version, profiles: {Default: ROWS.filter(r => !r.plain)}}), session = fakeSession();
    const got = await signins.importFrom('aside', opts(h, session, {password: async () => 'not-the-password'}));
    assert.equal(got.ok, false);
    assert.match(got.error, /did not open its sign-ins/);
    assert.doesNotMatch(got.error, /not-the-password|secret/);
    // (before version 24 a wrong key can, rarely, open a value to garbage; none of these do)
    assert.deepEqual(session.set, []);
    assert.deepEqual(fs.readdirSync(h.tmp), []);
  }
});

test('a Keychain that says no, or has nothing, gives a plain error and removes its copy', {skip: !mac}, async () => {
  const h = makeHome();
  for (const password of [async () => { throw new Error('User canceled the operation. secret'); }, async () => '']) {
    const session = fakeSession(), got = await signins.importFrom('aside', opts(h, session, {password}));
    assert.equal(got.ok, false);
    assert.match(got.error, /choose Allow/);
    assert.doesNotMatch(got.error, /secret/);
    assert.deepEqual(session.set, []);
    assert.deepEqual(fs.readdirSync(h.tmp), []);
  }
});

test('a cookie file that cannot be read gives a plain error, never asks for the password, and removes its copy', {skip: !mac}, async () => {
  const h = makeHome(), session = fakeSession();
  fs.writeFileSync(path.join(h.root, 'Default/Network/Cookies'), 'this is not a database');
  let asked = 0;
  const got = await signins.importFrom('aside', opts(h, session, {password: async () => { asked++; return PASSWORD; }}));
  assert.equal(got.ok, false);
  assert.match(got.error, /could not be read/);
  assert.equal(asked, 0);
  assert.deepEqual(fs.readdirSync(h.tmp), []);
});

test('a session that throws part way still leaves no copy behind', {skip: !mac}, async () => {
  const h = makeHome(), session = fakeSession(c => c.name === 'sid');
  const got = await signins.importFrom('aside', opts(h, session));
  assert.deepEqual(got, {ok: true, count: 3, sites: 3});  // the refused one is left behind, the rest go in
  assert.deepEqual(fs.readdirSync(h.tmp), []);
  const broken = {cookies: {set: async () => undefined, flushStore: async () => { throw new Error('disk'); }}};
  const failed = await signins.importFrom('aside', opts(h, broken));
  assert.equal(failed.ok, false);
  assert.deepEqual(fs.readdirSync(h.tmp), []);
});

test('an unknown browser, one that is not installed, or a made-up id is refused before anything is read', {skip: !mac}, async () => {
  const h = makeHome();
  let asked = 0;
  const password = async () => { asked++; return PASSWORD; };
  for (const id of ['chrome', 'safari', '', '../Aside', 'Aside', '__proto__', 'constructor', null, undefined, 7, {id: 'aside'}, ['aside']]) {
    const session = fakeSession(), got = await signins.importFrom(id, opts(h, session, {password}));
    assert.deepEqual(got, {ok: false, error: 'That browser was not found on this Mac.'}, String(id));
    assert.deepEqual(session.set, []);
  }
  assert.equal(asked, 0);
  assert.deepEqual(fs.readdirSync(h.tmp), []);
  assert.equal((await signins.importFrom('aside', {home: h.home, tmp: h.tmp})).ok, false);  // no session to copy into
});
