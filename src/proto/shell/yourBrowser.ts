// "Your browser", the pure half: the learner's own browser, connected through the Playground extension. The companion
// on their Mac holds the truth (local/real-browser.mjs); this file reads its answer and words the Connections row and
// the Browser panel's remote view (RealBrowser.tsx draws them, convex/localBrowser.ts asks the companion).
// Titles and addresses here are the web's own words: they are bounded when read and only ever shown as text.

export type RealTab = {id: number; url: string; title: string; busy: boolean};
export type RealEntry = {at: number; verb: string; where: string; outcome: string; note?: string};
export type RealState = {
  paired: boolean; connected: boolean; browser: {name: string; version: string} | null;
  paused: boolean; pausedBy: 'app' | 'browser' | null;
  tabs: RealTab[]; pending: {site: string; kind: 'site' | 'this'}[]; sites: string[]; log: RealEntry[];
  last: {title: string; url: string; at: number} | null;
  /** where the extension's folder is on this Mac, for "Load unpacked" */
  extensionDir: string | null;
  /** only in the answer to "pair": the one-time code and when it stops working */
  code?: string; expires?: number;
};
/** The state, 'failed' when the companion did not answer, null where there is no companion. */
export type RealAnswer = RealState | 'failed' | null;

const text = (x: unknown, max: number) => (typeof x === 'string' ? x.slice(0, max) : '');
const list = (x: unknown, max: number): Record<string, unknown>[] => (Array.isArray(x) ? x.slice(0, max).filter(r => r && typeof r === 'object') : []);

/** The companion's answer as the app reads it, or null when it is not one. */
export function readReal(raw: unknown): RealState | null {
  const got = raw as Record<string, unknown> | null;
  if (!got || typeof got !== 'object' || typeof got.paired !== 'boolean') return null;
  const b = got.browser as Record<string, unknown> | null, last = got.last as Record<string, unknown> | null;
  const code = text(got.code, 9);
  return {
    paired: got.paired, connected: got.connected === true,
    browser: b && typeof b === 'object' ? {name: text(b.name, 40) || 'A Chromium browser', version: text(b.version, 20)} : null,
    paused: got.paused === true, pausedBy: got.pausedBy === 'app' || got.pausedBy === 'browser' ? got.pausedBy : null,
    tabs: list(got.tabs, 12).filter(t => Number.isInteger(t.id)).map(t => ({id: t.id as number, url: text(t.url, 2000), title: text(t.title, 200), busy: t.busy === true})),
    pending: list(got.pending, 12).map(p => ({site: text(p.site, 253), kind: p.kind === 'this' ? 'this' as const : 'site' as const})),
    sites: (Array.isArray(got.sites) ? got.sites : []).filter((s): s is string => typeof s === 'string' && !!s).slice(0, 200).map(s => s.slice(0, 253)),
    log: list(got.log, 60).filter(e => Number.isFinite(e.at) && typeof e.verb === 'string').map(e => ({at: e.at as number, verb: text(e.verb, 20), where: text(e.where, 160), outcome: text(e.outcome, 24), ...(text(e.note, 120) && {note: text(e.note, 120)})})),
    last: last && typeof last === 'object' && Number.isFinite(last.at) ? {title: text(last.title, 200), url: text(last.url, 2000), at: last.at as number} : null,
    extensionDir: text(got.extensionDir, 400) || null,
    ...(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code) && Number.isFinite(got.expires) && {code, expires: got.expires as number}),
  };
}

/** "Chrome 157", "Chromium", "your browser". */
export const browserName = (s: Pick<RealState, 'browser'>): string => s.browser ? [s.browser.name.replace(/^Google /, ''), s.browser.version].filter(Boolean).join(' ') : 'your browser';

/** Where things stand, as one word the page and the panel both switch on. */
export type RealStatus = 'asking' | 'none' | 'failed' | 'unpaired' | 'offline' | 'paused' | 'ready';
export function realStatus(a: RealAnswer | undefined): RealStatus {
  if (a === undefined) return 'asking';
  if (a === null) return 'none';
  if (a === 'failed') return 'failed';
  if (!a.paired) return 'unpaired';
  if (!a.connected) return 'offline';
  return a.paused ? 'paused' : 'ready';
}

