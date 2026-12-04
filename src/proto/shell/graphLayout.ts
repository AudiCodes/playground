// Pure: where the Graph page puts things. A small force simulation with no randomness, so the same graph always lands
// the same way: clusters get a seat each, nodes start on a spiral around their seat, then links pull, nodes push apart and
// each node leans toward its seat. Also the pan and zoom arithmetic. Screen = world * z + (x, y).

export type Pt = {x: number; y: number};
export type View = {x: number; y: number; z: number};
export type Placed = {id: string; x: number; y: number; cluster?: string};
export type Blob = {id: string; x: number; y: number; r: number};
export type Layout = {nodes: Placed[]; clusters: Blob[]; box: {x: number; y: number; w: number; h: number}};

export const GAP = 46;        // the distance linked nodes settle near
const MIN = 20;               // no two dots closer than this
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const LOOSE = '';             // the seat of nodes in no cluster

const spiral = (i: number, step: number): Pt => {
  const r = step * Math.sqrt(i + 0.5), a = i * GOLDEN;
  return {x: r * Math.cos(a), y: r * Math.sin(a)};
};

// one seat per cluster, wide enough for its nodes, pushed apart until none overlap
function seats(sizes: number[]): (Pt & {r: number})[] {
  const s = sizes.map((n, i) => ({...spiral(i, GAP * 3), r: GAP * (0.6 * Math.sqrt(n) + 1.5)}));
  if (s.length === 1) { s[0].x = 0; s[0].y = 0; }
  for (let pass = 0; pass < 200; pass++) {
    let moved = false;
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) {
      const dx = s[j].x - s[i].x, dy = s[j].y - s[i].y, d = Math.hypot(dx, dy) || 1, need = s[i].r + s[j].r;
      if (d >= need) continue;
      const push = (need - d) / 2 + 0.5, ux = dx / d, uy = dy / d;
      s[i].x -= ux * push; s[i].y -= uy * push; s[j].x += ux * push; s[j].y += uy * push; moved = true;
    }
    if (!moved) break;
    for (const c of s) { c.x *= 0.98; c.y *= 0.98; }  // and drawn back in, so the whole stays compact
  }
  return s;
}

export function layout(nodes: {id: string; cluster?: string}[], edges: {from: string; to: string}[]): Layout {
  const n = nodes.length;
  if (!n) return {nodes: [], clusters: [], box: {x: 0, y: 0, w: 0, h: 0}};
  const names = [...new Set(nodes.map(v => v.cluster ?? LOOSE))];
  const of = nodes.map(v => names.indexOf(v.cluster ?? LOOSE));
  const seat = seats(names.map((_, c) => of.filter(x => x === c).length));
  const x = new Float64Array(n), y = new Float64Array(n), fx = new Float64Array(n), fy = new Float64Array(n);
  const nth = names.map(() => 0);
  for (let i = 0; i < n; i++) { const p = spiral(nth[of[i]]++, GAP * 0.62); x[i] = seat[of[i]].x + p.x; y[i] = seat[of[i]].y + p.y; }
  const index = new Map(nodes.map((v, i) => [v.id, i]));
  const links = edges.map(e => [index.get(e.from), index.get(e.to)]).filter((l): l is [number, number] => l[0] !== undefined && l[1] !== undefined && l[0] !== l[1]);

  const ticks = Math.max(40, Math.min(240, Math.round(60000 / n))), reach = GAP * 3;
  for (let t = 0; t < ticks; t++) {
    const heat = 1 - t / ticks;
    fx.fill(0); fy.fill(0);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      let dx = x[j] - x[i], dy = y[j] - y[i];
      if (dx > reach || dx < -reach || dy > reach || dy < -reach) continue;
      let d = Math.hypot(dx, dy);
      if (d < 0.01) { dx = Math.cos(i * GOLDEN + j); dy = Math.sin(i * GOLDEN + j); d = 1; }  // two on one spot: part them the same way every time
      const f = (GAP * GAP * 0.03) / (d * d);
      fx[i] -= dx * f; fy[i] -= dy * f; fx[j] += dx * f; fy[j] += dy * f;
    }
    for (const [a, b] of links) {
      const dx = x[b] - x[a], dy = y[b] - y[a], d = Math.hypot(dx, dy) || 1;
      const f = (d - GAP) / d * (of[a] === of[b] ? 0.12 : 0.02);  // a link across clusters is drawn, but does not tear them together
      fx[a] += dx * f; fy[a] += dy * f; fx[b] -= dx * f; fy[b] -= dy * f;
    }
    for (let i = 0; i < n; i++) {
      fx[i] += (seat[of[i]].x - x[i]) * 0.06; fy[i] += (seat[of[i]].y - y[i]) * 0.06;
      const step = Math.hypot(fx[i], fy[i]), cap = GAP * heat;
      const k = step > cap ? cap / step : 1;
      x[i] += fx[i] * k * heat; y[i] += fy[i] * k * heat;
    }
  }
  for (let pass = 0; pass < 12; pass++) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    let dx = x[j] - x[i], dy = y[j] - y[i];
    if (dx >= MIN || dx <= -MIN || dy >= MIN || dy <= -MIN) continue;
    let d = Math.hypot(dx, dy);
    if (d >= MIN) continue;
    if (d < 0.01) { dx = Math.cos(i * GOLDEN + j); dy = Math.sin(i * GOLDEN + j); d = 1; }
    const push = (MIN - d) / 2 + 0.01;
    x[i] -= dx / d * push; y[i] -= dy / d * push; x[j] += dx / d * push; y[j] += dy / d * push;
  }

  const clusters: Blob[] = [];
  names.forEach((id, c) => {
    if (id === LOOSE) return;
    const mine = of.flatMap((v, i) => v === c ? [i] : []);
    const cx = mine.reduce((s, i) => s + x[i], 0) / mine.length, cy = mine.reduce((s, i) => s + y[i], 0) / mine.length;
    clusters.push({id, x: cx, y: cy, r: Math.max(...mine.map(i => Math.hypot(x[i] - cx, y[i] - cy))) + GAP});
  });
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, x[i]); y0 = Math.min(y0, y[i]); x1 = Math.max(x1, x[i]); y1 = Math.max(y1, y[i]); }
  return {nodes: nodes.map((v, i) => ({id: v.id, x: x[i], y: y[i], ...(v.cluster !== undefined && {cluster: v.cluster})})), clusters, box: {x: x0, y: y0, w: x1 - x0, h: y1 - y0}};
}

