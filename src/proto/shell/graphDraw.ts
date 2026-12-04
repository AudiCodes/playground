// One frame of the Graph page's picture on a 2D canvas: links with arrowheads, dots coloured by where they came from,
// and names. No React and no DOM beyond the context it is handed, so what is drawn at a given zoom can be tested.
// Names are the hard part. Writing every one at once made an unreadable pile, so a name is written only when it has
// been asked for (the idea picked or under the pointer, and the ideas it links to) or when the zoom has earned it, and
// never where it would sit on another name or on a dot.
import type {Cluster, GraphView} from './graphView';
import type {Layout, Placed, View} from './graphLayout';

const ARROW_ZOOM = 0.4;   // arrowheads too small to read below this
const LINE = 15;          // the height a name takes
const NAME = '500 12px Figtree, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const TITLE = NAME.replace('500', '600');
const short = (s: string, max: number) => s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;

/** The colours a frame is drawn in, read from the theme by the page: the app's own surface and text, and one colour per cluster slot. */
export type Ink = {bg: string; text: string; muted: string; faint: string; series: string[]};
export type Box = {x: number; y: number; w: number; h: number};

export type Scene = {
  lay: Layout; at: Map<string, Placed>; clusters: Map<string, Cluster>; names: Map<string, string>; edges: {from: string; to: string}[];
  /** every node, the most linked first: the order names are handed out in as the zoom grows */
  rank: string[];
  /** the ideas the tutor only taught (graphView.ts Hold): each is drawn as a ring, and filled once it is the learner's */
  seen: Set<string>;
};

export function sceneOf(seen: GraphView, lay: Layout): Scene {
  const links = new Map<string, number>();
  for (const e of seen.edges) { links.set(e.from, (links.get(e.from) ?? 0) + 1); links.set(e.to, (links.get(e.to) ?? 0) + 1); }
  return {
    lay, at: new Map(lay.nodes.map(n => [n.id, n])), edges: seen.edges,
    clusters: new Map(seen.clusters.map(c => [c.id, c])), names: new Map(seen.nodes.map(n => [n.id, n.name])),
    rank: seen.nodes.map((n, i) => ({id: n.id, i, k: links.get(n.id) ?? 0})).sort((a, b) => b.k - a.k || a.i - b.i).map(n => n.id),
    seen: new Set(seen.nodes.filter(n => n.hold === 'seen').map(n => n.id)),
  };
}

/** How many names the zoom has earned, of n. Fitted to the pane it is the few most linked ideas (at least 3, about one
 *  in eight); it grows evenly until, at twice the fitted zoom, every idea may be named if there is room for it. */
export function namesAt(n: number, z: number, fitZ: number): number {
  const base = Math.min(n, Math.max(3, Math.ceil(n / 8))), t = Math.min(1, Math.max(0, z / fitZ - 1));
  return Math.round(base + (n - base) * t);
}

const hits = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Where a name of width w may sit around a dot of radius r at (x, y), best first: under, over, right, left. */
export const spotsOf = (x: number, y: number, w: number, r: number): Box[] => [
  {x: x - w / 2, y: y + r + 4, w, h: LINE}, {x: x - w / 2, y: y - r - 4 - LINE, w, h: LINE},
  {x: x + r + 6, y: y - LINE / 2, w, h: LINE}, {x: x - r - 6 - w, y: y - LINE / 2, w, h: LINE},
];

/** Which names get written, and where. Each, in the order given, takes the first of its spots that touches nothing
 *  already there (`taken`: the dots, then every name placed before it); one with no free spot is left out. So the
 *  order is the priority, and no two names ever overlap. */
export function pickLabels(wants: {id: string; spots: Box[]}[], taken: Box[] = []): Map<string, Box> {
  const there = [...taken], out = new Map<string, Box>();
  for (const w of wants) {
    if (out.has(w.id)) continue;
    const spot = w.spots.find(s => !there.some(t => hits(s, t)));
    if (spot) { out.set(w.id, spot); there.push(spot); }
  }
  return out;
}

/** What the learner is looking at. picked: the idea whose card is open. lit: the one under the pointer (on the picture
 *  or in the list). keep: when the list is searched, the ideas that match; the rest are drawn faint and not named.
 *  picks: ideas picked by hand to act on together; each wears a thin ring and its name.
 *  fitZ: the zoom that shows everything, which is what "zoomed in" is measured against. */
