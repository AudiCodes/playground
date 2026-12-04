#!/usr/bin/env node
// Page load of the app shell on a production build (vite preview) against a local backend, signed in.
// Per run: first contentful paint, the sidebar drawn (shell), the whiteboard's chat drawn to its last message with the
// box a learner types into (chat), the JS heap
// after the chat is up (after a forced GC), and the bytes and requests the load moved. Cold runs clear the HTTP cache first; each warm run
// is a second load in the same browser right after a cold one. Runs alternate cold, warm.
// The page opened is a seeded whiteboard (seed.mjs): --board short (12 messages, the default) or long (300).
// Usage: node scripts/perf/load.mjs --profile <dir> [--board short|long] [--runs 7] [--throttle] [--json]
//   --throttle: 4x CPU slowdown and a 10 Mbit/s, 40 ms network (a mid laptop on a decent connection)
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {open, sleep} from './cdp.mjs';
import {BASE, SHELL, CHAT_READY, ensureSignedIn} from './app.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const profile = arg('--profile');
if (!profile) { console.error('--profile <dir> is required (a Chrome profile this script may sign in)'); process.exit(2); }
const runs = Number(arg('--runs', 7));
const throttle = process.argv.includes('--throttle');
const which = arg('--board', 'short');
const board = JSON.parse(readFileSync(join(profile, 'boards.json'), 'utf8'))[which];
const URL_ = `${BASE}/?at=loose%2F${board}`;
const last = JSON.parse(readFileSync(join(profile, 'boards.json'), 'utf8'))[`${which}Last`];

// records, in page time, when the shell and the chat first appear (a MutationObserver, so polling adds no delay)
const MARKS = `(() => {
  window.__pg = {};
  const check = () => {
    if (!window.__pg.shell && ${SHELL}) window.__pg.shell = performance.now();
    if (!window.__pg.chat && ${CHAT_READY}) { const m = document.querySelectorAll('.p-msg-ai'); if (m.length && m[m.length - 1].textContent.includes(${JSON.stringify(last)})) window.__pg.chat = performance.now(); }
    return window.__pg.shell && window.__pg.chat;
  };
  const start = () => { if (check()) return; const mo = new MutationObserver(() => { if (check()) mo.disconnect(); }); mo.observe(document, {subtree: true, childList: true, attributes: true}); };
  if (document.readyState === 'loading') document.addEventListener('readystatechange', start, {once: true}); else start();
})()`;

async function loadOnce(p) {
  await p.ev(`(window.__pgOld = true)`).catch(() => {});
  await p.goto(URL_);
  await p.until('!window.__pgOld && window.__pg && window.__pg.chat', 60000, 'chat ready');
  await sleep(300);
  await p.send('HeapProfiler.collectGarbage');
  const heapMB = +((await p.send('Runtime.getHeapUsage')).usedSize / 1048576).toFixed(1);
  return {heapMB, ...(await p.ev(`(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const res = performance.getEntriesByType('resource');
    const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null;
    const own = res.filter(r => r.name.startsWith(location.origin));
    return {fcp, dcl: nav.domContentLoadedEventEnd, shell: __pg.shell, chat: __pg.chat,
      requests: own.length + 1, transferKB: +((own.reduce((a, r) => a + r.transferSize, 0) + nav.transferSize) / 1024).toFixed(1),
      jsKB: +(own.filter(r => r.name.endsWith('.js')).reduce((a, r) => a + r.decodedBodySize, 0) / 1024).toFixed(1)};
  })()`))};
}

const p = await open({profile});
const out = {cold: [], warm: []};
let errors = 0;
try {
  await ensureSignedIn(p);
  await p.goto(URL_);
  await p.until(CHAT_READY, 20000, `the ${which} whiteboard's chat`);
  await p.send('Page.addScriptToEvaluateOnNewDocument', {source: MARKS});
  if (throttle) {
    await p.send('Emulation.setCPUThrottlingRate', {rate: 4});
    await p.send('Network.emulateNetworkConditions', {offline: false, latency: 40, downloadThroughput: 10e6 / 8, uploadThroughput: 5e6 / 8});
  }
  for (let i = 0; i < runs; i++) {
    await p.send('Network.clearBrowserCache');
    try { out.cold.push(await loadOnce(p)); } catch (e) { errors++; console.error('cold run failed:', e.message); }
    try { out.warm.push(await loadOnce(p)); } catch (e) { errors++; console.error('warm run failed:', e.message); }
  }
} finally { await p.close(); }

const median = xs => { const s = xs.filter(x => x != null).sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const stat = (rows, k) => { const xs = rows.map(r => r[k]).filter(x => x != null); return {median: median(xs), min: Math.min(...xs), max: Math.max(...xs)}; };
const KEYS = ['fcp', 'shell', 'chat', 'dcl', 'heapMB', 'requests', 'transferKB', 'jsKB'];
const summary = Object.fromEntries(['cold', 'warm'].map(k => [k, Object.fromEntries(KEYS.map(m => [m, stat(out[k], m)]))]));
if (process.argv.includes('--json')) console.log(JSON.stringify({throttle, runs, errors, summary, raw: out}));
else {
  console.log(`load ${which} board ${throttle ? '(throttled: CPU 4x, 10 Mbit/s, 40 ms)' : '(unthrottled)'}: ${runs} cold + ${runs} warm, errors ${errors}, pages loaded ${out.cold.length + out.warm.length}`);
  for (const k of ['cold', 'warm']) for (const m of KEYS) {
    const s = summary[k][m];
    console.log(`  ${k.padEnd(5)} ${m.padEnd(11)} median ${String(Math.round(s.median * 10) / 10).padStart(8)}   range ${Math.round(s.min * 10) / 10} to ${Math.round(s.max * 10) / 10}`);
  }
}
