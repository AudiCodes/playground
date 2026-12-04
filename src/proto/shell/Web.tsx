// Two panels that show the real thing instead of a copy of it:
// - Browser: in the desktop app it is a real browser (Chromium, the engine Chrome runs on) with tabs, an address bar that
//   also searches, and sign-ins that persist (<webview>, desktop/lib/webview.js). A chat on the same whiteboard can read
//   and use the tab that shows (desktop/lib/browser.js). In a plain browser tab it is one framed page.
// - VSCode: real VS Code (code-server, local/vscode-server.mjs) through the dev server's /__vscode proxy. Local app only.
import {useEffect, useRef, useState} from 'react';
import {ArrowLeftIcon, ArrowPathIcon, ArrowRightIcon, ArrowTopRightOnSquareIcon, PlusIcon, XMarkIcon} from '@heroicons/react/24/outline';
import type {Pane} from './Board';
import type {SignIns} from './connect';
import {useAuthToken} from '@convex-dev/auth/react';
import {HOME, MAX_TABS, shutLine, shutOf, tabName, tabsOf, toAddress, toUrl, type Shut} from './browse';
import {linkOf} from './links';
import {readHandIn} from './PostPanel';
import {Remote, useRealBrowser} from './RealBrowser';
import {useDeclines} from './declines';
import {PASSWORD_PROBE, wallKey, wallOf, type Wall} from './wall';
import {WallCard} from './WallCard';
import './web.css';

type WebviewEl = HTMLElement & {goBack(): void; goForward(): void; reload(): void; stop(): void; loadURL(u: string): Promise<void>; canGoBack(): boolean; canGoForward(): boolean; getURL(): string; getTitle(): string; getWebContentsId(): number; isLoading(): boolean; executeJavaScript(code: string): Promise<unknown>};
// signIns: copying a browser's sign-ins into this one (Connections.tsx reads it through connect.ts signInsOf)
type Desk = {onBrowserNeed?: (cb: () => void) => () => void; browserActive?: (id: number) => void; onBrowserOpen?: (cb: (m: {from: number; url: string}) => void) => () => void; signIns?: SignIns};

// the desktop app (desktop/app-preload.js) is the only place a <webview> may attach
export const DESKTOP = typeof window !== 'undefined' && 'pgDesktop' in window;
const desk = (): Desk => (DESKTOP ? (window as unknown as {pgDesktop: Desk}).pgDesktop : {});
/** A chat used the browser while no Browser panel was open: the whiteboard on screen opens one (Board.tsx). */
export const onBrowserNeed = (cb: () => void) => desk().onBrowserNeed?.(cb);
type Tab = {key: number; first: string; src: string; title?: string; busy?: boolean};

