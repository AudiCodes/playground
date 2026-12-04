// Playground in the person's own browser: the service worker.
// It holds one socket to the Playground companion on this computer (127.0.0.1 only) and carries out the companion's
// commands, all of which read. It works only in tabs it opened itself, kept unfocused in a collapsed "Playground" tab
// group, plus the tab the person is on when they ask about "this page".
// The guards live here, not in a prompt: the address rules (guards.js) run before a tab opens, after it settles and
// before every read; a site is touched only after the person allowed it in Chrome's own prompt; Pause and Stop are the
// person's and nothing the companion sends can undo them.
import {verdict, siteOf, whereOf, netRules} from './guards.js';
import {VERSION, SOCKET_PATH, PING_MS, READ_MAX, MAX_TABS, WAIT_MAX_MS, nonce, isNonce, proofOf, tokenFrom, codeKey, same, cleanCode, cleanPort, cleanCommand} from './protocol.js';
import {readPage, showMarker, hideMarker} from './page.js';

const GROUP_TITLE = 'Playground';
const MARKER_WORDS = 'Playground is reading this tab';
const LOG_MAX = 200;
const LOAD_MS = 20_000;
const THIS_GRANT_MS = 2 * 60_000;

// ---- what is kept. local: survives restarts (the pairing, the pause switch, the log). session: this browser session
// only (which tabs are Playground's, what is waiting for the person).
const local = async () => ({pair: null, paused: false, log: [], ...(await chrome.storage.local.get(['pair', 'paused', 'log']))});
const session = async () => ({tabs: {}, groupId: null, pending: [], thisGrant: null, ...(await chrome.storage.session.get(['tabs', 'groupId', 'pending', 'thisGrant']))});

const ok = data => ({ok: true, data});
const barest = url => { try { const u = new URL(url); return `${u.origin}${u.pathname}`; } catch { return ''; } };
const fail = (code, message, more = {}) => ({ok: false, error: {code, message, ...more}});

// ---- the socket
let ws = null;           // the socket once the handshake is done
let opening = null;      // a socket still shaking hands
let pinger = null;

const send = m => { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };

function browserName() {
  const brands = navigator.userAgentData?.brands ?? [];
  const own = brands.find(b => !/chromium|not.?a.?brand/i.test(b.brand)) ?? brands.find(b => /chromium/i.test(b.brand));
  return {name: own?.brand ?? 'Chromium', version: own?.version ?? ''};
}

/** Opens the socket and shakes hands with `key` (a pairing code, or the kept token). Resolves {ok} or {ok: false, why}. */
function dial(port, mode, key) {
  return new Promise(done => {
    let sock;
    try { sock = new WebSocket(`ws://127.0.0.1:${port}${SOCKET_PATH}`); } catch { return done({ok: false, why: 'unreachable'}); }
    opening = sock;
    const mine = nonce();
    let theirs = null, shared = null, settled = false, line = Promise.resolve();
    const end = r => { if (!settled) { settled = true; if (opening === sock) opening = null; done(r); } };
    const timer = setTimeout(() => { end({ok: false, why: 'unreachable'}); sock.close(); }, 12_000);
    sock.onerror = () => end({ok: false, why: 'unreachable'});
    sock.onclose = () => {
      clearTimeout(timer);
      end({ok: false, why: 'unreachable'});
      if (ws === sock) { ws = null; clearInterval(pinger); setBadge(); }
    };
    // one message at a time, in order: a command that arrives right behind the welcome waits for the handshake to finish
    sock.onmessage = e => { line = line.then(() => take(e)).catch(() => sock.close()); };
    const take = async e => {
      let m;
      try { m = JSON.parse(e.data); } catch { return sock.close(); }
      if (ws === sock) return onMessage(m);
      if (m?.t === 'challenge' && !theirs && m.v === VERSION && isNonce(m.nonce)) {
        theirs = m.nonce;
        shared = mode === 'pair' ? await codeKey(key, theirs, mine) : key;
        return sock.send(JSON.stringify({t: 'hello', v: VERSION, mode, nonce: mine, proof: await proofOf(shared, 'ext', theirs, mine), browser: browserName()}));
      }
      if (m?.t === 'welcome' && shared) {
        // the companion must prove it holds the key too: a program that only took its port cannot
        if (!same(m.proof, await proofOf(shared, 'srv', mine, theirs))) { end({ok: false, why: 'not-playground'}); return sock.close(); }
        clearTimeout(timer);
        if (mode === 'pair') await chrome.storage.local.set({pair: {token: await tokenFrom(shared, theirs, mine), port, at: Date.now()}});
        else await chrome.storage.local.get('pair').then(({pair}) => pair?.stale && chrome.storage.local.set({pair: {token: pair.token, port: pair.port, at: pair.at}}));
        if (ws && ws !== sock) ws.close();
        ws = sock;
        clearInterval(pinger);
        pinger = setInterval(() => send({t: 'ping'}), PING_MS);
        end({ok: true});
        setBadge();
        return pushState();
      }
      end({ok: false, why: m?.t === 'refused' && typeof m.why === 'string' ? m.why.slice(0, 40) : 'refused'});
      sock.close();
    };
  });
}

