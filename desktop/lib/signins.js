// Sign-ins from the browser you already use. The Browser panel is a browser of its own (lib/webview.js, persist:web), so
// it starts signed out of everything. Another browser cannot be put inside the app, so this does the next best thing: one
// action copies the cookies of an installed browser into the panel's profile, and the panel is then signed in wherever
// that browser is. macOS only.
//
// It reads Chromium-family browsers (Aside, Chrome, Arc, Brave, Edge, Dia, Comet): they all keep cookies the same way, an
// SQLite file per profile whose values are encrypted with a password held in the macOS Keychain ("<Name> Safe Storage").
// Safari is left out: it is not Chromium, and its cookie file is in another format behind Full Disk Access.
//
// What happens on an import: the cookie file is copied to a private temp folder (the live one is locked by the browser),
// read with /usr/bin/sqlite3 (the Node inside Electron 33 has no node:sqlite), decrypted, and each cookie that has not
// expired is set into the Electron session. The temp copy is always removed. macOS asks once before the Keychain password
// is read: that question is the person's consent. Cookie values and the key are never logged and never written anywhere
// but into that session. Cookies for this Mac or a private network are skipped, by the same rule the panel browses under.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFile} = require('node:child_process');
const {isWeb} = require('./webview');

// id, name shown, bundle id (how macOS names the default browser), data folder under ~/Library/Application Support, and
// the Keychain item that holds the cookie password
const KNOWN = [
  {id: 'aside', name: 'Aside', bundle: 'at.studio.asidebrowser', dir: 'Aside', keychain: 'Aside Safe Storage'},
  {id: 'chrome', name: 'Google Chrome', bundle: 'com.google.chrome', dir: 'Google/Chrome', keychain: 'Chrome Safe Storage'},
  {id: 'arc', name: 'Arc', bundle: 'company.thebrowser.browser', dir: 'Arc/User Data', keychain: 'Arc Safe Storage'},
  {id: 'brave', name: 'Brave', bundle: 'com.brave.browser', dir: 'BraveSoftware/Brave-Browser', keychain: 'Brave Safe Storage'},
  {id: 'edge', name: 'Microsoft Edge', bundle: 'com.microsoft.edgemac', dir: 'Microsoft Edge', keychain: 'Microsoft Edge Safe Storage'},
  {id: 'dia', name: 'Dia', bundle: 'company.thebrowser.dia', dir: 'Dia/User Data', keychain: 'Dia Safe Storage'},
  {id: 'comet', name: 'Comet', bundle: 'ai.perplexity.comet', dir: 'Comet', keychain: 'Comet Safe Storage'},
];

// (a time limit, so a question macOS asks and nobody answers does not leave an import waiting for ever)
const run = (cmd, args, timeout = 60_000) => new Promise((resolve, reject) => execFile(cmd, args, {maxBuffer: 512 * 1024 * 1024, encoding: 'utf8', timeout, killSignal: 'SIGKILL'}, (err, out, errOut) => err ? reject(Object.assign(err, {stderr: String(errOut ?? '')})) : resolve(out)));

// ---- which browsers are here, and which one opens links

/** The bundle id that opens https links, out of the text `defaults read ... LSHandlers` prints. '' when none is listed
 *  (macOS lists none while Safari is the default). */
function httpsHandler(text) {
  const at = String(text ?? '').search(/LSHandlerURLScheme = "?https"?;/);
  if (at < 0) return '';
  // an entry's keys print in order, so the handler of this entry is the last one named before its scheme ("-" is a version, not an app)
  const roles = [...String(text).slice(0, at).matchAll(/LSHandlerRoleAll = "?([^";\s]+)"?;/g)].map(m => m[1]).filter(r => r !== '-');
  return (roles.at(-1) ?? '').toLowerCase();
}
const defaultBundle = home => run('/usr/bin/defaults', ['read', path.join(home, 'Library/Preferences/com.apple.LaunchServices/com.apple.launchservices.secure'), 'LSHandlers']).then(httpsHandler, () => '');

/** The cookie file of each profile of a browser (new place first, then where older Chromium kept it). */
function cookieFiles(root) {
  let names;
  try { names = fs.readdirSync(root).filter(n => n === 'Default' || /^Profile \d+$/.test(n)); } catch { return []; }
  const found = [];
  for (const profile of names) {
    const file = ['Network/Cookies', 'Cookies'].map(f => path.join(root, profile, f)).find(f => { try { return fs.statSync(f).isFile(); } catch { return false; } });
    if (file) found.push({profile, file, used: fs.statSync(file).mtimeMs});
  }
  return found;
}

