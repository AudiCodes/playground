#!/usr/bin/env node
// Local only: the Code panel's link to this Mac. Real files under ~/code and a real shell, nothing wrapped.
//   node local/code-server.mjs          # or: npm run local:code
//
// It listens on 127.0.0.1 only. The page never talks to it directly: the vite dev server (vite.config.ts, `serve` only)
// proxies /__code here and adds `Authorization: Bearer <token>` from ~/.playground-local/code.token, made on first start.
// A production build has no proxy, so the panel cannot reach this from useplayground.app.
// A request whose Origin is not the local app is refused, so another web page cannot use the proxy either.
import {chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync} from 'node:fs';
import {randomBytes, timingSafeEqual} from 'node:crypto';
import {createRequire} from 'node:module';
import http from 'node:http';
import {homedir} from 'node:os';
import {dirname, join, relative, resolve, sep} from 'node:path';
import pty from 'node-pty';
import {WebSocketServer} from 'ws';

const PORT = Number(process.env.PG_CODE_PORT ?? 8796);
const DIR = process.env.PG_BRIDGE_DIR ?? join(homedir(), '.playground-local');
const TOKEN_FILE = join(DIR, 'code.token');
const ROOT = process.env.PG_CODE_ROOT ?? join(homedir(), 'code');
const ORIGINS = new Set(['http://localhost:5173', 'http://127.0.0.1:5173']);
const SKIP = new Set(['.git', '.venv', 'venv', 'node_modules', '__pycache__', '.pytest_cache', '.DS_Store']);
const MAX_FILE = 2_000_000, MAX_LIST = 500;

export function token(file = TOKEN_FILE) {
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  mkdirSync(dirname(file), {recursive: true});
  const t = randomBytes(24).toString('hex');
  writeFileSync(file, t, {mode: 0o600});
  return t;
}

/** A path inside the root, real (symlinks resolved), or null. A file that does not exist yet is judged by its folder. */
export function inside(root, p) {
  if (typeof p !== 'string' || !p) return null;
  const realRoot = realpathSync(root);
  const abs = resolve(realRoot, p.startsWith('~/') ? join(homedir(), p.slice(2)) : p);
  let real;
  try { real = realpathSync(abs); } catch {
    // a dangling symlink would let a write land wherever it points: only a path with nothing at it yet is judged by its folder
    try { lstatSync(abs); return null; } catch { /* nothing there: fine */ }
    try { real = join(realpathSync(dirname(abs)), abs.slice(dirname(abs).length + 1)); } catch { return null; }
  }
  return real === realRoot || real.startsWith(realRoot + sep) ? real : null;
}

// the Host the browser asked for: the vite proxy keeps it, so a page reached by DNS rebinding (evil.com:5173) is refused
const LOCAL_HOST = /^(localhost|127\.0\.0\.1):\d+$/;

/** May this request in? The proxy's token, a local Host, and no Origin but the local app's (a shell needs one). */
export function allowed(headers, secret, {needOrigin = false} = {}) {
  const origin = headers.origin;
  if (origin ? !ORIGINS.has(origin) : needOrigin) return false;
  if (!LOCAL_HOST.test(headers.host ?? '')) return false;
  const m = /^Bearer (.+)$/.exec(headers.authorization ?? '');
  if (!m) return false;
  const a = Buffer.from(m[1]), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

function list(dir, root) {
  const out = [];
  const walk = (d, depth) => {
    for (const e of readdirSync(d, {withFileTypes: true}).sort((x, y) => x.name.localeCompare(y.name))) {
      if (SKIP.has(e.name) || out.length >= MAX_LIST) continue;
      const full = join(d, e.name);
      if (e.isDirectory()) { out.push({path: relative(dir, full), dir: true}); if (depth < 4) walk(full, depth + 1); }
      else if (e.isFile()) out.push({path: relative(dir, full), dir: false});
    }
  };
  walk(dir, 0);
  return {root: dir, home: '~/' + relative(homedir(), dir), files: out};
}

const send = (res, status, body) => { res.writeHead(status, {'Content-Type': 'application/json'}); res.end(JSON.stringify(body)); };

function readBody(req) {
  return new Promise((ok, fail) => {
    const parts = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > MAX_FILE) { fail(new Error('too big')); req.destroy(); } else parts.push(c); });
    req.on('end', () => ok(Buffer.concat(parts).toString('utf8')));
    req.on('error', fail);
  });
}

