// Local only: lets the tutor see the learner's code in the VS Code panel, read-only.
// The board's rules name the panel in one line (convex/ai/boardContext.ts, type 'vscode') that says the code cannot be seen.
// On this Mac it can: withVscode() swaps that line for one that says where the code is, and adds the code itself:
//   - every editor with unsaved changes, untitled ones included, from the backups VS Code writes about a second after each edit
//   - the code files saved most recently (within a week) in the panel's folder
//   - the last commands run in the panel's terminal and what they printed, from the file the panel's own extension keeps
//     (local/vscode-terminal-look)
// Read fresh on every message. Nothing is written, nothing outside the panel's folder and VS Code's own backups is read.
import {closeSync, openSync, readdirSync, readFileSync, readSync, statSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename, join, resolve, sep} from 'node:path';
import {DIR} from './vscode-server.mjs';

export const LINE = /^- VS Code on the learner's Mac, folder (.+?)\. You cannot see the code or its terminal; ask them to paste code or errors$/m;
const TEXT = /\.(py|js|mjs|cjs|ts|tsx|jsx|html|css|c|h|cpp|hpp|java|go|rs|rb|sql|sh|r)$/i;  // code only: notes and data in the folder are not their work
const SKIP = new Set(['node_modules', '__pycache__', 'venv', 'env', 'dist', 'build']);
const SECRET = /(^\.|\.env|secret|credential|\.pem$|\.key$|id_rsa|token)/i;
const MAX_FILE = 12_000, MAX_ALL = 36_000, MAX_SAVED = 3, MAX_DEPTH = 3, MAX_SEEN = 2000, WEEK = 7 * 86_400_000;

/** Editors with unsaved changes: [{name, path?, text}]. A backup's first line is "<uri> <json>", the rest is the editor's text. */
export function unsaved(backups = join(DIR, 'vscode', 'User', 'Backups')) {
  const out = [];
  for (const ws of list(backups)) for (const scheme of list(join(backups, ws))) for (const f of list(join(backups, ws, scheme))) {
    let raw; try { const file = join(backups, ws, scheme, f); if (!statSync(file).isFile()) continue; raw = readFileSync(file, 'utf8'); } catch { continue; }
    const nl = raw.indexOf('\n'), uri = (nl < 0 ? raw : raw.slice(0, nl)).split(' ')[0];
    if (nl < 0 || !uri) continue;
    let path; try { if (!uri.startsWith('untitled:')) path = decodeURIComponent(new URL(uri).pathname); } catch { /* an odd uri: named as written */ }
    const name = uri.startsWith('untitled:') ? uri.slice(9) : path ? basename(path) : uri;
    if (SECRET.test(name)) continue;
    out.push({name, ...(path && {path}), text: raw.slice(nl + 1)});
  }
  return out;
}

/** The text files saved most recently under `folder`, newest first: [{name, path, text, at}]. Only inside the home folder. */
export function saved(folder, home = homedir(), max = MAX_SAVED, now = Date.now()) {
  const root = resolve(folder.replace(/^~(?=\/|$)/, home));
  if (!root.startsWith(resolve(home) + sep)) return [];
  const found = []; let seen = 0;
  const walk = (dir, depth) => {
    for (const name of list(dir)) {
      if (++seen > MAX_SEEN) return;
      if (SECRET.test(name) || SKIP.has(name)) continue;
      const p = join(dir, name); let st; try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) { if (depth < MAX_DEPTH) walk(p, depth + 1); }
      else if (st.isFile() && TEXT.test(name) && st.size <= 200_000 && now - st.mtimeMs < WEEK) found.push({name: p.slice(root.length + 1), path: p, at: st.mtimeMs});
    }
  };
  walk(root, 0);
  return found.sort((a, b) => b.at - a.at).slice(0, max).flatMap(f => { try { return [{...f, text: readFileSync(f.path, 'utf8')}]; } catch { return []; } });
}

/** What a terminal showed, as plain text: each line replayed the way the terminal drew it (\r, backspace, erase-line, cursor
 *  moves along the line), colours and every other code dropped. */
