// Playground as a desktop window on this Mac. A thin shell: it makes sure the three local services are up (starting only
// the ones that are not), then shows the dev server from this repo. Nothing of the web app is copied or built here, so a
// code change or a git pull shows up on Reload.
const {app, BrowserWindow, Menu, shell, session, ipcMain, screen, systemPreferences, net} = require('electron');
const {spawn, execFile} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const svc = require('./lib/services');
const nav = require('./lib/nav');
const store = require('./lib/state');
const owners = require('./lib/owner');
const trust = require('./lib/trust');
const webview = require('./lib/webview');
const browser = require('./lib/browser');
const signins = require('./lib/signins');

const REPO = path.resolve(__dirname, '..');
const APP_URL = `${nav.APP_ORIGIN}/`;
const PARTITION = 'persist:playground';
// The checks in desktop/README.md run the app with its own folder, profile and settings. That only happens when the
// environment names a folder holding a private token file that matches (lib/state.js testMode); otherwise every one of
// these variables is ignored, so nothing left in a shell profile can change how the app behaves.
const TM = store.testMode();
const TEST = TM ? TM.opts : null;
const say = (...a) => { if (TEST) console.log('[desktop]', ...a); };

app.setName('Playground');
if (TM) app.setPath('userData', path.join(TM.dir, 'profile'));
const STATE_FILE = TM ? path.join(TM.dir, 'state.json') : path.join(svc.HOME_DIR, 'desktop-state.json');
// the account this app keeps itself signed in to (lib/owner.js); a file of its own, beside the state
const OWNER_FILE = TM ? path.join(TM.dir, 'owner.json') : path.join(svc.HOME_DIR, 'desktop-owner.json');
let state = store.read(STATE_FILE);
const remember = patch => { state = {...state, ...patch}; try { store.write(STATE_FILE, state); } catch { /* the window still works without it */ } };

// the checks may point the bridge at a spare port and folder, so the real bridge is never stopped to prove start and stop
const SERVICES = svc.SERVICES.map(s => (s.id === 'bridge' && TEST?.bridge
  ? {...s, port: TEST.bridge.port, probe: {...s.probe, url: `http://127.0.0.1:${TEST.bridge.port}/v1/sessions`, tokenFile: path.join(TEST.bridge.dir, 'bridge.token')},
    env: {PG_BRIDGE_PORT: String(TEST.bridge.port), PG_BRIDGE_DIR: TEST.bridge.dir}, pidFile: path.join(TEST.bridge.dir, 'bridge.pid')} : s));

let splash = null, main = null, quitting = false;
const started = [];  // the services this run started itself: the only ones it stops on quit

// ---- services

function loginPath() {
  return new Promise(done => {
    const sh = process.env.SHELL && process.env.SHELL.startsWith('/') ? process.env.SHELL : '/bin/zsh';
    execFile(sh, ['-ilc', 'printf "%s" "$PATH"'], {timeout: 5000, encoding: 'utf8'}, (err, out) => done(err ? '' : out.split('\n').pop() || ''));
  });
}

function start(service, PATH) {
  // the folder and the logs are this person's only: a log can hold what a chat said
  fs.mkdirSync(svc.HOME_DIR, {recursive: true, mode: 0o700});
  try { fs.chmodSync(svc.HOME_DIR, 0o700); } catch { /* not ours to change: the logs below are still private */ }
  const out = fs.openSync(svc.logFile(service.id), 'a', 0o600);
  try { fs.fchmodSync(out, 0o600); } catch { /* an older log keeps its mode */ }
  fs.writeSync(out, `\n--- ${new Date().toISOString()} started by the desktop app: ${service.argv.join(' ')}\n`);
  // its own process group, so the service and whatever it spawned stop together on quit; and only the environment it needs
  const child = spawn(service.argv[0], service.argv.slice(1), {cwd: REPO, env: svc.childEnv(service, PATH), stdio: ['ignore', out, out], detached: true});
  fs.closeSync(out);
  const entry = {id: service.id, child, exited: false, pidFile: null};
  child.on('exit', () => { entry.exited = true; });
  child.on('error', () => { entry.exited = true; });
  started.push(entry);
  if (service.pidFile && child.pid) { try { fs.writeFileSync(service.pidFile, `${child.pid}\n`); entry.pidFile = service.pidFile; } catch { /* the bridge runs without it */ } }
  return entry;
}

