// Pure: where the learner is in a source and how long they have had it. A video panel reads this off what YouTube's
// embedded player says about itself; a paper counts the seconds the reader was actually on it. Board.tsx keeps both on the
// pane (now, spent), which is how the tutor knows where "here" is and whether the source has been had (convex/ai/boardContext.ts).

export const YT_ORIGIN = 'https://www.youtube-nocookie.com';
/** What the embedded player is sent once it has loaded: from then on it posts its time and state to this page. */
export const LISTEN = JSON.stringify({event: 'listening', id: 1, channel: 'widget'});

/** One message from the player: the second it is at, whether it is playing, and whether it has just played to its end
 *  (playerState 0); null for anything else it posts. */
export function ytInfo(data: unknown): {t?: number; playing?: boolean; ended?: true} | null {
  let m: unknown = data;
  if (typeof data === 'string') { try { m = JSON.parse(data); } catch { return null; } }
  const info = (m as {info?: {currentTime?: unknown; playerState?: unknown}} | null)?.info;
  if (!info || typeof info !== 'object') return null;
  const t = typeof info.currentTime === 'number' && Number.isFinite(info.currentTime) && info.currentTime >= 0 ? info.currentTime : undefined;
  const playing = typeof info.playerState === 'number' ? info.playerState === 1 : undefined;
  return t === undefined && playing === undefined ? null : {...(t !== undefined && {t}), ...(playing !== undefined && {playing}), ...(info.playerState === 0 && {ended: true as const})};
}

/** now: the second the player is at. spent: the seconds it has played. last: when it was last heard from while playing. */
export type Watch = {now: number; spent: number; playing: boolean; last?: number};

const GAP_S = 2;  // the player reports several times a second: a longer silence is a sleeping tab, not watching

/** The watch after one more message from the player, heard at `at` (ms). Only time that passed while it was playing counts. */
export function watched(w: Watch, m: {t?: number; playing?: boolean}, at: number): Watch {
  const add = w.playing && w.last !== undefined ? Math.min(Math.max((at - w.last) / 1000, 0), GAP_S) : 0;
  const playing = m.playing ?? w.playing;
  // a player that has just loaded says 0 until it plays, wherever it was told to start: that is not where the learner is
  const now = m.t !== undefined && (m.t > 0 || playing) ? m.t : w.now;
  return {now, spent: w.spent + add, playing, ...(playing && {last: at})};
}

export const READ_IDLE_MS = 45_000;

/** The seconds a tick adds to a paper's reading time: all of them while the page is showing and the reader scrolled,
 *  pointed at or selected in the paper within the last READ_IDLE_MS; none for a paper merely left open. */
export const readFor = (stepS: number, sinceActiveMs: number, visible: boolean) => (visible && sinceActiveMs <= READ_IDLE_MS ? stepS : 0);

/** A paper's address with its "#page=N" taken off, and that page: how the tutor opens a paper at a page. */
export function pageInUrl(url: string): {url: string; page?: number} {
  const m = url.match(/#(?:.*&)?page=(\d{1,5})(?:&.*)?$/i);
  if (!m) return {url};
  const page = +m[1];
  return {url: url.slice(0, m.index), ...(page >= 1 && {page})};
}
