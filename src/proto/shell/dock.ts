// A whiteboard shows at most four panels at once, but holds more: a panel that is in the board's list and not in its layout
// tree is hidden. It keeps everything in it and waits as a chip in the title bar. Nothing else marks it, so a board saved
// before this (every panel in the tree) simply has none hidden.

export type Split = {dir: 'row' | 'col'; ratio: number; a: Tree; b: Tree};
export type Tree = number | Split;
type Box = {x: number; y: number; w: number; h: number};

export const MAX_SHOWN = 4, MAX_HIDDEN = 8;

export const leaves = (t: Tree): number[] => typeof t === 'number' ? [t] : [...leaves(t.a), ...leaves(t.b)];
export const removeLeaf = (t: Tree, id: number): Tree | null => {
  if (typeof t === 'number') return t === id ? null : t;
  const a = removeLeaf(t.a, id), b = removeLeaf(t.b, id);
  return a === null ? b : b === null ? a : {...t, a, b};
};
export const replaceLeaf = (t: Tree, id: number, by: Tree): Tree => typeof t === 'number' ? (t === id ? by : t) : {...t, a: replaceLeaf(t.a, id, by), b: replaceLeaf(t.b, id, by)};

type Has = {id: number};
type State<P extends Has> = {panes: P[]; tree: Tree};

/** A side chat lives inside its parent chat's panel: it is never laid out and never a chip. */
export const isSide = (p: Has) => typeof (p as {under?: number}).under === 'number';

/** The panels on screen, in the layout's reading order, and the ones waiting as chips, oldest hidden first. Side chats are neither. */
export function split<P extends Has>(b: State<P>): {shown: P[]; hidden: P[]} {
  const on = leaves(b.tree), by = new Map(b.panes.map(p => [p.id, p]));
  return {shown: on.flatMap(id => by.get(id) ?? []), hidden: b.panes.filter(p => !on.includes(p.id) && !isSide(p))};
}

/** Of the panels on screen, the one used longest ago (never used counts as oldest), leaving out any that must stay. */
export function stalest(shown: number[], used: Map<number, number>, keep: number[] = []): number | undefined {
  return shown.filter(id => !keep.includes(id)).sort((a, b) => (used.get(a) ?? 0) - (used.get(b) ?? 0))[0];
}

/** Takes a panel off the screen and keeps it. Null when it cannot be hidden: it is the only one showing, or the dock is full. */
export function hide<P extends Has>(b: State<P>, id: number): State<P> | null {
  const {shown, hidden} = split(b);
  if (shown.length < 2 || !shown.some(p => p.id === id) || hidden.length >= MAX_HIDDEN) return null;
  const me = b.panes.find(p => p.id === id)!;
  return {panes: [...b.panes.filter(p => p.id !== id), me], tree: removeLeaf(b.tree, id)!};  // last in the list: the newest chip sits at the end of the row
}

const boxes = (t: Tree, box: Box, out: Record<number, Box> = {}): Record<number, Box> => {
  if (typeof t === 'number') { out[t] = box; return out; }
  const {x, y, w, h} = box, r = t.ratio;
  if (t.dir === 'row') { boxes(t.a, {x, y, w: w * r, h}, out); boxes(t.b, {x: x + w * r, y, w: w * (1 - r), h}, out); }
  else { boxes(t.a, {x, y, w, h: h * r}, out); boxes(t.b, {x, y: y + h * r, w, h: h * (1 - r)}, out); }
  return out;
};

/** Puts a panel into the layout beside the largest one showing: split across its longer side (w and h are the board's pixels). */
export function addLeaf(t: Tree, id: number, w: number, h: number): Tree {
  const r = boxes(t, {x: 0, y: 0, w, h});
  const big = Object.keys(r).map(Number).sort((a, b) => r[b].w * r[b].h - r[a].w * r[a].h)[0];
  return replaceLeaf(t, big, {dir: r[big].w >= r[big].h * 1.15 ? 'row' : 'col', ratio: .5, a: big, b: id});
}

/** Brings a panel onto the screen. With room it goes beside the largest panel; with four showing it takes the place of
 *  `swap` (the one used longest ago), which is hidden in turn. Works for a hidden panel and for one not on the board yet. */
export function show<P extends Has>(b: State<P>, pane: P, w: number, h: number, swap?: number): State<P> {
  const {shown} = split(b);
  if (shown.some(p => p.id === pane.id)) return b;
  const rest = b.panes.filter(p => p.id !== pane.id);
  if (shown.length < MAX_SHOWN) return {panes: [...rest, pane], tree: addLeaf(b.tree, pane.id, w, h)};
  const out = swap !== undefined && shown.some(p => p.id === swap) ? swap : shown[shown.length - 1].id;
  const gone = rest.find(p => p.id === out)!;
  return {panes: [...rest.filter(p => p.id !== out), pane, gone], tree: replaceLeaf(b.tree, out, pane.id)};
}

/** Deletes a panel, showing or hidden. When the last one showing goes, the newest hidden one takes the screen. When no
 *  panel is left at all, the board shows `picker` alone: the empty panel that asks what it should hold. Deleting a panel
 *  never opens a chat, or anything else, by itself. */
export function drop<P extends Has>(b: State<P>, id: number, picker: P): State<P> {
  const panes = b.panes.filter(p => p.id !== id);
  const own = panes.filter(p => !isSide(p));  // a side chat is never a panel of its own
  if (!own.length) return {panes: [picker], tree: picker.id};
  const tree = removeLeaf(b.tree, id);
  return {panes, tree: tree ?? own[own.length - 1].id};
}

// A panel is never squeezed below what it needs to stay usable: its header plus a chat's composer in height, a readable
// strip in width. The splitter stops there, and a layout stored tighter than that is shown at the minimum.
export const MIN_W = 220, MIN_H = 152;
/** The least room a subtree needs: panels side by side add up along the row, stacked ones along the column. */
export function minSize(t: Tree): {w: number; h: number} {
  if (typeof t === 'number') return {w: MIN_W, h: MIN_H};
  const a = minSize(t.a), b = minSize(t.b);
  return t.dir === 'row' ? {w: a.w + b.w, h: Math.max(a.h, b.h)} : {w: Math.max(a.w, b.w), h: a.h + b.h};
}
/** A split's ratio, held so both sides keep their minimum in a split `size` px long. With too little room for both, each
 *  side gets its share by need; with the size unknown (0), the ratio is left as it is. */
export function heldRatio(t: Split, size: number): number {
  if (!(size > 0)) return t.ratio;
  const a = minSize(t.a), b = minSize(t.b), ma = t.dir === 'row' ? a.w : a.h, mb = t.dir === 'row' ? b.w : b.h;
  if (ma + mb >= size) return ma / (ma + mb);
  return Math.min(1 - mb / size, Math.max(ma / size, t.ratio));
}
