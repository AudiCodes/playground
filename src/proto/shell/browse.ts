// The Browser panel's plain rules (Web.tsx draws it): what the address bar goes to, and the tabs a stored panel opens with.
import type {Link} from './links';

type Stored = {src?: string; title?: string; tabs?: {src: string; title?: string}[]; tab?: number};

/** What was typed into the address bar, as a web address, or null. A bare host gets https. */
export function toUrl(typed: string): string | null {
  const t = typed.trim();
  if (!t) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`);
    const h = u.hostname.toLowerCase().replace(/\.+$/, '');
    // this Mac and its network never: the app and its local proxies live there (a frame of them would be same-origin). Any
    // address written as numbers is refused here; the app's shell (desktop/lib/webview.js) is the full check
    if (!h || /(^|\.)(localhost|local|internal|lan|home|corp|intranet)$/.test(h) || h.startsWith('[') || /^[\d.]+$/.test(h) || /^0x[\da-f]+(\.|$)/.test(h) || u.username || u.password) return null;
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch { return null; }
}

export const HOME = 'https://www.google.com/';
/** What the address bar goes to: the address when what was typed reads as one (a scheme, or a dotted name with no
 *  spaces), otherwise a web search for the words. Null when nothing was typed or the address is off limits. */
export function toAddress(typed: string): string | null {
  const t = typed.trim();
  if (!t) return null;
  if (/^https?:\/\//i.test(t) || (!/\s/.test(t) && /^[^\s/]+\.[a-z]{2,}(?::\d+)?(?:[/?#]|$)/i.test(t))) return toUrl(t);
  if (/^[a-z][a-z0-9+.-]*:/i.test(t) && !/\s/.test(t)) return null;  // some other scheme (file:, javascript:): never searched, never opened
  return `https://www.google.com/search?q=${encodeURIComponent(t)}`;
}

export const MAX_TABS = 12;

/** A tab's name on its tab: the page's title, else its host. */
export const tabName = (t: {src: string; title?: string}) => t.title?.trim() || (() => { try { return new URL(t.src).hostname.replace(/^www\./, ''); } catch { return 'New tab'; } })();
/** The tabs a stored panel opens with, each address checked again (pane state can come from anywhere), and which one shows. */
export function tabsOf(pane: Stored): {tabs: {src: string; title?: string}[]; tab: number} {
  const all = (pane.tabs ?? []).map((t, i) => ({src: toUrl(t.src), title: t.title, i})).filter(t => t.src).slice(0, MAX_TABS);
  const kept = all.map(t => ({src: t.src as string, title: t.title}));
  // (the tab that showed still shows when a tab before it was dropped; if it was the one dropped, the first shows)
  if (kept.length) return {tabs: kept, tab: Math.max(all.findIndex(t => t.i === (pane.tab ?? 0)), 0)};
  const src = pane.src ? toUrl(pane.src) : null;
  return {tabs: [{src: src ?? HOME, ...(src && pane.title ? {title: pane.title} : {})}], tab: 0};
}

/** Why a framed page would draw nothing, when that is known: the plain-browser panel then says so in place of a blank
 *  frame. refuses: the site's headers turn a frame on another site away (the backend read them), and x.com always does.
 *  paper: a PDF or an arXiv paper (the frame's sandbox has no PDF viewer). video: a YouTube watch page (only its /embed/
 *  player may be framed). null: nothing known against it, so it is framed. */
export type Shut = 'refuses' | 'paper' | 'video' | null;
export function shutOf(link: Link | null, read?: {noFrame?: boolean}): Shut {
  if (!link) return null;
  if (link.kind === 'paper') return 'paper';
  if (link.kind === 'video') return /\/embed\//.test(new URL(link.url).pathname) ? null : 'video';
  if (link.kind === 'post') return 'refuses';
  return read?.noFrame ? 'refuses' : null;
}
/** The words for it, under the site's name. */
export const shutLine = (why: Exclude<Shut, null>): string => ({
  refuses: 'This site does not let itself be shown inside another page.',
  paper: 'This is a paper or a PDF, which this panel cannot show. Paste its link into the chat to read it here.',
  video: 'YouTube does not play inside this panel. Paste the link into the chat to watch it here.',
})[why];
