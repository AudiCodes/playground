// A web page as a PDF, so an article opens in the same reader as a paper (convex/docs.ts asks). Headless Chrome loads the
// page, the article is lifted out of it (no menus, sidebars or banners) and set as a plain page of text, and that is printed.
// A page with no article to find is printed as it is. Chrome runs with its own throwaway profile; nothing of the owner's
// browser is read or touched.
import {spawn} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const CHROME = process.env.PG_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PRIVATE = /^(localhost|.*\.local|.*\.localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const privateIp = ip => !ip || PRIVATE.test(ip) || /^(::1|f[cd]|fe80|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/i.test(ip);

export const publicUrl = s => {
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) && u.hostname.includes('.') && !u.hostname.endsWith('.') && !PRIVATE.test(u.hostname) ? u.href : null; } catch { return null; }
};

// runs in the page: replaces it with its article alone. True when one was found.
const READER = `(() => {
  const words = el => (el.innerText || '').trim().length;
  const paras = el => [...el.querySelectorAll('p')].reduce((n, p) => n + (p.innerText || '').trim().length, 0);
  const named = [...document.querySelectorAll('article, [role="main"], main, [itemprop="articleBody"]')].sort((a, b) => paras(b) - paras(a))[0];
  let best = named && paras(named) > 600 ? named : null;
  if (!best) {
    let top = 0;
    for (const el of document.querySelectorAll('div, section, td')) {
      const own = [...el.children].filter(c => c.tagName === 'P').reduce((n, p) => n + (p.innerText || '').trim().length, 0);
      if (own > top) { top = own; best = el; }
    }
    if (top < 600) return false;
  }
  const title = (best.querySelector('h1')?.innerText || document.title.split(/ [|\u2013\u2014-] /)[0] || document.querySelector('h1')?.innerText || '').trim();
  const body = best.cloneNode(true);
  body.querySelectorAll('script, style, noscript, nav, aside, footer, form, iframe, button, input, select, dialog, [aria-hidden="true"], [hidden]').forEach(x => x.remove());
  body.querySelectorAll('*').forEach(x => {
    const c = (typeof x.className === 'string' ? x.className : '') + ' ' + (x.id || '');
    if (/interlanguage|editsection/i.test(c)) return x.remove();
    if (/(^|[\\s_-])(share|sharing|social|comments?|related|newsletter|subscribe|promo|advert|ad|sidebar|cookie|popup|modal|breadcrumbs?|editsection|interlanguage|dropdown|menu|toc|navbox|noprint)([\\s_-]|$)/i.test(c) && (x.innerText || '').length < 1500) return x.remove();
    x.removeAttribute('style'); x.removeAttribute('class'); x.removeAttribute('width'); x.removeAttribute('height');
  });
  body.querySelectorAll('img').forEach(i => { const s = i.currentSrc || i.getAttribute('data-src') || i.src; if (s) i.src = s; i.removeAttribute('srcset'); i.removeAttribute('loading'); });
  if (title && body.querySelector('h1')?.innerText.trim() === title) body.querySelector('h1').remove();
  const css = 'html{background:#fff}body{margin:0;font:11.5pt/1.55 Georgia,"Times New Roman",serif;color:#111;overflow-wrap:break-word}h1{font-size:21pt;line-height:1.2;margin:0 0 6pt}h2{font-size:15pt;margin:18pt 0 6pt}h3,h4{font-size:12.5pt;margin:14pt 0 4pt}.src{font:9pt/1.4 -apple-system,Helvetica,sans-serif;color:#666;margin:0 0 18pt}p{margin:0 0 9pt}img,video,svg,figure{max-width:100%;height:auto}figure{margin:12pt 0}figcaption{font-size:9.5pt;color:#555}pre{white-space:pre-wrap;font-size:9.5pt;background:#f4f4f4;padding:8pt}code{font-size:.9em}table{border-collapse:collapse;max-width:100%;font-size:9.5pt}td,th{border:1px solid #ccc;padding:3pt 5pt;vertical-align:top}blockquote{margin:9pt 0 9pt 14pt;padding-left:10pt;border-left:2px solid #bbb;color:#333}a{color:inherit}';
  document.head.innerHTML = '<meta charset="utf-8"><title></title><style>' + css + '</style>';
  document.title = title;
  document.body.removeAttribute('class'); document.body.removeAttribute('style'); document.documentElement.removeAttribute('class'); document.documentElement.removeAttribute('style');
  document.body.innerHTML = '';
  const h = document.createElement('h1'); h.textContent = title;
  const s = document.createElement('p'); s.className = 'src'; s.textContent = location.hostname.replace(/^www\\./, '') + location.pathname;
  document.body.append(h, s, body);
  return words(body) > 600;
})()`;

