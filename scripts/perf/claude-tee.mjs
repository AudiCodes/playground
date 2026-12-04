#!/usr/bin/env node
// Perf harness: stands in for `claude` (the bridge's CLAUDE_BIN) and runs the real one, unchanged, while it writes one
// JSON file per call into PERF_TEE_DIR: the arguments (the system prompt included), the stdin size, and every stdout
// line with the milliseconds since spawn. scripts/perf/timeline.mjs reads these files into a per-turn timeline, and
// scripts/perf/fake-claude.mjs replays one without the model.
//   CLAUDE_BIN=scripts/perf/claude-tee.mjs PERF_TEE_DIR=/tmp/tee node local/claude-bridge.mjs
import {spawn} from 'node:child_process';
import {mkdirSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';

const real = process.env.PERF_REAL_CLAUDE ?? join(homedir(), '.local/bin/claude');
const dir = process.env.PERF_TEE_DIR ?? '/tmp/claude-tee';
mkdirSync(dir, {recursive: true});
const t0 = performance.now(), ms = () => Math.round(performance.now() - t0);
const rec = {at: new Date().toISOString(), cwd: process.cwd(), args: process.argv.slice(2), stdinBytes: 0, lines: [], stderr: ''};
const child = spawn(real, rec.args, {stdio: ['pipe', 'pipe', 'pipe']});
let buf = '';
child.stdout.setEncoding('utf8');
child.stdout.on('data', d => {
  process.stdout.write(d);
  buf += d;
  for (let nl; (nl = buf.indexOf('\n')) >= 0; buf = buf.slice(nl + 1)) rec.lines.push({ms: ms(), line: buf.slice(0, nl)});
});
child.stderr.on('data', d => { process.stderr.write(d); rec.stderr = (rec.stderr + d).slice(-4000); });
process.stdin.on('data', d => { rec.stdinBytes += d.length; child.stdin.write(d); });
process.stdin.on('end', () => child.stdin.end());
const save = () => writeFileSync(join(dir, `${rec.at.replace(/[:.]/g, '-')}-${process.pid}.json`), JSON.stringify(rec));
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { rec.killed = sig; rec.closeMs = ms(); save(); child.kill(sig); process.exit(143); });
child.on('close', code => { if (buf) rec.lines.push({ms: ms(), line: buf}); rec.exit = code; rec.closeMs = ms(); save(); process.exit(code ?? 1); });