/** Connects with the kept token when there is one and no socket is up. */
async function connect() {
  if (ws || opening) return;
  const {pair} = await local();
  if (!pair?.token || !cleanPort(pair.port)) return;
  const r = await dial(pair.port, 'resume', pair.token);
  // the companion says it no longer knows this browser. That answer is not signed (a companion that forgot the token
  // cannot sign with it), so the pairing is kept and only marked: the popup offers to pair again, and a later
  // connection that does prove itself clears the mark.
  if (!r.ok && r.why === 'unpaired' && !pair.stale) { await chrome.storage.local.set({pair: {...pair, stale: true}}); setBadge(); }
}

async function onMessage(m) {
  if (m?.t !== 'cmd') return;
  const cmd = cleanCommand(m);
  if (!cmd) return typeof m.id === 'string' ? send({t: 'result', id: m.id.slice(0, 40), ...fail('bad_request', 'That command is not one this extension takes.')}) : undefined;
  let out;
  try { out = await run(cmd); } catch (e) { out = fail('failed', String(e?.message ?? e).slice(0, 200)); }
  // a Stop or Pause that landed while this was running wins: nothing it read is handed over, and a tab it opened closes
  if (cmd.verb !== 'stop' && out.ok && (await local()).paused) {
    await closeTabs((await ours()).map(t => t.id));
    out = fail('paused', 'Playground was paused in this browser while this was running. Nothing was handed over.');
  }
  const where = whereOf(out.ok ? out.data?.url : cmd.args.url);
  await note({at: Date.now(), verb: cmd.verb, where, outcome: out.ok ? 'ok' : out.error.code, ...(!out.ok && out.error.what && {note: out.error.what})});
  send({t: 'result', id: cmd.id, ...out});
  pushState();
}

// ---- the log: one line per command, kept here for the popup and sent to the companion for the panel
async function note(entry) {
  const {log} = await local();
  await chrome.storage.local.set({log: [...log, entry].slice(-LOG_MAX)});
  send({t: 'log', entry});
}

// ---- Playground's own tabs
async function ours() {
  const s = await session(), live = [];
  for (const id of Object.keys(s.tabs).map(Number)) {
    try { live.push(await chrome.tabs.get(id)); } catch { delete s.tabs[id]; }
  }
  if (live.length !== Object.keys(s.tabs).length) await chrome.storage.session.set({tabs: s.tabs});
  return live;
}