// node-pty ships its spawn helper without the execute bit; posix_spawnp then fails on every shell
function fixHelper() {
  try {
    const req = createRequire(import.meta.url);
    const helper = join(dirname(req.resolve('node-pty/package.json')), 'prebuilds', `${process.platform}-${process.arch}`, 'spawn-helper');
    if (existsSync(helper) && !(statSync(helper).mode & 0o100)) chmodSync(helper, 0o755);
  } catch { /* built from source: no helper to fix */ }
}

export function start({port = PORT, root = ROOT, secret = token()} = {}) {
  mkdirSync(root, {recursive: true});
  fixHelper();
  const server = http.createServer(async (req, res) => {
    if (!allowed(req.headers, secret)) return send(res, 403, {error: 'Not allowed.'});
    const url = new URL(req.url, 'http://x');
    try {
      if (url.pathname === '/health') return send(res, 200, {ok: true, root});
      if (url.pathname === '/files' && req.method === 'GET') {
        const dir = inside(root, url.searchParams.get('dir') ?? root);
        if (!dir || !statSync(dir).isDirectory()) return send(res, 404, {error: 'No such folder under ~/code.'});
        return send(res, 200, list(dir, root));
      }
      if (url.pathname === '/file') {
        const file = inside(root, url.searchParams.get('path'));
        if (!file) return send(res, 404, {error: 'That file is not under ~/code.'});
        if (req.method === 'GET') {
          if (!existsSync(file) || !statSync(file).isFile()) return send(res, 404, {error: 'No such file.'});
          const st = statSync(file);
          if (st.size > MAX_FILE) return send(res, 413, {error: 'Too big to open here.'});
          const buf = readFileSync(file);
          if (buf.includes(0)) return send(res, 415, {error: 'That is not a text file.'});  // saving it back as text would corrupt it
          return send(res, 200, {path: file, text: buf.toString('utf8'), mtime: st.mtimeMs});
        }
        if (req.method === 'PUT') {
          if (!existsSync(dirname(file))) return send(res, 404, {error: 'No such folder.'});
          // the editor sends the mtime it loaded; a file changed since (in the terminal, by git) is not overwritten
          const was = Number(req.headers['x-mtime']);
          if (existsSync(file) && Number.isFinite(was) && statSync(file).mtimeMs !== was) return send(res, 409, {error: 'The file changed on disk since you opened it. Reopen it to see the new version.'});
          const tmp = `${file}.${process.pid}.tmp`;
          writeFileSync(tmp, await readBody(req));
          renameSync(tmp, file);  // atomic: a crash mid-write leaves the old file whole
          return send(res, 200, {ok: true, mtime: statSync(file).mtimeMs});
        }
      }
      send(res, 404, {error: 'Unknown request.'});
    } catch (e) { send(res, 500, {error: String(e?.message ?? e)}); }
  });

  const wss = new WebSocketServer({noServer: true, maxPayload: 1_000_000});
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/pty' || !allowed(req.headers, secret, {needOrigin: true})) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return; }
    let cwd = inside(root, url.searchParams.get('cwd') ?? root) ?? root;
    try { if (!statSync(cwd).isDirectory()) cwd = root; } catch { cwd = root; }  // a file or a missing folder: start at the root
    wss.handleUpgrade(req, socket, head, ws => {
      ws.on('error', () => { try { ws.terminate(); } catch { /* gone */ } });  // e.g. a frame over maxPayload: never crash the server
      const shell = process.env.SHELL || '/bin/zsh';
      const cols = Math.max(20, Math.min(400, Number(url.searchParams.get('cols')) || 80));
      const rows = Math.max(5, Math.min(200, Number(url.searchParams.get('rows')) || 24));
      const env = {...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor'};
      delete env.ANTHROPIC_API_KEY;
      let term;
      try { term = pty.spawn(shell, ['-l'], {name: 'xterm-256color', cols, rows, cwd, env}); }
      catch (e) { ws.send(`\r\nThe shell did not start: ${e?.message ?? e}\r\n`); ws.close(); return; }
      term.onData(d => { if (ws.readyState === ws.OPEN) ws.send(d); });
      term.onExit(() => ws.close());
      ws.on('message', raw => {
        let m; try { m = JSON.parse(String(raw)); } catch { return; }
        try {
          if (m.t === 'in' && typeof m.d === 'string') term.write(m.d);
          else if (m.t === 'resize') term.resize(Math.max(20, Math.min(400, m.cols | 0)), Math.max(5, Math.min(200, m.rows | 0)));
        } catch { /* the shell already exited */ }
      });
      ws.on('close', () => { try { term.kill(); } catch { /* already gone */ } });
    });
  });
  return new Promise(ok => server.listen(port, '127.0.0.1', () => ok(server)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  start().then(() => console.log(`Code server on 127.0.0.1:${PORT}, files under ${ROOT}`));
}
