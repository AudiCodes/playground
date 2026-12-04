// Local only: the companion's side of "Connect your browser". The Playground extension in the person's own browser
// (extension/) opens one WebSocket to this companion; the tutor's real_browser_* tools (real-browser-tools.mjs) and the
// app's Connections page and Browser panel reach it through the bridge's /v1/real-browser endpoints (claude-bridge.mjs).
//
// Who may open the socket. It has no bearer token (a browser cannot send one on a WebSocket), so it is guarded twice:
// - the Origin header must be a browser extension's (chrome-extension://<id>). A web page always sends its own http(s)
//   origin and cannot forge the header, so no page can connect, whatever it knows.
// - the handshake (extension/protocol.js): the client must prove it holds the one-time pairing code the person typed
//   into the extension, or the token derived from it at pairing, by signing fresh nonces. Nothing secret is sent.
// A pairing code lasts five minutes, works once, and is void after five wrong tries. Only one browser is paired at a
// time, and a paired browser is held to the extension id it paired from.
//
// What a connected extension can be asked: the verbs in protocol.js, all of which read. The extension holds its own
// guards and is the one that counts; this side only relays, keeps the state it reports, and can pause everything.
import {randomBytes, randomInt} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {WebSocketServer} from 'ws';
import {VERSION, SOCKET_PATH, CODE_ALPHABET, VERBS, nonce, isNonce, proofOf, tokenFrom, codeKey, same, cleanArgs, cleanResult, cleanState, cleanEntry, cleanBrowser} from '../extension/protocol.js';

export const CODE_MS = 5 * 60_000;
export const CODE_TRIES = 5;
const HELLO_MS = 8000;  // (a pairing handshake stretches the code on both sides first)
const CALL_MS = 60_000;  // a command may wait for the person to allow a site, then for the page to load
const MAX_WAITING = 4;       // sockets that have not finished the handshake
const MAX_PAYLOAD = 1_000_000;
const LOG_MAX = 100;
const EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;
const EXTENSION_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'extension');

/** Whether a socket from this Origin may even start the handshake: a browser extension's only, never a web page's, never none. */
export const extensionOrigin = origin => typeof origin === 'string' && EXTENSION_ORIGIN.test(origin);

const failed = (code, message) => ({ok: false, error: {code, message}});
// an address as the app is shown it: where it is, without the query or fragment a link may carry secrets in
const barest = url => { try { const u = new URL(url); return `${u.origin}${u.pathname}`.slice(0, 2000); } catch { return ''; } };