async function intoGroup(tabId) {
  const s = await session();
  let groupId = s.groupId;
  try { if (groupId !== null) await chrome.tabGroups.get(groupId); } catch { groupId = null; }
  groupId = await chrome.tabs.group(groupId === null ? {tabIds: [tabId]} : {tabIds: [tabId], groupId});
  await chrome.tabGroups.update(groupId, {title: GROUP_TITLE, color: 'blue', collapsed: true});
  await chrome.storage.session.set({groupId});
}

/** Resolves when the tab has started loading and then finished (or after `ms`): asked for before the tab is sent somewhere. */
const settled = (tabId, ms) => new Promise(done => {
  let began = false;
  const finish = () => { clearTimeout(timer); chrome.tabs.onUpdated.removeListener(on); done(); };
  const on = (id, change) => { if (id !== tabId) return; if (change.status === 'loading') began = true; else if (change.status === 'complete' && began) finish(); };
  const timer = setTimeout(finish, ms);
  chrome.tabs.onUpdated.addListener(on);
});

async function closeTabs(ids) {
  const s = await session();
  for (const id of ids) { delete s.tabs[id]; try { await chrome.tabs.remove(id); } catch { /* already gone */ } }
  await chrome.storage.session.set({tabs: s.tabs});
  await fence();
}

/** The address rules as requests the browser refuses to send, for Playground's own tabs only: a redirect or a page's own
 *  script cannot take one of them to a quiz, a checkout or a bank, not even for the moment before the tab is closed.
 *  (Chrome applies these only on sites the person allowed; the address check before every read covers the rest.) */
async function fence() {
  const ids = Object.keys((await session()).tabs).map(Number);
  const old = (await chrome.declarativeNetRequest.getSessionRules()).map(r => r.id);
  const addRules = ids.length ? netRules().map((condition, i) => ({id: i + 1, priority: 1, action: {type: 'block'}, condition: {...condition, tabIds: ids, resourceTypes: ['main_frame', 'sub_frame']}})) : [];
  await chrome.declarativeNetRequest.updateSessionRules({removeRuleIds: old, addRules});
}

const movedAway = new Map();  // tab id -> why the watcher closed it, for the open that is still waiting on that tab

const mark = tabId => chrome.scripting.executeScript({target: {tabId}, func: showMarker, args: [MARKER_WORDS]}).catch(() => undefined);

// ---- asking the person. Chrome only shows its permission prompt from a click inside the extension, so a site that is
// not allowed yet waits in the popup (and on the badge) until they answer there.
const siteWaiters = new Map();  // site -> Set of resolvers
const thisWaiters = new Set();

const allowed = u => chrome.permissions.contains({origins: siteOf(u).origins});

async function setPending(change) {
  const s = await session();
  const pending = change(s.pending).slice(-12);
  await chrome.storage.session.set({pending});
  setBadge();
  pushState();
}

function waitFor(set, ms) {
  return new Promise(done => {
    const finish = v => { clearTimeout(timer); set.delete(finish); done(v); };
    const timer = setTimeout(() => finish(null), ms);
    set.add(finish);
  });
}

async function askSite(u, ms) {
  const {site, origins} = siteOf(u);
  await setPending(p => [...p.filter(x => !(x.kind === 'site' && x.site === site)), {kind: 'site', site, origins, at: Date.now()}]);
  if (!ms) return false;
  if (!siteWaiters.has(site)) siteWaiters.set(site, new Set());
  return (await waitFor(siteWaiters.get(site), ms)) === true;
}

async function setBadge() {
  const [{paused, pair}, {pending}] = await Promise.all([local(), session()]);
  const text = paused ? 'II' : pending.length ? '!' : '';
  await chrome.action.setBadgeText({text});
  await chrome.action.setBadgeBackgroundColor({color: paused ? '#8a8f98' : '#d97706'});
  await chrome.action.setTitle({title: !pair ? 'Playground: not connected' : paused ? 'Playground: paused' : pending.length ? 'Playground is waiting for you to allow a site' : ws ? 'Playground: connected' : 'Playground: waiting for the Playground app'});
}