/** The desktop app's browser: tabs, each a real browser tab that stays alive while another shows. */
function Browser({pane, set}: {pane: Pane; set: (p: Partial<Pane>) => void}) {
  const keys = useRef(0);
  const [tabs, setTabs] = useState<Tab[]>(() => tabsOf(pane).tabs.map(t => ({key: keys.current++, first: t.src, ...t})));
  const [cur, setCur] = useState(() => tabsOf(pane).tab);
  const at = tabs[Math.min(cur, tabs.length - 1)];
  const [typed, setTyped] = useState(at.src);
  const [nav, setNav] = useState({back: false, fwd: false});
  const views = useRef(new Map<number, WebviewEl>());
  const ready = useRef(new Set<number>());  // a webview answers calls only once its page has attached
  const bar = useRef<HTMLInputElement>(null);
  const view = () => (ready.current.has(at.key) ? views.current.get(at.key) : undefined);
  const patch = (key: number, p: Partial<Tab>) => setTabs(ts => ts.map(t => t.key === key ? {...t, ...p} : t));

  // the stored panel follows the tabs, a moment after they settle: a page that rewrites its address or title many times a
  // second (a video site, a document editor) must not save the whiteboard each time
  useEffect(() => {
    const stored = tabs.map(({src, title}) => ({src, ...(title && {title: title.replace(/\s+/g, ' ').trim().slice(0, 200)})}));
    const name = stored[Math.min(cur, stored.length - 1)].title;
    const same = JSON.stringify(pane.tabs ?? []) === JSON.stringify(stored) && (pane.tab ?? 0) === cur && pane.src === at.src && (pane.title ?? '') === (name ?? '');
    if (same) return;
    const t = setTimeout(() => set({tabs: stored, tab: cur, src: at.src, title: name}), 500);
    return () => clearTimeout(t);
  }, [tabs, cur]);
  // the tab that shows: the bar reads its address, and the shell is told, so a chat's tools use this tab
  useEffect(() => {
    setTyped(at.src);
    const v = view();
    if (!v) return;
    setNav({back: v.canGoBack(), fwd: v.canGoForward()});
    desk().browserActive?.(v.getWebContentsId());
  }, [at.key]);
  // a page that asks for a new window gets a new tab here, next to the tab that asked
  useEffect(() => desk().onBrowserOpen?.(({from, url}) => {
    const mine = [...views.current].find(([key, v]) => ready.current.has(key) && v.getWebContentsId() === from);
    // (only the tab the learner is looking at may bring its new tab to the front; another tab's opens behind)
    if (mine) open(url, mine[0] === at.key);
  }));

  const open = (url = HOME, front = true) => {
    const src = toUrl(url);
    if (!src || tabs.length >= MAX_TABS) return;
    setTabs(ts => [...ts, {key: keys.current++, first: src, src}]);
    if (front) setCur(tabs.length);
    if (src === HOME) requestAnimationFrame(() => bar.current?.select());
  };
  const close = (key: number) => {
    const i = tabs.findIndex(t => t.key === key);
    views.current.delete(key); ready.current.delete(key);
    if (tabs.length === 1) { setTabs([{key: keys.current++, first: HOME, src: HOME}]); setCur(0); return; }  // the last tab closes to a fresh one
    setTabs(ts => ts.filter(t => t.key !== key));
    setCur(c => (i < c || (i === c && c === tabs.length - 1) ? c - 1 : c));
  };
  const go = () => {
    const u = toAddress(typed);
    if (!u) return;
    const v = view();
    if (v) v.loadURL(u).catch(() => undefined); else patch(at.key, {first: u, src: u});
    v?.focus();
  };
  // each tab's own events: where it is, what it is called, whether it is loading
  const attach = (key: number) => (el: HTMLElement | null) => {
    const v = el as WebviewEl | null;
    if (!v || views.current.get(key) === v) return;
    views.current.set(key, v);
    const shows = () => tabsRef.current[Math.min(curRef.current, tabsRef.current.length - 1)]?.key === key;
    const moved = () => {
      const u = v.getURL();
      if (u) patch(key, {src: u});
      if (shows()) { if (u && document.activeElement !== bar.current) setTyped(u); setNav({back: v.canGoBack(), fwd: v.canGoForward()}); }
    };
    v.addEventListener('dom-ready', () => { ready.current.add(key); if (shows()) { desk().browserActive?.(v.getWebContentsId()); moved(); } });
    v.addEventListener('did-navigate', moved);
    v.addEventListener('did-navigate-in-page', moved);
    v.addEventListener('page-title-updated', e => patch(key, {title: (e as Event & {title: string}).title}));
    v.addEventListener('did-start-loading', () => patch(key, {busy: true}));
    v.addEventListener('did-stop-loading', () => { patch(key, {busy: false}); if (ready.current.has(key)) probe(key, v); });
    v.addEventListener('focus', () => { if (ready.current.has(key)) desk().browserActive?.(v.getWebContentsId()); });
  };
  const tabsRef = useRef(tabs); tabsRef.current = tabs;
  // a sign-in page in the tab that shows: the card on the page, once per site (wall.ts)
  const declines = useDeclines();
  const [walls, setWalls] = useState<Map<number, {url: string; wall: Exclude<Wall, 'frame'>}>>(new Map());
  const probe = (key: number, v: WebviewEl) => {
    const url = v.getURL();
    void v.executeJavaScript(PASSWORD_PROBE).catch(() => false).then(has => {
      const w = wallOf(url, has === true);
      setWalls(was => { const next = new Map(was); if (w) next.set(key, {url, wall: w}); else next.delete(key); return next; });
    });
  };
  const wall = walls.get(at.key), shownWall = wall && !declines.has(wallKey(wall.wall, wall.url)) ? wall : null;
  const curRef = useRef(cur); curRef.current = Math.min(cur, tabs.length - 1);

  return (
    <div className="wb">
      <div className="wb-tabs" role="tablist" aria-label="Browser tabs">
        {tabs.map((t, i) => (
          <div key={t.key} className="wb-tab" role="tab" aria-selected={t.key === at.key} tabIndex={t.key === at.key ? 0 : -1} title={tabName(t)}
            onClick={() => setCur(i)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setCur(i); } }}
            onAuxClick={e => { if (e.button === 1) close(t.key); }}>
            <span className="wb-tab-dot" data-busy={t.busy || undefined} aria-hidden="true" />
            <span className="wb-tab-name">{tabName(t)}</span>
            <button type="button" className="wb-tab-x" aria-label={`Close ${tabName(t)}`} onClick={e => { e.stopPropagation(); close(t.key); }}><XMarkIcon /></button>
          </div>
        ))}
        <button type="button" className="wb-btn wb-tab-new" aria-label="New tab" title="New tab" disabled={tabs.length >= MAX_TABS} onClick={() => open()}><PlusIcon /></button>
      </div>
      <form className="wb-bar" onSubmit={e => { e.preventDefault(); go(); }}>
        <button type="button" className="wb-btn" aria-label="Back" title="Back" disabled={!nav.back} onClick={() => view()?.goBack()}><ArrowLeftIcon /></button>
        <button type="button" className="wb-btn" aria-label="Forward" title="Forward" disabled={!nav.fwd} onClick={() => view()?.goForward()}><ArrowRightIcon /></button>
        <button type="button" className="wb-btn" aria-label={at.busy ? 'Stop' : 'Reload'} title={at.busy ? 'Stop' : 'Reload'} onClick={() => (at.busy ? view()?.stop() : view()?.reload())}>{at.busy ? <XMarkIcon /> : <ArrowPathIcon />}</button>
        <input ref={bar} className="wb-url" value={typed} onChange={e => setTyped(e.target.value)} onFocus={e => e.target.select()} placeholder="Search Google or type a web address" aria-label="Search or web address" spellCheck={false} autoCapitalize="off" autoCorrect="off" />
        <a className="wb-btn" href={at.src} target="_blank" rel="noreferrer" aria-label="Open in your browser" title="Open in your browser"><ArrowTopRightOnSquareIcon /></a>
      </form>
      <div className="wb-views">
        {tabs.map(t => <webview key={t.key} ref={attach(t.key)} className="wb-frame wb-view" data-on={t.key === at.key || undefined} src={t.first} partition="persist:web" {...POPUPS} />)}
        {shownWall && <WallCard wall={shownWall.wall} url={shownWall.url} onAnswer={id => { declines.decline(wallKey(shownWall.wall, shownWall.url)); if (id === 'here') view()?.focus(); }} />}
      </div>
    </div>
  );
}

