// A headless Chrome driven over the DevTools protocol, for the perf scripts in this folder. No dependencies.
// open({profile, port}) starts Chrome on its own user-data-dir and returns a page handle; close() kills only that Chrome.
import {spawn} from 'node:child_process';
import {mkdirSync} from 'node:fs';

const CHROME = process.env.PG_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function open({profile, port = 9341, width = 1440, height = 900, flags = []}) {
  mkdirSync(profile, {recursive: true});
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${width},${height}`,
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update', ...flags, 'about:blank'], {stdio: 'ignore'});
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    await sleep(100);
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'); } catch {}
  }
  if (!target) { chrome.kill(); throw new Error('Chrome did not start'); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
  let id = 0;
  const waits = new Map(), listeners = new Map(), errors = [];
  ws.addEventListener('message', m => {
    const d = JSON.parse(m.data);
    if (d.id && waits.has(d.id)) { waits.get(d.id)(d); waits.delete(d.id); return; }
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 300));
    for (const fn of listeners.get(d.method) ?? []) fn(d.params);
  });
  const send = (method, params = {}) => new Promise((r, j) => {
    const i = ++id;
    waits.set(i, d => (d.error ? j(new Error(`${method}: ${d.error.message}`)) : r(d.result)));
    ws.send(JSON.stringify({id: i, method, params}));
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: false});
  const ev = async (expression, awaitPromise = true) => {
    const r = await send('Runtime.evaluate', {expression, awaitPromise, returnByValue: true});
    if (r.exceptionDetails) throw new Error(`eval failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}\n${expression.slice(0, 200)}`);
    return r.result.value;
  };
  const until = async (expression, timeout = 20000, what = expression) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      try { if (await ev(`!!(${expression})`)) return Date.now() - t0; } catch {}
      await sleep(25);
    }
    throw new Error(`timed out waiting for ${what}`);
  };
  return {
    send, ev, until, errors,
    on: (method, fn) => { listeners.set(method, [...(listeners.get(method) ?? []), fn]); },
    goto: url => send('Page.navigate', {url}),
    type: async text => { for (const ch of text) { await send('Input.dispatchKeyEvent', {type: 'keyDown', key: ch, text: ch}); await send('Input.dispatchKeyEvent', {type: 'keyUp', key: ch}); } },
    shot: async () => Buffer.from((await send('Page.captureScreenshot', {format: 'png'})).data, 'base64'),
    // Browser.close lets Chrome write its storage out first: a kill can drop the session's rotated refresh token
    close: async () => {
      const exited = new Promise(r => { chrome.once('exit', r); setTimeout(r, 5000); });
      try { ws.send(JSON.stringify({id: ++id, method: 'Browser.close'})); } catch {}
      await exited;
      if (chrome.exitCode === null) chrome.kill();
    },
  };
}
