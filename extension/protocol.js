// The messages between the extension and the companion on this computer, and the handshake that opens the socket.
// Both sides import this file (the extension's service worker and local/real-browser.mjs), so neither can drift.
//
// Handshake. Nothing secret crosses the socket: each side proves it holds the shared key by signing both sides' nonces.
//   companion -> {t: 'challenge', v, nonce}
//   extension -> {t: 'hello', v, mode: 'pair' | 'resume', nonce, proof, browser}      proof = sign(key, 'ext', theirs, mine)
//   companion -> {t: 'welcome', proof}  or  {t: 'refused', why}                       proof = sign(key, 'srv', theirs, mine)
// The key the first time (mode 'pair') is the one-time pairing code, stretched with both nonces (codeKey: a short code
// that someone recorded off the wire must cost real work per guess); afterwards it is the token both sides derive
// from that key and the two nonces (tokenFrom). The extension checks the companion's proof too, so another program that
// took the companion's port cannot give it commands.
//
// After the handshake:
//   companion -> {t: 'cmd', id, verb, args}
//   extension -> {t: 'result', id, ok: true, data} | {t: 'result', id, ok: false, error: {code, message, ...}}
//   extension -> {t: 'state', paused, tabs, pending, sites}     whenever any of it changes
//   extension -> {t: 'log', entry}                              one line per command, never a page's words
//   extension -> {t: 'ping'}, companion -> {t: 'pong'}          keeps the service worker awake
//   extension -> {t: 'unpair'}                                  the person disconnected in the browser: forget the pairing
//
// Every verb reads. There is no click, type, submit or navigate-a-page-the-person-opened in this version, and no
// screenshot: Chrome only gives an extension a tab's picture with the '<all_urls>' or 'activeTab' permission, never
// with a per-site grant (measured in headless Chromium, 2026-11-18).

export const VERSION = 1;
export const SOCKET_PATH = '/v1/real-browser/socket';
export const DEFAULT_PORT = 8795;
export const PING_MS = 20_000;
export const READ_MAX = 20_000;  // characters of a page's words in one read
export const MAX_TABS = 8;
export const WAIT_MAX_MS = 30_000;  // how long a command may wait for the person to allow a site

export const VERBS = ['list_tabs', 'open', 'read', 'read_focused', 'close', 'stop'];
export const LOG_VERBS = [...VERBS, 'pause', 'resume'];  // what the person did shows in the log too
export const CODES = ['paused', 'blocked', 'graded', 'bad_address', 'needs_permission', 'not_ours', 'too_many_tabs', 'bad_request', 'failed'];

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const bytes = text => new TextEncoder().encode(text);

async function sign(key, message) {
  const k = await crypto.subtle.importKey('raw', bytes(key), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, bytes(message)));
}

/** A fresh nonce: 32 hex characters. */
export const nonce = () => hex(crypto.getRandomValues(new Uint8Array(16)));
export const isNonce = v => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v);

/** The proof one side sends: who ('ext' or 'srv') signs the other side's nonce, then its own. */
export const proofOf = (key, who, theirs, mine) => sign(key, `${who}|${theirs}|${mine}`);

/** The lasting token both sides derive when a pairing code is accepted. Never sent. */
export const tokenFrom = (key, serverNonce, extNonce) => sign(key, `token|${serverNonce}|${extNonce}`);

export const CODE_ROUNDS = 300_000;
/** The key a pairing handshake is signed with: the typed code, stretched (PBKDF2) and tied to this connection's nonces. */
export async function codeKey(code, serverNonce, extNonce) {
  const base = await crypto.subtle.importKey('raw', bytes(code), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt: bytes(`playground-pair|${serverNonce}|${extNonce}`), iterations: CODE_ROUNDS}, base, 256));
}

/** Two strings compared without stopping at the first difference. */
export function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// a pairing code: 8 characters with no look-alikes, shown as XXXX-XXXX
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** A typed pairing code as the key it is ("abcd-efgh" -> "ABCDEFGH"); null when it cannot be one. */
export function cleanCode(typed) {
  const c = String(typed ?? '').toUpperCase().replace(/[\s-]/g, '');
  return c.length === 8 && [...c].every(ch => CODE_ALPHABET.includes(ch)) ? c : null;
}

