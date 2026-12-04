// What the app remembers between runs: the window's place and whether the account question was answered.
const fs = require('node:fs');
const path = require('node:path');

const read = file => { try { const s = JSON.parse(fs.readFileSync(file, 'utf8')); return s && typeof s === 'object' ? s : {}; } catch { return {}; } };

function write(file, state) {
  fs.mkdirSync(path.dirname(file), {recursive: true, mode: 0o700});
  fs.writeFileSync(file, JSON.stringify(state, null, 1), {mode: 0o600});
}

/** Stored bounds, when they are sane and still on a connected display; otherwise the default size, centred by the system. */
function boundsFrom(saved, displays, fallback = {width: 1440, height: 900}) {
  const b = saved;
  const ok = b && [b.x, b.y, b.width, b.height].every(Number.isFinite) && b.width >= 600 && b.height >= 400
    && displays.some(d => b.x < d.x + d.width - 80 && b.x + b.width > d.x + 80 && b.y >= d.y - 10 && b.y < d.y + d.height - 80);
  return ok ? {x: b.x, y: b.y, width: b.width, height: b.height} : fallback;
}

/** The checks' settings, honoured only when the environment names a folder holding a private `test-token` file whose
 *  content is the token also given in the environment. A stray variable in a shell profile or a launch agent therefore
 *  changes nothing: without the matching file, every test setting is ignored. */
function testMode(env = process.env) {
  try {
    const dir = env.PG_DESKTOP_TEST_DIR, token = env.PG_DESKTOP_TEST_TOKEN;
    if (!dir || !path.isAbsolute(dir) || typeof token !== 'string' || token.length < 32) return null;
    const file = path.join(dir, 'test-token'), st = fs.statSync(file);
    if (!st.isFile() || (st.mode & 0o077) !== 0 || st.uid !== process.getuid()) return null;
    const a = require('node:crypto').createHash('sha256').update(fs.readFileSync(file, 'utf8').trim()).digest();
    const b = require('node:crypto').createHash('sha256').update(token).digest();
    if (!require('node:crypto').timingSafeEqual(a, b)) return null;
    const opts = JSON.parse(env.PG_DESKTOP_TEST || '{}');
    return opts && typeof opts === 'object' ? {dir, opts} : null;
  } catch { return null; }
}

module.exports = {read, write, boundsFrom, testMode};
