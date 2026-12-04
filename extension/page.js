// The only code that ever runs inside a page: one function that reads it and two that draw or remove the marker.
// Each is sent to the tab by chrome.scripting.executeScript, so each must stand alone (nothing from outside its body).
// They run in the extension's own isolated world: the page's scripts cannot see or change them.

/** What a page says: its address, title, the words that show, its links, and a compact outline of headings and controls.
 *  Nothing typed into a field is ever read, and nothing here changes the page. */
export function readPage(from, max) {
  const line = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  const body = document.body;
  // innerText is what shows (hidden text is left out); a page with no layout yet falls back to its plain text
  const all = body ? (body.innerText || body.textContent || '') : '';
  const links = [], seen = new Set();
  for (const a of document.querySelectorAll('a[href]')) {
    if (links.length >= 80) break;
    const href = a.href, words = line(a.innerText || a.getAttribute('aria-label') || a.title, 120);
    if (!/^https?:\/\//i.test(href) || !words || seen.has(href)) continue;
    seen.add(href);
    links.push({text: words, href: href.slice(0, 2000)});
  }
  const headings = [];
  for (const h of document.querySelectorAll('h1, h2, h3, [role=heading]')) {
    if (headings.length >= 40) break;
    const words = line(h.innerText, 160);
    if (words) headings.push({level: /^H[1-3]$/.test(h.tagName) ? Number(h.tagName[1]) : Number(h.getAttribute('aria-level')) || 2, text: words});
  }
  const controls = [];
  for (const c of document.querySelectorAll('button, [role=button], input:not([type=hidden]), select, textarea, summary')) {
    if (controls.length >= 40) break;
    const kind = c.tagName === 'INPUT' ? `input:${c.type || 'text'}` : c.tagName.toLowerCase();
    const label = line(c.getAttribute('aria-label') || (c.labels && c.labels[0] && c.labels[0].innerText) || c.placeholder || (c.tagName === 'INPUT' ? c.name : c.innerText) || c.title || c.name, 80);
    if (label) controls.push({kind, label});
  }
  return {url: location.href, title: line(document.title, 200), text: all.slice(from, from + max), length: all.length, from,
    links, headings, controls, signIn: !!document.querySelector('input[type=password]')};
}

/** Draws the bar that says Playground is reading this tab, with Stop. Asking twice changes nothing. */
export function showMarker(words) {
  const ID = 'playground-reading-marker';
  if (globalThis.__playgroundMarker && globalThis.__playgroundMarker.isConnected) return true;
  const host = document.createElement('div');
  host.id = ID;
  // (!important: a page's stylesheet cannot hide or move the bar. A page can still remove the element; the tab group and the popup say the same thing.)
  host.style.cssText = 'all:initial !important;position:fixed !important;inset:0 0 auto 0 !important;z-index:2147483647 !important;display:block !important;visibility:visible !important;opacity:1 !important;pointer-events:auto !important';
  // closed: the page cannot reach inside to change the words or press Stop for the person
  const root = host.attachShadow({mode: 'closed'});
  const style = document.createElement('style');
  style.textContent = `
    .bar{display:flex;align-items:center;gap:10px;height:34px;padding:0 12px;background:#15171c;color:#f3f4f6;font:500 13px/1 system-ui,-apple-system,"Segoe UI",sans-serif;box-shadow:0 1px 0 rgba(255,255,255,.08),0 6px 18px rgba(0,0,0,.25)}
    .dot{width:8px;height:8px;border-radius:50%;background:#5b9dff;flex:none;animation:pulse 1.1s ease-in-out infinite alternate}
    .words{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    button{all:unset;box-sizing:border-box;height:24px;padding:0 12px;border-radius:6px;background:#f3f4f6;color:#15171c;font:600 12px/24px system-ui,-apple-system,"Segoe UI",sans-serif;cursor:pointer}
    button:hover{background:#fff}
    button:focus-visible{outline:2px solid #5b9dff;outline-offset:2px}
    @keyframes pulse{from{opacity:.4}to{opacity:1}}
    @media (prefers-reduced-motion:reduce){.dot{animation:none}}`;
  const bar = document.createElement('div');
  bar.className = 'bar';
  bar.setAttribute('role', 'status');
  const dot = document.createElement('span');
  dot.className = 'dot';
  const text = document.createElement('span');
  text.className = 'words';
  text.textContent = words;
  const stop = document.createElement('button');
  stop.type = 'button';
  stop.textContent = 'Stop';
  // only a real press counts: a page's own script cannot stop (or pretend to be) the person
  stop.addEventListener('click', e => { if (e.isTrusted) chrome.runtime.sendMessage({t: 'stop'}); });
  bar.append(dot, text, stop);
  root.append(style, bar);
  document.documentElement.append(host);
  globalThis.__playgroundMarker = host;
  return true;
}

/** Takes the marker away. */
export function hideMarker() {
  if (globalThis.__playgroundMarker) globalThis.__playgroundMarker.remove();
  globalThis.__playgroundMarker = null;
  return true;
}
