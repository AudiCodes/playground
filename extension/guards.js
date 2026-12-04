// What Playground never opens or reads in the person's browser, decided by address, in code, before any command runs.
// The service worker asks verdict() before it opens a tab, again once the tab has settled (a redirect may have moved it),
// and before every read. Nothing here can be switched off from the companion or from a page.
// gradedWork() is the same rule the desktop app holds (desktop/lib/graded.js); guards.test.mjs keeps the two in step.

const suffix = names => new RegExp(`(^|\\.)(${names.map(n => n.replace(/\./g, '\\.')).join('|')})$`, 'i');

const BANK_SITES = ['chase.com', 'bankofamerica.com', 'wellsfargo.com', 'citi.com', 'citibank.com', 'capitalone.com', 'usbank.com', 'pnc.com', 'td.com',
  'tdbank.com', 'truist.com', 'ally.com', 'discover.com', 'americanexpress.com', 'synchrony.com', 'sofi.com', 'chime.com', 'schwab.com', 'fidelity.com',
  'vanguard.com', 'etrade.com', 'robinhood.com', 'webull.com', 'interactivebrokers.com', 'tdameritrade.com', 'thinkorswim.com', 'tastytrade.com',
  'hsbc.com', 'hsbc.co.uk', 'barclays.com', 'barclays.co.uk', 'lloydsbank.com', 'natwest.com', 'rbs.co.uk', 'halifax.co.uk', 'nationwide.co.uk',
  'santander.com', 'santander.co.uk', 'monzo.com', 'starlingbank.com', 'revolut.com', 'coinbase.com', 'binance.com', 'binance.us', 'kraken.com',
  'gemini.com', 'crypto.com', 'bybit.com', 'okx.com', 'metamask.io', 'phantom.app', 'phantom.com'];
const PAYMENT_SITES = ['paypal.com', 'venmo.com', 'cash.app', 'wise.com', 'zellepay.com', 'klarna.com', 'affirm.com', 'afterpay.com', 'flywire.com',
  'payoneer.com', 'squareup.com', 'westernunion.com', 'remitly.com', 'pay.google.com', 'payments.google.com', 'wallet.google.com', 'pay.amazon.com',
  'dashboard.stripe.com', 'checkout.stripe.com', 'buy.stripe.com', 'billing.stripe.com', 'invoice.stripe.com', 'shop.app'];
const PASSWORD_SITES = ['1password.com', '1password.eu', '1password.ca', 'lastpass.com', 'bitwarden.com', 'bitwarden.eu', 'dashlane.com',
  'keepersecurity.com', 'nordpass.com', 'roboform.com', 'enpass.io', 'passwords.google.com', 'pass.proton.me'];
const SIGN_IN_SITES = ['accounts.google.com', 'myaccount.google.com', 'login.microsoftonline.com', 'login.live.com', 'account.microsoft.com',
  'appleid.apple.com', 'account.apple.com', 'idmsa.apple.com'];
const HOMEWORK_SITES = ['gradescope.com', 'turnitin.com', 'webassign.net', 'wileyplus.com', 'examsoft.com', 'proctoru.com', 'honorlock.com', 'proctorio.com',
  'mylab.pearson.com', 'pearsonmylabandmastering.com', 'connect.mheducation.com', 'newconnect.mheducation.com', 'achieve.macmillanlearning.com'];
const BANKS = suffix(BANK_SITES), PAYMENTS = suffix(PAYMENT_SITES), PASSWORDS = suffix(PASSWORD_SITES), SIGN_IN = suffix(SIGN_IN_SITES);
const MAIL = suffix(['mail.google.com', 'outlook.office.com', 'outlook.office365.com', 'outlook.live.com', 'outlook.com', 'mail.yahoo.com',
  'mail.proton.me', 'fastmail.com', 'icloud.com']);