async function waitUp(service, entry) {
  const until = Date.now() + service.waitMs;
  while (Date.now() < until) {
    if (await svc.isUp(service)) return true;  // something else on the port while ours comes up is just "not yet"
    if (entry.exited) return false;
    await new Promise(r => setTimeout(r, 500));
  }
  return false;
}

/** Brings every service up; resolves true when all three answer. The splash is told each step. */
async function ensureServices() {
  const up = {}, found = {};
  await Promise.all(SERVICES.map(async s => {
    found[s.id] = await svc.check(s);
    up[s.id] = found[s.id] === 'up';
    // a port held by something that is not the service is never loaded and never started over: the person is told
    tell('service', {id: s.id, label: s.label, status: found[s.id] === 'up' ? 'running' : found[s.id] === 'other' ? 'blocked' : 'starting', ...(found[s.id] === 'other' && {note: svc.heldBy(s)})});
  }));
  say('found running:', SERVICES.filter(s => up[s.id]).map(s => s.id).join(',') || 'none');
  const blocked = SERVICES.filter(s => found[s.id] === 'other');
  if (blocked.length) { say('held by something else:', blocked.map(s => s.id).join(',')); return false; }
  const missing = svc.toStart(SERVICES, up);
  if (!missing.length) return true;
  const PATH = svc.mergePath(await loginPath(), process.env.PATH);
  const results = await Promise.all(missing.map(async s => {
    const entry = start(s, PATH);
    say('started', s.id, 'pid', entry.child.pid);
    const ok = await waitUp(s, entry);
    tell('service', {id: s.id, label: s.label, status: ok ? 'started' : 'failed', log: svc.logFile(s.id)});
    return ok;
  }));
  return results.every(Boolean);
}

function stopStarted() {
  for (const e of started.splice(0)) {
    if (e.exited || !e.child.pid) continue;
    say('stopping', e.id, 'pid', e.child.pid);
    try { process.kill(-e.child.pid, 'SIGTERM'); } catch { try { e.child.kill('SIGTERM'); } catch { /* already gone */ } }
    // the pid file goes too, but only while it still names the process this run started
    if (e.pidFile) { try { if (fs.readFileSync(e.pidFile, 'utf8').trim() === String(e.child.pid)) fs.unlinkSync(e.pidFile); } catch { /* gone or rewritten by someone else */ } }
  }
}

// ---- windows

// messages for the start window wait until its page has loaded, so the first statuses are never lost
let splashReady = false;
const waiting = [];
const tell = (channel, payload) => {
  if (!splash || splash.isDestroyed()) return;
  if (splashReady) splash.webContents.send(channel, payload); else waiting.push([channel, payload]);
};

