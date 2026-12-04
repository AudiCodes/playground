// Local only: start and stop a Scrawl screen recording from the Personalize page, and hand back the text Scrawl wrote for it.
// Scrawl has no way to be told to stop except its own shortcut (Option+Shift+S), so both start and stop press that shortcut.
// Whether it is recording is read from Scrawl's log, which is right whether the recording was started here, by hand or stopped
// from Scrawl's own controls.
import {execFile} from 'node:child_process';
import {existsSync, openSync, readSync, closeSync, readdirSync, readFileSync, statSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';

const LOG = () => process.env.SCRAWL_LOG ?? join(homedir(), 'Library/Logs/Scrawl/scrawl.log');
const CAPTURES = () => process.env.SCRAWL_CAPTURES ?? join(homedir(), 'Library/Application Support/scrawl/captures');
const EVENT = /\[(\d+)\] (start_recording\w*|finish_recording) invoked/g;
const MAX_TEXT = 60_000;

/** Scrawl's last recording event from the tail of its log: {at (ms), on}. Null when the log has none. */
export function last(log = LOG()) {
  let fd;
  try {
    const size = statSync(log).size, len = Math.min(size, 262144), buf = Buffer.alloc(len);
    fd = openSync(log, 'r'); readSync(fd, buf, 0, len, size - len);
    const hits = [...buf.toString('utf8').matchAll(EVENT)], h = hits.at(-1);
    return h ? {at: Number(h[1]), on: h[2].startsWith('start')} : null;
  } catch { return null; } finally { if (fd !== undefined) closeSync(fd); }
}

/** The text of the newest finished capture made at or after `since` (ms): Scrawl's own summary, which names the capture's folder. */
export function capture(since, dir = CAPTURES()) {
  let best = null;
  try {
    for (const d of readdirSync(dir)) {
      if (!d.endsWith('.scrawl')) continue;
      const f = join(dir, d, 'summary.md');
      if (!existsSync(f)) continue;
      const m = statSync(f).mtimeMs;
      if (m >= since && (!best || m > best.m)) best = {m, f};
    }
  } catch { return null; }
  if (!best) return null;
  try { return readFileSync(best.f, 'utf8').slice(0, MAX_TEXT).trim() || null; } catch { return null; }
}

const press = () => new Promise((ok, no) => execFile('/usr/bin/osascript', ['-e', 'tell application "System Events" to keystroke "s" using {option down, shift down}'], {timeout: 10_000}, e => e ? no(e) : ok()));
const until = async (pred, ms) => { const end = Date.now() + ms; for (;;) { if (pred()) return true; if (Date.now() > end) return false; await new Promise(r => setTimeout(r, 200)); } };

export const ready = () => existsSync('/Applications/Scrawl.app');
export const state = since => { const l = last(); return {recording: !!l?.on, since: l?.on ? l.at : undefined, text: !l?.on && since ? capture(since) ?? undefined : undefined}; };

// one press at a time: two starts at once would press the shortcut twice, which turns the recording on and straight off again
let turn = Promise.resolve();
const inTurn = f => { const next = turn.then(f, f); turn = next.catch(() => {}); return next; };
export const begin = opts => inTurn(() => begin1(opts));
export const finish = opts => inTurn(() => finish1(opts));

/** Start a recording. Resolves to {since} (when it began) or {error}. Already recording: that recording is the one. */
async function begin1(opts = {}) {
  const l = last();
  if (l?.on) return {since: l.at};
  const t0 = Date.now();
  try { await (opts.press ?? press)(); } catch { return {error: 'The record shortcut could not be pressed. Allow the app that runs the dev server (Terminal) under System Settings, Privacy, Accessibility.'}; }
  const on = await until(() => { const x = last(); return !!x?.on && x.at >= t0 - 2000; }, opts.wait ?? 5000);
  return on ? {since: last().at} : {error: 'Scrawl did not start. Is Scrawl open, and is Option+Shift+S still its record shortcut?'};
}

/** Stop the recording, if one is running. The capture's text arrives later through state(since). */
async function finish1(opts = {}) {
  if (!last()?.on) return {ok: true};
  try { await (opts.press ?? press)(); } catch { return {error: 'The record shortcut could not be pressed.'}; }
  return await until(() => !last()?.on, opts.wait ?? 5000) ? {ok: true} : {error: 'Scrawl did not stop. Stop it from its own controls.'};
}