// a page may ask for a new window; the shell never gives it one and opens a tab instead (desktop/lib/webview.js). Written
// as a string so the attribute is on the element from the start, which is when the shell reads it.
const POPUPS = {allowpopups: 'true'} as object;

/** The Browser panel. Once the learner's own browser is paired (the Playground extension), the panel is its remote:
 *  what Playground is doing there, and Stop. The built-in browser stays one press away, and comes back by itself when a
 *  chat uses its tools. `embedded` (the Connections page's own browser) is always the built-in one. */
export function Web({pane, set, embedded}: {pane: Pane; set: (p: Partial<Pane>) => void; embedded?: boolean}) {
  const real = useRealBrowser(!embedded), state = real.answer && real.answer !== 'failed' && real.answer.paired ? real.answer : null;
  const [builtIn, setBuiltIn] = useState(false);
  useEffect(() => onBrowserNeed(() => setBuiltIn(true)), []);
  if (state && !builtIn) return <Remote state={state} act={real.act} busy={real.busy} onBuiltIn={() => setBuiltIn(true)} />;
  return (
    <>
      {state && <button type="button" className="rb-back" onClick={() => setBuiltIn(false)}>Back to your browser</button>}
      <BuiltIn pane={pane} set={set} />
    </>
  );
}

function BuiltIn({pane: raw, set}: {pane: Pane; set: (p: Partial<Pane>) => void}) {
  // a stored address is checked again before it is shown or linked: pane state can come from anywhere
  const pane = {...raw, src: raw.src ? toUrl(raw.src) ?? undefined : undefined};
  const [typed, setTyped] = useState(pane.src ?? '');
  const [n, setN] = useState(0);  // a reload of the frame remounts it
  useEffect(() => { setTyped(pane.src ?? ''); }, [pane.src]);
  if (DESKTOP) return <Browser pane={raw} set={set} />;
  return <Framed pane={pane} set={set} typed={typed} setTyped={setTyped} n={n} setN={setN} />;
}

/** The plain-browser panel: one framed page. A frame cannot be seen into, so a site that refuses one would leave a blank
 *  panel: what is known of the address (its kind, and the headers the backend read) is asked first, and a page known to
 *  draw nothing is named, with the way out, in place of the frame. */