// ---- the verbs
async function describe(tab) {
  return {tab: tab.id, url: tab.url ?? '', title: tab.title ?? ''};
}

/** Reads one tab after checking where it is now. `fresh` tabs the person owns (this page) keep no marker for long. */
async function readTab(tab, from) {
  if (!tab.url) return fail('needs_permission', 'This tab moved to a site Playground is not allowed on yet (often a sign-in page). Nothing was read.');
  const v = verdict(tab.url);
  if (!v.ok) return fail(v.code, v.message, {what: v.what});
  const [got] = await chrome.scripting.executeScript({target: {tabId: tab.id}, func: readPage, args: [from ?? 0, READ_MAX]});
  const page = got?.result;
  if (!page) return fail('failed', 'The page could not be read.');
  // the page's own idea of its address is checked too: it can change without the tab reloading
  const now = verdict(page.url);
  if (!now.ok) return fail(now.code, now.message, {what: now.what});
  return ok({tab: tab.id, ...page});
}

async function run({verb, args}) {
  if (verb === 'stop') { await stopAll(false); return ok({}); }
  if ((await local()).paused) return fail('paused', 'Playground is paused in this browser. Only the person can resume it, from the Playground extension.');

  if (verb === 'list_tabs') return ok({tabs: await Promise.all((await ours()).map(describe))});

  if (verb === 'open') {
    const v = verdict(args.url);
    if (!v.ok) return fail(v.code, v.message, {what: v.what});
    const {site} = siteOf(v.url);
    if (!(await allowed(v.url)) && !(await askSite(v.url, Math.min(args.wait ?? 0, WAIT_MAX_MS))))
      return fail('needs_permission', `The person has not allowed Playground on ${site} yet. The Playground extension is asking them now.`, {site});
    if ((await ours()).length >= MAX_TABS) return fail('too_many_tabs', `Playground already has ${MAX_TABS} tabs open. Close one first.`);
    // the tab starts empty and is fenced before it is sent anywhere, so its very first request is already under the rules
    const tab = await chrome.tabs.create({url: 'about:blank', active: false});
    const s = await session();
    await chrome.storage.session.set({tabs: {...s.tabs, [tab.id]: {at: Date.now()}}});
    let now;
    try {
      await fence();
      await intoGroup(tab.id);
      const loaded = settled(tab.id, LOAD_MS);
      await chrome.tabs.update(tab.id, {url: v.url.href});
      await loaded;
      now = await chrome.tabs.get(tab.id);
    } catch (e) {
      // the tab is gone: the watcher below closed it because it moved to a page that is never read
      const why = movedAway.get(tab.id);
      movedAway.delete(tab.id);
      if (!why) throw e;
      return fail(why.code, `${why.message} The page redirected there, so the tab was closed.`, {what: why.what});
    }
    // a redirect may have landed somewhere that is never read, or on a site that is not allowed: the tab does not stay
    const after = now.url ? verdict(now.url) : null;
    if (!after) { await closeTabs([tab.id]); return fail('needs_permission', 'The page sent the browser on to another site that Playground is not allowed on (often a sign-in page). The tab was closed. The person can open it themselves and sign in.'); }
    if (!after.ok) { await closeTabs([tab.id]); return fail(after.code, `${after.message} The page redirected there, so the tab was closed.`, {what: after.what}); }
    await mark(tab.id);
    return ok(await describe(now));
  }

  if (verb === 'read') {
    const tab = (await ours()).find(t => t.id === args.tab);
    if (!tab) return fail('not_ours', 'That is not a tab Playground opened. Only its own tabs can be read this way.');
    const out = await readTab(tab, args.from);
    if (out.ok) await mark(tab.id);
    else if (out.error.code === 'blocked' || out.error.code === 'graded') await closeTabs([tab.id]);
    return out;
  }

  if (verb === 'read_focused') {
    let [tab] = await chrome.tabs.query({active: true, lastFocusedWindow: true});
    if (!tab) return fail('failed', 'No browser window is open.');
    // The person's own tab is read only on their yes for that tab, given in the popup, each time: an allowed site does
    // not make every page they have open there readable. (Opening the popup also lends the tab to the extension, which
    // is how a site that is not allowed yet can be read once.)
    const s = await session();
    const lent = s.thisGrant && s.thisGrant.tabId === tab.id && Date.now() - s.thisGrant.at < THIS_GRANT_MS;
    if (!lent) {
      await setPending(p => [...p.filter(x => x.kind !== 'this'), {kind: 'this', site: '', at: Date.now()}]);
      const wait = Math.min(args.wait ?? 0, WAIT_MAX_MS);
      const got = wait ? await waitFor(thisWaiters, wait) : null;
      if (got !== tab.id) return fail('needs_permission', 'The person has not said yes to Playground reading the page they are on. The Playground extension is asking them now: they click its icon and choose.');
    }
    tab = await chrome.tabs.get(tab.id);
    const out = await readTab(tab, args.from);
    // "Allow once" is one page: what was lent is used up by the read, and a longer page reads on only while it is the same page
    const lentNow = (await session()).thisGrant;
    if (lentNow && (!out.ok || out.data.length <= out.data.from + out.data.text.length)) await chrome.storage.session.set({thisGrant: null});
    if (out.ok) {
      await chrome.scripting.executeScript({target: {tabId: tab.id}, func: showMarker, args: ['Playground read this page']}).catch(() => undefined);
      setTimeout(() => chrome.scripting.executeScript({target: {tabId: tab.id}, func: hideMarker}).catch(() => undefined), 4000);
    }
    return out;
  }

  if (verb === 'close') {
    const mine = await ours();
    if (args.tab !== undefined && !mine.some(t => t.id === args.tab)) return fail('not_ours', 'That is not a tab Playground opened.');
    const ids = args.tab === undefined ? mine.map(t => t.id) : [args.tab];
    await closeTabs(ids);
    return ok({closed: ids.length});
  }
  return fail('bad_request', 'That command is not one this extension takes.');
}