function openSplash(mode = 'services') {
  if (splash && !splash.isDestroyed()) { tell('mode', {mode}); splash.show(); return splash; }
  splash = new BrowserWindow({
    width: 440, height: 430, resizable: false, maximizable: false, fullscreenable: false, show: false, title: 'Playground',
    titleBarStyle: 'hiddenInset', backgroundColor: '#1a1917',
    webPreferences: {preload: path.join(__dirname, 'splash-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true},
  });
  splash.webContents.on('will-navigate', e => e.preventDefault());
  splash.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
  splashReady = false;
  waiting.length = 0;
  splash.webContents.once('did-finish-load', () => { splashReady = true; for (const [c, p] of waiting.splice(0)) splash.webContents.send(c, p); });
  splash.loadFile(path.join(__dirname, 'splash.html'), {query: {mode}});
  splash.once('ready-to-show', () => (TEST?.inactive ? splash.showInactive() : splash.show()));
  splash.on('closed', () => { splash = null; if (!main && !quitting) app.quit(); });
  return splash;
}

// A web link leaves for the default browser; anything else goes nowhere. Electron does not say whether a click caused a
// navigation, so the nearest things stand in for it: the app's window must be the focused one, and only a few links may
// leave in any ten seconds. (The checks never open a browser.)
const mayLeave = nav.limiter(3, 10_000);
const outside = url => {
  if (!nav.isExternal(url)) return;
  const focused = [main, splash].some(w => w && !w.isDestroyed() && w.isFocused());
  if (!focused || !mayLeave()) return void say('did not open', nav.originOf(url), focused ? '(too many links at once)' : '(window not focused)');
  if (TEST?.noBrowser) return void say('would open', nav.originOf(url));
  shell.openExternal(url);
};

function guard(wc) {
  const stop = (e, legacyUrl) => {
    const url = e.url ?? legacyUrl;
    if (nav.isAppUrl(url)) return;
    e.preventDefault();
    // a page framed inside the app (a video, a paper) may not move the window, nor send the browser anywhere
    const by = e.initiator;
    const byApp = !by || nav.isAppUrl(by.origin && by.origin !== 'null' ? by.origin : by.url ?? '');
    say('blocked navigation to', nav.originOf(url), byApp ? '' : '(asked for by a framed page)');
    if (byApp) outside(url);
  };
  wc.on('will-navigate', stop);
  wc.on('will-redirect', stop);
  // frames inside the page keep working (YouTube, arXiv, the local backend), but only on web and inert schemes
  wc.on('will-frame-navigate', e => { if (!e.isMainFrame && !nav.isFrameUrl(e.url)) { e.preventDefault(); say('blocked a frame from', String(e.url).split(':')[0]); } });
  wc.setWindowOpenHandler(({url}) => { outside(url); return {action: 'deny'}; });
}

function openMain() {
  if (main && !main.isDestroyed()) {
    main.show();
    if (splash && !splash.isDestroyed()) splash.close();
    return main;
  }
  const bounds = store.boundsFrom(state.bounds, screen.getAllDisplays().map(d => d.workArea));
  main = new BrowserWindow({
    ...bounds, minWidth: 720, minHeight: 480, show: false, title: 'Playground', backgroundColor: '#1a1917',
    webPreferences: {partition: PARTITION, preload: path.join(__dirname, 'app-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, webviewTag: true, spellcheck: true},
  });
  guard(main.webContents);
  let saving = null;
  const keep = () => { clearTimeout(saving); saving = setTimeout(() => { if (main && !main.isDestroyed() && !main.isFullScreen() && !main.isMinimized()) remember({bounds: main.getNormalBounds()}); }, 400); };
  main.on('resize', keep);
  main.on('move', keep);
  main.on('close', () => { clearTimeout(saving); if (!main.isFullScreen()) remember({bounds: main.getNormalBounds()}); });
  main.on('closed', () => { main = null; });
  // the window is shown once, whether its page loaded or not
  let revealed = false;
  const reveal = () => {
    if (revealed || !main || main.isDestroyed()) return;
    revealed = true;
    if (TEST?.inactive) main.showInactive(); else main.show();
    if (splash && !splash.isDestroyed()) splash.close();
    if (TEST) runChecks().catch(e => { say('check error', e.message); app.quit(); });
  };
  main.webContents.on('did-fail-load', (_e, code, desc, url, isMain) => { if (isMain && code !== -3) { say('load failed', code, desc); reveal(); } });
  main.webContents.once('did-finish-load', reveal);
  main.loadURL(APP_URL);
  return main;
}

ipcMain.on('retry', () => { boot(); });
ipcMain.on('show-log', (_e, id) => { const s = SERVICES.find(x => x.id === id); if (s) shell.showItemInFolder(svc.logFile(s.id)); });

// ---- staying signed in (lib/owner.js)

const mayMint = owners.limiter(3, 60_000);
const fromAppWindow = e => !!main && !main.isDestroyed() && e.sender === main.webContents && e.senderFrame === main.webContents.mainFrame && nav.originOf(e.senderFrame.url) === nav.APP_ORIGIN;
const isLocalRepo = () => { try { return owners.localDeployment(fs.readFileSync(path.join(REPO, '.env.local'), 'utf8')); } catch { return false; } };
// the page in the window is only believed to be this repo's dev server when the programs holding its port run from this
// repo (lib/trust.js). The checks may name another folder to see the refusal.
const pageIsOurs = () => trust.devServerIsOurs({port: Number(new URL(nav.APP_ORIGIN).port), repo: typeof TEST?.trustRepo === 'string' ? TEST.trustRepo : REPO});

/** A one-time sign-in code for the owner, made on the local backend the way `npx convex run` makes one. Never logged. */
async function mintFor(userId) {
  const PATH = svc.mergePath(await loginPath(), process.env.PATH);
  return new Promise(done => {
    execFile(path.join(REPO, 'node_modules/.bin/convex'), ['run', 'localSignIn:mint', JSON.stringify({userId})],
      {cwd: REPO, env: svc.childEnv({env: {CONVEX_AGENT_MODE: 'anonymous'}, pass: []}, PATH), timeout: 25_000, encoding: 'utf8', maxBuffer: 200_000},
      (err, out) => done(err ? null : owners.parseMint(out)));
  });
}

// The one thing the page may ask of the shell. The owner is whoever the owner file names, and that file is written only
// from the terminal (`npm run local:owner`): nothing a page sends can set or change it.
// ---- the Browser panel's tabs: which one shows, and the remote control a chat uses to read and use it (lib/browser.js)

const guests = new Map();  // every Browser tab that is alive, by its web contents id
let activeGuest = 0, browserCtl = null;
const browserTab = () => guests.get(activeGuest) ?? [...guests.values()].at(-1) ?? null;
// a chat that uses the browser when no Browser panel is open gets one: the whiteboard on screen is asked to open it
// (Board.tsx), and the call waits a few seconds for its tab. No whiteboard on screen, no tab: the call says so.
const NEED_MS = 8000;
async function browserTabOrOpen() {
  if (browserTab() || !main || main.isDestroyed()) return browserTab();
  main.webContents.send('pg:browser-need');
  for (const end = Date.now() + NEED_MS; Date.now() < end && !browserTab();) await new Promise(r => setTimeout(r, 100));
  const wc = browserTab();
  if (wc && wc.isLoading()) await new Promise(r => { const end = () => { clearTimeout(t); wc.removeListener('did-stop-loading', end); r(); }, t = setTimeout(end, 4000); wc.once('did-stop-loading', end); });  // its first page
  return wc;
}
// the page says which tab shows; only the app window may, and only one of its own tabs
ipcMain.on('pg:browser-active', (e, id) => { if (main && e.sender === main.webContents && guests.has(id)) activeGuest = id; });
function trackGuest(wc) {
  guests.set(wc.id, wc);
  wc.on('focus', () => { activeGuest = wc.id; });
  wc.once('destroyed', () => guests.delete(wc.id));
  // a link that asks for a new window opens as a new tab of the same panel
  webview.guardGuest(wc, {open: url => { if (!main || main.isDestroyed()) return false; main.webContents.send('pg:browser-open', {from: wc.id, url}); return true; }});
}

// ---- sign-ins from a browser on this Mac, copied into the Browser panel's profile (lib/signins.js). Only the app window's
// own page may ask, it may only name a browser from the list, and it is told a count, never a cookie. One copy at a time.

let copyingSignIns = false;
ipcMain.handle('pg:signins-browsers', async e => fromAppWindow(e) ? signins.browsers() : []);
ipcMain.handle('pg:signins-import', async (e, id) => {
  if (!fromAppWindow(e)) return {ok: false, error: 'Only the Playground window can copy sign-ins.'};
  if (copyingSignIns) return {ok: false, error: 'Sign-ins are already being copied. Wait for that to finish.'};
  copyingSignIns = true;
  try {
    const got = await signins.importFrom(id, {session: session.fromPartition(webview.PARTITION)});
    say('sign-ins copy:', got.ok ? `${got.count} cookies, ${got.sites} sites` : got.error);
    return got;
  } finally { copyingSignIns = false; }
});

ipcMain.handle('pg:signin-code', async e => {
  const got = await owners.answer({fromApp: fromAppWindow(e), trusted: pageIsOurs, owner: owners.readOwner(OWNER_FILE), local: isLocalRepo(), allow: mayMint, mint: mintFor});
  say('sign-in asked:', got.code ? 'code minted for the owner' : got.none ? 'no owner' : got.error);
  return got;
});

/** Forgets the owner and signs the window out: the sign-in page shows, with its field for a code from the terminal. */
async function switchAccount() {
  owners.clearOwner(OWNER_FILE);
  if (main && !main.isDestroyed() && nav.originOf(main.webContents.getURL()) === nav.APP_ORIGIN) {
    await main.webContents.executeJavaScript(`for (const k of Object.keys(localStorage)) if (/^__convexAuth/.test(k)) localStorage.removeItem(k); sessionStorage.removeItem('pg.desktop.stay-out'); true`, true).catch(() => undefined);
    main.webContents.reload();
  }
}

// ---- menu

function menu() {
  const zoom = [{role: 'resetZoom'}, {role: 'zoomIn'}, {role: 'zoomOut'}];
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label: 'Playground', submenu: [
      {role: 'about'}, {type: 'separator'},
      {label: 'Switch Account…', click: () => { switchAccount(); }},
      {type: 'separator'}, {role: 'hide'}, {role: 'hideOthers'}, {role: 'unhide'}, {type: 'separator'}, {role: 'quit'},
    ]},
    {label: 'Edit', submenu: [{role: 'undo'}, {role: 'redo'}, {type: 'separator'}, {role: 'cut'}, {role: 'copy'}, {role: 'paste'}, {role: 'pasteAndMatchStyle'}, {role: 'delete'}, {role: 'selectAll'}]},
    {label: 'View', submenu: [{role: 'reload'}, {role: 'forceReload'}, {type: 'separator'}, ...zoom, {type: 'separator'}, {role: 'togglefullscreen'}, {type: 'separator'}, {role: 'toggleDevTools'}]},
    {label: 'Window', submenu: [{role: 'minimize'}, {role: 'zoom'}, {type: 'separator'}, {role: 'front'}]},
  ]));
}

