// The sketch's geometry. A sketch is a world much larger than its panel: ink is strokes (points in world units, which are
// CSS px at 100%), typed notes sit at world points, and a view says which part of the world the panel shows and how large.
// Nothing here touches the DOM or a canvas.
import type {Box} from './select';

/** The world point at the panel's top-left corner, and the scale (1 = 100%). */
export type View = {x: number; y: number; z: number};
/** One pen stroke: its width and its points, flat (x0, y0, x1, y1, ...), all in world units. */
export type Stroke = {id: string; w: number; pts: number[]};
/** A stroke as it is stored: its points packed into a string (see encode). */
export type Stored = {id: string; w: number; d: string};

export const Z_MIN = .1, Z_MAX = 4;
export const HOME: View = {x: 0, y: 0, z: 1};
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const clampZoom = (z: number) => clamp(z, Z_MIN, Z_MAX);

export const toWorld = (v: View, sx: number, sy: number): [number, number] => [sx / v.z + v.x, sy / v.z + v.y];
export const toScreen = (v: View, wx: number, wy: number): [number, number] => [(wx - v.x) * v.z, (wy - v.y) * v.z];
export const boxToScreen = (v: View, b: Box): Box => ({x: (b.x - v.x) * v.z, y: (b.y - v.y) * v.z, w: b.w * v.z, h: b.h * v.z});
export const boxToWorld = (v: View, b: Box): Box => ({x: b.x / v.z + v.x, y: b.y / v.z + v.y, w: b.w / v.z, h: b.h / v.z});

/** The view after zooming to z with the world point under the screen point (sx, sy) staying under it. */
export function zoomAt(v: View, sx: number, sy: number, z: number): View {
  const to = clampZoom(z), [wx, wy] = toWorld(v, sx, sy);
  return {z: to, x: wx - sx / to, y: wy - sy / to};
}
/** The view after the content is dragged (dx, dy) screen px: a scroll down moves the world up. */
export const panBy = (v: View, dx: number, dy: number): View => ({z: v.z, x: v.x + dx / v.z, y: v.y + dy / v.z});

/** The view that shows all of the content, centred, never larger than 100%; the home view when there is none. */
export function fitView(content: Box | null, w: number, h: number, pad = 48): View {
  if (!content || w <= 0 || h <= 0) return HOME;
  const z = clampZoom(Math.min(1, (w - pad * 2) / Math.max(content.w, 1), (h - pad * 2) / Math.max(content.h, 1)));
  return {z, x: content.x + content.w / 2 - w / 2 / z, y: content.y + content.h / 2 - h / 2 / z};
}

/** The next zoom stop up or down from z (10%, 25%, 50%, 75%, 100%, 150%, 200%, 300%, 400%). */
export function zoomStep(z: number, dir: 1 | -1): number {
  const stops = [.1, .25, .5, .75, 1, 1.5, 2, 3, 4];
  const next = dir > 0 ? stops.find(s => s > z + .001) : [...stops].reverse().find(s => s < z - .001);
  return next ?? (dir > 0 ? Z_MAX : Z_MIN);
}

const boxes = new WeakMap<number[], Box>();
/** A stroke's bounding box (its points, without its width). */
export function boundsOf(s: Stroke): Box {
  const kept = boxes.get(s.pts);
  if (kept) return kept;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < s.pts.length; i += 2) { const x = s.pts[i], y = s.pts[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const b = {x: x0, y: y0, w: x1 - x0, h: y1 - y0};
  boxes.set(s.pts, b);
  return b;
}
export function union(all: (Box | null | undefined)[]): Box | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of all) { if (!b) continue; x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
  return x1 < x0 ? null : {x: x0, y: y0, w: x1 - x0, h: y1 - y0};
}

