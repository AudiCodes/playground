// Runs inside the Playground VS Code panel. Each command run in its terminal, and what it printed, is appended to one file
// that the tutor reads (local/vscode-look.mjs). It uses VS Code's shell integration, so the terminal itself is left exactly
// as it is: nothing wraps the shell. The file is kept short: when it passes MAX it is cut back to its newest KEEP.
const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');

const FILE = path.join(process.env.PG_BRIDGE_DIR || path.join(os.homedir(), '.playground-local'), 'vscode', 'terminal.log');
const MAX = 1_000_000, KEEP = 200_000, MAX_RUN = 100_000, TAIL = 20_000;

// The file is one JSON object per line, so nothing a command prints can pass for a line of ours:
//   {id, at, cmd, cwd, terminal}   a command started        {id, o}   some of what it printed        {id, exit}   it ended
function add(o) {
  try {
    fs.appendFileSync(FILE, JSON.stringify(o) + '\n', {mode: 0o600});
    if (fs.statSync(FILE).size > MAX) { const all = fs.readFileSync(FILE); fs.writeFileSync(FILE, all.subarray(all.length - KEEP), {mode: 0o600}); }
  } catch { /* the folder is gone or full: the terminal must never notice */ }
}

function activate(context) {
  if (!vscode.window.onDidStartTerminalShellExecution) return;
  const born = Date.now().toString(36);  // ids stay unique across reloads of this window and across windows
  let n = 0;
  const ids = new WeakMap(), tails = new Map();
  context.subscriptions.push(vscode.window.onDidStartTerminalShellExecution(async e => {
    const id = `${born}-${process.pid}-${++n}`; ids.set(e.execution, id);
    add({id, at: Date.now(), cmd: e.execution.commandLine.value, cwd: e.execution.cwd ? e.execution.cwd.fsPath : '', terminal: e.terminal.name});
    // a command that prints without end: its first MAX_RUN characters are written as they come, then only its newest TAIL are kept
    let room = MAX_RUN, tail = '';
    try {
      for await (const chunk of e.execution.read()) {
        if (room > 0) { add({id, o: chunk.slice(0, room)}); room -= chunk.length; if (room < 0) tail = chunk.slice(room); }
        else tail = (tail + chunk).slice(-TAIL);
        if (tail) tails.set(id, tail);
      }
    } catch { /* the terminal closed mid-command */ }
  }));
  context.subscriptions.push(vscode.window.onDidEndTerminalShellExecution(e => {
    const id = ids.get(e.execution), tail = tails.get(id);
    if (tail) { add({id, gap: true, o: tail}); tails.delete(id); }
    add({id, exit: e.exitCode ?? null});
  }));
}

module.exports = {activate, deactivate() {}};