/** The profile to copy from: the one the browser says it used last, else the one whose cookies changed last. */
function pickProfile(root) {
  const all = cookieFiles(root);
  if (!all.length) return null;
  let last = '';
  try { last = JSON.parse(fs.readFileSync(path.join(root, 'Local State'), 'utf8'))?.profile?.last_used ?? ''; } catch { last = ''; }
  return all.find(p => p.profile === last) ?? all.sort((a, b) => b.used - a.used)[0];
}

const rootOf = (b, home) => path.join(home, 'Library/Application Support', b.dir);

/** The installed browsers this can copy from: [{id, name, isDefault}], the default one first. */
async function browsers({home = os.homedir(), defaultBrowser = defaultBundle} = {}) {
  const here = KNOWN.filter(b => cookieFiles(rootOf(b, home)).length);
  if (!here.length) return [];
  const bundle = String(await Promise.resolve(defaultBrowser(home)).catch(() => '') ?? '').toLowerCase();
  return here.map(b => ({id: b.id, name: b.name, isDefault: b.bundle === bundle})).sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

// ---- reading and decrypting (Chromium on macOS: os_crypt_mac.mm, sqlite_persistent_cookie_store.cc)

/** The AES key Chromium derives from the Keychain password. */
const keyFrom = password => crypto.pbkdf2Sync(String(password), 'saltysalt', 1003, 16, 'sha1');
const IV = Buffer.alloc(16, ' ');
const hostHash = host => crypto.createHash('sha256').update(String(host)).digest();

/** One stored value back to text, or null when the key does not open it. `version` is the cookie file's own version:
 *  from 24 on, the text is preceded by a SHA-256 of the host, which is checked and dropped. */
function decrypt(enc, key, host, version) {
  if (enc.length < 3 || enc.subarray(0, 3).toString('latin1') !== 'v10') return null;
  let plain;
  try { const d = crypto.createDecipheriv('aes-128-cbc', key, IV); plain = Buffer.concat([d.update(enc.subarray(3)), d.final()]); } catch { return null; }
  if (version >= 24) {
    if (plain.length < 32 || !plain.subarray(0, 32).equals(hostHash(host))) return null;
    plain = plain.subarray(32);
  }
  return plain.toString('utf8');
}

/** The reverse, for tests and nothing else in the app: a value as Chromium would store it. */
function encrypt(value, key, host, version) {
  const c = crypto.createCipheriv('aes-128-cbc', key, IV);
  return Buffer.concat([Buffer.from('v10'), c.update(Buffer.concat([version >= 24 ? hostHash(host) : Buffer.alloc(0), Buffer.from(String(value), 'utf8')])), c.final()]);
}

/** Chromium counts time in microseconds from 1601; this is the same moment in seconds from 1970. */
const toUnixSeconds = micros => Number(BigInt(micros) / 1000n) / 1000 - 11644473600;

const SAME_SITE = {0: 'no_restriction', 1: 'lax', 2: 'strict'};

/** A row of the cookie file as what Electron's cookies.set takes, or null when it is not to be copied: expired, or for
 *  this Mac or a private network. A host that starts with a dot is a cookie for the whole domain; one without is for
 *  that host only, and is set without a domain so it stays that way. No expiry means it lasts until the app quits. */
function toCookie(row, value, nowSeconds = Date.now() / 1000) {
  const hostKey = String(row.host_key ?? ''), host = hostKey.replace(/^\./, ''), secure = !!Number(row.is_secure);
  const p = String(row.path || '/');
  const url = `${secure ? 'https' : 'http'}://${host}${p.startsWith('/') ? p : '/' + p}`;
  if (!host || !row.name || !isWeb(url) || new URL(url).hostname !== host.toLowerCase()) return null;  // (a host that is not plainly a host is not trusted to name one)
  const cookie = {url, name: String(row.name), value, path: p, secure, httpOnly: !!Number(row.is_httponly), sameSite: SAME_SITE[Number(row.samesite)] ?? 'unspecified'};
  if (hostKey.startsWith('.')) cookie.domain = hostKey;
  if (Number(row.has_expires)) {
    const until = toUnixSeconds(row.expires_utc);
    if (!(until > nowSeconds)) return null;
    cookie.expirationDate = until;
  }
  return cookie;
}

// three fixed questions to the copy; nothing from outside is ever put into them. Values come back as hex, since they are bytes.
const Q_VERSION = "select value from meta where key = 'version'";
const Q_PARTITIONED = "select count(*) as n from pragma_table_info('cookies') where name = 'top_frame_site_key'";
const Q_COOKIES = 'select host_key, name, path, value, hex(encrypted_value) as enc, cast(expires_utc as text) as expires_utc, has_expires, is_secure, is_httponly, samesite from cookies';
// a cookie a site set while inside another site's page (partitioned) belongs to that pair, not to the site alone: left behind
const ONLY_FIRST_PARTY = " where top_frame_site_key = ''";
// (-init /dev/null: the person's own ~/.sqliterc is not read, so nothing of theirs changes what is printed)
const ask = async (file, sql) => { const out = await run('/usr/bin/sqlite3', ['-init', '/dev/null', '-readonly', '-json', file, sql]); return out.trim() ? JSON.parse(out) : []; };

/** The Keychain password of a browser. macOS shows its own question the first time; saying no there ends the import. */
const keychainPassword = service => run('/usr/bin/security', ['find-generic-password', '-w', '-s', service], 120_000).then(out => out.replace(/\r?\n$/, ''));

const fail = error => ({ok: false, error});

/** Copies the sign-ins of browser `id` into `session`. {ok: true, count, sites} or {ok: false, error} in plain words.
 *  The rest of the options are for tests: where home and the temp folder are, how the password is found, what time it is. */
async function importFrom(id, {session, home = os.homedir(), tmp = os.tmpdir(), password = keychainPassword, defaultBrowser, now = Date.now} = {}) {
  if (process.platform !== 'darwin') return fail('Copying sign-ins works on a Mac only.');
  if (!session?.cookies?.set) return fail('The Browser panel is not ready yet. Try again in a moment.');
  const listed = typeof id === 'string' && (await browsers({home, defaultBrowser})).some(b => b.id === id);
  const b = listed && KNOWN.find(k => k.id === id);
  if (!b) return fail('That browser was not found on this Mac.');
  const from = pickProfile(rootOf(b, home));
  if (!from) return fail(`${b.name} has no saved sign-ins to copy.`);

  let dir = null;
  try {
    dir = fs.mkdtempSync(path.join(tmp, 'pg-signins-'));  // (made for this user only)
    const copy = path.join(dir, 'Cookies');
    try {
      fs.copyFileSync(from.file, copy);
      for (const side of ['-wal', '-journal']) if (fs.existsSync(from.file + side)) fs.copyFileSync(from.file + side, copy + side);  // (changes the browser has not folded in yet)
    } catch { return fail(`The sign-ins of ${b.name} could not be read. Close ${b.name} and try again.`); }

    let version, rows;
    try { version = Number((await ask(copy, Q_VERSION))[0]?.value) || 0; rows = await ask(copy, Q_COOKIES + (Number((await ask(copy, Q_PARTITIONED))[0]?.n) ? ONLY_FIRST_PARTY : '')); }
    catch { return fail(`The sign-ins of ${b.name} could not be read. Close ${b.name} and try again.`); }

    // the copy is gone before macOS is asked for the password: the prompt can sit for minutes, and a quit then leaves nothing behind
    fs.rmSync(dir, {recursive: true, force: true}); dir = null;

    let key = null;
    if (rows.some(r => r.enc)) {
      let pw;
      try { pw = await password(b.keychain); } catch { pw = ''; }
      if (!pw) return fail(`macOS did not hand over the ${b.name} password. Try again and choose Allow when macOS asks about "${b.keychain}".`);
      key = keyFrom(pw);
    }

    const nowSeconds = now() / 1000, sites = new Set();
    let count = 0, locked = 0, opened = 0;
    for (const row of rows) {
      let value = String(row.value ?? '');
      if (row.enc) {
        value = decrypt(Buffer.from(row.enc, 'hex'), key, row.host_key, version);
        if (value === null) { locked++; continue; }
        opened++;
      }
      const cookie = toCookie(row, value, nowSeconds);
      if (!cookie) continue;
      try { await session.cookies.set(cookie); } catch { continue; }  // (a cookie this browser will not take is left behind; the rest still go in)
      count++;
      sites.add(String(row.host_key).replace(/^\./, '').replace(/^www\./, ''));
    }
    if (locked && !opened) return fail(`The ${b.name} password in the Keychain did not open its sign-ins. Open ${b.name} once, then try again.`);
    await session.cookies.flushStore?.();
    return {ok: true, count, sites: sites.size};
  } catch {
    return fail(`Copying the sign-ins of ${b.name} did not finish. Try again.`);
  } finally {
    if (dir) fs.rmSync(dir, {recursive: true, force: true});
  }
}

module.exports = {browsers, importFrom, httpsHandler, pickProfile, keyFrom, decrypt, encrypt, toCookie, toUnixSeconds, KNOWN};
