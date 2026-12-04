// Local only: the Personalize page is a real Claude Code session on this Mac, working on Playground's own code.
// The vite dev server mounts handler() at /__personalize (vite.config.ts, `serve` only), so it lives inside the dev server:
// no port of its own, no token to leak, and a production build has none of it.
//
// It is a full session on purpose (the owner's settings, CLAUDE.md, skills and tools, permissions bypassed, billed to the
// subscription), so what may reach it is kept narrow (allowed()): only this app's own pages, on this Mac's own address.
//
// Each message is one `claude -p` turn of one session (--session-id, then --resume). A turn writes its raw stream-json straight
// to a file and runs detached, so it outlives a page reload, a dev-server restart (which this session causes itself when it
// edits vite.config.ts) and the page being closed. The page reads a turn by replaying its file.
import {execFileSync, spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, statSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import * as scrawl from './scrawl.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const HOME = join(process.env.PG_BRIDGE_DIR ?? join(homedir(), '.playground-local'), 'personalize');
const claudeBin = () => process.env.CLAUDE_BIN ?? join(homedir(), '.local/bin/claude');
const MAX_ASK = 200_000;
const ID = /^[0-9a-f-]{36}$/;
const ABOUT = `You are running inside Playground's own Personalize page: the owner is asking you to change this app, whose code is the current folder. The app is running from this folder on the vite dev server at http://localhost:5173 and hot-reloads as you edit, so they see changes at once. They read your replies in a narrow chat column: keep them short and plain. When they paste a "[scrawl ...]" block, open the contact-sheet.png and frames it names before changing anything.`;

const LOCAL_HOST = /^(localhost|127\.0\.0\.1):\d+$/, LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;
/** May this request in? Only a page of this app, on this Mac's own address: never another site's page, a DNS-rebound host, or a form. */
export function allowed(method, headers) {
  if (!LOCAL_HOST.test(headers.host ?? '')) return false;
  const site = headers['sec-fetch-site'];
  if (site !== 'same-origin') return false;  // every browser this app runs in sends it; a typed address ('none') has no business here
  if (headers.origin && (!LOCAL_ORIGIN.test(headers.origin) || new URL(headers.origin).host !== headers.host)) return false;
  if (method === 'POST') return !!headers.origin && /^application\/json\b/.test(headers['content-type'] ?? '');  // a cross-site form cannot send JSON
  return method === 'GET';
}

/** What the page shows for one raw stream-json line: text as it is written, each tool as it is used, and how the turn ended. */
export function toEvents(line, seen = {text: false}) {
  let j; try { j = JSON.parse(line); } catch { return []; }
  if (j.parent_tool_use_id) return [];  // a subagent's own words stay inside its tool line
  if (j.type === 'stream_event') {
    const e = j.event;
    if (e?.type === 'content_block_start' && e.content_block?.type === 'text' && seen.text) return [{t: '\n\n'}];
    if (e?.type === 'content_block_delta' && e.delta?.type === 'text_delta' && e.delta.text) { seen.text = true; return [{t: e.delta.text}]; }
    return [];
  }
  if (j.type === 'assistant') return (j.message?.content ?? []).filter(c => c.type === 'tool_use').map(c => ({tool: c.name, what: toolLine(c.input)}));
  if (j.type === 'result' && j.subtype === 'error_during_execution' && !j.result) return [{done: true, stopped: true}];  // how an interrupted turn ends (Stop)
  if (j.type === 'result') return [{done: true, ...(j.is_error && {error: String(j.result ?? j.subtype ?? 'The session ended with an error.').slice(0, 600)})}];
  return [];
}
const toolLine = (i = {}) => String(i.file_path ?? i.command ?? i.description ?? i.pattern ?? i.query ?? i.url ?? i.skill ?? i.prompt ?? '').replace(homedir(), '~').replace(/\s+/g, ' ').slice(0, 160);

const stateFile = dir => join(dir, 'state.json');
export const read = (dir = HOME) => { try { return JSON.parse(readFileSync(stateFile(dir), 'utf8')); } catch { return {session: null, turns: []}; } };
const write = (dir, s) => { mkdirSync(dir, {recursive: true, mode: 0o700}); writeFileSync(stateFile(dir), JSON.stringify(s), {mode: 0o600}); };
// when a process started, as ps prints it: a pid alone is not proof (pids are reused), so a turn is running only while its
// pid is alive AND still the process that was started for it
const startedAt = pid => { try { return execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim() || null; } catch { return null; } };
const alive = t => { if (!t?.pid) return false; try { process.kill(t.pid, 0); } catch { return false; } return t.started ? startedAt(t.pid) === t.started : true; };
// a slice of a file by bytes, so a turn file of many megabytes is never read whole
const slice = (file, from, len) => { let fd; try { fd = openSync(file, 'r'); const size = statSync(file).size, at = from < 0 ? Math.max(0, size + from) : from, buf = Buffer.alloc(Math.min(len, size - at)); readSync(fd, buf, 0, buf.length, at); return buf.toString('utf8'); } catch { return ''; } finally { if (fd !== undefined) closeSync(fd); } };
/** Did the turn write its ending? The result is among its last lines. */
export const ended = file => slice(file, -400_000, 400_000).split('\n').filter(Boolean).slice(-3).some(l => {
  try { return JSON.parse(l).type === 'result'; } catch { return l.includes('"type":"result"') && l.includes('"stop_reason"'); }  // (its keys come in any order; one too long to read whole is known by them)
});
/** The turn still running, if any. */
export const busy = (s, dir = HOME) => { const t = s.turns.at(-1); return t && alive(t) && !ended(join(dir, `${t.id}.jsonl`)) ? t : null; };
const began = (s, dir) => s.turns.some(t => slice(join(dir, `${t.id}.jsonl`), 0, 4000).includes('"session_id"'));

/** Starts one turn. `run` is the spawn, swapped out in tests. */
export function start(text, {dir = HOME, run = spawn, cwd = REPO} = {}) {
  const s = read(dir);
  if (busy(s, dir)) return {error: 'busy'};
  mkdirSync(dir, {recursive: true, mode: 0o700});
  const session = s.session ?? randomUUID(), id = randomUUID(), file = join(dir, `${id}.jsonl`);
  const out = openSync(file, 'a', 0o600);
  const env = {...process.env}; delete env.ANTHROPIC_API_KEY; delete env.ANTHROPIC_AUTH_TOKEN; delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--permission-mode', 'bypassPermissions',
    '--append-system-prompt', ABOUT, ...(s.session && began(s, dir) ? ['--resume', session] : ['--session-id', session])];
  const child = run(claudeBin(), args, {cwd, env, detached: true, stdio: ['pipe', out, out]});
  closeSync(out);
  child.on?.('error', e => { try { writeFileSync(file, `${JSON.stringify({type: 'result', is_error: true, result: `Could not start Claude Code: ${e.message}`})}\n`, {flag: 'a'}); } catch { /* nothing to tell */ } });
  child.stdin?.on?.('error', () => {});
  child.stdin?.end(text);
  child.unref?.();
  try { write(dir, {session, turns: [...s.turns, {id, ask: text, at: Date.now(), pid: child.pid, ...(child.pid && startedAt(child.pid) && {started: startedAt(child.pid)})}]}); }
  catch (e) { try { child.kill?.('SIGKILL'); } catch { /* gone */ } return {error: `could not record the turn: ${e.message}`}; }  // never a session running that the page cannot see
  return {id};
}