const TOKEN = /\x1b\[([0-9;?<=>]*)[ -/]*([@-~])|\x1b[0-9A-Za-z=>\\]|[\s\S]/g;
export function plain(raw) {
  const s = raw.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)?/g, '').replace(/\x1b[()*+][0-9A-Za-z]/g, '').replace(/\r\n/g, '\n');
  return s.split('\n').map(l => {
    const buf = []; let col = 0;
    for (const m of l.matchAll(TOKEN)) {
      if (m[2]) {
        const n = parseInt(m[1], 10) || 0;
        if (m[2] === 'K') { if (n === 2) buf.length = 0; else if (n === 1) { for (let i = 0; i < col && i < buf.length; i++) buf[i] = ' '; } else buf.length = Math.min(buf.length, col); }
        else if (m[2] === 'C') col += n || 1;
        else if (m[2] === 'D') col = Math.max(0, col - (n || 1));
        else if (m[2] === 'G') col = Math.max(0, (n || 1) - 1);
        continue;
      }
      const ch = m[0];
      if (ch.length > 1) continue;  // a two-character escape
      if (ch === '\r') col = 0;
      else if (ch === '\b') col = Math.max(0, col - 1);
      else if (ch === '\t' || ch >= ' ' && ch !== '\x7f') { if (col > 4000) continue; buf[col++] = ch; }
    }
    let out = ''; for (let i = 0; i < buf.length; i++) out += buf[i] ?? ' ';
    return out.trimEnd();
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// a net, not a guarantee: the commonest shapes of a secret are hidden before the terminal's text goes to the tutor
const HIDE = [
  [/\b([A-Za-z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD)[A-Za-z0-9_]*\s*[=:]\s*)\S+/gi, '$1[hidden]'],
  [/\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[bap]-[\w-]+|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]+)/g, '[hidden]'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END[^-]*-----|$)/g, '[hidden private key]'],
  [/((?:Authorization|Bearer)[:\s]+(?:Bearer\s+)?)[\w.~+/=-]{12,}/gi, '$1[hidden]'],
];
export const redact = text => HIDE.reduce((t, [re, to]) => t.replace(re, to), text);

/** The last commands run in the panel's terminal, oldest first: [{cmd, cwd, at, out, exit?, running}]. The file is one JSON
 *  object per line (local/vscode-terminal-look/extension.js); output is matched to its command by id, so two terminals at once
 *  never mix, and a line a command printed can never pass for a command. */