export const MIN_ZOOM = 0.15, MAX_ZOOM = 8;
const clamp = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

export const FIT_ZOOM = 5;  // only two or three nodes ever reach this; it keeps them from being a speck in the middle of the pane

/** The view that shows the whole box in a w by h canvas, with room around it for the names at its edges (less room in a small pane). */
export function fit(box: Layout['box'], w: number, h: number, pad = 64): View {
  const px = Math.min(pad * 1.5, w / 5), py = Math.min(pad, h / 5);
  const z = clamp(Math.min(FIT_ZOOM, (w - px * 2) / Math.max(box.w, 1), (h - py * 2) / Math.max(box.h, 1)));
  return {z, x: w / 2 - (box.x + box.w / 2) * z, y: h / 2 - (box.y + box.h / 2) * z};
}

/** The view moved just enough that a world point is inside the canvas, `pad` from its edges; unchanged when it already is.
 *  For an idea picked in the list that the picture has been panned away from. */
export function reveal(v: View, p: Pt, w: number, h: number, pad = 60): View {
  const sx = p.x * v.z + v.x, sy = p.y * v.z + v.y, mx = Math.min(pad, w / 2), my = Math.min(pad, h / 2);
  return {...v, x: v.x + Math.max(0, mx - sx) - Math.max(0, sx - (w - mx)), y: v.y + Math.max(0, my - sy) - Math.max(0, sy - (h - my))};
}

/** Zoom by `by` keeping the world point under the screen point (sx, sy) where it is. */
export function zoomAt(v: View, sx: number, sy: number, by: number): View {
  const z = clamp(v.z * by), k = z / v.z;
  return {z, x: sx - (sx - v.x) * k, y: sy - (sy - v.y) * k};
}

export const toWorld = (v: View, sx: number, sy: number): Pt => ({x: (sx - v.x) / v.z, y: (sy - v.y) / v.z});

/** The node under a screen point, the nearest within `within` screen pixels. */
export function nodeAt(nodes: Placed[], v: View, sx: number, sy: number, within = 12): Placed | undefined {
  const p = toWorld(v, sx, sy), r = within / v.z;
  let best: Placed | undefined, bd = r * r;
  for (const n of nodes) { const d = (n.x - p.x) ** 2 + (n.y - p.y) ** 2; if (d <= bd) { bd = d; best = n; } }
  return best;
}