async function cdp(wsUrl, on) {
  const ws = new WebSocket(wsUrl), waits = new Map(), events = [];
  let n = 0;
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('Chrome did not answer.')); });
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && waits.has(m.id)) { const w = waits.get(m.id); waits.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); }
    else if (m.method) { events.push(m); on?.(m); }
  };
  ws.onclose = () => { for (const w of waits.values()) w.no(new Error('Chrome went away.')); waits.clear(); };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { const id = ++n; waits.set(id, {ok, no}); ws.send(JSON.stringify({id, method, params, ...(sessionId && {sessionId})})); });
  const saw = async (method, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (events.some(e => e.method === method)) return true; await sleep(100); } return false; };
  return {send, saw, events, close: () => ws.close()};
}

// one page at a time: each print is a whole Chrome
let line = Promise.resolve();
export function printPdf(url, ms = 50_000) {
  const run = line.then(() => printOne(url, ms));
  line = run.catch(() => null);
  return run;
}

async function printOne(url, ms) {
  if (!existsSync(CHROME)) throw new Error('Chrome is not installed.');
  const dir = mkdtempSync(join(tmpdir(), 'pg-print-'));
  const p = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--mute-audio', `--user-data-dir=${dir}`, '--remote-debugging-port=0', '--window-size=1000,1300', 'about:blank'], {stdio: 'ignore'});
  let stop;
  const late = new Promise((_, no) => { stop = setTimeout(() => { p.kill('SIGKILL'); no(new Error('The page took too long.')); }, ms); });
  late.catch(() => null);
  const work = async () => {
    const portFile = join(dir, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
    const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
    let c;
    // nothing the page asks for may reach this Mac or its network
    c = await cdp(`ws://127.0.0.1:${port}${path}`, m => {
      if (m.method !== 'Fetch.requestPaused') return;
      const u = m.params.request.url, fine = !/^https?:/i.test(u) || publicUrl(u);
      c.send(fine ? 'Fetch.continueRequest' : 'Fetch.failRequest', {requestId: m.params.requestId, ...(!fine && {errorReason: 'BlockedByClient'})}, m.sessionId).catch(() => null);
    });
    const {targetId} = await c.send('Target.createTarget', {url: 'about:blank'});
    const {sessionId} = await c.send('Target.attachToTarget', {targetId, flatten: true});
    const s = (m, a) => c.send(m, a, sessionId);
    await s('Page.enable'); await s('Network.enable'); await s('Fetch.enable', {patterns: [{urlPattern: '*'}]});
    const nav = await s('Page.navigate', {url});
    if (nav.errorText) throw new Error('The page did not load.');
    await c.saw('Page.loadEventFired', 20_000);
    // the page itself must have answered, from a public address, with a real page (not an error or a refusal)
    const doc = c.events.filter(e => e.method === 'Network.responseReceived' && e.params.type === 'Document' && e.params.frameId === nav.frameId).at(-1)?.params.response;
    if (!doc || doc.status >= 400 || privateIp(doc.remoteIPAddress?.replace(/^\[|\]$/g, ''))) throw new Error('The page did not load.');
    await sleep(1500);  // late text and pictures
    // every picture the page would load only on scroll
    await s('Runtime.evaluate', {expression: `document.querySelectorAll('img[loading]').forEach(i => i.loading = 'eager'); window.scrollTo(0, document.body.scrollHeight)`}).catch(() => null);
    await sleep(700);
    const found = (await s('Runtime.evaluate', {expression: READER, returnByValue: true}).catch(() => null))?.result?.value === true;
    if (found) await s('Runtime.evaluate', {expression: `Promise.all([...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 4000); })))`, awaitPromise: true}).catch(() => null);
    const m = found ? {marginTop: 0.8, marginBottom: 0.8, marginLeft: 0.9, marginRight: 0.9} : {marginTop: 0.4, marginBottom: 0.4, marginLeft: 0.4, marginRight: 0.4};
    const {data} = await s('Page.printToPDF', {printBackground: !found, displayHeaderFooter: false, scale: found ? 1 : 0.7, ...m});
    c.close();
    return Buffer.from(data, 'base64');
  };
  try { return await Promise.race([work(), late]); }
  finally {
    clearTimeout(stop); p.kill('SIGKILL');
    await sleep(200); rmSync(dir, {recursive: true, force: true, maxRetries: 3});
  }
}
