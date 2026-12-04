// The browser panel's remote control: how a chat on the whiteboard reads and uses the page in the Browser panel.
// A small server on this Mac only (127.0.0.1, a random port, a token made at launch and kept in
// ~/.playground-local/browser.json, owner-only). The whiteboard's tools (local/board-tools.mjs) call it; nothing else can.
// It can do four things to the tab that shows: read it, send it to a web address, click something by its words, and type
// into a field. It can also fetch a PDF with the panel's own sign-ins and hand back its bytes. It never runs code a caller
// sends, never types into a password, code or card field, only goes to the public web (lib/webview.js isWeb for the
// address, blockPrivate for what a name resolves to), and never touches graded work (lib/graded.js).
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const {gradedWork, gradedClick, refusal} = require('./graded');

const FILE = path.join(os.homedir(), '.playground-local', 'browser.json');
const TEXT_MAX = 12_000, BODY_MAX = 20_000, LOAD_MS = 15_000, CALL_MS = 35_000, FILE_MAX = 15 * 1024 * 1024, FILE_MS = 30_000;

// ---- what runs inside the page: fixed code, with the caller's words passed as JSON data

const READ = `(() => {
  const t = (document.body ? document.body.innerText : '').replace(/[ \\t]+\\n/g, '\\n').replace(/\\n{3,}/g, '\\n\\n').trim();
  return {title: document.title, text: t, length: t.length};
})()`;

// the things a person can click, in page order, that are on screen
const FIND = `
  const seen = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const words = el => (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('alt') || '').replace(/\\s+/g, ' ').trim();
  const norm = s => String(s).replace(/\\s+/g, ' ').trim().toLowerCase();
`;

const clickJs = text => `(() => {${FIND}
  const want = norm(${JSON.stringify(text)});
  const all = [...document.querySelectorAll('a[href], button, [role=button], [role=link], [role=tab], [role=menuitem], input[type=submit], input[type=button], summary, label')].filter(seen);
  const hit = all.find(el => norm(words(el)) === want) || all.find(el => norm(words(el)).startsWith(want)) || all.find(el => norm(words(el)).includes(want));
  if (!hit) return {ok: false, near: all.map(words).filter(Boolean).slice(0, 40)};
  ${gradedWork}
  ${gradedClick}
  const link = hit.closest ? hit.closest('a[href]') : null;
  const graded = gradedClick(words(hit), link ? link.href : '');
  if (graded) return {ok: false, graded};
  hit.scrollIntoView({block: 'center'});
  hit.click();
  return {ok: true, clicked: words(hit).slice(0, 120)};
})()`;

const focusJs = field => `(() => {${FIND}
  const want = norm(${JSON.stringify(field ?? '')});
  const all = [...document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=checkbox]):not([type=radio]):not([type=file]), textarea, [contenteditable=true], [contenteditable=""], [role=textbox], [role=searchbox], [role=combobox]')].filter(seen);
  const name = el => norm([el.getAttribute('placeholder'), el.getAttribute('aria-label'), el.getAttribute('name'), el.id, el.labels && el.labels[0] && el.labels[0].innerText, el.getAttribute('title')].filter(Boolean).join(' | '));
  const hit = want ? all.find(el => name(el).includes(want)) : all[0];
  if (!hit) return {ok: false, fields: all.map(name).filter(Boolean).slice(0, 30)};
  // a password, a one-time code or a card number is the learner's to type, whatever the field calls itself
  const secret = hit.type === 'password' || /password|one-time-code|cc-/.test(hit.getAttribute('autocomplete') || '') || /pass|pwd|otp|cvc|cvv|card.?num|secret|token/.test(name(hit));
  if (secret) return {ok: false, password: true};
  hit.scrollIntoView({block: 'center'});
  hit.focus();
  if (typeof hit.select === 'function') hit.select(); else { const r = document.createRange(); r.selectNodeContents(hit); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
  return {ok: true, field: name(hit).slice(0, 120)};
})()`;

// ---- the calls

const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const wait = ms => new Promise(r => setTimeout(r, ms));

/** Resolves when the tab has stopped loading, or after `ms` at most. */
function settled(wc, ms = LOAD_MS) {
  return new Promise(done => {
    let t;
    const end = () => { clearTimeout(t); wc.removeListener('did-stop-loading', end); wc.removeListener('destroyed', end); done(); };
    t = setTimeout(end, ms);
    wc.once('did-stop-loading', end);
    wc.once('destroyed', end);
  });
}

/** After a click or Enter: waits for the page it starts. A load has begun within a moment or two (a site that answers
 *  in the page itself is given that long to change its address); then the load is waited out. */
async function moved(wc, was) {
  for (let i = 0; i < 5 && !wc.isDestroyed() && !wc.isLoading() && wc.getURL() === was; i++) await wait(i ? 450 : 600);
  if (!wc.isDestroyed() && wc.isLoading()) await settled(wc);
}

