#!/usr/bin/env node
// Perf harness: a minute of a learner's normal session against a THROWAWAY backend, and what it cost Convex.
// It holds the subscriptions the shell holds with one whiteboard open (src/proto/shell/App.tsx, BoardHost, MapPanel),
// then plays a video on that board for a minute (six 10 s saves, tick.mjs) with one tutor turn in the middle (on the
// stub bridge), while `npx convex logs` records every function run. Prints, per function: runs, documents and bytes
// read, bytes returned and run time, and the totals; --json writes them as one object.
//   CONVEX_SELF_HOSTED_URL=... CONVEX_SELF_HOSTED_ADMIN_KEY=... node scripts/perf/session.mjs --key <jwt.key> --seed <seed.json> \
//     --board <boardId> --panel <chat panel id> [--ticks 6] [--json]
import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {ConvexClient} from 'convex/browser';
import {anyApi} from 'convex/server';
import {tick} from './tick.mjs';
import {token, turn} from './turn.mjs';

const opt = {};
for (let a = process.argv.slice(2); a.length;) { const k = a.shift().slice(2); opt[k] = a[0] && !a[0].startsWith('--') ? a.shift() : true; }
const url = process.env.CONVEX_SELF_HOSTED_URL, site = opt.site ?? 'http://127.0.0.1:3532';
const seed = JSON.parse(readFileSync(opt.seed, 'utf8')), jwt = token(readFileSync(opt.key, 'utf8'), seed.userId, site, seed.sessionId);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const logs = spawn('npx', ['convex', 'logs', '--success', '--jsonl'], {stdio: ['ignore', 'pipe', 'ignore']});
const runs = [];
let buf = '';
logs.stdout.on('data', d => {
  buf += d;
  for (let nl; (nl = buf.indexOf('\n')) >= 0; buf = buf.slice(nl + 1)) {
    try { const e = JSON.parse(buf.slice(0, nl)); if (e.kind === 'Completion') runs.push(e); } catch { /* the banner */ }
  }
});
await sleep(3000);  // the log stream is open before anything runs
const started = Date.now() / 1000;

const client = new ConvexClient(url);
client.setAuth(async () => jwt);
const subs = [['subjects:list'], ['whiteboards:listLoose'], ['tests:list'], ['mocks:list'], ['profiles:get'], ['groups:list'], ['notes:list'], ['memory/graphView:all'],
  ['maps:whereOf', {boardId: opt.board}], ['whiteboards:get', {id: opt.board}], ['maps:get', {boardId: opt.board}]];
const ref = name => name.split(/[:/]/).reduce((a, k) => a[k], anyApi);
let errors = 0, board;
await Promise.all(subs.map(([name, args = {}]) => new Promise(done => {
  let first = true;
  client.onUpdate(ref(name), args, v => { if (name === 'whiteboards:get') board = v; if (first) { first = false; done(); } }, () => { errors++; if (first) { first = false; done(); } });
})));
const ticks = Number(opt.ticks ?? 6);
for (let i = 0; i < ticks; i++) {
  await tick({url, jwt, board: opt.board, got: board});
  if (i === Math.floor(ticks / 2)) { const t = await turn({site, jwt, panel: opt.panel, msgs: [{who: 'me', text: 'perf harness turn'}]}); if (t.status !== 200 || t.error) errors++; }
  await sleep(1000);
}
await sleep(3000);  // the last re-runs and their log lines land
await client.close();
logs.kill();

const mine = runs.filter(e => e.timestamp >= started);
const by = new Map();
for (const e of mine) {
  const k = e.identifier, s = by.get(k) ?? {fn: k, runs: 0, docs: 0, readKB: 0, returnKB: 0, ms: 0, failed: 0};
  const u = e.usageStats ?? {};
  Object.assign(s, {runs: s.runs + 1, docs: s.docs + (u.databaseReadDocuments ?? 0), readKB: s.readKB + (u.databaseReadBytes ?? 0) / 1024,
    returnKB: s.returnKB + (e.returnBytes ?? 0) / 1024, ms: s.ms + (e.executionTime ?? 0) * 1000, failed: s.failed + (e.error ? 1 : 0)});
  by.set(k, s);
}
const rows = [...by.values()].sort((a, b) => b.readKB - a.readKB).map(s => ({...s, readKB: Math.round(s.readKB), returnKB: Math.round(s.returnKB), ms: Math.round(s.ms)}));
const total = rows.reduce((t, s) => ({runs: t.runs + s.runs, docs: t.docs + s.docs, readKB: t.readKB + s.readKB, returnKB: t.returnKB + s.returnKB, ms: t.ms + s.ms, failed: t.failed + s.failed}), {runs: 0, docs: 0, readKB: 0, returnKB: 0, ms: 0, failed: 0});
if (opt.json) console.log(JSON.stringify({ticks, errors, total, rows}));
else {
  for (const s of rows) console.log(`${s.fn.padEnd(34)} runs ${String(s.runs).padStart(3)}  docs ${String(s.docs).padStart(6)}  read ${String(s.readKB).padStart(6)} KB  ret ${String(s.returnKB).padStart(5)} KB  ${String(s.ms).padStart(5)} ms${s.failed ? `  FAILED ${s.failed}` : ''}`);
  console.log(`TOTAL runs ${total.runs} docs ${total.docs} read ${total.readKB} KB returned ${total.returnKB} KB time ${total.ms} ms; harness errors ${errors}`);
}
process.exit(0);
