// Notes a learner pins to something on the whiteboard: a highlighted passage of a paper or of a chat message, or a typed
// note on a sketch. A mark remembers the words it covers (not a position), so it finds its place again after a reload, a
// zoom or a re-drawn page.

/** on: what it sits in (a paper's page number, a chat message's id, a sketch note's id). quote: the words covered ('' for a
 *  whole sketch note). nth: which occurrence of those words in that place, when they appear more than once. */
export type Mark = {id: string; on: string; quote: string; nth?: number; note: string; at: number; color?: Color;
  /** made in a chat beside a video: the video and the second it was at, so the note opens at that moment (Notes page) */
  video?: {src: string; t: number}};

/** The highlight colours on offer; a mark with none is yellow. */
export const COLORS = ['yellow', 'green', 'blue', 'pink', 'purple'] as const;
export type Color = typeof COLORS[number];
export const colorOf = (m: {color?: string}): Color => (COLORS as readonly string[]).includes(m.color ?? '') ? m.color as Color : 'yellow';
const LAST = 'pg.mark.color';
/** The colour a new highlight starts with: the one picked last on this device. */
export const lastColor = (): Color => { try { return colorOf({color: localStorage.getItem(LAST) ?? undefined}); } catch { return 'yellow'; } };
export const withColor = (marks: Mark[], id: string, color: Color) => { try { localStorage.setItem(LAST, color); } catch { /* private mode */ } return marks.map(m => m.id === id ? {...m, color} : m); };

export const MAX_MARKS = 80;     // per panel
export const MAX_QUOTE = 600;    // characters highlighted
export const MAX_NOTE = 2000;

const squeeze = (s: string) => s.replace(/\s+/g, '');

/** Where the nth (0-based) occurrence of `quote` starts in `text`, both compared with all white space taken out; -1 when
 *  there is no such occurrence. The answer is an index into the squeezed text. */
export function findQuote(text: string, quote: string, nth = 0): number {
  const hay = squeeze(text), needle = squeeze(quote);
  if (!needle) return -1;
  let at = -1;
  for (let i = 0; i <= nth; i++) { at = hay.indexOf(needle, at + 1); if (at < 0) return -1; }
  return at;
}

/** Where the nth occurrence of `quote` sits in `text` itself, as [start, end) character indexes; null when it is not there. */
export function spanOf(text: string, quote: string, nth = 0): [number, number] | null {
  const at = findQuote(text, quote, nth), len = squeeze(quote).length;
  if (at < 0) return null;
  let seen = 0, start = -1;
  for (let i = 0; i < text.length; i++) {
    if (/\s/.test(text[i])) continue;
    if (seen === at) start = i;
    if (seen === at + len - 1) return [start, i + 1];
    seen++;
  }
  return null;
}

/** The marks whose target is still there (a chat message or sketch note that was removed takes its marks with it). */
/** The marks after a change, with each new one given where the video beside the chat was when it was made. A mark that
 *  was already there keeps what it had. */
export const stampVideo = (prev: Mark[], next: Mark[], at: {src: string; t: number} | null): Mark[] => {
  if (!at) return next;
  const had = new Set(prev.map(m => m.id));
  return next.map(m => (had.has(m.id) || m.video ? m : {...m, video: {src: at.src, t: Math.floor(at.t)}}));
};

export const liveMarks = (marks: Mark[], alive: (on: string) => boolean) => marks.filter(m => alive(m.on));

/** Which occurrence of `quote` begins at squeezed index `start` of `text` (0 for the first). */
export function occurrence(text: string, quote: string, start: number): number {
  const hay = squeeze(text), needle = squeeze(quote);
  let n = 0;
  for (let at = hay.indexOf(needle); at >= 0 && at < start; at = hay.indexOf(needle, at + 1)) n++;
  return n;
}

/** The list with one mark added (newest last, the oldest dropped past the cap), changed, or removed. */
export const withMark = (marks: Mark[], m: Mark) => [...marks.filter(x => x.id !== m.id), m].slice(-MAX_MARKS);
export const withNote = (marks: Mark[], id: string, note: string) => marks.map(m => m.id === id ? {...m, note: note.slice(0, MAX_NOTE)} : m);
export const withoutMark = (marks: Mark[], id: string) => marks.filter(m => m.id !== id);
