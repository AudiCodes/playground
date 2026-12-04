#!/usr/bin/env node
// What the app does at run time for one interaction, on a build served on BASE (app.mjs) against a local backend:
// React renders per component (counted through the DevTools hook React calls on every commit, so it works on a
// production build; component names need a build made with --minify false), commits, main-thread CPU (Chrome's
// TaskDuration), Convex websocket frames sent and received, and for typing the time from each key to the next frame.
// Interactions:
//   type-short, type-long  20 keys typed into the chat box of the 12 and the 300 message whiteboard (seed.mjs)
//   stream                 a tutor answer of 200 pieces, 20 ms apart, from a stub served here in place of /ai/chat, into
//                          a new 12 message whiteboard (needs the CONVEX_SELF_HOSTED_* env of seed.mjs)
//   switch                 the sidebar, from the long whiteboard to the short one and back, 3 times
//   hide-long              Hide, then Show, on one answer of the 300 message whiteboard (one write and its undo)
//   idle                   10 s with the short whiteboard open and nothing done
//   heap                   the 300 message whiteboard's JS heap (after GC), DOM nodes and listeners, then again after
//                          10 more opens through the sidebar (not in the default set)
// The tutor is never called: every /ai/* request is answered by the stub on STUB_PORT, so the page's (fake) key goes nowhere.
// Usage: node scripts/perf/interact.mjs --profile <dir> [--runs 5] [--only type-short,stream] [--cpu 4] [--json] [--cpu-profile]
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {open, sleep} from './cdp.mjs';
import {BASE, CHAT_READY, ensureSignedIn, seedBoard} from './app.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const profile = arg('--profile');
if (!profile) { console.error('--profile <dir> is required'); process.exit(2); }
const runs = Number(arg('--runs', 5));
const cpu = Number(arg('--cpu', 1));
const only = arg('--only', 'type-short,type-long,stream,switch,idle').split(',');
const cpuProfile = process.argv.includes('--cpu-profile');
const boards = JSON.parse(readFileSync(join(profile, 'boards.json'), 'utf8'));
const API = process.env.PG_PERF_API ?? 'http://127.0.0.1:3511';
const STUB_PORT = Number(process.env.PG_PERF_STUB ?? 3521);
const PIECES = 200, PIECE_MS = 20;

// ---- the stub tutor: NDJSON deltas, then the reply stored the way the server stores it, then {done, id}
const ANSWER = Array.from({length: PIECES}, (_, i) => (i % 25 === 24 ? `$x_${i}$.\n\n` : i % 7 === 6 ? '**slope** ' : 'the loss falls ')).join('');
const pieces = ANSWER.match(new RegExp(`[^]{1,${Math.ceil(ANSWER.length / PIECES)}}`, 'g'));
let streamsServed = 0;
const stub = createServer(async (req, res) => {
  const cors = {'Access-Control-Allow-Origin': req.headers.origin ?? '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS'};
  if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
  let body = '';
  for await (const c of req) body += c;
  if (!req.url.startsWith('/ai/chat')) return res.writeHead(200, {...cors, 'Content-Type': 'application/json'}).end(req.url.startsWith('/ai/title') ? '{"title":"Perf"}' : '{"intent":null}');
  const {panelId} = JSON.parse(body);
  res.writeHead(200, {...cors, 'Content-Type': 'application/x-ndjson'});
  for (const delta of pieces) { res.write(JSON.stringify({delta}) + '\n'); await sleep(PIECE_MS); }
  const saved = await fetch(`${API}/api/mutation`, {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: req.headers.authorization},
    body: JSON.stringify({path: 'messages:add', args: {panelId, who: 'ai', text: ANSWER}, format: 'json'})}).then(r => r.json());
  streamsServed++;
  res.end(JSON.stringify({done: true, id: saved.value}) + '\n');
});
await new Promise(r => stub.listen(STUB_PORT, '127.0.0.1', r));

