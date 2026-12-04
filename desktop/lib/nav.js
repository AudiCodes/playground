// Where the app's window may go. Everything else opens in the default browser, or nowhere.
const APP_ORIGIN = 'http://localhost:5173';
const SITE_ORIGIN = 'http://127.0.0.1:3211';  // the local Convex site: sign-in callbacks and file downloads

const originOf = url => { try { return new URL(url).origin; } catch { return null; } };

/** The window itself may only show the app or the local backend's site. */
const isAppUrl = url => { const o = originOf(url); return o === APP_ORIGIN || o === SITE_ORIGIN; };

/** A link that may be handed to the default browser: web links only, never mail, file:, javascript: or custom schemes. */
const isExternal = url => { try { return ['http:', 'https:'].includes(new URL(url).protocol) && !isAppUrl(url); } catch { return false; } };

/** At most a few links leave for the browser in any ten seconds, so a page cannot open tab after tab. */
function limiter(max = 3, windowMs = 10_000, now = Date.now) {
  const times = [];
  return () => { const t = now(); while (times.length && t - times[0] >= windowMs) times.shift(); if (times.length >= max) return false; times.push(t); return true; };
}

/** Where a frame inside the app's page may go: the web (videos, papers, the local backend) and the browser's own inert
 *  schemes. Never file:, javascript: or an app-defined scheme. */
const isFrameUrl = url => { try { return ['http:', 'https:', 'about:', 'blob:', 'data:'].includes(new URL(url).protocol); } catch { return false; } };

/** What the app may be granted: the microphone (dictation), the clipboard and fullscreen, and only to the app's own pages. */
function allowPermission(permission, {requestingUrl, mediaTypes, mediaType} = {}) {
  if (permission === 'fullscreen') return true;  // a video inside a panel going fullscreen
  if (originOf(requestingUrl || '') !== APP_ORIGIN) return false;
  if (permission === 'clipboard-read' || permission === 'clipboard-sanitized-write') return true;
  if (permission === 'media') {
    const kinds = mediaTypes ?? (mediaType ? [mediaType] : []);
    return kinds.length > 0 && kinds.every(k => k === 'audio');
  }
  return false;
}

module.exports = {APP_ORIGIN, SITE_ORIGIN, originOf, isAppUrl, isExternal, isFrameUrl, limiter, allowPermission};