// ---- permissions: the microphone for dictation, the clipboard, fullscreen; nothing else

function permissions() {
  const ses = session.fromPartition(PARTITION);
  ses.setPermissionRequestHandler(async (wc, permission, done, details) => {
    const ok = nav.allowPermission(permission, {requestingUrl: details.requestingUrl || wc?.getURL(), mediaTypes: details.mediaTypes});
    // macOS asks the person once, in its own dialog, before the app may hear the microphone
    if (ok && permission === 'media' && process.platform === 'darwin') return done(await systemPreferences.askForMediaAccess('microphone').catch(() => false));
    done(ok);
  });
  ses.setPermissionCheckHandler((wc, permission, origin, details) => nav.allowPermission(permission, {requestingUrl: details?.requestingUrl || origin || wc?.getURL(), mediaType: details?.mediaType}));
  // a site in the Web panel gets fullscreen and copy, nothing else (no camera, microphone, location, notifications)
  const web = session.fromPartition(webview.PARTITION), webOk = p => p === 'fullscreen' || p === 'clipboard-sanitized-write';
  web.setPermissionRequestHandler((_wc, permission, done) => done(webOk(permission)));
  webview.blockPrivate(web);  // nothing in the Browser panel reaches this Mac or the network it is on, whatever name it goes by
  // sites see the browser this is (Chrome), without the app's own name in it: some refuse a sign-in to anything else
  web.setUserAgent(`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome.split('.')[0]}.0.0.0 Safari/537.36`);
  web.setPermissionCheckHandler((_wc, permission) => webOk(permission));
}