export type Look = {picked?: string | null; lit?: string | null; keep?: Set<string> | null; picks?: Set<string> | null; fitZ?: number; widths?: Map<string, number>};

export function draw(g: CanvasRenderingContext2D, w: number, h: number, s: Scene | null, v: View, look: Look, ink: Ink) {
  g.clearRect(0, 0, w, h);
  if (!s || !s.lay.nodes.length) return;
  const X = (x: number) => x * v.z + v.x, Y = (y: number) => y * v.z + v.y;
  const out = (x: number, y: number, m: number) => x < -m || y < -m || x > w + m || y > h + m;
  const picked = look.picked && s.at.has(look.picked) ? look.picked : null, lit = look.lit && s.at.has(look.lit) ? look.lit : null;
  const focus = lit ?? picked, keep = look.keep ?? null;
  const near = new Set<string>([picked, lit].filter((x): x is string => !!x));
  for (const e of s.edges) if (focus && (e.from === focus || e.to === focus)) { near.add(e.from); near.add(e.to); }
  // an idea steps back when something else is in focus, or when the search left it out
  const back = (id: string) => (!!focus && !near.has(id)) || (!!keep && !keep.has(id));

  const r = Math.max(3, Math.min(5.5, 3.6 * Math.sqrt(v.z)));
  g.lineWidth = 1; g.lineCap = 'round';
  for (const pass of [false, true]) {  // the links of the idea in focus go on top, in full ink
    g.strokeStyle = pass ? ink.text : ink.faint;
    g.globalAlpha = pass ? 0.9 : focus || keep ? 0.25 : 0.65;
    g.beginPath();
    for (const e of s.edges) {
      const hot = !!focus && (e.from === focus || e.to === focus);
      if (hot !== pass) continue;
      const a = s.at.get(e.from)!, b = s.at.get(e.to)!;
      const ax = X(a.x), ay = Y(a.y), bx = X(b.x), by = Y(b.y);
      if (Math.max(ax, bx) < 0 || Math.min(ax, bx) > w || Math.max(ay, by) < 0 || Math.min(ay, by) > h) continue;
      const d = Math.hypot(bx - ax, by - ay);
      if (d < r * 2 + 6) continue;
      const ux = (bx - ax) / d, uy = (by - ay) / d, tx = bx - ux * (r + 3.5), ty = by - uy * (r + 3.5);
      g.moveTo(ax + ux * (r + 2), ay + uy * (r + 2)); g.lineTo(tx, ty);
      if (v.z >= ARROW_ZOOM || hot) {
        const len = 5.5, wide = 2.6;
        g.moveTo(tx, ty); g.lineTo(tx - ux * len - uy * wide, ty - uy * len + ux * wide);
        g.moveTo(tx, ty); g.lineTo(tx - ux * len + uy * wide, ty - uy * len - ux * wide);
      }
    }
    g.stroke();
  }

  // dots: one fill per colour and prominence, so a thousand dots are a handful of paths
  const seenDots: Box[] = [], paths = new Map<string, {fill: string; alpha: number; ring: boolean; at: number[]}>();
  for (const n of s.lay.nodes) {
    const x = X(n.x), y = Y(n.y);
    if (out(x, y, r + 6)) continue;
    seenDots.push({x: x - r - 2, y: y - r - 2, w: r * 2 + 4, h: r * 2 + 4});
    const slot = n.cluster === undefined ? undefined : s.clusters.get(n.cluster)?.slot;
    const fill = slot === undefined ? ink.faint : ink.series[slot % ink.series.length], alpha = back(n.id) ? 0.35 : 1;
    const ring = s.seen.has(n.id), key = `${fill}|${alpha}|${ring}`, p = paths.get(key) ?? {fill, alpha, ring, at: []};
    p.at.push(x, y); paths.set(key, p);
  }
  for (const p of paths.values()) {
    // an idea only seen is a ring in its colour over the page's own surface (so no link shows through it); the learner's is filled
    const rr = p.ring ? r - 0.75 : r;
    g.globalAlpha = p.ring ? 1 : p.alpha; g.fillStyle = p.ring ? ink.bg : p.fill;
    g.beginPath();
    for (let i = 0; i < p.at.length; i += 2) { g.moveTo(p.at[i] + rr, p.at[i + 1]); g.arc(p.at[i], p.at[i + 1], rr, 0, Math.PI * 2); }
    g.fill();
    if (p.ring) { g.globalAlpha = p.alpha; g.strokeStyle = p.fill; g.lineWidth = 1.5; g.stroke(); }
  }
  g.globalAlpha = 1;
  for (const id of near) {
    if (id !== picked && id !== lit) continue;
    const n = s.at.get(id)!;
    g.strokeStyle = ink.text; g.lineWidth = id === picked ? 2 : 1.5;
    g.beginPath(); g.arc(X(n.x), Y(n.y), r + 3.5, 0, Math.PI * 2); g.stroke();
  }
  const picks = [...(look.picks ?? [])].filter(id => s.at.has(id));
  g.strokeStyle = ink.text; g.lineWidth = 1;
  for (const id of picks) {
    const n = s.at.get(id)!;
    if (id === picked || out(X(n.x), Y(n.y), r + 6)) continue;
    g.beginPath(); g.arc(X(n.x), Y(n.y), r + 2.5, 0, Math.PI * 2); g.stroke();
  }

  // names, in the order they matter: the idea in hand, the one under the pointer, what they link to, where each group
  // came from, then as many of the most linked ideas as the zoom has earned
  g.textAlign = 'left'; g.textBaseline = 'top';
  // (measuring is the slow part of a frame with many names; the page may hand in a place to keep widths between frames)
  const wide = (text: string, font: string) => {
    const key = font + text, had = look.widths?.get(key);
    if (had !== undefined) return had;
    g.font = font;
    const width = Math.ceil(g.measureText(text).width) + 6;
    look.widths?.set(key, width);
    return width;
  };
  const text = new Map<string, {text: string; title?: boolean; hot?: boolean}>(), wants: {id: string; spots: Box[]}[] = [];
  const name = (id: string, hot: boolean) => {
    const n = s.at.get(id)!, x = X(n.x), y = Y(n.y);
    if (text.has(id) || out(x, y, 0)) return;
    const t = short(s.names.get(id) ?? '', 34);
    text.set(id, {text: t, hot}); wants.push({id, spots: spotsOf(x, y, wide(t, NAME), r)});
  };
  if (picked) name(picked, true);
  if (lit) name(lit, true);
  for (const id of near) name(id, true);
  for (const id of picks) name(id, true);
  // a group's title sits just over its topmost dot, or under its lowest when that is off the pane
  const span = new Map<string, {x0: number; x1: number; y0: number; y1: number}>();
  for (const n of s.lay.nodes) {
    if (n.cluster === undefined) continue;
    const x = X(n.x), y = Y(n.y), b = span.get(n.cluster);
    if (!b) span.set(n.cluster, {x0: x, x1: x, y0: y, y1: y});
    else { b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); }
  }
  for (const [cid, b] of span) {
    const meta = s.clusters.get(cid);
    if (!meta || b.x1 < 0 || b.x0 > w || b.y1 < 0 || b.y0 > h) continue;
    const t = short(meta.title, 40), tw = wide(t, TITLE), id = `\n${cid}`;  // (no node id holds a line break)
    const x = Math.min(Math.max((b.x0 + b.x1) / 2 - tw / 2, 4), Math.max(4, w - tw - 4));
    text.set(id, {text: t, title: true});
    wants.push({id, spots: [{x, y: b.y0 - r - 10 - LINE, w: tw, h: LINE}, {x, y: b.y1 + r + 10, w: tw, h: LINE}].filter(p => p.y > 2 && p.y + LINE < h - 2)});
  }
  if (!focus) {
    let left = namesAt(s.rank.length, v.z, look.fitZ ?? v.z);
    // (a search has already narrowed the ideas down: every match may be named, room allowing)
    for (const id of s.rank) { if (keep ? !keep.has(id) : left-- <= 0) continue; name(id, false); }
  }
  for (const [id, b] of pickLabels(wants, seenDots)) {
    const t = text.get(id)!;
    g.font = t.title ? TITLE : NAME;
    // a rim in the surface colour, so a link passing behind a name does not cut through its letters
    g.lineWidth = 3; g.lineJoin = 'round'; g.strokeStyle = ink.bg; g.strokeText(t.text, b.x + 3, b.y + 1);
    g.fillStyle = t.hot || t.title ? ink.text : ink.muted;
    g.fillText(t.text, b.x + 3, b.y + 1);
  }
}