export function createRealBrowser({dir = join(homedir(), '.playground-local'), now = Date.now} = {}) {
  const file = join(dir, 'real-browser.json');
  // {token, origin, browser: {name, version}, at}: the one paired browser. The token is a key, kept like bridge.token.
  const load = () => { try { const j = JSON.parse(readFileSync(file, 'utf8')); return typeof j?.token === 'string' && j.token.length === 64 ? j : {}; } catch { return {}; } };
  const save = kept => {
    mkdirSync(dir, {recursive: true});
    writeFileSync(`${file}.tmp`, JSON.stringify(kept, null, 1), {mode: 0o600});
    renameSync(`${file}.tmp`, file);
  };

  const wss = new WebSocketServer({noServer: true, maxPayload: MAX_PAYLOAD});
  let pairing = null;            // {code, expires, fails}
  let live = null;               // the paired extension's socket, after the handshake
  let waiting = 0;
  let paused = false;            // the app's own Stop: nothing is sent until Resume
  let ext = cleanState({});      // what the extension last said about itself
  let log = [];
  let last = null;               // the newest page read: {title, url, at}
  const calls = new Map();       // id -> {done, timer}

  const drop = why => { for (const [id, c] of calls) { clearTimeout(c.timer); c.done(failed('failed', why)); calls.delete(id); } };

  function onSocket(ws, origin) {
    const mine = nonce();
    let state = 'new';  // new -> checking -> live
    waiting++;
    const left = () => { if (state !== 'live') waiting--; };
    const timer = setTimeout(() => ws.close(), HELLO_MS);
    const refuse = why => { try { ws.send(JSON.stringify({t: 'refused', why})); } catch { /* already closed */ } ws.close(); };
    ws.on('error', () => ws.close());
    ws.on('close', () => {
      clearTimeout(timer);
      left();
      if (live === ws) { live = null; ext = cleanState({}); drop('The browser disconnected.'); }
    });
    ws.on('message', async raw => {
      let m;
      try { m = JSON.parse(String(raw)); } catch { return ws.close(); }
      if (state === 'live') return onMessage(ws, m);
      if (state !== 'new' || m?.t !== 'hello' || m.v !== VERSION || !isNonce(m.nonce) || typeof m.proof !== 'string') return refuse('bad-hello');
      state = 'checking';
      let key;  // what this handshake is signed with: the pairing code, or the kept token
      if (m.mode === 'pair') {
        const p = pairing;
        if (!p || now() > p.expires) return refuse('no-code');
        key = await codeKey(p.code, mine, m.nonce);
        const good = same(m.proof, await proofOf(key, 'ext', mine, m.nonce));
        if (pairing !== p) return refuse('no-code');  // used or replaced while this one was being checked
        if (!good) { if (++p.fails >= CODE_TRIES) pairing = null; return refuse('wrong-code'); }
        pairing = null;
        save({token: await tokenFrom(key, mine, m.nonce), origin, browser: cleanBrowser(m.browser), at: now()});
      } else {
        const kept = load();
        if (!kept.token || kept.origin !== origin || !same(m.proof, await proofOf(kept.token, 'ext', mine, m.nonce))) return refuse('unpaired');
        key = kept.token;
      }
      const welcome = JSON.stringify({t: 'welcome', proof: await proofOf(key, 'srv', m.nonce, mine)});
      // (unpaired while this handshake was being checked: the token it proved is no longer one)
      if (m.mode !== 'pair' && load().token !== key) return refuse('unpaired');
      if (ws.readyState !== ws.OPEN) return;
      clearTimeout(timer);
      waiting--;
      state = 'live';
      if (live && live !== ws) live.close();
      live = ws;
      ws.send(welcome);
    });
    ws.send(JSON.stringify({t: 'challenge', v: VERSION, nonce: mine}));
  }

  function onMessage(ws, m) {
    if (ws !== live) return;
    if (m?.t === 'ping') return ws.send('{"t":"pong"}');
    if (m?.t === 'state') { ext = cleanState(m); return; }
    if (m?.t === 'unpair') return unpair();  // the person disconnected in the browser
    if (m?.t === 'log') { const e = cleanEntry(m.entry); if (e) log = [...log, e].slice(-LOG_MAX); return; }
    const r = cleanResult(m);
    const c = r && calls.get(r.id);
    if (!c) return;
    clearTimeout(c.timer);
    calls.delete(r.id);
    c.done(r.ok ? {ok: true, data: r.data} : {ok: false, error: r.error});
  }

  /** Forgets the paired browser: its token stops working at once and its socket closes. */
  function unpair() {
    pairing = null;
    if (load().token) save({});
    if (live) live.close();
    last = null; log = [];
  }

  const send = (verb, args, ms = CALL_MS) => new Promise(done => {
    if (!live) return done(failed('failed', load().token ? 'The paired browser is not open, or its Playground extension is off.' : 'No browser is paired.'));
    const id = randomBytes(8).toString('hex');
    const timer = setTimeout(() => { calls.delete(id); done(failed('failed', 'The browser took too long to answer.')); }, ms);
    calls.set(id, {done, timer});
    live.send(JSON.stringify({t: 'cmd', id, verb, args}));
  });

  return {
    /** Takes the bridge's HTTP server: an upgrade on the socket path from an extension's origin starts the handshake; every other upgrade is refused. */
    attach(server) {
      server.on('upgrade', (req, socket, head) => {
        const refuse = (status, text) => { socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); socket.destroy(); };
        if (req.url !== SOCKET_PATH) return refuse(404, 'Not Found');
        if (!extensionOrigin(req.headers.origin)) return refuse(403, 'Forbidden');
        if (waiting >= MAX_WAITING) return refuse(429, 'Too Many Requests');
        wss.handleUpgrade(req, socket, head, ws => onSocket(ws, req.headers.origin));
      });
    },
    /** Whether the tutor gets the real_browser_* tools this turn: a browser is paired and its extension is connected right now. */
    available: () => !!live,
    /** What the app shows: the Connections row and the Browser panel's remote view. */
    state() {
      const kept = load();
      return {
        paired: !!kept.token, connected: !!live, browser: kept.browser ?? null, pairedAt: kept.at ?? null,
        paused: paused || ext.paused, pausedBy: ext.paused ? 'browser' : paused ? 'app' : null,
        tabs: ext.tabs, pending: ext.pending, sites: ext.sites, log: log.slice(-60), last,
        extensionDir: existsSync(join(EXTENSION_DIR, 'manifest.json')) ? EXTENSION_DIR : null,
      };
    },
    /** A new one-time pairing code, which replaces any code still out: {code: 'ABCD-EFGH', expires}. */
    pairStart() {
      const code = Array.from({length: 8}, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
      pairing = {code, expires: now() + CODE_MS, fails: 0};
      return {code: `${code.slice(0, 4)}-${code.slice(4)}`, expires: pairing.expires};
    },
    unpair,
    /** One read-only command for the extension: {ok: true, data} or {ok: false, error: {code, message}}. */
    async call(verb, rawArgs) {
      const args = VERBS.includes(verb) && verb !== 'stop' ? cleanArgs(verb, rawArgs) : null;
      if (!args) return failed('bad_request', 'That is not a command the browser takes.');
      if (paused) return failed('paused', 'Playground\'s use of the browser was stopped in the app. The learner can resume it from the Browser panel or the Connections page.');
      const r = await send(verb, args);
      if (r.ok && (verb === 'open' || verb === 'read' || verb === 'read_focused') && typeof r.data.url === 'string')
        last = {title: String(r.data.title ?? '').slice(0, 200), url: barest(r.data.url), at: now()};
      return r;
    },
    /** The app's Stop: the extension closes Playground's tabs, calls still out end, and nothing more is sent until resume(). */
    async stop() {
      paused = true;
      const r = live ? await send('stop', {}, 5000) : {ok: true};
      drop('Stopped.');
      return r.ok;
    },
    resume() { paused = false; },
    close() { drop('The companion is closing.'); for (const c of wss.clients) c.terminate(); },
  };
}