export type RealAct = 'pair' | 'unpair' | 'stop' | 'resume';
export type RealRow = {tag?: string; live?: boolean; line: string; tone?: 'bad'; waiting?: string; actions: {do: RealAct; label: string; primary?: boolean; quiet?: boolean}[]};

/** The site (or page) the extension is waiting for the learner to allow, in words; undefined when nothing waits. */
export function waitingLine(s: RealState): string | undefined {
  const p = s.pending[0];
  if (!p || s.paused) return undefined;
  return p.kind === 'this' ? 'Waiting for you: click the Playground icon in your browser to let it read the page you are on.'
    : `Waiting for you: click the Playground icon in your browser and allow ${p.site}.`;
}

/** The Connections row: its tag, its line, and its buttons. */
export function realRow(a: RealAnswer | undefined): RealRow {
  const status = realStatus(a);
  if (status === 'asking') return {line: 'Looking for your browser…', actions: []};
  if (status === 'none') return {line: 'This needs Playground running on your Mac.', actions: []};
  if (status === 'failed') return {line: 'Playground on this Mac did not answer. Check that it is running, then open this page again.', tone: 'bad', actions: []};
  const s = a as RealState, name = browserName(s), off = {do: 'unpair' as const, label: 'Disconnect', quiet: true};
  if (status === 'unpaired') return {tag: 'Not connected', line: 'The tutor reads your class pages in the browser you already use, signed in as you, in background tabs. It only reads.', actions: [{do: 'pair', label: s.code ? 'New code' : 'Get a code', primary: !s.code}]};
  if (status === 'offline') return {tag: 'Not open', line: `Paired with ${name}, which is not open right now (or its Playground extension is off).`, actions: [off]};
  if (status === 'paused') return s.pausedBy === 'browser'
    ? {tag: 'Paused', line: `Paused in ${name}. Resume it from the Playground extension there.`, actions: [off]}
    : {tag: 'Paused', line: 'Stopped here. Nothing is opened or read until you resume.', actions: [{do: 'resume', label: 'Resume'}, off]};
  return {tag: 'Connected', live: true, line: `${name}. Reads only, in its own background tabs. Never graded work, banking or payment pages.`, waiting: waitingLine(s), actions: [{do: 'stop', label: 'Stop'}, off]};
}

/** The steps to add the extension while it is not in the Chrome Web Store yet. */
export const loadSteps = (dir: string | null): string[] => [
  'In Chrome (or Edge, Brave, Arc, Aside), open chrome://extensions.',
  'Turn on Developer mode, at the top right.',
  `Press Load unpacked and choose ${dir ? `this folder: ${dir}` : 'the extension folder inside your Playground folder'}.`,
  'Press Get a code here, click the Playground icon in the browser’s toolbar, and type the code.',
];

const DID: Record<string, string> = {open: 'Opened', read: 'Read', read_focused: 'Read your page', list_tabs: 'Listed its tabs', close: 'Closed', stop: 'Stopped', pause: 'Paused', resume: 'Resumed'};
const DID_NOT: Record<string, string> = {open: 'Did not open', read: 'Did not read', read_focused: 'Did not read your page', list_tabs: 'Did not list its tabs', close: 'Did not close', stop: 'Did not stop'};
const WHY_NOT: Record<string, string> = {paused: 'paused', blocked: 'a page Playground never reads', graded: 'graded work', bad_address: 'not a web page', needs_permission: 'waiting for you to allow the site', not_ours: 'not one of its tabs', too_many_tabs: 'too many tabs open', bad_request: 'not a command it takes', failed: 'it failed'};

/** One line of the action log, in words: what was done (or not, and why), where, and when. */
export function logLine(e: RealEntry): {time: string; text: string; bad: boolean} {
  const bad = e.outcome !== 'ok', d = new Date(e.at), two = (n: number) => String(n).padStart(2, '0');
  const why = [bad ? WHY_NOT[e.outcome] ?? 'it failed' : '', e.note ?? ''].filter(Boolean).join(': ');
  return {time: `${two(d.getHours())}:${two(d.getMinutes())}`, bad, text: `${(bad ? DID_NOT : DID)[e.verb] ?? e.verb}${e.where ? ` ${e.where}` : ''}${why ? ` (${why})` : ''}`};
}

/** A tab's site, for the list: "canvas.school.edu". */
export const siteOfTab = (url: string): string => { try { return new URL(url).hostname; } catch { return ''; } };