const segDist2 = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
  const t = len ? clamp(((px - ax) * dx + (py - ay) * dy) / len, 0, 1) : 0;
  const x = ax + t * dx - px, y = ay + t * dy - py;
  return x * x + y * y;
};
/** How far a point is from a stroke's line (0 on it). */
export function distTo(s: Stroke, x: number, y: number): number {
  const p = s.pts;
  if (p.length < 4) return p.length < 2 ? Infinity : Math.hypot(p[0] - x, p[1] - y);
  let best = Infinity;
  for (let i = 0; i + 3 < p.length; i += 2) best = Math.min(best, segDist2(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]));
  return Math.sqrt(best);
}
/** The stroke under a world point, the one drawn last when several are; reach is how near counts, in world units. */
export function hitStroke(strokes: Stroke[], x: number, y: number, reach: number): string | null {
  for (let i = strokes.length - 1; i >= 0; i--) {
    const s = strokes[i], b = boundsOf(s), r = reach + s.w / 2;
    if (x < b.x - r || x > b.x + b.w + r || y < b.y - r || y > b.y + b.h + r) continue;
    if (distTo(s, x, y) <= r) return s.id;
  }
  return null;
}
const inside = (b: Box, x: number, y: number) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
const cross = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number) => {
  const o = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  return o(ax, ay, bx, by, cx, cy) !== o(ax, ay, bx, by, dx, dy) && o(cx, cy, dx, dy, ax, ay) !== o(cx, cy, dx, dy, bx, by);
};
/** The strokes a world rectangle touches: a point of the stroke inside it, or a segment crossing one of its sides. */
export function strokesIn(strokes: Stroke[], r: Box): string[] {
  const out: string[] = [], x1 = r.x + r.w, y1 = r.y + r.h;
  for (const s of strokes) {
    const b = boundsOf(s), p = s.pts;
    if (b.x > x1 || b.x + b.w < r.x || b.y > y1 || b.y + b.h < r.y) continue;
    let hit = false;
    for (let i = 0; i < p.length && !hit; i += 2) {
      if (inside(r, p[i], p[i + 1])) hit = true;
      else if (i + 3 < p.length) {
        const [ax, ay, bx, by] = [p[i], p[i + 1], p[i + 2], p[i + 3]];
        hit = cross(ax, ay, bx, by, r.x, r.y, x1, r.y) || cross(ax, ay, bx, by, x1, r.y, x1, y1) || cross(ax, ay, bx, by, x1, y1, r.x, y1) || cross(ax, ay, bx, by, r.x, y1, r.x, r.y);
      }
    }
    if (hit) out.push(s.id);
  }
  return out;
}

/** A stroke moved by (dx, dy) world units (to the tenth of a unit it is stored at, so it is drawn where it will reload). */
export const moved = (s: Stroke, dx: number, dy: number): Stroke => ({...s, pts: s.pts.map((v, i) => Math.round((v + (i % 2 ? dy : dx)) * 10) / 10)});

/** The same line with fewer points: none dropped that stood more than eps off the line through its neighbours (Ramer-Douglas-Peucker). */
export function simplify(pts: number[], eps: number): number[] {
  const n = pts.length / 2;
  if (n <= 2) return pts.slice();
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]], e2 = eps * eps;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let far = -1, top = e2;
    for (let i = a + 1; i < b; i++) {
      const d = segDist2(pts[i * 2], pts[i * 2 + 1], pts[a * 2], pts[a * 2 + 1], pts[b * 2], pts[b * 2 + 1]);
      if (d > top) { top = d; far = i; }
    }
    if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i * 2], pts[i * 2 + 1]);
  return out;
}

// points no more than `gap` apart, so an eraser passing between two far points of a straight stroke still meets one
function dense(pts: number[], gap: number): number[] {
  const out: number[] = [pts[0], pts[1]];
  for (let i = 2; i < pts.length; i += 2) {
    const ax = pts[i - 2], ay = pts[i - 1], bx = pts[i], by = pts[i + 1], n = Math.ceil(Math.hypot(bx - ax, by - ay) / gap);
    for (let k = 1; k <= n; k++) out.push(ax + (bx - ax) * k / n, ay + (by - ay) * k / n);
  }
  return out;
}
/** The strokes after an eraser of radius r passed from (ax, ay) to (bx, by): what it touched is cut out, and a stroke cut
 *  in the middle becomes two. Strokes it did not reach are returned as they are (the same objects). */