// ---- in the page: counts renders per component on every React commit
const HOOK = `(() => {
  const PERFORMED_WORK = 1, NAMED = new Set([0, 1, 11, 14, 15]);
  const name = f => { const t = f.type; const x = t && (t.type ?? t.render ?? t); return (x && (x.displayName || x.name)) || (t && (t.displayName || t.name)) || 'anon'; };
  const pg = window.__pgRenders = {on: false, commits: 0, by: {}, tops: {}};
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    renderers: new Map(), supportsFiber: true, isDisabled: false,
    inject(r) { const id = this.renderers.size + 1; this.renderers.set(id, r); return id; },
    checkDCE() {}, onScheduleFiberRoot() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, setStrictMode() {},
    onCommitFiberRoot(_, root) {
      if (pg.on) pg.commits++;
      // a fiber React rendered in this commit carries PerformedWork; the bit is cleared after counting, so a subtree React
      // skipped (its fibers kept from an earlier commit) is not counted again
      const stack = [root.current];
      let top = null;
      while (stack.length) {
        const f = stack.pop();
        if (f.flags & PERFORMED_WORK) { if (pg.on && NAMED.has(f.tag)) { const n = name(f); pg.by[n] = (pg.by[n] ?? 0) + 1; top ??= n; } f.flags &= ~PERFORMED_WORK; }
        if (f.sibling) stack.push(f.sibling);
        if (f.child) stack.push(f.child);
      }
      // what each commit started from: the first component it rendered, walking from the root
      if (pg.on) pg.tops[top ?? '(none)'] = (pg.tops[top ?? '(none)'] ?? 0) + 1;
    },
  };
  // the time from each key to the frame after it
  window.__pgKeys = [];
  addEventListener('keydown', e => { const t0 = e.timeStamp; requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = () => __pgKeys.push(performance.now() - t0); c.port2.postMessage(0); }); }, true);
})()`;

