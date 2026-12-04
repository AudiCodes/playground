// The Web panel's <webview>: a real browser tab inside the app, for sites that refuse to be framed (Kaggle sends
// X-Frame-Options: SAMEORIGIN). Webviews stay off everywhere else. One attached here gets no preload, no Node, a sandbox,
// and a browsing profile of its own (persist:web), so a site in it never shares cookies or storage with the app, and its
// sign-ins persist across launches. It may only show the web.
const PARTITION = 'persist:web';

const net = require('net');
const dns = require('dns');

// This Mac and the network it sits on are off limits: the app and its /__code and /__vscode proxies live there, and a
// page in the panel that reached them would get a shell. A host is refused when it is a local name, or an address that is
// not on the public internet (loopback, private, link-local, carrier NAT, any IPv6 form of those).
const v4private = a => { const [x, y] = a.split('.').map(Number); return x === 0 || x === 10 || x === 127 || (x === 100 && y >= 64 && y <= 127) || (x === 169 && y === 254) || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 198 && (y === 18 || y === 19)) || x >= 224; };
/** An address that is not on the public internet, or not an address at all. */
function privateAddress(address) {
  const a = String(address ?? '').toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  if (net.isIP(a) === 4) return v4private(a);
  if (net.isIP(a) !== 6) return true;
  const dotted = a.match(/^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) return v4private(dotted[1]);
  if (a === '::' || a === '::1' || /^::ffff:/.test(a) || /^64:ff9b:/.test(a)) return true;  // (an IPv4 address written in hex inside an IPv6 one)
  const first = parseInt(a.split(':')[0] || '0', 16);
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xff00) === 0xff00;
}
const LOCAL_NAME = /(^|\.)(localhost|local|internal|lan|home|corp|intranet)$/;
const offLimits = hostname => {
  const h = String(hostname ?? '').toLowerCase().replace(/\.+$/, '');
  if (!h || LOCAL_NAME.test(h)) return true;
  return h.startsWith('[') || net.isIP(h) ? privateAddress(h) : /^[\d.]+$/.test(h) || /^0x[\da-f]+(\.|$)/.test(h);  // (a number that is not a full address still resolves to one)
};
const isWeb = url => { try { const u = new URL(url); return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password && !offLimits(u.hostname); } catch { return false; } };

/** Whether a host name stands for an address off the public internet (a public-looking name can point at 127.0.0.1).
 *  Answers are kept for a minute. A name that does not resolve is not blocked: the request fails on its own. */
function makeResolver(lookup = dns.promises.lookup, keepMs = 60_000) {
  const seen = new Map();
  return async hostname => {
    const h = String(hostname ?? '').toLowerCase().replace(/\.+$/, '');
    if (offLimits(h)) return true;
    if (net.isIP(h) || h.startsWith('[')) return false;
    const hit = seen.get(h);
    if (hit && Date.now() - hit.at < keepMs) return hit.bad;
    let bad = false;
    try { bad = (await lookup(h, {all: true, verbatim: true})).some(a => privateAddress(a.address)); } catch { bad = false; }
    seen.set(h, {bad, at: Date.now()});
    if (seen.size > 2000) seen.delete(seen.keys().next().value);
    return bad;
  };
}

/** Every request the Browser panel's profile makes (pages, redirects, frames, scripts, sockets) is cancelled when its host
 *  is this Mac or a private network, by name or by the address the name resolves to. */
function blockPrivate(ses, resolver = makeResolver()) {
  ses.webRequest.onBeforeRequest({urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*']}, (d, done) => {
    let host;
    try { host = new URL(d.url).hostname; } catch { return done({cancel: true}); }
    resolver(host).then(bad => done({cancel: bad}), () => done({cancel: true}));
  });
}

/** will-attach-webview: allow only a Web panel's webview, and lock it down whatever the page asked for. */
function attach(e, prefs, params, {isAppUrl}) {
  if (!isAppUrl(e.sender.getURL()) || params.partition !== PARTITION || !isWeb(params.src)) return e.preventDefault();
  delete prefs.preload;
  delete prefs.preloadURL;
  Object.assign(prefs, {nodeIntegration: false, nodeIntegrationInSubFrames: false, contextIsolation: true, sandbox: true, webSecurity: true, partition: PARTITION});
}

/** The webview's own contents: it may go anywhere on the web, never to file: or other schemes; popups (a Google sign-in
 *  window, "open in new tab") never get a window: open(url) is asked to show one as a new tab, and when there is no
 *  open (or it says no) the page loads in the same webview. */
function guardGuest(wc, {open} = {}) {
  const stop = e => { if (!isWeb(e.url)) e.preventDefault(); };
  wc.on('will-navigate', stop);
  wc.on('will-redirect', stop);
  wc.on('will-frame-navigate', e => { if (!isWeb(e.url) && !/^(about|blob|data):/.test(e.url)) e.preventDefault(); });
  wc.on('will-attach-webview', e => e.preventDefault());
  wc.setWindowOpenHandler(({url}) => { if (isWeb(url) && !open?.(url)) wc.loadURL(url).catch(() => undefined); return {action: 'deny'}; });
}

module.exports = {PARTITION, isWeb, attach, guardGuest, privateAddress, makeResolver, blockPrivate};
