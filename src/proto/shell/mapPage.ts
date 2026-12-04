// The Map page: a main session once it has a map. It holds the Map and the planning chat, and the only new section it
// takes is another chat. Everything that is work (a video, a paper, a page, a post, a sketch, code, a reading list, a
// brief) opens in a channel instead. This file is that one rule: the whiteboard runs every change to its panels through
// mapPageRule (Board.tsx), so no button, link or tutor tool needs a check of its own. Pure.
// Panels that were on the main session before the rule (or before its map) are left as they are: only new ones are turned.

type AnyPane = {id: number; kind: string | null; src?: string; title?: string; at?: number};
/** A source turned away from the Map page: where it is, and what it is called. */
export type Turned = {url: string; title?: string};

const STAYS = new Set<string | null>(['chat', 'map', null]);

/** The public address of a panel's source, when it has one: a YouTube video by its id, anything else by its own address. */
export function sourceUrl(p: AnyPane): string | undefined {
  if (!p.src) return undefined;
  if (p.kind === 'video') return /^[\w-]{11}$/.test(p.src) ? `https://www.youtube.com/watch?v=${p.src}${p.at ? `&t=${Math.floor(p.at)}s` : ''}` : undefined;
  return /^https:\/\//i.test(p.src) ? p.src : undefined;
}

/** A change to the Map page's panels, as it is allowed to land. A new empty panel becomes a chat. A new panel that is
 *  work does not land: the panels stay as they were, and it comes back in `sources` (it has an address, so a channel
 *  can open on it) or is counted in `refused` (it has none: a sketch, code, an uploaded file). Panels already there are
 *  never touched, whatever they hold. */
export function mapPageRule<T extends AnyPane, S extends {panes: T[]}>(prev: S, next: S): {state: S; sources: Turned[]; refused: number} {
  const was = new Map(prev.panes.map(p => [p.id, p]));
  const fresh = next.panes.filter(p => !STAYS.has(p.kind) && (was.get(p.id)?.kind ?? null) === null);
  if (fresh.length) {
    const sources = fresh.flatMap((p): Turned[] => { const url = sourceUrl(p); return url ? [{url, ...(p.title && {title: p.title})}] : []; });
    return {state: prev, sources, refused: fresh.length - sources.length};
  }
  const empty = next.panes.some(p => p.kind === null && !was.has(p.id));
  return {state: empty ? {...next, panes: next.panes.map(p => (p.kind === null && !was.has(p.id) ? {...p, kind: 'chat'} : p))} : next, sources: [], refused: 0};
}

export const REFUSED = 'The map page holds the map and chats. To work with a sketch, code or a file, press a line of the map or start a project: it opens in a channel.';

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** What deleting a main session takes with it (convex/whiteboards.ts losing). notes: highlights he wrote a note on.
 *  highlights: the ones with no note. */
export type Losses = {lines: number; channels: number; notes: number; highlights: number};
/** The same, as the lines of the question asked first. Everything that goes is named, so nothing is lost unseen. */
export const sessionLosses = (lost: Losses): string[] => [
  lost.lines > 0 && `Its map (${count(lost.lines, 'line')})`,
  lost.channels > 0 && `${count(lost.channels, 'channel')}, with ${lost.channels === 1 ? 'its' : 'their'} chats and sources`,
  lost.notes > 0 && `${count(lost.notes, 'note')} you took there`,
  lost.highlights > 0 && `${count(lost.highlights, 'highlight')} you made there`,
  'The planning chat',
].filter((x): x is string => !!x);