/** What the tab shows now: its address, title and words (a part of them, from `from`). */
async function read(wc, from = 0) {
  const p = await wc.executeJavaScript(READ, false);
  const at = Number.isInteger(from) && from > 0 ? Math.min(from, p.length) : 0;
  return {url: wc.getURL(), title: p.title, text: p.text.slice(at, at + TEXT_MAX), from: at, length: p.length};
}

const graded = what => ({status: 403, body: {graded: true, error: refusal(what)}});

/** Runs a call of the tool's own that may move the tab. While it runs, a navigation or a redirect to graded work is stopped
 *  before it loads, so the tab stays where it was; what it was is returned (null when nothing was stopped). The learner's
 *  own browsing is never held to this: the guard is on only for the length of the call. */
async function guarded(wc, go) {
  let hit = null;
  const stop = e => { const what = e && typeof e.url === 'string' ? gradedWork(e.url) : null; if (what) { hit = what; e.preventDefault(); } };
  wc.on('will-navigate', stop);
  wc.on('will-redirect', stop);
  try { await go(); } finally { wc.removeListener('will-navigate', stop); wc.removeListener('will-redirect', stop); }
  return hit;
}

/** The page the tab shows after a call, with what the call did. A move to graded work that was stopped is refused; one
 *  that could not be stopped (a page that changes its own address without loading) is refused too, and the tab goes back. */
async function shown(wc, hit, did = {}) {
  const what = hit ?? gradedWork(wc.getURL());
  if (!what) return {status: 200, body: {...did, ...(await read(wc))}};
  if (!hit && typeof wc.canGoBack === 'function' && wc.canGoBack()) { wc.goBack(); await settled(wc, 5000); }
  return graded(what);
}

const one = v => String((Array.isArray(v) ? v[0] : v) ?? '');

/** A PDF fetched the way the Browser panel would fetch it (its cookies, so a file behind the learner's sign-in opens), as
 *  base64. `request` is Electron's net.request. Redirects are followed one at a time, each held to the same rules as the
 *  first address (the public web, never graded work); the panel's own request filter (webview.js blockPrivate) covers what
 *  a name resolves to. Bytes come back only when the site says it is a PDF and it starts like one. */
function file(wc, url, {request, isWeb, max = FILE_MAX}) {
  if (typeof request !== 'function') return Promise.resolve({status: 501, body: {error: 'Files cannot be fetched in this build of the app.'}});
  return new Promise(done => {
    const parts = [];
    let over = false, size = 0, hops = 0, req, timer;
    const end = r => { if (over) return; over = true; clearTimeout(timer); try { req?.abort(); } catch { /* already ended */ } done(r); };
    const down = {status: 502, body: {error: 'That file could not be fetched: it is blocked or did not answer.'}};
    const tooBig = {status: 413, body: {error: `That file is over ${Math.round(max / 1024 / 1024)} MB, which is more than can be read.`}};
    try { req = request({url, session: wc.session, redirect: 'manual', useSessionCookies: true, credentials: 'include'}); } catch { return end(down); }
    timer = setTimeout(() => end(down), FILE_MS);
    req.on('redirect', (_status, _method, to) => {
      const what = gradedWork(to);
      if (what) return end(graded(what));
      if (!isWeb(to) || ++hops > 5) return end({status: 502, body: {error: 'That file redirects to an address that cannot be read.'}});
      req.followRedirect();
    });
    req.on('response', res => {
      if (res.statusCode < 200 || res.statusCode >= 300) return end({status: 502, body: {error: `The site answered ${res.statusCode} for that file. If it needs a sign-in, the learner signs in in the Browser panel first.`}});
      const notPdf = {status: 415, body: {error: 'That address is not a PDF file. Open it in the Browser panel and read the page instead.'}};
      if (!/\bpdf\b/i.test(one(res.headers?.['content-type']))) return end(notPdf);
      if (Number(one(res.headers?.['content-length'])) > max) return end(tooBig);
      res.on('data', d => { size += d.length; if (size > max) return end(tooBig); parts.push(Buffer.from(d)); });
      res.on('error', () => end({status: 502, body: {error: 'That file stopped arriving part way.'}}));
      res.on('end', () => {
        const bytes = Buffer.concat(parts);
        end(bytes.subarray(0, 1024).indexOf('%PDF-') < 0 ? notPdf : {status: 200, body: {url, size: bytes.length, pdf: bytes.toString('base64')}});
      });
    });
    req.on('error', () => end(down));
    req.end();
  });
}