export function erase(strokes: Stroke[], ax: number, ay: number, bx: number, by: number, r: number, newId: () => string): Stroke[] {
  const out: Stroke[] = [];
  const x0 = Math.min(ax, bx) - r, x1 = Math.max(ax, bx) + r, y0 = Math.min(ay, by) - r, y1 = Math.max(ay, by) + r;
  for (const s of strokes) {
    const b = boundsOf(s), reach = r + s.w / 2;
    if (b.x - s.w > x1 || b.x + b.w + s.w < x0 || b.y - s.w > y1 || b.y + b.h + s.w < y0) { out.push(s); continue; }
    const p = s.pts.length >= 4 ? dense(s.pts, Math.max(reach / 2, .5)) : s.pts;
    let any = false; const gone: boolean[] = [];
    for (let i = 0; i < p.length; i += 2) { const g = segDist2(p[i], p[i + 1], ax, ay, bx, by) <= reach * reach; gone.push(g); any ||= g; }
    if (!any) { out.push(s); continue; }
    let run: number[] = [], first = true;
    const end = () => {
      if (run.length >= 4) out.push({id: first ? s.id : newId(), w: s.w, pts: simplify(run, .3)});
      if (run.length >= 4) first = false;
      run = [];
    };
    for (let i = 0; i < gone.length; i++) { if (gone[i]) end(); else run.push(p[i * 2], p[i * 2 + 1]); }
    end();
  }
  return out;
}

/** Points as a string: tenths of a unit, the first point whole and each later one as its step from the one before. */
export function encode(pts: number[]): string {
  const out: number[] = [];
  let px = 0, py = 0;
  for (let i = 0; i < pts.length; i += 2) {
    const x = Math.round(pts[i] * 10), y = Math.round(pts[i + 1] * 10);
    out.push(x - px, y - py); px = x; py = y;
  }
  return out.join(' ');
}
export function decode(d: string): number[] {
  const out: number[] = [];
  let x = 0, y = 0;
  const n = d.trim() ? d.trim().split(/\s+/).map(Number) : [];
  for (let i = 0; i + 1 < n.length; i += 2) {
    if (!Number.isFinite(n[i]) || !Number.isFinite(n[i + 1])) break;
    x += n[i]; y += n[i + 1]; out.push(x / 10, y / 10);
  }
  return out;
}
export const unpack = (stored: Stored[] | undefined): Stroke[] =>
  (stored ?? []).map(s => ({id: s.id, w: s.w, pts: decode(s.d)})).filter(s => s.pts.length >= 2);

export const MAX_STROKES = 3000, MAX_CHARS = 350_000;  // what one sketch may store: it lives in the board's own record
/** Strokes as stored, within the sketch's budget. Over it, every stroke is drawn with fewer points (coarser each try);
 *  `full` says even that did not fit, and the caller should take no more ink. */
export function pack(strokes: Stroke[], budget = MAX_CHARS, max = MAX_STROKES): {stored: Stored[]; full: boolean} {
  let stored: Stored[] = [];
  for (const eps of [0, .6, 1.2, 2.5]) {
    stored = strokes.map(s => ({id: s.id, w: s.w, d: encode(eps ? simplify(s.pts, eps) : s.pts)}));
    if (stored.length <= max && stored.reduce((n, s) => n + s.d.length, 0) <= budget) return {stored, full: false};
  }
  return {stored, full: true};
}

/** A sketch stored before strokes existed keeps its drawing as one picture: placed at the world's origin, as large as it
 *  was on screen (its pixels over the screen's pixel ratio). The view starts at home, so it sits where it always did. */
export const legacySize = (pxW: number, pxH: number, ratio: number): {w: number; h: number} => ({w: pxW / (ratio || 1), h: pxH / (ratio || 1)});

/** The dot grid's spacing on screen at a zoom: the world's 22 units, doubled until dots are at least 14px apart. */
export function gridGap(z: number): number {
  let g = 22 * z;
  while (g < 14) g *= 2;
  return g;
}