// a part of the host name that says what the site is for, whatever the company: bank.example.com, pay.school.edu
const BANK_LABEL = /^(online|net|e|i|my|personal)?-?bank(ing)?$/i;
const PAY_LABEL = /^(pay|payment|payments|checkout|billing|secure-?pay|cashier)$/i;
const MAIL_LABEL = /^(mail|webmail|outlook|email)$/i;
const CHECKOUT_WORDS = 'checkout|check-out|payment|payments|pay|billing|purchase|place-order|buy-now|order-confirmation';
// opening an address is a request made as the person: an address that does something just by being opened is never opened
const ACTION_WORDS = 'logout|log-out|signout|sign-out|logoff|delete|destroy|remove|unsubscribe|deactivate|cancel-subscription';
const segment = words => new RegExp(`(^|\\/)(${words})(\\/|$|\\.)`, 'i');
const CHECKOUT_PATH = segment(CHECKOUT_WORDS), ACTION_PATH = segment(ACTION_WORDS);
const COMPOSE = /compose|mailto|newmessage|new-message|view=cm/i;

// graded work by its path, on the school sites (Canvas, Moodle, Blackboard, Brightspace) and on any site that words it this way
const GRADED_PATHS = [
  [/\/quizzes\/\d+/i, 'a quiz'],  // Canvas: a quiz, its take page, its submissions and history
  [/\/assignments\/\d+/i, 'an assignment'],  // Canvas: an assignment and its submission pages
  [/\/mod\/quiz\//i, 'a quiz'],  // Moodle
  [/\/mod\/(assign|workshop)\//i, 'an assignment'],
  [/\/webapps\/assessment\//i, 'a test'],  // Blackboard
  [/\/webapps\/assignment\//i, 'an assignment'],
  [/\/ultra\/.*\/(assessment|test|assignment)s?(\/|$)/i, 'an assessment'],
  [/\/d2l\/lms\/quizzing\//i, 'a quiz'],  // Brightspace
  [/\/d2l\/lms\/dropbox\//i, 'an assignment'],
  [/\/(exam|quiz|test|assessment)s?\/[^/]+\/(take|attempt|start|submit)(\/|$)/i, 'an exam'],
];
const GRADED_HOSTS = new RegExp(`${suffix(HOMEWORK_SITES).source.slice(0, -2)}|quiz-lti-[\\w-]+\\.instructure\\.com)$`, 'i');

/** The same rules as requests the browser can refuse before they are sent (declarativeNetRequest conditions), so a
 *  redirect inside one of Playground's tabs cannot even ask for a quiz, a checkout or a bank. Each is {regexFilter} or
 *  {requestDomains}. The address check stays the one that decides what is read; this only stops the request. */
export function netRules() {
  const inPath = '^https?://[^/?#]+[^?#]*';
  const graded = GRADED_PATHS.map(([re]) => ({regexFilter: inPath + re.source.replace(/\\\//g, '/').replace('.*', '[^?#]*').replace(/\(\/\|\$\)/g, '([/?#]|$)')}));
  // (one word a rule: Chrome caps what a single compiled pattern may cost)
  const words = list => list.split('|').map(w => ({regexFilter: `^https?://[^/?#]+([^?#]*/)?${w}([/.?#]|$)`}));
  return [...graded, ...words(CHECKOUT_WORDS), ...words(ACTION_WORDS),
    {regexFilter: '^https?://([^/?#]*\\.)?quiz-lti-[a-z0-9_-]+\\.instructure\\.com([/:?#]|$)'},
    {requestDomains: [...HOMEWORK_SITES, 'forms.gle', 'forms.office.com', 'forms.microsoft.com', ...BANK_SITES, ...PAYMENT_SITES, ...PASSWORD_SITES, ...SIGN_IN_SITES]}];
}

const LOCAL_NAME = /(^|\.)(localhost|local|internal|lan|home|intranet|corp|test|invalid)$/i;

/** Whether a host is this computer or a private network, read off the name alone (an IP address, or a name that is never public). */
export function privateHost(host) {
  const h = String(host).toLowerCase().replace(/\.+$/, '');
  if (!h || !h.includes('.') || LOCAL_NAME.test(h)) return true;
  if (h.startsWith('[') || h.includes(':')) return true;  // an IPv6 address is never a site a learner studies from
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/** What kind of graded work the page at this address is ("a quiz", "an assignment", "a homework site"); null when it is not one. */
export function gradedWork(url) {
  let u;
  try { u = new URL(String(url)); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/\.+$/, '');
  const paths = pathsOf(u), on = re => paths.some(p => re.test(p));
  if (GRADED_HOSTS.test(host)) return 'a homework site';
  if (/(^|\.)(forms\.gle|forms\.office\.com|forms\.microsoft\.com)$/.test(host)) return 'a form that may be a quiz';
  if (/(^|\.)docs\.google\.com$/i.test(host) && on(/\/forms(\/|$)/i)) return 'a form that may be a quiz';
  if (/(^|\.)classroom\.google\.com$/i.test(host) && on(/\/a\/[^/]+/i)) return 'an assignment';
  const hit = GRADED_PATHS.find(([re]) => on(re));
  return hit ? hit[1] : null;
}

// the path as written and with its percent-encoding undone ("%71uiz" is "quiz"); a site that keeps its pages after the # is read there too
function pathsOf(u) {
  const written = [u.pathname, /^#!?\//.test(u.hash) ? u.hash.replace(/^#!?/, '') : ''].filter(Boolean), paths = [];
  for (const p of written) { paths.push(p.toLowerCase()); try { paths.push(decodeURIComponent(p).toLowerCase()); } catch { /* not valid percent-encoding: matched as written */ } }
  return paths;
}

/** Which blocked kind of page this is ("a bank or brokerage", "a checkout or payment page", ...); null when it is none. */
export function blockedKind(url) {
  let u;
  try { u = new URL(String(url)); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/\.+$/, ''), labels = host.split('.');
  if (BANKS.test(host) || labels.some(l => BANK_LABEL.test(l))) return 'a bank or brokerage';
  if (PAYMENTS.test(host) || labels.some(l => PAY_LABEL.test(l))) return 'a payment site';
  if (PASSWORDS.test(host)) return 'a password manager';
  if (SIGN_IN.test(host)) return 'an account sign-in or security page';
  const paths = pathsOf(u);
  if (paths.some(p => CHECKOUT_PATH.test(p))) return 'a checkout or payment page';
  if (paths.some(p => ACTION_PATH.test(p))) return 'a link that signs out or deletes something';
  if ((MAIL.test(host) || labels.some(l => MAIL_LABEL.test(l))) && COMPOSE.test(`${u.pathname}${u.search}${u.hash}`)) return 'a page for writing mail';
  return null;
}

/** The site of an address as the person is asked about it and as Chrome grants it: {site: "canvas.school.edu", origins: [pattern]}. */
export function siteOf(u) {
  const host = u.hostname.toLowerCase().replace(/\.+$/, '');
  return {site: host, origins: [`${u.protocol}//${host}/*`]};
}

/** Where an address is, with nothing a page could hide a secret in: the host and the path, never the query or the fragment. */
export function whereOf(url) {
  try { const u = new URL(String(url)); return `${u.hostname}${u.pathname}`.slice(0, 160); } catch { return ''; }
}

/** May Playground open or read this address? {ok: true, url} or {ok: false, code, what, message}. */
export function verdict(raw) {
  let u;
  try { u = new URL(String(raw)); } catch { return no('bad_address', 'not a web address', 'That is not a web address.'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return no('bad_address', 'not a web page', 'Only http and https pages can be opened or read.');
  if (u.username || u.password) return no('bad_address', 'an address with a login in it', 'An address that carries a user name or password is never opened.');
  if (privateHost(u.hostname)) return no('blocked', 'this computer or a private network', 'Pages on this computer or a private network are never opened or read.');
  const graded = gradedWork(u.href);
  if (graded) return no('graded', graded, `That is graded work (${graded}). Graded quizzes, assignments and exams are never opened or read.`);
  const kind = blockedKind(u.href);
  if (kind) return no('blocked', kind, `That is ${kind}. Playground never opens or reads those.`);
  return {ok: true, url: u};
}

const no = (code, what, message) => ({ok: false, code, what, message});