// Stop interrupts the session itself, never its whole process group: a dev server it started for the owner keeps running
export function stop(dir = HOME) { const t = busy(read(dir), dir); if (t) try { process.kill(t.pid, 'SIGINT'); } catch { /* gone already */ } return {stopped: !!t}; }
/** A new session: the old one's turns stay on disk, the page starts empty. Refused mid-turn. */
export function fresh(dir = HOME) { const s = read(dir); if (busy(s, dir)) return {error: 'busy'}; write(dir, {session: null, turns: []}); return {ok: true}; }

/** Replays a turn's file as page events (one JSON per line) and follows it until the turn ends. */
export function follow(id, res, {dir = HOME, every = 150} = {}) {
  const file = join(dir, `${id}.jsonl`), turn = read(dir).turns.find(t => t.id === id), seen = {text: false};
  let at = 0, rest = Buffer.alloc(0), done = false, idle = 0, timer;
  const end = () => { clearTimeout(timer); if (!res.writableEnded) res.end(); };
  const tick = () => {
    if (res.destroyed) return clearTimeout(timer);
    let size = 0; try { size = statSync(file).size; } catch { /* not written yet */ }
    if (size > at) {
      const fd = openSync(file, 'r'), buf = Buffer.alloc(size - at); readSync(fd, buf, 0, buf.length, at); closeSync(fd);
      at = size; idle = 0;
      // cut at the last newline byte before decoding, so a character split across two reads is never broken
      const all = Buffer.concat([rest, buf]), nl = all.lastIndexOf(0x0a);
      rest = all.subarray(nl + 1);
      for (const l of nl < 0 ? [] : all.subarray(0, nl).toString('utf8').split('\n')) for (const e of toEvents(l, seen)) { res.write(`${JSON.stringify(e)}\n`); if (e.done) done = true; }
    } else idle++;
    if (done) return end();
    // the process is gone and wrote no ending (killed, or it crashed): say so rather than wait forever
    if (idle > 6 && idle % 10 === 7 && !alive(turn)) { res.write(`${JSON.stringify({done: true, stopped: true})}\n`); return end(); }
    timer = setTimeout(tick, every);
  };
  res.on('close', () => clearTimeout(timer));
  tick();
}