/** A port on this computer the extension may connect to; null otherwise. */
export const cleanPort = v => { const n = Number(v); return Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : null; };

const int = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : undefined);

/** A verb's arguments with only the known fields kept; null when a needed one is missing or malformed. */
export function cleanArgs(verb, raw) {
  const a = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  if (verb === 'list_tabs' || verb === 'stop') return {};
  if (verb === 'open') return typeof a.url === 'string' && a.url.length <= 2000 && /^https?:\/\//i.test(a.url) ? {url: a.url, ...(int(a.wait, 0, WAIT_MAX_MS) !== undefined && {wait: a.wait})} : null;
  if (verb === 'read') return int(a.tab, 0, 2 ** 31) === undefined ? null : {tab: a.tab, ...(int(a.from, 1, 10_000_000) && {from: a.from})};
  if (verb === 'read_focused') return {...(int(a.from, 1, 10_000_000) && {from: a.from}), ...(int(a.wait, 0, WAIT_MAX_MS) !== undefined && {wait: a.wait})};
  if (verb === 'close') return a.tab === undefined ? {} : int(a.tab, 0, 2 ** 31) === undefined ? null : {tab: a.tab};
  return null;
}

/** A command as the extension takes it: {id, verb, args}; null for anything else. */
export function cleanCommand(m) {
  if (!m || m.t !== 'cmd' || typeof m.id !== 'string' || !/^[\w-]{1,40}$/.test(m.id) || !VERBS.includes(m.verb)) return null;
  const args = cleanArgs(m.verb, m.args);
  return args ? {id: m.id, verb: m.verb, args} : null;
}

const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

/** A result as the companion takes it: {id, ok, data} or {id, ok: false, error}; null for anything else. */
export function cleanResult(m) {
  if (!m || m.t !== 'result' || typeof m.id !== 'string' || !/^[\w-]{1,40}$/.test(m.id)) return null;
  if (m.ok === true) return {id: m.id, ok: true, data: m.data && typeof m.data === 'object' ? m.data : {}};
  const e = m.error && typeof m.error === 'object' ? m.error : {};
  return {id: m.id, ok: false, error: {code: CODES.includes(e.code) ? e.code : 'failed', message: text(e.message, 400) || 'The browser refused.', ...(text(e.what, 80) && {what: text(e.what, 80)}), ...(text(e.site, 253) && {site: text(e.site, 253)})}};
}

/** The extension's state as the companion keeps it. Every field is the browser's own word: bounded here, shown as data. */
export function cleanState(m) {
  const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
  return {
    paused: m?.paused === true,
    tabs: list(m?.tabs, MAX_TABS).filter(t => t && Number.isInteger(t.id)).map(t => ({id: t.id, url: text(t.url, 2000), title: text(t.title, 200), busy: t.busy === true})),
    pending: list(m?.pending, 12).map(p => ({site: text(p?.site, 253), kind: p?.kind === 'this' ? 'this' : 'site'})).filter(p => p.site || p.kind === 'this'),
    sites: list(m?.sites, 200).map(s => text(s, 253)).filter(Boolean),
  };
}

/** One line of the action log: when, which verb, where (host and path only), and how it ended. */
export function cleanEntry(e) {
  if (!e || typeof e !== 'object' || !Number.isFinite(e.at) || !LOG_VERBS.includes(e.verb)) return null;
  return {at: e.at, verb: e.verb, where: text(e.where, 160), outcome: e.outcome === 'ok' || CODES.includes(e.outcome) ? e.outcome : 'failed', ...(text(e.note, 120) && {note: text(e.note, 120)})};
}

/** The browser as it names itself in the hello: a short plain name and version. */
export function cleanBrowser(b) {
  const plain = (v, max) => text(v, max).replace(/[^\w .()-]/g, '').trim();
  return {name: plain(b?.name, 40) || 'A Chromium browser', version: plain(b?.version, 20)};
}
