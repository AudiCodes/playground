// Connections, the pure half (Connections.tsx draws it, convex/profiles.ts stores it, convex/ai/store.ts tells a chat).
// The learner's own Claude connectors (connectorRow and below) are not stored here at all: the companion on their Mac
// detects them and holds which are on (local/connectors.mjs); this file only reads its answer and words the rows.
// A learner has one set of connections for the whole account, the same in every mode. Before that they were kept per
// mode, and those rows are still read: nothing is migrated, so an old profile keeps working until it is next changed.
import {modesOf, resolveMode, type Mode} from './modes';

// The school services the page names. 'other' is any site that is none of them (a student portal, a department site).
export const SERVICES = [
  {id: 'canvas', name: 'Canvas', mark: 'C', hint: 'canvas.yourschool.edu', does: 'The tutor can read your modules and files.'},
  {id: 'blackboard', name: 'Blackboard', mark: 'B', hint: 'blackboard.yourschool.edu', does: 'The tutor can read your course content and announcements.'},
  {id: 'moodle', name: 'Moodle', mark: 'M', hint: 'moodle.yourschool.edu', does: 'The tutor can read your course pages and resources.'},
  {id: 'd2l', name: 'D2L Brightspace', mark: 'D', hint: 'yourschool.brightspace.com', does: 'The tutor can read your course content and quizzes.'},
  {id: 'other', name: 'Other school site', mark: '', hint: 'portal.yourschool.edu', does: 'Any other site your school uses, such as a student portal.'},
] as const;
export type ServiceId = typeof SERVICES[number]['id'];
export const isService = (s: unknown): s is ServiceId => SERVICES.some(x => x.id === s);

/** What a profile holds about connections: `connected` is the account's one set, `connections` the older per-mode rows. */
export type Connected = {mode?: string; modes?: Mode[] | null; connected?: {school?: string; service?: string} | null; connections?: Record<string, {school?: string} | undefined> | null};

/** Which service an address belongs to: what was saved with it, else read off the host, else 'other'. An address saved
 *  before services were named has none stored, and most say it in their host (canvas.school.edu, school.instructure.com). */
export function serviceOf(address: string, saved?: string | null): ServiceId {
  if (isService(saved)) return saved;
  let host = '';
  try { host = new URL(address).hostname.toLowerCase(); } catch { return 'other'; }
  if (/(^|\.)canvas\.|instructure\.com$/.test(host)) return 'canvas';
  if (/blackboard/.test(host)) return 'blackboard';
  if (/moodle/.test(host)) return 'moodle';
  if (/brightspace|(^|\.)d2l\./.test(host)) return 'd2l';
  return 'other';
}

/** The account's school connection. Once the account-wide one was ever written it decides, even when it is empty: a
 *  disconnect must not bring an old per-mode address back. Before that, the per-mode rows are read: the mode the
 *  learner is in first, then their modes in order, then any row left from a deleted mode. */
export function connectionOf(p?: Connected | null): {school: string; service: ServiceId} | undefined {
  if (!p) return undefined;
  const made = (school?: string, service?: string) => school ? {school, service: serviceOf(school, service)} : undefined;
  if (p.connected) return made(p.connected.school, p.connected.service);
  const by = p.connections ?? {}, modes = modesOf(p.modes);
  const order = [resolveMode(modes, p.mode), ...modes.map(m => m.id), ...Object.keys(by).sort()];
  for (const id of order) if (by[id]?.school) return made(by[id]!.school);
  return undefined;
}

/** The connected school site's address, for whoever only needs that (a new test's Browser panel, a test-making chat). */
export const schoolOf = (p?: Connected | null): string | undefined => connectionOf(p)?.school;

// "Use my sign-ins": the desktop app copies a browser's sign-ins into Playground's own browser (desktop/app-preload.js).
// The page only asks and shows the answer. A web build and an older app have no such bridge.
export type BrowserInfo = {id: string; name: string; isDefault: boolean};
export type ImportResult = {ok: true; count: number; sites: number} | {ok: false; error: string};
export type SignIns = {browsers(): Promise<BrowserInfo[]>; import(id: string): Promise<ImportResult>};

/** The sign-ins bridge when this window has a whole one, else null. */
export function signInsOf(w: unknown = typeof window === 'undefined' ? undefined : window): SignIns | null {
  const s = (w as {pgDesktop?: {signIns?: Partial<SignIns>}} | undefined)?.pgDesktop?.signIns;
  return s && typeof s.browsers === 'function' && typeof s.import === 'function' ? (s as SignIns) : null;
}

/** The browsers as the page lists them: the default one first, the rest by name. Anything that is not a browser row is dropped. */
export const listBrowsers = (got: unknown): BrowserInfo[] => (Array.isArray(got) ? got : [])
  .filter((b): b is BrowserInfo => !!b && typeof b.id === 'string' && !!b.id && typeof b.name === 'string' && !!b.name)
  .map(b => ({id: b.id, name: b.name, isDefault: b.isDefault === true}))
  .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));

// The last copy from each browser, kept on this Mac only (localStorage): the sign-ins never leave it, so neither does this.
export const LAST_KEY = 'pg.signins.last';
export type Last = {at: number; sites: number};
export function lastOf(raw: string | null): Record<string, Last> {
  let got: unknown;
  try { got = JSON.parse(raw ?? ''); } catch { return {}; }
  if (!got || typeof got !== 'object' || Array.isArray(got)) return {};
  const ok = (v: unknown): v is Last => !!v && typeof v === 'object' && Number.isFinite((v as Last).at) && Number.isFinite((v as Last).sites);
  return Object.fromEntries(Object.entries(got).filter(([, v]) => ok(v)).map(([k, v]) => [k, {at: (v as Last).at, sites: (v as Last).sites}]));
}

