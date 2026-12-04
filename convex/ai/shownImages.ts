// Image rows in a tutor's answer. The tutor's own session (local Claude provider) can show web images in the chat: each row
// rides in the answer's text as one <pg-action>{"do":"show_images","query":…,"images":[…]}</pg-action> line, written by the
// local bridge from a real tool call, and stays in the stored answer so the row is there after a reload. Every other
// <pg-action> line is a one-off request to the whiteboard and is never stored.
import {webImage, type WebImage} from './imageSearch';

export type ImageRow = {query: string; images: WebImage[]};
/** A YouTube video played inside the answer itself (the session's show_video tool): its id, title, and where it starts and how long it is when known. */
export type ClipRow = {clip: string; title: string; start?: number; secs?: number};
/** A video the tutor made for this chat (the session's make_video tool; madeVideo.ts): its id in the clips table. */
export type MadeRow = {made: string; title: string; secs?: number};
export type Row = ImageRow | ClipRow | MadeRow;
export const isClip = (r: Row): r is ClipRow => 'clip' in r;
export const isMade = (r: Row): r is MadeRow => 'made' in r;

/** A parsed marker as a made video; null when it is not one. */
export function asMadeRow(raw: unknown): MadeRow | null {
  const a = raw as {do?: unknown; id?: unknown; title?: unknown; secs?: unknown} | null;
  if (!a || typeof a !== 'object' || a.do !== 'show_made' || typeof a.id !== 'string' || !/^[a-z0-9]{16,40}$/i.test(a.id)) return null;
  const secs = typeof a.secs === 'number' && Number.isFinite(a.secs) && a.secs > 0 && a.secs < 3600 ? Math.round(a.secs) : undefined;
  return {made: a.id, title: typeof a.title === 'string' && a.title.trim() ? a.title.trim().slice(0, 120) : 'Video', ...(secs && {secs})};
}
/** One answer plays at most this many videos in the chat. */
export const MAX_CLIPS = 3;

/** A parsed marker as a video for the chat; null when it is not one. */
export function asClipRow(raw: unknown): ClipRow | null {
  const a = raw as {do?: unknown; id?: unknown; title?: unknown; start?: unknown; secs?: unknown} | null;
  if (!a || typeof a !== 'object' || a.do !== 'show_video' || typeof a.id !== 'string' || !/^[\w-]{11}$/.test(a.id)) return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 86_400 ? Math.floor(v) : undefined);
  const out: ClipRow = {clip: a.id, title: typeof a.title === 'string' && a.title.trim() ? a.title.trim().slice(0, 200) : 'Video'};
  const start = num(a.start), secs = num(a.secs);
  if (start) out.start = start;
  if (secs) out.secs = secs;
  return out;
}

/** One answer keeps at most this many image rows (each is up to 4 images of about 4 KB of addresses in the stored message). */
export const MAX_ROWS = 6;

const OPEN = '<pg-action>', CLOSE = '</pg-action>';
const MARK = /[ \t]*<pg-action>([\s\S]*?)<\/pg-action>[ \t]*\n?/g;

/** A parsed marker as an image row; null when it is not one. Images that are not plain https results are left out. */
export function asImageRow(raw: unknown): ImageRow | null {
  const a = raw as {do?: unknown; query?: unknown; images?: unknown} | null;
  if (!a || typeof a !== 'object' || a.do !== 'show_images' || typeof a.query !== 'string' || !a.query.trim() || !Array.isArray(a.images)) return null;
  const images = a.images.slice(0, 4).flatMap(i => { const img = i && typeof i === 'object' ? webImage(i as Parameters<typeof webImage>[0]) : null; return img ? [img] : []; });
  return {query: a.query.trim().slice(0, 160), images};
}

const rowOf = (json: string): Row | null => { try { const raw: unknown = JSON.parse(json); return asImageRow(raw) ?? asClipRow(raw) ?? asMadeRow(raw); } catch { return null; } };
const line = (r: Row) => `${OPEN}${JSON.stringify(isMade(r) ? {do: 'show_made', id: r.made, title: r.title, secs: r.secs} : isClip(r) ? {do: 'show_video', id: r.clip, title: r.title, start: r.start, secs: r.secs} : {do: 'show_images', ...r}).replace(/</g, '\\u003c')}${CLOSE}`;
// a marker still being written (unclosed, or the first characters of its opening tag at the very end) is never shown as text
function cutPartial(text: string) {
  const open = text.lastIndexOf(OPEN);
  if (open >= 0 && text.indexOf(CLOSE, open) < 0) return text.slice(0, open);
  for (let n = Math.min(OPEN.length - 1, text.length); n > 0; n--) if (text.endsWith(OPEN.slice(0, n))) return text.slice(0, -n);
  return text;
}
const tidy = (s: string) => s.replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').replace(/\s+$/, '');

/** The answer's text with its markers taken out; with rows kept, each image row stays in place as its own paragraph. */
export function withoutActions(text: string, keepRows = false): string {
  let rows = 0, clips = 0;
  const seen = new Set<string>();
  return tidy(cutPartial(text.replace(MARK, (_, json: string) => {
    const r = keepRows ? rowOf(json) : null;
    if (!r) return '';
    if (isClip(r) || isMade(r)) return clips++ < MAX_CLIPS ? `\n\n${line(r)}\n\n` : '';
    if (rows >= MAX_ROWS) return '';
    rows++;
    return `\n\n${line({...r, images: r.images.filter(i => !seen.has(i.thumb) && !!seen.add(i.thumb))})}\n\n`;
  })));
}

/** What is stored as the tutor's answer: image rows stay when the tutor's own session wrote them, nothing else of a marker does. */
export const storedAnswer = (text: string, bySession: boolean) => withoutActions(text, bySession);

/** The answer as a model reads it back later: each image row becomes a line saying what was shown. */
export function modelAnswer(text: string): string {
  return tidy(cutPartial(text.replace(MARK, (_, json: string) => {
    const r = rowOf(json);
    if (r && isMade(r)) return `\n\n[A video you made was played in the chat: "${r.title}"]\n\n`;
    if (r && isClip(r)) return `\n\n[Video played in the chat: "${r.title}"${r.start ? `, from ${Math.floor(r.start / 60)}:${String(r.start % 60).padStart(2, '0')}` : ''}]\n\n`;
    return !r ? '' : r.images.length ? `\n\n[Images shown in the chat for "${r.query}": ${r.images.map((i, n) => `${n + 1}. ${i.title || 'untitled'} (${i.site})`).join('; ')}]\n\n` : `\n\n[No images were found for "${r.query}".]\n\n`;
  })));
}

/** The answer in the order it is shown: stretches of text, and the image rows between them. */
export function answerParts(text: string): (string | Row)[] {
  const out: (string | Row)[] = [];
  let at = 0;
  const say = (s: string) => { if (s.trim()) out.push(s); };
  for (const m of text.matchAll(MARK)) {
    say(text.slice(at, m.index));
    const r = rowOf(m[1]);
    if (r) out.push(r);
    at = m.index + m[0].length;
  }
  say(cutPartial(text.slice(at)));
  return out;
}