function Framed({pane, set, typed, setTyped, n, setN}: {pane: Pane; set: (p: Partial<Pane>) => void; typed: string; setTyped: (t: string) => void; n: number; setN: (f: (x: number) => number) => void}) {
  const token = useAuthToken();
  const link = pane.src ? linkOf(pane.src) : null;
  const [read, setRead] = useState<{src: string; noFrame: boolean} | null>(null);
  useEffect(() => {
    if (!pane.src || !link || link.kind !== 'page' || !token) return;
    let on = true;
    const src = pane.src;
    void readHandIn(token, link).then(h => { if (on) setRead({src, noFrame: !!h.noFrame}); }).catch(() => undefined);
    return () => { on = false; };
  }, [pane.src, token]);
  // (what the backend read can be a bot check's answer, not the page's: the learner may frame it anyway, for this address)
  const [anyway, setAnyway] = useState<string | null>(null);
  const shut: Shut = anyway === pane.src ? null : shutOf(link, read && read.src === pane.src ? read : undefined);
  const host = link ? new URL(link.url).hostname.replace(/^www\./, '') : '';
  const declines = useDeclines();
  const asked = !!pane.src && !declines.has(wallKey('frame', pane.src));
  const go = () => { const u = toAddress(typed); if (u) { set({src: u}); setN(x => x + 1); } };
  return (
    <div className="wb">
      <form className="wb-bar" onSubmit={e => { e.preventDefault(); go(); }}>
        <button type="button" className="wb-btn" aria-label="Reload" title="Reload" disabled={!pane.src} onClick={() => setN(x => x + 1)}><ArrowPathIcon /></button>
        <input className="wb-url" value={typed} onChange={e => setTyped(e.target.value)} placeholder="Type a web address, like en.wikipedia.org" aria-label="Web address" spellCheck={false} />
        {pane.src && <a className="wb-btn" href={pane.src} target="_blank" rel="noreferrer" aria-label="Open in your browser" title="Open in your browser"><ArrowTopRightOnSquareIcon /></a>}
      </form>
      {!pane.src
        ? <p className="p-muted wb-empty">Type an address above to open a page here.</p>
        : shut && asked
          ? <div className="wb-shut wb-walled"><WallCard wall="frame" url={pane.src} {...(shut !== 'refuses' && {why: shutLine(shut)})} onAnswer={() => declines.decline(wallKey('frame', pane.src!))}
              extra={shut === 'refuses' && <button type="button" className="rb-link" onClick={() => setAnyway(pane.src ?? null)}>Try it here anyway</button>} /></div>
        : shut
          ? <div className="wb-shut p-doc-shut" role="status"><div className="p-doc-shut-in">
            <p className="p-doc-shut-host">{host}</p>
            <p className="p-muted">{shutLine(shut)}</p>
            <a className="p-btn p-doc-out" href={pane.src} target="_blank" rel="noreferrer">Open in a new tab<ArrowTopRightOnSquareIcon aria-hidden="true" /></a>
            {shut === 'refuses' && <button type="button" className="rb-link" onClick={() => setAnyway(pane.src ?? null)}>Try it here anyway</button>}
          </div></div>
          : <>
            <iframe key={`${pane.src}#${n}`} className="wb-frame" src={pane.src} title={pane.title ?? 'Web page'} sandbox="allow-scripts allow-same-origin allow-forms allow-popups" allow="clipboard-read; clipboard-write; fullscreen" />
            <p className="p-muted wb-note">This is one framed page. If it stays blank, the site does not allow that: open it in your browser with the arrow above.</p>
          </>}
    </div>
  );
}

export function VSCode({pane}: {pane: Pane}) {
  const folder = pane.src;  // an absolute path: code-server does not expand ~
  const [up, setUp] = useState<boolean | null>(null);
  const [n, setN] = useState(0);
  const tries = useRef(0);
  useEffect(() => {
    let on = true;
    const check = () => fetch('/__vscode/healthz').then(r => { if (on) setUp(r.ok); }).catch(() => { if (on) setUp(false); });
    check();
    const t = setInterval(() => { if (up === false && tries.current++ < 60) check(); }, 3000);
    return () => { on = false; clearInterval(t); };
  }, [up, n]);
  const src = folder ? `/__vscode/?folder=${encodeURIComponent(folder)}` : '/__vscode/';
  if (up === false) return (
    <div className="wb wb-down">
      <p>VS Code is not running.</p>
      <p className="p-muted">In a terminal: <code>cd ~/playground &amp;&amp; npm run local:vscode</code></p>
      <button type="button" className="wb-retry" onClick={() => { tries.current = 0; setN(x => x + 1); }}>Try again</button>
    </div>
  );
  return <div className="wb">{up && <iframe key={n} className="wb-frame" src={src} title="VS Code" allow="clipboard-read; clipboard-write" />}</div>;
}
