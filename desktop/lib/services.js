// The three local services Playground needs, how to tell each is up, and how each is started from the repo.
// Pure parts (definitions, the start plan, PATH choice) are tested in test/services.test.js.
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

const HOME_DIR = path.join(os.homedir(), '.playground-local');

/** What each service is. `argv` runs from the repo root; `probe` says how to tell that what answers is really it;
 *  `pass` names the variables of this app's own environment the service may also see (see childEnv). */
const SERVICES = [
  {id: 'convex', label: 'Local backend', port: 3210, probe: {kind: 'convex', url: 'http://127.0.0.1:3210/version'},
    argv: ['node_modules/.bin/convex', 'dev', '--tail-logs', 'always'], env: {CONVEX_AGENT_MODE: 'anonymous'}, pass: [], waitMs: 120_000},
  {id: 'vite', label: 'App', port: 5173, probe: {kind: 'vite', url: 'http://localhost:5173/'},
    argv: ['node_modules/.bin/vite', '--port', '5173', '--strictPort'], env: {}, pass: [], waitMs: 90_000},
  {id: 'bridge', label: 'Claude bridge', port: 8795, probe: {kind: 'bridge', url: 'http://127.0.0.1:8795/v1/sessions', tokenFile: path.join(HOME_DIR, 'bridge.token')},
    argv: ['node', 'local/claude-bridge.mjs'], env: {}, pass: ['CLAUDE_BIN', 'PG_SITE', 'PLAYGROUND_SESSION_FORK', 'PLAYGROUND_SESSION_STATELESS'], waitMs: 30_000, pidFile: path.join(HOME_DIR, 'bridge.pid')},
];

const logFile = id => path.join(HOME_DIR, `desktop-${id}.log`);

/** One GET: the status and the first part of the body, or null when nothing answered in time. */
function get(url, {headers = {}, timeout = 1500, max = 20_000} = {}) {
  return new Promise(done => {
    let body = '', ended = false;
    const end = v => { if (!ended) { ended = true; done(v); } };
    const req = http.get(url, {timeout, headers}, res => {
      res.setEncoding('utf8');
      res.on('data', c => { body += c; if (body.length > max) { end({status: res.statusCode, body: body.slice(0, max)}); req.destroy(); } });
      res.on('end', () => end({status: res.statusCode, body}));
      res.on('error', () => end(null));
    });
    req.on('timeout', () => { req.destroy(); end(null); });
    req.on('error', () => end(null));
  });
}

function tcpUp(host, port, timeout = 1500) {
  return new Promise(done => {
    const s = net.connect({host, port});
    const end = ok => { s.destroy(); done(ok); };
    s.setTimeout(timeout, () => end(false));
    s.on('connect', () => end(true));
    s.on('error', () => end(false));
  });
}

const json = s => { try { return JSON.parse(s); } catch { return null; } };

// What tells each service from anything else that might hold its port. Pure, so they are tested without a server.
/** The dev server's page for this app: Vite's client, the app's own entry and its title. */
const looksLikeVite = r => !!r && r.status === 200 && r.body.includes('/@vite/client') && r.body.includes('/src/proto/shell/main.tsx') && /<title>Playground<\/title>/.test(r.body);
/** Local Convex answers /version with a bare version word and nothing else. */
const looksLikeConvex = r => !!r && r.status === 200 && /^[\w.+-]{1,40}\s*$/.test(r.body);
/** The bridge refuses a call without its token in its own words... */
const looksLikeBridgeRefusal = r => { const e = r && r.status === 401 ? json(r.body)?.error : null; return !!e && e.type === 'bridge_error' && e.code === 401; };
/** ...and with the token lists the sessions. */
const looksLikeBridge = r => !!r && r.status === 200 && Array.isArray(json(r.body)?.sessions);

/** 'up' when the service itself answers, 'down' when nothing holds its port, 'other' when something else does.
 *  The bridge's token is read from its file and sent only to something that first answered as the bridge does; it is
 *  never logged. */
async function check(service, readToken = f => fs.readFileSync(f, 'utf8').trim()) {
  const p = service.probe, u = new URL(p.url);
  const other = async () => ((await tcpUp(u.hostname, Number(u.port))) ? 'other' : 'down');
  if (p.kind === 'vite' || p.kind === 'convex') {
    const r = await get(p.url);
    return (p.kind === 'vite' ? looksLikeVite(r) : looksLikeConvex(r)) ? 'up' : other();
  }
  if (!looksLikeBridgeRefusal(await get(p.url))) return other();
  let token = '';
  try { token = readToken(p.tokenFile); } catch { /* no token file: whatever answers is not a bridge this app can use */ }
  return token && looksLikeBridge(await get(p.url, {headers: {Authorization: `Bearer ${token}`}, max: 2_000_000, timeout: 4000})) ? 'up' : 'other';
}

const isUp = async service => (await check(service)) === 'up';

/** What the start window says when a port is held by something that is not the service. */
const heldBy = service => `Port ${service.port} is in use by something that is not Playground's ${service.label.toLowerCase()}. Quit it, then try again.`;

/** The environment a started service gets: the few variables any program needs, what the service is given on purpose,
 *  and the named ones it may read from this app's own. Nothing else of this app's environment reaches it or its logs. */
function childEnv(service, PATH, from = process.env) {
  const out = {};
  for (const k of ['HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TMPDIR', ...(service.pass ?? [])]) if (typeof from[k] === 'string' && from[k]) out[k] = from[k];
  return {...out, ...service.env, PATH};
}

/** Which services to start: only the ones that did not answer. */
const toStart = (services, up) => services.filter(s => !up[s.id]);

/** The PATH child processes get. A Dock launch has only the system PATH, so the login shell's PATH (where node, npx and
 *  claude live) goes first, then the usual install places, each directory once. */
function mergePath(loginPath, current, home = os.homedir()) {
  const usual = ['/opt/homebrew/bin', '/usr/local/bin', `${home}/.local/bin`, `${home}/.claude/local`, '/usr/bin', '/bin', '/usr/sbin', '/sbin'];
  const seen = new Set();
  return [...(loginPath || '').split(':'), ...(current || '').split(':'), ...usual]
    .filter(d => d && d.startsWith('/') && !seen.has(d) && seen.add(d)).join(':');
}

module.exports = {SERVICES, HOME_DIR, logFile, get, tcpUp, check, isUp, heldBy, childEnv, toStart, mergePath, looksLikeVite, looksLikeConvex, looksLikeBridgeRefusal, looksLikeBridge};