// ---- start, quit

async function boot() {
  openSplash('services');
  const ok = await ensureServices();
  if (!ok) return void tell('mode', {mode: 'error'});
  openMain();  // a remembered owner signs itself in; with none, the sign-in page shows (it takes a code from the terminal)
}

// what desktop/README.md's checks ask for: a picture of the window, an off-origin navigation, then quit
async function runChecks() {
  await new Promise(r => setTimeout(r, TEST.settleMs ?? 2500));
  if (TEST.tryNav) {
    await main.webContents.executeJavaScript(`location.href = ${JSON.stringify(TEST.tryNav)}; true`, true).catch(() => undefined);
    await new Promise(r => setTimeout(r, 1200));
    say('after navigation attempt the window is at', nav.originOf(main.webContents.getURL()));
  }
  if (TEST.listKeys) say('storage keys:', (await main.webContents.executeJavaScript(`Object.keys(localStorage).filter(k => /^(__convexAuth|pg[.:])/.test(k)).map(k => k.replace(/\\.[a-z0-9]{20,}$/i, '.<id>')).sort().join(', ')`, true)) || 'none');
  if (TEST.capture) { fs.writeFileSync(TEST.capture, (await main.webContents.capturePage()).toPNG()); say('captured', TEST.capture); }
  if (TEST.quitAfterMs != null) setTimeout(() => app.quit(), TEST.quitAfterMs);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { const w = main || splash; if (w) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); } });
  // webviews: only the app window's Web panel may attach one, locked down (lib/webview.js); a webview's own page gets none
  app.on('web-contents-created', (_e, wc) => {
    if (wc.getType() === 'webview') return trackGuest(wc);
    wc.on('will-attach-webview', (e, prefs, params) => main && e.sender === main.webContents ? webview.attach(e, prefs, params, nav) : e.preventDefault());
  });
  app.whenReady().then(() => { menu(); permissions(); boot(); browser.start({tab: browserTabOrOpen, isWeb: webview.isWeb, request: o => net.request(o)}).then(c => { browserCtl = c; }).catch(e => say('browser control did not start:', e?.message)); });
  app.on('activate', () => { if (!main && !splash) boot(); else (main || splash).show(); });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => { quitting = true; browserCtl?.stop(); stopStarted(); });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => app.quit());
}
