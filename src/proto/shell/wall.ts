// The card on the page in the Browser panel (research/round6/05-browser-logins.md, "What card on the page says"): when a
// page cannot show here, or asks for a sign-in, one card says so with his choices. Each answer is remembered per site.
// Nothing here signs in, copies a login or reads a cookie: "Sign in here" only hands him the page.

/** Why the card is up. frame: the website's panel cannot show the page. site: the Mac app's browser is on a sign-in page.
 *  google: the same, on Google's own sign-in, which refuses most embedded browsers. */
export type Wall = 'frame' | 'site' | 'google';
export type WallButton = {id: 'open' | 'here' | 'no'; label: string};
export type WallCard = {title: string; body: string; buttons: WallButton[]};

export const siteOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

const SIGN_IN_PATH = /(^|\/)(log-?in|sign-?in|sign_in|signon|auth|sso|accounts?\/login|session\/new|oauth2?\/authorize)(\/|$|\?|\.)/i;
const SIGN_IN_HOST = /^(login|signin|auth|sso|accounts|id)\./i;

/** Whether the Mac app's browser is on a sign-in page: Google's own sign-in, a page with a password field, or an
 *  address that names a sign-in. null for anything else, so a page that needs no sign-in gets no card. */
export function wallOf(url: string, hasPassword: boolean): Exclude<Wall, 'frame'> | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  if (u.hostname === 'accounts.google.com') return 'google';
  return hasPassword || SIGN_IN_PATH.test(u.pathname) || SIGN_IN_HOST.test(u.hostname) ? 'site' : null;
}

/** What the card says, in the research's words. (Its "You can remove it in Settings" is left out: no sign-out exists yet.) `name` is the site as he would say it. why: the website panel's line on
 *  why this page cannot show (browse.ts shutLine). */
export function cardOf(wall: Wall, name: string, why?: string): WallCard {
  if (wall === 'frame') return {title: 'This site does not open inside Playground.', body: why ? `${why} Open it in a new tab.` : 'Open it in a new tab.',
    buttons: [{id: 'open', label: 'Open in a new tab'}, {id: 'no', label: 'Not now'}]};
  if (wall === 'google') return {title: 'Google wants you to sign in.', body: 'Google often refuses sign-in inside other apps. Your own browser is the reliable way.',
    buttons: [{id: 'open', label: 'Open in my own browser'}, {id: 'here', label: 'Try signing in here'}, {id: 'no', label: 'Not now'}]};
  return {title: `${name} wants you to sign in.`, body: 'Your sign-in stays in Playground on this Mac. Playground never sees your password.',
    buttons: [{id: 'here', label: 'Sign in here'}, {id: 'open', label: 'Open in my own browser'}, {id: 'no', label: 'Not now'}]};
}

/** The key his answer is remembered under (convex/declines.ts): one per site and kind of card, whichever button he pressed. */
export const wallKey = (wall: Wall, url: string) => `wall:${wall === 'frame' ? 'frame' : 'signin'}:${siteOf(url)}`;

/** Run inside the Mac app's browser tab after each load: whether the page shows a password field. */
export const PASSWORD_PROBE = '!!document.querySelector(\'input[type="password"]:not([hidden])\')';