/** Stop: every Playground tab closes and nothing waits any more. When the person pressed it, Playground also stays paused. */
async function stopAll(byPerson) {
  if (byPerson) await chrome.storage.local.set({paused: true});
  for (const set of [...siteWaiters.values(), thisWaiters]) for (const finish of [...set]) finish(null);
  await closeTabs((await ours()).map(t => t.id));
  await chrome.storage.session.set({pending: [], thisGrant: null});
  if (byPerson) await note({at: Date.now(), verb: 'pause', where: '', outcome: 'ok', note: 'by you'});
  setBadge();
  pushState();
}

let pushing = null;
function pushState() {
  clearTimeout(pushing);
  pushing = setTimeout(async () => send({t: 'state', ...(await stateNow())}), 150);
}

async function stateNow() {
  const [{paused, pair}, {pending}, tabs, perms] = await Promise.all([local(), session(), ours(), chrome.permissions.getAll()]);
  return {
    paired: !!pair, stale: pair?.stale === true, port: pair?.port ?? null, connected: !!ws, paused,
    // (the address without its query or fragment: a link's secrets stay in the browser)
    tabs: tabs.map(t => ({id: t.id, url: barest(t.url), title: t.title ?? '', busy: t.status !== 'complete'})),
    pending: pending.map(p => ({site: p.site, kind: p.kind})),
    sites: (perms.origins ?? []).map(o => o.replace(/^\w+:\/\//, '').replace(/\/\*$/, '')),
  };
}

// ---- the browser's own events
chrome.tabs.onRemoved.addListener(async id => {
  const s = await session();
  if (s.tabs[id]) { delete s.tabs[id]; await chrome.storage.session.set({tabs: s.tabs}); await fence(); pushState(); }
});

chrome.tabs.onUpdated.addListener(async (id, change, tab) => {
  const s = await session();
  if (!s.tabs[id]) return;
  // a Playground tab that takes itself somewhere that is never read is closed on the spot
  const moved = change.url ? verdict(change.url) : null;
  if (moved && !moved.ok) {
    movedAway.set(id, moved);
    await closeTabs([id]);
    await note({at: Date.now(), verb: 'close', where: whereOf(change.url), outcome: 'ok', note: 'the tab moved to a page that is never read'});
    return pushState();
  }
  if (change.status === 'complete' && tab.url && !(await local()).paused) await mark(id);
  if (change.status || change.title || change.url) pushState();
});

chrome.permissions.onAdded.addListener(async added => {
  const sites = (added.origins ?? []).map(o => o.replace(/^\w+:\/\//, '').replace(/\/\*$/, ''));
  for (const site of sites) for (const finish of [...(siteWaiters.get(site) ?? [])]) finish(true);
  await setPending(p => p.filter(x => !(x.kind === 'site' && sites.includes(x.site))));
});
chrome.permissions.onRemoved.addListener(() => pushState());

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  // from a web page's tab it can only be the Stop on the marker; everything else is the extension's own popup
  if (!sender.url?.startsWith(chrome.runtime.getURL(''))) {
    if (m?.t === 'stop') stopAll(true).then(() => reply({ok: true}));
    else reply({ok: false});
    return true;
  }
  fromPopup(m).then(reply, () => reply({ok: false}));
  return true;
});

async function fromPopup(m) {
  if (m?.t === 'state') { connect(); return {...(await stateNow()), log: (await local()).log.slice(-60)}; }
  if (m?.t === 'pair') {
    const code = cleanCode(m.code), port = cleanPort(m.port);
    if (!code) return {ok: false, why: 'bad-code'};
    if (!port) return {ok: false, why: 'bad-port'};
    return dial(port, 'pair', code);
  }
  if (m?.t === 'unpair') {
    await stopAll(false);
    send({t: 'unpair'});  // the companion forgets this browser too
    await chrome.storage.local.remove('pair');
    if (ws) ws.close();
    setBadge();
    return {ok: true};
  }
  if (m?.t === 'pause') {
    if (m.on === true) await stopAll(true);
    else { await chrome.storage.local.set({paused: false}); await note({at: Date.now(), verb: 'resume', where: '', outcome: 'ok', note: 'by you'}); setBadge(); pushState(); }
    return {ok: true};
  }
  if (m?.t === 'stop') { await stopAll(true); return {ok: true}; }
  // "this page": the popup was opened on the tab, which lends it to the extension until it navigates
  if (m?.t === 'grant-this' && Number.isInteger(m.tabId)) {
    await chrome.storage.session.set({thisGrant: {tabId: m.tabId, at: Date.now()}});
    await setPending(p => p.filter(x => x.kind !== 'this'));
    for (const finish of [...thisWaiters]) finish(m.tabId);
    return {ok: true};
  }
  if (m?.t === 'decline' && (m.kind === 'this' || typeof m.site === 'string')) {
    await setPending(p => p.filter(x => !(x.kind === m.kind && (m.kind === 'this' || x.site === m.site))));
    for (const finish of [...(m.kind === 'this' ? thisWaiters : siteWaiters.get(m.site) ?? [])]) finish(null);
    return {ok: true};
  }
  if (m?.t === 'clear-log') { await chrome.storage.local.set({log: []}); return {ok: true}; }
  return {ok: false};
}

// a service worker sleeps when idle: these wake it and bring the socket back
chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
chrome.alarms.get('reconnect').then(a => a ?? chrome.alarms.create('reconnect', {periodInMinutes: 1}));
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'reconnect') connect(); });
connect();
setBadge();
