// Is the page in the app's window really this repo's dev server? The window loads http://localhost:5173, and "something
// answers there and looks like Playground" is not proof: another program could hold that port. Before the shell makes a
// sign-in code for the page, it looks at which processes listen on the port (lsof) and requires every one of them to be
// running from this repo, on each loopback address that answers. Only fixed arguments and numbers ever reach lsof.
const {execFile} = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');

const LSOF = '/usr/sbin/lsof';

/** lsof -F output for listening sockets, as [{pid, type, name}] (type is IPv4 or IPv6; name is like "[::1]:5173" or "*:5173"). */
function parseListeners(out) {
  const rows = [];
  let pid = null, cur = null;
  for (const line of String(out).split('\n')) {
    const k = line[0], v = line.slice(1);
    if (k === 'p') { pid = /^\d+$/.test(v) ? Number(v) : null; cur = null; }
    else if (k === 'f') { cur = pid === null ? null : {pid, type: '', name: ''}; if (cur) rows.push(cur); }
    else if (cur && k === 't') cur.type = v;
    else if (cur && k === 'n') cur.name = v;
  }
  return rows.filter(r => (r.type === 'IPv4' || r.type === 'IPv6') && r.name);
}

/** The working directory in `lsof -a -p PID -d cwd -Fn` output, or null. */
function parseCwd(out) {
  let cwd = false;
  for (const line of String(out).split('\n')) {
    if (line === 'fcwd') cwd = true;
    else if (line[0] === 'f') cwd = false;
    else if (cwd && line[0] === 'n' && line[1] === '/') return line.slice(1);
  }
  return null;
}

const real = p => { try { return fs.realpathSync(p); } catch { return null; } };

/** The decision, apart from the system: every visible listener runs from the repo, and each loopback address that
 *  answers is one of theirs (a listener on the IPv6 wildcard also serves IPv4). `ok` false comes with a plain reason. */
function decide({listeners, cwds, repo, answering}) {
  if (!repo) return {ok: false, why: 'this copy of Playground could not be located'};
  if (!listeners.length) return {ok: false, why: 'it could not see which program holds the app port'};
  for (const l of listeners) if (cwds[l.pid] !== repo) return {ok: false, why: 'the app port is held by a program that is not running from this copy of Playground'};
  const v6 = listeners.some(l => l.type === 'IPv6');
  const v4 = listeners.some(l => l.type === 'IPv4' || (l.type === 'IPv6' && l.name.startsWith('*:')));
  if ((answering.v6 && !v6) || (answering.v4 && !v4)) return {ok: false, why: 'another program is also answering on the app port'};
  return {ok: true};
}

const run = args => new Promise(done => execFile(LSOF, args, {timeout: 4000, encoding: 'utf8', maxBuffer: 400_000}, (_err, out) => done(out || '')));  // lsof exits 1 when it finds nothing

function tcpUp(host, port, timeout = 800) {
  return new Promise(done => {
    const s = net.connect({host, port});
    const end = ok => { s.destroy(); done(ok); };
    s.setTimeout(timeout, () => end(false));
    s.on('connect', () => end(true));
    s.on('error', () => end(false));
  });
}

/** Whether the dev server on `port` is this repo's. Never throws. */
async function devServerIsOurs({port, repo, exec = run, up = tcpUp}) {
  try {
    if (!Number.isInteger(port) || port < 1 || port > 65535) return {ok: false, why: 'the app port is not known'};
    const listeners = parseListeners(await exec(['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-FpPtn']));
    const cwds = {};
    for (const pid of new Set(listeners.map(l => l.pid))) cwds[pid] = real(parseCwd(await exec(['-a', '-p', String(pid), '-d', 'cwd', '-Fn'])) ?? '');
    const [v4, v6] = await Promise.all([up('127.0.0.1', port), up('::1', port)]);
    return decide({listeners, cwds, repo: real(repo), answering: {v4, v6}});
  } catch { return {ok: false, why: 'the check of the app port failed'}; }
}

module.exports = {parseListeners, parseCwd, decide, devServerIsOurs};
