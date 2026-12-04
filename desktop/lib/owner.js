// Keeping the desktop app signed in. The app remembers which account is its owner. Whenever its window is on the app and
// signed out, the main process makes a one-time sign-in code for that account on the LOCAL backend (convex/localSignIn.ts,
// the same thing `npx convex run localSignIn:mint` does) and hands it to the page over the window's preload. The page
// signs in with it, as a session of the app's own. Nothing here ever runs against a hosted deployment.
const fs = require('node:fs');
const path = require('node:path');

const USER_ID = /^[a-z0-9]{24,40}$/;       // a Convex document id
const CODE = /^[A-Z2-9]{5}-?[A-Z2-9]{5}$/;  // the shape localSignIn.ts makes
const validUserId = s => typeof s === 'string' && USER_ID.test(s);
const validCode = s => (typeof s === 'string' && CODE.test(s) ? s.replace('-', '') : null);

/** The remembered owner's user id, or null. It lives in a file of its own, so nothing else that saves state can drop it. */
function readOwner(file) {
  try { const o = JSON.parse(fs.readFileSync(file, 'utf8')); return validUserId(o?.userId) ? o.userId : null; } catch { return null; }
}
function writeOwner(file, userId) {
  if (!validUserId(userId)) return false;
  const dir = path.dirname(file);
  fs.mkdirSync(dir, {recursive: true, mode: 0o700});
  try { fs.chmodSync(dir, 0o700); } catch { /* not ours to change: the file below is still private */ }
  fs.writeFileSync(file, JSON.stringify({userId}, null, 1), {mode: 0o600});
  fs.chmodSync(file, 0o600);  // a file that was already there keeps its old mode otherwise
  return true;
}
function clearOwner(file) { try { fs.unlinkSync(file); } catch { /* there was none */ } }

/** One variable's value from an env file's text, by exact name; nothing else in the file is looked at or kept. */
function envValue(text, name) {
  for (const line of String(text).split('\n')) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[1] === name) return m[2].replace(/\s+#.*$/, '').replace(/^(['"])(.*)\1$/, '$2');
  }
  return null;
}

/** True only when the repo is set up against a backend on this Mac: codes are never made anywhere else. */
function localDeployment(envText) {
  const dep = envValue(envText, 'CONVEX_DEPLOYMENT') ?? '', url = envValue(envText, 'VITE_CONVEX_URL') ?? '';
  return /^(anonymous|local):/.test(dep) && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(url);
}

/** At most `max` tries per `windowMs`, so a page that keeps finding itself signed out cannot spin. */
function limiter(max = 3, windowMs = 60_000) {
  let times = [];
  return (now = Date.now()) => { times = times.filter(t => t > now - windowMs); if (times.length >= max) return false; times.push(now); return true; };
}

/** The code in what `convex run localSignIn:mint` printed, or null. */
function parseMint(stdout) {
  try { const s = String(stdout); return validCode(JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)).code); } catch { return null; }
}

/** What the window gets when it asks to be signed in: decided here, apart from Electron, so it can be tested.
 *  Order matters. Nothing is given to a frame that is not the app's window; the limiter comes before everything else;
 *  and no code goes to a page the shell cannot tie to this repo's dev server (`trusted`, lib/trust.js). */
async function answer({fromApp, trusted, owner, local, allow, mint}) {
  if (!fromApp) return {error: 'refused'};
  if (!allow()) return {error: 'Tried to sign in several times in a minute and stopped. Try again shortly.', wait: true};
  if (!owner) return {none: true};
  if (!local) return {error: 'This copy of Playground is not set up against the local backend, so the app will not sign in on its own.'};
  const t = await trusted().catch(() => ({ok: false, why: 'the check of the app port failed'}));
  if (!t?.ok) return {error: `The app did not sign in on its own, because ${t?.why ?? 'it could not check the page it is showing'}. You can still sign in with a code from the terminal.`};
  const code = await mint(owner).catch(() => null);
  return code ? {code} : {error: 'Could not reach the local backend to sign you in.', retry: true};
}

module.exports = {validUserId, validCode, readOwner, writeOwner, clearOwner, envValue, localDeployment, limiter, parseMint, answer};