export function terminal(file = join(DIR, 'vscode', 'terminal.log'), max = MAX_RUNS) {
  let raw;
  try {
    const size = statSync(file).size, len = Math.min(size, TERM_TAIL), buf = Buffer.alloc(len), fd = openSync(file, 'r');
    try { readSync(fd, buf, 0, len, size - len); } finally { closeSync(fd); }
    raw = buf.toString('utf8');
    if (size > len) raw = raw.slice(raw.indexOf('\n') + 1);  // the first line is cut off
  } catch { return []; }
  const runs = new Map();
  for (const line of raw.split('\n')) {
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (typeof o?.id !== 'string') continue;
    if (typeof o.cmd === 'string') { if (o.cmd.trim()) runs.set(o.id, {cmd: o.cmd.trim(), cwd: typeof o.cwd === 'string' ? o.cwd : '', at: Number(o.at) || 0, raw: '', running: true}); continue; }
    const r = runs.get(o.id);
    if (!r) continue;  // its start was cut away with the old end of the file
    if (typeof o.o === 'string') r.raw += (o.gap ? '\n(… output left out here …)\n' : '') + o.o;
    else if ('exit' in o) { r.running = false; if (typeof o.exit === 'number') r.exit = o.exit; }
  }
  // the first version of the extension wrote "\n\x1e{start}\n<output>\n\x1f{end}\n"; a window that loaded it keeps writing
  // that way until it is reloaded, so those records are read too
  for (const piece of raw.split('\n\x1e').slice(1)) {
    const nl = piece.indexOf('\n'); let head;
    try { head = JSON.parse(nl < 0 ? piece : piece.slice(0, nl)); } catch { continue; }
    if (typeof head?.cmd !== 'string' || !head.cmd.trim() || typeof head.id === 'string') continue;
    let body = nl < 0 ? '' : piece.slice(nl + 1), exit, running = true;
    const end = body.search(/\n\x1f\{/), next = body.search(/\n\{"id":"/);
    if (end >= 0) { try { const e = JSON.parse(body.slice(end + 2).split('\n')[0]).exit; running = false; if (typeof e === 'number') exit = e; } catch { /* a torn ending */ } body = body.slice(0, end); }
    else if (next >= 0) body = body.slice(0, next);
    runs.set(`old-${head.at}-${head.id}`, {cmd: head.cmd.trim(), cwd: typeof head.cwd === 'string' ? head.cwd : '', at: Number(head.at) || 0, raw: body, running, ...(exit !== undefined && {exit})});
  }
  const all = [...runs.values()].sort((a, b) => a.at - b.at).slice(-max);
  return all.map(({raw: body, ...r}, i) => {
    let out = redact(plain(body.length > 60_000 ? `${body.slice(0, 20_000)}\n(… output left out here …)\n${body.slice(-40_000)}` : body));
    if (out.length > MAX_RUN_OUT) out = `${out.slice(0, 800)}\n(… ${out.length - MAX_RUN_OUT} characters of output left out …)\n${out.slice(-(MAX_RUN_OUT - 800))}`;
    // only the newest command can still be running: an older one with no ending lost it (its window closed)
    return {...r, cmd: redact(r.cmd), out, running: r.running && i === all.length - 1};
  });
}

const MAX_TERM = 8_000, MAX_RUN_OUT = 3_000, MAX_RUNS = 12, TERM_TAIL = 400_000;
const list = dir => { try { return readdirSync(dir).sort(); } catch { return []; } };
const numbered = text => { const lines = text.replace(/\n$/, '').split('\n'), w = String(lines.length).length; return lines.map((l, i) => `${String(i + 1).padStart(w)}  ${l}`).join('\n'); };
const ago = (at, now) => { const m = Math.round((now - at) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };

/** The rules with the VS Code panel's code in them. Unchanged when the rules name no VS Code panel. */
export function withVscode(system, {backups, home, term, now = Date.now()} = {}) {
  const hit = typeof system === 'string' ? system.match(LINE) : null;
  if (!hit) return system;
  const open = unsaved(backups), dirty = new Set(open.map(f => f.path).filter(Boolean));
  const files = [...open.map(f => ({...f, label: `${f.name} (open, not saved yet)`})),
    ...saved(hit[1], home).filter(f => !dirty.has(f.path)).map(f => ({...f, label: `${f.name} (saved ${ago(f.at, now)})`}))];
  let room = MAX_ALL;
  const parts = [];
  for (const f of files) {
    if (room <= 0) break;
    const cut = f.text.length > Math.min(MAX_FILE, room), text = f.text.slice(0, Math.min(MAX_FILE, room));
    room -= text.length;
    parts.push(`=== ${f.label} ===\n${text.trim() ? numbered(text) : '(empty)'}${cut ? '\n(cut here: the file is longer)' : ''}`);
  }
  // the terminal: newest commands kept, oldest dropped, when they do not all fit
  const runs = terminal(term).filter(r => now - r.at < WEEK), shownRuns = [];
  let termRoom = MAX_TERM;
  for (const r of runs.reverse()) {
    const text = `$ ${r.cmd}   (${ago(r.at, now)}${r.cwd ? `, in ${r.cwd.replace(home ?? homedir(), '~')}` : ''}${r.running ? ', still running' : r.exit != null ? `, exit code ${r.exit}` : ''})\n${r.out || '(printed nothing)'}`;
    if (text.length > termRoom) break;
    termRoom -= text.length; shownRuns.unshift(text);
  }
  const termBlock = shownRuns.length ? `\n\n<vscode-terminal>\n${shownRuns.join('\n\n')}\n</vscode-terminal>` : '';
  const termLine = shownRuns.length
    ? 'You CAN also see their terminal: the last commands they ran and what each printed are in the <vscode-terminal> block, newest last. When they say it errored or ask what the output means, read it there; never ask them to paste it'
    : 'Their terminal shows you nothing yet (no command has been run in it since it was connected); if they mention an error, ask them to run it again or paste it';
  const line = parts.length
    ? `- VS Code on the learner's Mac, folder ${hit[1]}. You CAN see their code: it is in the <vscode> block at the end of these rules, read from their Mac as this message was sent, with line numbers matching their editor. When they ask you to check their work, read it there and answer about it directly; never ask them to paste code. ${termLine}`
    : `- VS Code on the learner's Mac, folder ${hit[1]}. It has no unsaved editor and no saved code file yet, so there is no code to read. ${termLine}`;
  return system.replace(LINE, () => line) + (parts.length ? `\n\n<vscode>\n${parts.join('\n\n')}\n</vscode>` : '') + termBlock;
}
