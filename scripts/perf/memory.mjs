#!/usr/bin/env node
// Perf harness: the memory work a whiteboard costs, as the shell asks for it (src/proto/shell/memory.ts): /memory/extract
// on leaving the board, then /memory/curate when the extraction read messages. Run it against a THROWAWAY backend whose
// bridge records each claude call (claude-tee.mjs, PERF_TEE_DIR=--tee) on the stub (fake-claude.mjs): it prints what
// each step did and how many model calls and prompt bytes it cost. A step "turn" sends one tutor turn first.
//   node scripts/perf/memory.mjs --key <jwt.key> --seed <seed.json> --board <boardId> --panel <chat panel> --tee <dir> leave leave turn leave
import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {token, turn} from './turn.mjs';

const opt = {}, steps = [];
for (let a = process.argv.slice(2); a.length;) { const x = a.shift(); if (x.startsWith('--')) opt[x.slice(2)] = a.shift(); else steps.push(x); }
const site = opt.site ?? 'http://127.0.0.1:3532';
const seed = JSON.parse(readFileSync(opt.seed, 'utf8')), jwt = token(readFileSync(opt.key, 'utf8'), seed.userId, site, seed.sessionId);
const calls = () => { try { return readdirSync(opt.tee).filter(f => f.endsWith('.json')).sort(); } catch { return []; } };
const post = async (path, body) => {
  const r = await fetch(`${site}${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: `Bearer ${jwt}`, 'x-pg-provider': 'claude', 'x-pg-model': opt.model ?? 'claude-sonnet-5-5'}, body: JSON.stringify(body)});
  return {status: r.status, ...(await r.json())};
};
let total = 0, bytes = 0;
for (const step of steps) {
  const before = new Set(calls());
  const out = {step};
  if (step === 'turn') out.turn = (await turn({site, jwt, panel: opt.panel, msgs: [{who: 'me', text: 'perf harness turn'}]})).status;
  else if (step === 'leave') {
    out.extract = await post('/memory/extract', {boardId: opt.board});
    if (out.extract.messages) out.curate = await post('/memory/curate', {});
  } else throw new Error(`unknown step ${step}`);
  const made = calls().filter(f => !before.has(f)).map(f => JSON.parse(readFileSync(join(opt.tee, f), 'utf8')));
  const own = made.filter(m => !m.args.includes('--session-id') && !m.args.includes('--resume'));  // the tutor turn itself is not memory work
  out.modelCalls = own.length;
  out.promptKB = Math.round(own.reduce((n, m) => n + m.stdinBytes + (m.args[m.args.indexOf('--system-prompt') + 1] ?? '').length, 0) / 1024);
  total += own.length; bytes += out.promptKB;
  console.log(JSON.stringify(out));
}
console.log(JSON.stringify({memoryModelCalls: total, promptKB: bytes}));