/** How long ago, in the fewest words: "just now", "5 minutes ago", "3 hours ago", "yesterday", "12 days ago". */
export function ago(at: number, now: number): string {
  const min = Math.floor(Math.max(0, now - at) / 60_000), n = (k: number, unit: string) => `${k} ${unit}${k === 1 ? '' : 's'} ago`;
  if (min < 1) return 'just now';
  if (min < 60) return n(min, 'minute');
  if (min < 60 * 24) return n(Math.floor(min / 60), 'hour');
  const days = Math.floor(min / (60 * 24));
  return days === 1 ? 'yesterday' : n(days, 'day');
}

export type Run = {state: 'working'} | {state: 'failed'; error: string} | undefined;
export type SignInRow = {line: string; tone?: 'ok' | 'bad'; action: string; busy: boolean};

/** One browser's row: the line under its name and the one button beside it. A copy that is running or has just failed
 *  is said first; otherwise the last copy that worked; otherwise nothing has been copied from it yet. */
export function signInRow(b: BrowserInfo, run: Run, last: Last | undefined, now: number): SignInRow {
  if (run?.state === 'working') return {line: `Copying your logins from ${b.name}. macOS may ask for permission.`, action: 'Copying…', busy: true};
  if (run?.state === 'failed') return {line: run.error.trim() || 'Couldn\'t copy your logins.', tone: 'bad', action: 'Try again', busy: false};
  if (last) return {line: `${last.sites} ${last.sites === 1 ? 'site' : 'sites'} ready, ${ago(last.at, now)}`, tone: 'ok', action: 'Refresh', busy: false};
  return {line: b.isDefault ? 'Your default browser' : 'Installed on this Mac', action: 'Use my logins', busy: false};
}

/** Why a typed school address cannot be saved, or null when it can (the address itself comes from schoolAddress). */
export const addressError = (typed: string, address: string | null, hint: string): string | null =>
  address ? null : !typed.trim() ? `Type your school\u2019s address, like ${hint}.` : `That is not a web address. Type it like ${hint}.`;

// The learner's own Claude connectors, as the companion on their Mac reports them (local/connectors.mjs gateOf). Which
// connectors exist, what each reads and how to add one all come from that answer: nothing about them is fixed here.
export type ConnectorState = 'connected' | 'needs-auth' | 'failed' | 'absent';
export type Connector = {id: string; name: string; does: string; add: string; state: ConnectorState; on: boolean};
export type ConnectorsPage = {connectors: Connector[]; others: string[]};
/** The page, 'failed' when the companion is there and could not ask Claude, null where there is no companion. */
export type ConnectorsAnswer = ConnectorsPage | 'failed' | null;

const STATES: readonly string[] = ['connected', 'needs-auth', 'failed', 'absent'];
/** The companion's answer as the page reads it, or null when it is not one. Rows that are not whole are dropped. */
export function readConnectors(raw: unknown): ConnectorsPage | null {
  const got = raw as {connectors?: unknown; others?: unknown} | null;
  if (!got || typeof got !== 'object' || !Array.isArray(got.connectors)) return null;
  const text = (x: unknown, max: number) => (typeof x === 'string' ? x.slice(0, max) : '');
  const connectors = (got.connectors as Record<string, unknown>[]).filter(c => c && typeof c === 'object' && text(c.id, 40) && text(c.name, 60) && STATES.includes(c.state as string))
    .map(c => ({id: text(c.id, 40), name: text(c.name, 60), does: text(c.does, 240), add: text(c.add, 240), state: c.state as ConnectorState, on: c.on === true}));
  const others = (Array.isArray(got.others) ? got.others : []).filter((n): n is string => typeof n === 'string' && !!n).map(n => n.slice(0, 60)).slice(0, 40);
  return {connectors, others};
}

export type ConnectorRow = {tag: string; live: boolean; line: string; how?: string; action?: {label: string; on: boolean}};
/** One connector's row: its tag, the one line saying what a chat can read, how to connect it when it is not, and its
 *  one button. Only a connector that is connected in Claude can be turned on or off. */
export function connectorRow(c: Connector): ConnectorRow {
  if (c.state === 'connected') return c.on
    ? {tag: 'Connected', live: true, line: c.does, action: {label: 'Turn off', on: false}}
    : {tag: 'Off', live: false, line: c.does, action: {label: 'Turn on', on: true}};
  if (c.state === 'needs-auth') return {tag: 'Signed out', live: false, line: c.does, how: `${c.name} is signed out in Claude. In a terminal, run claude, type /mcp and sign in, then check again.`};
  if (c.state === 'failed') return {tag: 'Not reached', live: false, line: c.does, how: `Claude could not reach ${c.name} just now. Check again in a moment.`};
  return {tag: 'Not connected', live: false, line: c.does, how: c.add};
}

/** What the group says in place of rows, or null when there are rows to show. */
export function connectorsNote(answer: ConnectorsAnswer | undefined): {text: string; tone?: 'bad'} | null {
  if (answer === undefined) return {text: 'Asking Claude what is connected…'};
  if (answer === null) return {text: 'This needs Playground running on your Mac, with Claude Code signed in.'};
  if (answer === 'failed') return {text: 'Claude could not be asked what is connected. Check that Claude Code is installed and signed in on this Mac, then check again.', tone: 'bad'};
  return answer.connectors.length ? null : {text: 'Connectors are switched off on this Mac.'};
}

/** The line under the rows about servers Playground does not read, or null when there are none. */
export const othersLine = (others: string[]): string | null => !others.length ? null
  : `Not read by chats: ${others.slice(0, 8).join(', ')}${others.length > 8 ? ` and ${others.length - 8} more` : ''}. Playground only reads sources whose read-only tools it knows.`;
