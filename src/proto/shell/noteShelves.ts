// The Notes page's shape (NotesPage.tsx): every note sits on a whiteboard (a place), and every place sits on a shelf.
// A shelf is a map (a main session and its channels) or, for whiteboards that belong to no map, the one shelf at the end.
import {linkOf, type LinkKind} from './links';

export type NoteLike = {id: string; boardId: string; board: string; note: string; quote: string; panel: string; at: number};
/** One whiteboard that holds notes. source: what a channel was opened on, when its line of the map names one. */
export type Place<N> = {id: string; title: string; notes: N[]; last: number; source?: LinkKind};
/** own: the notes on the main session itself. places: its channels in map order (a map), or its whiteboards (OTHER). */
export type Shelf<N> = {id: string; title: string; own: N[]; places: Place<N>[]; count: number; last: number};
export const OTHER = 'other';

type Board = {id: string; title: string; groupId?: string};
type Group = {id: string; name: string; head?: string};
type Way = {boardId: string; lines: {boardId?: string; url?: string}[]};

const newest = (a: {last: number}, b: {last: number}) => b.last - a.last;

/** The notes (newest first, as notes.list gives them) put on their shelves: maps by the note added last, then OTHER.
 *  Only shelves and places that hold a note are made. */
export function noteShelves<N extends NoteLike>(notes: N[], boards: Board[], groups: Group[], ways: Way[]): Shelf<N>[] {
  const board = new Map(boards.map(b => [b.id, b])), group = new Map(groups.map(g => [g.id, g])), way = new Map(ways.map(w => [w.boardId, w]));
  // the main session a whiteboard belongs to: itself when it heads a group or has a map, its group's head when it is a channel
  const mapOf = (id: string) => {
    const g = group.get(board.get(id)?.groupId ?? '');
    return g?.head ?? (way.has(id) ? id : undefined);
  };
  const by = new Map<string, N[]>();
  for (const n of notes) by.set(n.boardId, [...(by.get(n.boardId) ?? []), n]);
  const place = (id: string, held: N[]): Place<N> => ({id, title: board.get(id)?.title ?? held[0].board, notes: held, last: held[0].at});
  const shelves = new Map<string, Shelf<N>>();
  const shelf = (id: string, title: string) => shelves.get(id) ?? shelves.set(id, {id, title, own: [], places: [], count: 0, last: 0}).get(id)!;
  for (const [id, held] of by) {
    const head = mapOf(id);
    const s = head ? shelf(head, board.get(head)?.title ?? groups.find(g => g.head === head)?.name ?? held[0].board) : shelf(OTHER, 'Other whiteboards');
    if (id === head) s.own = held; else s.places.push(place(id, held));
    s.count += held.length; s.last = Math.max(s.last, held[0].at);
  }
  for (const s of shelves.values()) {
    const lines = way.get(s.id)?.lines ?? [], at = (id: string) => { const i = lines.findIndex(l => l.boardId === id); return i < 0 ? lines.length : i; };
    // channels in map order; those that are no line of the map (a project, a source not put on it) follow, newest first
    s.places.sort((a, b) => at(a.id) - at(b.id) || newest(a, b));
    for (const p of s.places) { const url = lines.find(l => l.boardId === p.id)?.url, kind = url && linkOf(url)?.kind; if (kind) p.source = kind; }
  }
  const all = [...shelves.values()];
  return [...all.filter(s => s.id !== OTHER).sort(newest), ...all.filter(s => s.id === OTHER)];
}

/** Where a note is, by name: its shelf, and its place when that is not the main session itself. */
export function whereOf<N extends NoteLike>(shelves: Shelf<N>[], n: N): {shelf: Shelf<N>; place?: Place<N>} | undefined {
  for (const shelf of shelves) {
    if (shelf.own.includes(n)) return {shelf};
    const place = shelf.places.find(p => p.notes.includes(n));
    if (place) return {shelf, place};
  }
}

/** The notes that hold every word typed, in the note, the words it is on, or the name of what it is on. */
export function searchNotes<N extends NoteLike>(notes: N[], q: string): N[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return notes.filter(n => { const hay = `${n.note}\n${n.quote}\n${n.board}\n${n.panel}`.toLowerCase(); return words.every(w => hay.includes(w)); });
}

export const countOf = (n: number) => `${n} note${n === 1 ? '' : 's'}`;