const body = req => new Promise((ok, no) => { let s = ''; req.setEncoding('utf8'); req.on('data', c => { s += c; if (s.length > MAX_ASK * 2) { no(new Error('too long')); req.destroy(); } }); req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch (e) { no(e); } }); req.on('error', no); });
const json = (res, code, o) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(o)); };

/** The connect middleware vite mounts at /__personalize. */
export function handler(opts = {}) {
  return async (req, res) => {
    if (!allowed(req.method, req.headers)) return json(res, 403, {error: 'refused'});
    const url = new URL(req.url, 'http://x'), dir = opts.dir ?? HOME;
    try {
      if (req.method === 'GET' && url.pathname === '/state') { const s = read(dir); return json(res, 200, {turns: s.turns.map(({id, ask, at}) => ({id, ask, at})), busy: busy(s, dir)?.id ?? null, ready: existsSync(claudeBin())}); }
      if (req.method === 'GET' && url.pathname === '/events') {
        const id = url.searchParams.get('turn') ?? '';
        if (!ID.test(id) || !read(dir).turns.some(t => t.id === id)) return json(res, 404, {error: 'no such turn'});
        res.statusCode = 200; res.setHeader('Content-Type', 'application/x-ndjson'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Accel-Buffering', 'no');
        return follow(id, res, {dir});
      }
      if (req.method === 'POST' && url.pathname === '/turn') {
        const text = String((await body(req)).text ?? '').trim();
        if (!text || text.length > MAX_ASK) return json(res, 400, {error: 'empty or too long'});
        const r = start(text, opts); return json(res, r.error === 'busy' ? 409 : r.error ? 500 : 200, r);
      }
      if (req.method === 'POST' && url.pathname === '/stop') { await body(req); return json(res, 200, stop(dir)); }
      if (req.method === 'POST' && url.pathname === '/new') { await body(req); const r = fresh(dir); return json(res, r.error ? 409 : 200, r); }
      // a Scrawl screen recording, started and stopped from the page; its text goes into the message box
      if (req.method === 'GET' && url.pathname === '/scrawl') { const since = Number(url.searchParams.get('since')) || 0; return json(res, 200, {ready: scrawl.ready(), ...scrawl.state(since)}); }
      if (req.method === 'POST' && url.pathname === '/scrawl/start') { await body(req); const r = await scrawl.begin(); return json(res, r.error ? 500 : 200, r); }
      if (req.method === 'POST' && url.pathname === '/scrawl/stop') { await body(req); const r = await scrawl.finish(); return json(res, r.error ? 500 : 200, r); }
      return json(res, 404, {error: 'not found'});
    } catch (e) { return json(res, 400, {error: e.message}); }
  };
}