const p = await open({profile});
let frames = {sent: {}, received: 0, receivedBytes: 0};
p.on('Network.webSocketFrameSent', ({response}) => {
  try {
    const f = JSON.parse(response.payloadData);
    const t = f.type === 'Mutation' || f.type === 'Action' ? `${f.type} ${f.udfPath}` : f.type === 'ModifyQuerySet' ? `ModifyQuerySet +${f.modifications.filter(m => m.type === 'Add').length}/-${f.modifications.filter(m => m.type === 'Remove').length}` : f.type;
    frames.sent[t] = (frames.sent[t] ?? 0) + 1;
  } catch {}
});
p.on('Network.webSocketFrameReceived', ({response}) => { frames.received++; frames.receivedBytes += response.payloadData.length; });
p.on('Fetch.requestPaused', ({requestId, request}) => {
  const u = new URL(request.url);
  p.send('Fetch.continueRequest', {requestId, ...(u.pathname.startsWith('/ai/') && {url: `http://127.0.0.1:${STUB_PORT}${u.pathname}`})}).catch(() => {});
});
const metric = async () => Object.fromEntries((await p.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
const results = {};
let errors = 0;

async function measure(name, setup, act) {
  const rows = [];
  for (let i = 0; i < runs; i++) {
    try {
      await setup();
      await p.ev(`(__pgRenders.on = true, __pgRenders.commits = 0, __pgRenders.by = {}, __pgRenders.tops = {}, __pgKeys.length = 0, true)`);
      frames = {sent: {}, received: 0, receivedBytes: 0};
      const m0 = await metric();
      if (cpuProfile) { await p.send('Profiler.enable'); await p.send('Profiler.setSamplingInterval', {interval: 200}); await p.send('Profiler.start'); }
      const t0 = Date.now();
      const extra = (await act()) ?? {};
      const wall = Date.now() - t0;
      if (cpuProfile) hot(name, (await p.send('Profiler.stop')).profile);
      const m1 = await metric();
      const ws = frames;
      frames = {sent: {}, received: 0, receivedBytes: 0};
      const r = await p.ev(`(() => { __pgRenders.on = false; return {commits: __pgRenders.commits, by: __pgRenders.by, tops: __pgRenders.tops, keys: __pgKeys.slice()}; })()`);
      const renders = Object.values(r.by).reduce((a, b) => a + b, 0);
      const keys = r.keys.sort((a, b) => a - b);
      rows.push({wall, commits: r.commits, renders, by: r.by, tops: r.tops, cpuMs: Math.round((m1.TaskDuration - m0.TaskDuration) * 1000), scriptMs: Math.round((m1.ScriptDuration - m0.ScriptDuration) * 1000),
        layoutMs: Math.round(((m1.LayoutDuration - m0.LayoutDuration) + (m1.RecalcStyleDuration - m0.RecalcStyleDuration)) * 1000),
        keyMedian: keys.length ? +keys[Math.floor((keys.length - 1) / 2)].toFixed(1) : null, keyP90: keys.length ? +keys[Math.floor(keys.length * 0.9)].toFixed(1) : null,
        wsSent: ws.sent, wsReceived: ws.received, wsReceivedKB: +(ws.receivedBytes / 1024).toFixed(1), ...extra});
    } catch (e) { errors++; console.error(`${name} run ${i} failed: ${e.message}`); }
  }
  results[name] = rows;
}

// --cpu-profile (not for numbers you report: the profiler slows the page): the functions with the most self time, each
// with the two frames that called it
function hot(name, profile) {
  const byId = new Map(profile.nodes.map(n => [n.id, n])), parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const frame = id => { const f = byId.get(id)?.callFrame; return f ? `${f.functionName || '(anon)'}:${f.lineNumber}` : ''; };
  const self = new Map();
  profile.samples.forEach((id, i) => { const k = [id, parent.get(id), parent.get(parent.get(id))].map(frame).filter(Boolean).join(' < '); self.set(k, (self.get(k) ?? 0) + (profile.timeDeltas[i] ?? 0)); });
  console.error(`cpu profile, ${name}:`);
  for (const [k, us] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.error(`  ${String(Math.round(us / 1000)).padStart(6)} ms  ${k}`);
}

const openBoard = async (which) => {
  // (the old page answers until the new one commits: it is marked, so nothing is read off it)
  await p.ev(`(window.__pgOld = true)`).catch(() => {});
  await p.goto(`${BASE}/?at=loose%2F${boards[which]}`);
  await p.until(`(() => { if (window.__pgOld || !(${CHAT_READY})) return false; const m = document.querySelectorAll('.p-msg-ai'); return m.length && m[m.length - 1].textContent.includes(${JSON.stringify(boards[`${which}Last`])}); })()`, 30000, `${which} board`);
  await sleep(800);
};
const typeKeys = async (text, gap = 50) => {
  await p.ev(`(document.querySelector('.p-chat-row textarea').focus(), true)`);
  for (const ch of text) {
    await p.send('Input.dispatchKeyEvent', {type: 'keyDown', key: ch, text: ch, unmodifiedText: ch});
    await p.send('Input.dispatchKeyEvent', {type: 'keyUp', key: ch});
    await sleep(gap);
  }
};
const clearBox = () => p.ev(`(() => { const t = document.querySelector('.p-chat-row textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, ''); t.dispatchEvent(new Event('input', {bubbles: true})); return true; })()`);

try {
  await ensureSignedIn(p);
  const user = await p.ev(`localStorage.getItem('pg.user')`);
  // a key in this browser only, so the chat sends; every request that would use it is answered by the stub
  await p.ev(`(localStorage.setItem('pg.keys.${user}', JSON.stringify({provider: 'openrouter', keys: {openrouter: 'sk-or-perf-stub-not-a-key'}, models: {}})), true)`);
  await p.send('Page.addScriptToEvaluateOnNewDocument', {source: HOOK});
  await p.send('Performance.enable', {timeDomain: 'threadTicks'});
  await p.send('Fetch.enable', {patterns: [{urlPattern: '*/ai/*', requestStage: 'Request'}]});
  if (cpu > 1) await p.send('Emulation.setCPUThrottlingRate', {rate: cpu});

  if (only.includes('type-short')) await measure('type-short', async () => { await openBoard('short'); }, async () => { await typeKeys('what is a gradient? '); await sleep(400); await clearBox(); });
  if (only.includes('type-long')) await measure('type-long', async () => { await openBoard('long'); }, async () => { await typeKeys('what is a gradient? '); await sleep(400); await clearBox(); });
  // each run streams into a whiteboard of its own, seeded with 12 messages, so every run starts from the same thread
  if (only.includes('stream')) await measure('stream', async () => {
    const {boardId, last} = await seedBoard(p, 'stream', 12);
    Object.assign(boards, {stream: boardId, streamLast: last});
    await openBoard('stream'); await typeKeys('explain it', 0);
  }, async () => {
    const before = streamsServed;
    await p.send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r'});
    await p.send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13});
    const t0 = Date.now();
    while (streamsServed === before && Date.now() - t0 < 30000) await sleep(50);
    if (streamsServed === before) throw new Error('the stub never served the answer');
    await sleep(1500);
    // the answer is on screen, whole
    const shown = await p.ev(`(() => { const m = document.querySelectorAll('.p-msg-ai'); return m.length ? m[m.length - 1].textContent : ''; })()`);
    if (!shown.includes('the loss falls')) throw new Error('the streamed answer is not on screen');
    return {pieces: PIECES};
  });
  if (only.includes('switch')) await measure('switch', async () => { await openBoard('long'); }, async () => {
    const go = async which => {
      await p.ev(`(() => { const a = [...document.querySelectorAll('.p-side a.p-row')].find(a => a.href.includes(${JSON.stringify(boards[which])})); a.click(); return true; })()`);
      await p.until(`(() => { const m = document.querySelectorAll('.p-msg-ai'); return m.length && m[m.length - 1].textContent.includes(${JSON.stringify(boards[`${which}Last`])}) && ${CHAT_READY}; })()`, 30000, `switched to ${which}`);
    };
    for (let i = 0; i < 3; i++) { await go('short'); await go('long'); }
  });
  // one small write on a long whiteboard and its undo: what one change costs where the thread is long
  if (only.includes('hide-long')) await measure('hide-long', async () => { await openBoard('long'); }, async () => {
    await p.ev(`(document.querySelector('.p-msg-ai .p-msg-actions [aria-label=Hide]').click(), true)`);
    await p.until(`document.querySelector('.p-msg-hidden')`, 5000, 'hidden'); await sleep(1500);
    await p.ev(`(document.querySelector('.p-msg-show').click(), true)`);
    await p.until(`!document.querySelector('.p-msg-hidden')`, 5000, 'shown again'); await sleep(1500);
  });
  if (only.includes('idle')) await measure('idle', async () => { await openBoard('short'); }, async () => { await sleep(10000); });
  if (only.includes('heap')) {
    await openBoard('long');
    await p.send('HeapProfiler.collectGarbage');
    const h0 = (await p.send('Runtime.getHeapUsage')).usedSize, d0 = await p.send('Memory.getDOMCounters');
    // ten more opens by the sidebar, in the same page: what stays behind after them is a leak
    const go = async which => {
      await p.ev(`(() => { const a = [...document.querySelectorAll('.p-side a.p-row')].find(a => a.href.includes(${JSON.stringify(boards[which])})); a.click(); return true; })()`);
      await p.until(`(() => { const m = document.querySelectorAll('.p-msg-ai'); return m.length && m[m.length - 1].textContent.includes(${JSON.stringify(boards[`${which}Last`])}); })()`, 30000, which);
    };
    for (let i = 0; i < 5; i++) { await go('short'); await go('long'); }
    await sleep(1000);
    await p.send('HeapProfiler.collectGarbage');
    const h1 = (await p.send('Runtime.getHeapUsage')).usedSize, d1 = await p.send('Memory.getDOMCounters');
    results.heap = {longBoardHeapMB: +(h0 / 1048576).toFixed(1), domNodes: d0.nodes, listeners: d0.jsEventListeners,
      after10OpensHeapMB: +(h1 / 1048576).toFixed(1), after10OpensDomNodes: d1.nodes, after10OpensListeners: d1.jsEventListeners};
  }
} finally { await p.close(); stub.close(); }

const med = xs => { const s = xs.filter(x => x != null).sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const summary = {};
for (const [name, rows] of Object.entries(results)) {
  if (!Array.isArray(rows)) { summary[name] = rows; continue; }
  const by = {};
  for (const r of rows) for (const [k, v] of Object.entries(r.by)) (by[k] ??= []).push(v);
  const tops = {};
  for (const r of rows) for (const [k, v] of Object.entries(r.tops)) (tops[k] ??= []).push(v);
  const wsSent = {};
  for (const r of rows) for (const [k, v] of Object.entries(r.wsSent)) (wsSent[k] ??= []).push(v);
  summary[name] = {runs: rows.length, ...Object.fromEntries(['wall', 'commits', 'renders', 'cpuMs', 'scriptMs', 'layoutMs', 'keyMedian', 'keyP90', 'wsReceived', 'wsReceivedKB'].map(k => [k, {median: med(rows.map(r => r[k])), min: Math.min(...rows.map(r => r[k] ?? Infinity)), max: Math.max(...rows.map(r => r[k] ?? -Infinity))}])),
    wsSent: Object.fromEntries(Object.entries(wsSent).map(([k, v]) => [k, med(v.concat(Array(rows.length - v.length).fill(0)))])),
    commitsFrom: Object.entries(tops).map(([k, v]) => [k, med(v.concat(Array(rows.length - v.length).fill(0)))]).sort((a, b) => b[1] - a[1]).slice(0, 8),
    top: Object.entries(by).map(([k, v]) => [k, med(v.concat(Array(rows.length - v.length).fill(0)))]).sort((a, b) => b[1] - a[1]).slice(0, 15)};
}
if (process.argv.includes('--json')) console.log(JSON.stringify({cpu, runs, errors, summary}));
else {
  console.log(`interactions on ${BASE}, CPU ${cpu}x, ${runs} runs each, errors ${errors}, stub answers served ${streamsServed}`);
  for (const [name, s] of Object.entries(summary)) {
    if (!s.runs) { console.log(`\n${name}: ${JSON.stringify(s)}`); continue; }
    console.log(`\n${name} (${s.runs} runs, median [min-max])`);
    for (const k of ['wall', 'commits', 'renders', 'cpuMs', 'scriptMs', 'layoutMs', 'keyMedian', 'keyP90', 'wsReceived', 'wsReceivedKB']) if (s[k].median != null) console.log(`  ${k.padEnd(11)} ${String(s[k].median).padStart(7)}  [${s[k].min}-${s[k].max}]`);
    console.log(`  ws sent     ${JSON.stringify(s.wsSent)}`);
    console.log(`  commits start at: ${s.commitsFrom.map(([k, v]) => `${k} ${v}`).join(', ')}`);
    console.log(`  renders by component: ${s.top.map(([k, v]) => `${k} ${v}`).join(', ')}`);
  }
}