/** One call carried out on the tab: {status, body}. deps.isWeb says which addresses the tab may go to; deps.request fetches a file. */
async function run(wc, body, {isWeb, request}) {
  const act = body?.do;
  if (!wc || wc.isDestroyed()) return {status: 409, body: {error: 'No Browser panel could be opened: no whiteboard is on screen.'}};
  if (act === 'open' || act === 'file') {
    const url = str(body.url, 2000);
    if (!url || !isWeb(url)) return {status: 400, body: {error: `Only a public http or https address can be ${act === 'file' ? 'read' : 'opened'}.`}};
    const what = gradedWork(url);
    if (what) return graded(what);
    if (act === 'file') return file(wc, url, {request, isWeb});
    // the load ends on its own, fails (blocked, unreachable), or is given LOAD_MS; a load another one replaced (a redirect by
    // script) or one this call stopped is not a failure
    let failed = null;
    const hit = await guarded(wc, async () => { failed = await Promise.race([wc.loadURL(url).then(() => null, e => (e?.code === 'ERR_ABORTED' ? null : e)), wait(LOAD_MS).then(() => null)]); });
    if (failed && !hit) return {status: 502, body: {error: 'That address could not be opened: it is blocked or did not answer.'}};
    return shown(wc, hit);
  }
  // the page that shows is graded work (the learner went there themselves, or a page sent the tab there): it is not read or used
  const here = gradedWork(wc.getURL());
  if (here) return graded(here);
  if (act === 'read') return {status: 200, body: await read(wc, body.from)};
  if (act === 'click') {
    const text = str(body.text, 200);
    if (!text) return {status: 400, body: {error: 'Say which words to click.'}};
    const was = wc.getURL();
    let r;
    const hit = await guarded(wc, async () => { r = await wc.executeJavaScript(clickJs(text), true); if (r.ok) await moved(wc, was); });
    if (r.graded) return graded(r.graded);
    if (!r.ok) return {status: 404, body: {error: `Nothing on the page reads "${text}".`, clickable: r.near}};
    return shown(wc, hit, {clicked: r.clicked});
  }
  if (act === 'type') {
    const text = typeof body.text === 'string' ? body.text.slice(0, 4000) : '';
    const was = wc.getURL();
    const r = await wc.executeJavaScript(focusJs(str(body.field, 200)), true);
    if (r.password) return {status: 403, body: {error: 'That is a password, code or card field. The learner types those themselves.'}};
    if (!r.ok) return {status: 404, body: {error: 'No such field on the page.', fields: r.fields}};
    const hit = await guarded(wc, async () => {
      await wc.insertText(text);
      if (body.submit !== true) return;
      for (const type of ['keyDown', 'char', 'keyUp']) wc.sendInputEvent({type, keyCode: type === 'char' ? '\r' : 'Enter'});
      await moved(wc, was);
    });
    return shown(wc, hit, {typed_into: r.field});
  }
  return {status: 400, body: {error: 'Unknown call.'}};
}

// ---- the server

/** The promise's answer, or a rejection once `ms` have passed. */
const within = (p, ms) => new Promise((done, fail) => { const t = setTimeout(() => fail(new Error('timeout')), ms); p.then(v => { clearTimeout(t); done(v); }, e => { clearTimeout(t); fail(e); }); });

const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

/** Whether a request may be answered: this server's own address as Host (a web page that points a name at 127.0.0.1 sends
 *  its name), no Origin (a browser page always sends one on a POST), JSON, and the token. */
function allowed(req, port, token) {
  return req.method === 'POST' && req.url === '/browser' && req.headers.host === `127.0.0.1:${port}` && !req.headers.origin
    && /^application\/json\b/.test(req.headers['content-type'] ?? '') && same(req.headers.authorization ?? '', `Bearer ${token}`);
}

/** Starts the server. tab() gives the web contents of the tab that shows (or null). Returns {port, token, stop}. */
function start({tab, isWeb, request, file = FILE}) {
  const token = crypto.randomBytes(32).toString('hex');
  let port = 0, busy = Promise.resolve();
  const server = http.createServer((req, res) => {
    const send = (status, body) => { res.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}); res.end(JSON.stringify(body)); };
    if (!allowed(req, port, token)) { req.resume(); return send(403, {error: 'Not allowed.'}); }
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', d => { raw += d; if (raw.length > BODY_MAX) req.destroy(); });
    req.on('end', () => {
      let body;
      try { body = JSON.parse(raw); } catch { return send(400, {error: 'Not JSON.'}); }
      // one call at a time: a click must not land in the middle of another call's page load
      // and one that waited while its caller gave up is dropped; a page that never answers (a script stuck in a loop) is given up on
      let gone = false;
      res.on('close', () => { gone = !res.writableEnded; });
      // (the wait for a tab is inside the call's time; a caller that gave up while a panel was opening gets nothing done)
      busy = busy.then(() => gone ? null : within((async () => { const wc = await tab(); return gone ? null : run(wc, body, {isWeb, request}); })(), CALL_MS)).then(r => { if (r) send(r.status, r.body); }, () => send(504, {error: 'The page did not answer.'}));
    });
  });
  return new Promise((done, fail) => {
    server.on('error', fail);
    server.listen(0, '127.0.0.1', () => {
      port = server.address().port;
      fs.mkdirSync(path.dirname(file), {recursive: true, mode: 0o700});
      fs.writeFileSync(file, JSON.stringify({port, token}), {mode: 0o600});
      fs.chmodSync(file, 0o600);
      done({port, token, stop: () => { server.close(); try { if (JSON.parse(fs.readFileSync(file, 'utf8')).token === token) fs.unlinkSync(file); } catch { /* already gone */ } }});
    });
  });
}

module.exports = {start, run, read, file, allowed, clickJs, focusJs, FILE, TEXT_MAX, FILE_MAX};
