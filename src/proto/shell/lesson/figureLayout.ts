// A figure (convex/memory/figures.ts) as Excalidraw element skeletons, laid out inside a fixed width so it reads at the
// size of the lesson card. Every label is measured and wrapped here, and every box is sized from its text, so nothing
// leaves its place. Quantities are drawn to scale: a bar's length, a dot per thing, a place on a line or axis.
// Pure: no DOM. The caller hands in how wide a string draws.
import type {Figure} from '../../../../convex/memory/figures';
import {BY_TUTOR, type Measure, type Skeleton} from '../sketchSpec';

/** The figure's width in drawing units: the card shows it at about 0.7, the board at 1. */
export const FIG_W = 480;
const FONT = 20, SMALL = 18, TITLE = 28, LH = 1.25, GAP = 12;
// (FAINT is for rules and axes; words are never lighter than MUTED, so they read at the card's size in both themes)
const INK = '#1e1e1e', FAINT = '#868e96', MUTED = '#495057';
const HUES = [{stroke: '#1971c2', fill: '#a5d8ff'}, {stroke: '#e8590c', fill: '#ffd8a8'}, {stroke: '#2f9e44', fill: '#b2f2bb'}, {stroke: '#6741d9', fill: '#d0bfff'}];

type Ctx = {measure: Measure; font: number; tag: string; out: Skeleton[]; n: number; left: number};
type Txt = {lines: string[]; w: number; h: number; size: number};

const fmt = (v: number, unit = '') => {
  const s = Math.abs(v) >= 1e12 ? v.toExponential(2).replace('e+', ' x 10^') : v.toLocaleString('en-US', {maximumFractionDigits: Math.abs(v) < 10 ? 2 : Math.abs(v) < 1000 ? 1 : 0});
  return unit === '$' || unit === '£' || unit === '€' ? `${unit}${s}` : unit ? `${s} ${unit}`.replace(/ %$/, '%') : s;
};

function wrap(c: Ctx, text: string, max: number, size = FONT): Txt {
  const lines: string[] = [];
  let line = '';
  // (a word wider than the line is broken across lines, so no label can run past its place)
  const words = text.split(' ').flatMap(w => {
    if (c.measure(w, size) <= max) return [w];
    const parts: string[] = [];
    let part = '';
    for (const ch of w) { if (part && c.measure(part + ch, size) > max) { parts.push(part); part = ch; } else part += ch; }
    return [...parts, part];
  });
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && c.measure(next, size) > max) { lines.push(line); line = word; } else line = next;
  }
  lines.push(line);
  return {lines, w: Math.max(...lines.map(l => c.measure(l, size))), h: lines.length * size * LH, size};
}

const id = (c: Ctx) => `${c.tag}:f${c.n++}`;
function text(c: Ctx, t: Txt, x: number, y: number, align: 'left' | 'center' | 'right' = 'left', color = INK) {
  // (Excalidraw takes a centred text's x as its centre and a right-aligned one's as its right edge)
  c.left = Math.min(c.left, align === 'left' ? x : align === 'center' ? x - t.w / 2 : x - t.w);
  c.out.push({id: id(c), type: 'text', x, y, text: t.lines.join('\n'), fontSize: t.size, fontFamily: c.font, lineHeight: LH, textAlign: align, strokeColor: color});
}
const shape = (c: Ctx, type: 'rectangle' | 'ellipse', x: number, y: number, w: number, h: number, hue: {stroke: string; fill: string}, round = true) =>
  c.out.push({id: id(c), type, x, y, width: w, height: h, strokeColor: hue.stroke, backgroundColor: hue.fill, fillStyle: 'solid', strokeWidth: 2, roughness: 1, ...(type === 'rectangle' && round && {roundness: {type: 3}})});
const line = (c: Ctx, pts: [number, number][], color = INK, kind: 'line' | 'arrow' = 'line', width = 2) =>
  c.out.push({id: id(c), type: kind, x: pts[0][0], y: pts[0][1], points: pts.map(([x, y]) => [x - pts[0][0], y - pts[0][1]]), strokeColor: color, strokeWidth: width, roughness: kind === 'line' ? 0 : 1,
    ...(kind === 'arrow' ? {endArrowhead: 'arrow'} : {})});

/** Labels left, one bar each on one scale, the value at the bar's end. Returns the height used. */
function barRows(c: Ctx, rows: {label: string; value: number; text: string; hue: number}[], y0: number): number {
  const max = Math.max(...rows.map(r => r.value), 1e-9);
  const vals = rows.map(r => wrap(c, r.text, 160, FONT)), valW = Math.max(...vals.map(v => v.w));
  let labW = Math.min(170, Math.max(...rows.map(r => wrap(c, r.label, 170).w)));
  if (FIG_W - labW - valW - 3 * GAP < 140) labW = 120;
  const x0 = labW + GAP, room = FIG_W - x0 - valW - GAP;
  let y = y0;
  rows.forEach((r, i) => {
    const lab = wrap(c, r.label, labW), h = Math.max(36, lab.h, vals[i].h), len = r.value > 0 ? Math.max(6, room * r.value / max) : 0;
    text(c, lab, labW, y + (h - lab.h) / 2, 'right');
    if (len) shape(c, 'rectangle', x0, y + (h - 30) / 2, len, 30, HUES[r.hue % HUES.length], false);
    text(c, vals[i], x0 + len + 8, y + (h - vals[i].h) / 2);
    y += h + GAP;
  });
  line(c, [[x0, y0 - 6], [x0, y - GAP + 6]], FAINT);
  return y - y0 - GAP;
}

function bars(c: Ctx, f: Extract<Figure, {form: 'bars'}>, y0: number) {
  return barRows(c, f.bars.map((b, i) => ({label: b.label, value: b.value, text: b.text || fmt(b.value, f.unit), hue: i})), y0);
}

function count(c: Ctx, f: Extract<Figure, {form: 'count'}>, y0: number) {
  const D = 16, G = 6, labW = Math.min(160, Math.max(...f.groups.map(g => wrap(c, g.label, 160).w))), x0 = labW + GAP;
  const nums = f.groups.map(g => wrap(c, String(g.n), 80)), numW = Math.max(...nums.map(n => n.w));
  const per = Math.max(4, Math.floor((FIG_W - x0 - numW - GAP) / (D + G)));
  let y = y0;
  f.groups.forEach((g, i) => {
    const lab = wrap(c, g.label, labW), rows = Math.max(1, Math.ceil(g.n / per)), dotsH = rows * (D + G) - G, h = Math.max(lab.h, dotsH);
    text(c, lab, labW, y + (h - lab.h) / 2, 'right');
    for (let k = 0; k < g.n; k++) shape(c, 'ellipse', x0 + (k % per) * (D + G), y + (h - dotsH) / 2 + Math.floor(k / per) * (D + G), D, D, HUES[i % HUES.length]);
    const lastRow = Math.min(g.n, per);
    text(c, nums[i], x0 + lastRow * (D + G) + 4, y + (h - nums[i].h) / 2, 'left', MUTED);
    y += h + GAP * 2;
  });
  return y - y0 - GAP * 2;
}

function numberLine(c: Ctx, f: Extract<Figure, {form: 'line'}>, y0: number) {
  const L = 24, R = FIG_W - 24, at = (v: number) => L + (R - L) * (v - f.min) / (f.max - f.min);
  // Labels stack in rows above the line (side -1) and, when that is crowded, below it (side 1). A label takes the first
  // row where it touches no other label and its leader line down to its mark crosses no label on a row nearer the line.
  const rows: Record<number, [number, number][][]> = {[-1]: [], [1]: []};
  const fits = (side: -1 | 1, k: number, x: number, w: number, mx: number) => !rows[side][k]?.some(([a, b]) => x - w / 2 < b + 10 && x + w / 2 > a - 10)
    && rows[side].slice(0, k).every(r => !r.some(([a, b]) => mx > a - 6 && mx < b + 6));
  const placed = [...f.marks].sort((a, b) => a.at - b.at).map(m => {
    const t = wrap(c, m.label, 150, SMALL), x = Math.min(R - t.w / 2, Math.max(L + t.w / 2, at(m.at))), mx = at(m.at);
    let side: -1 | 1 = -1, k = -1;
    found: for (const sd of [-1, 1] as const) for (let j = 0; j < 4; j++) if (fits(sd, j, x, t.w, mx)) { side = sd; k = j; break found; }
    // (crowded on both sides: the first row up it touches no label in, its leader crossing what it must)
    if (k < 0) { side = -1; k = 0; while (rows[-1][k]?.some(([a, b]) => x - t.w / 2 < b + 10 && x + t.w / 2 > a - 10)) k++; }
    (rows[side][k] ??= []).push([x - t.w / 2, x + t.w / 2]);
    return {m, t, x, mx, side, k};
  });
  const lift = Math.max(SMALL * LH * 2, ...placed.map(p => p.t.h)) + 8, axis = y0 + rows[-1].length * lift + 16, under = axis + 10 + SMALL * LH + 8;
  for (const p of placed) {
    const ly = p.side < 0 ? axis - 16 - (p.k + 1) * lift + (lift - p.t.h) : under + p.k * lift;
    text(c, p.t, p.x, ly, 'center');
    if (p.k || p.side > 0) line(c, p.side < 0 ? [[p.mx, ly + p.t.h + 2], [p.mx, axis - 10]] : [[p.mx, axis + 10], [p.mx, ly - 2]], FAINT, 'line', 1);
  }
  line(c, [[L - 8, axis], [R + 8, axis]]);
  for (const v of [f.min, f.max]) { line(c, [[at(v), axis - 6], [at(v), axis + 6]]); text(c, wrap(c, fmt(v, f.unit), 120, SMALL), at(v), axis + 10, 'center', MUTED); }
  placed.forEach((p, i) => shape(c, 'ellipse', p.mx - 7, axis - 7, 14, 14, HUES[i % HUES.length]));
  return (rows[1].length ? under + rows[1].length * lift : axis + 10 + SMALL * LH) - y0;
}

function change(c: Ctx, f: Extract<Figure, {form: 'change'}>, y0: number) {
  const sides = [f.before, f.after], colW = 170, xs = [40, FIG_W - 40 - colW];
  const by = f.by ? wrap(c, f.by, 120, SMALL) : null;
  if (sides.every(s => s.value !== undefined && s.value >= 0)) {
    const max = Math.max(...sides.map(s => s.value!), 1e-9), H = 170, base = y0 + FONT * LH + 8 + H;
    sides.forEach((s, i) => {
      const h = Math.max(6, H * s.value! / max), v = wrap(c, s.text || fmt(s.value!), colW), lab = wrap(c, s.label, colW);
      shape(c, 'rectangle', xs[i] + colW / 2 - 45, base - h, 90, h, HUES[i === 0 ? 0 : 2], false);
      text(c, v, xs[i] + colW / 2, base - h - v.h - 6, 'center');
      text(c, lab, xs[i] + colW / 2, base + 10, 'center');
    });
    line(c, [[xs[0] - 10, base], [xs[1] + colW + 10, base]], FAINT);
    const hb = H * sides[0].value! / max, ha = H * sides[1].value! / max, mid = (xs[0] + colW / 2 + 55 + xs[1] + colW / 2 - 55) / 2;
    line(c, [[xs[0] + colW / 2 + 55, base - hb / 2], [xs[1] + colW / 2 - 55, base - ha / 2]], INK, 'arrow');
    if (by) text(c, by, mid, base - Math.max(hb, ha) / 2 - by.h - 30, 'center');
    return base + 10 + Math.max(...sides.map(s => wrap(c, s.label, colW).h)) - y0;
  }
  // two boxes at the ends, the arrow between them with what changed it written over it
  const bw = 160, bx = [0, FIG_W - bw], gap = FIG_W - 2 * bw, cause = f.by ? wrap(c, f.by, gap - 24, SMALL) : null, top = y0 + (cause ? cause.h + 8 : 0);
  const labs = sides.map(s => wrap(c, s.text ? `${s.label}: ${s.text}` : s.label, bw - 24)), h = Math.max(...labs.map(l => l.h)) + 28;
  labs.forEach((l, i) => { shape(c, 'rectangle', bx[i], top, bw, h, HUES[i === 0 ? 0 : 2]); text(c, l, bx[i] + bw / 2, top + (h - l.h) / 2, 'center'); });
  line(c, [[bw + 10, top + h / 2], [FIG_W - bw - 10, top + h / 2]], INK, 'arrow');
  if (cause) text(c, cause, FIG_W / 2, top + h / 2 - cause.h - 6, 'center');
  return top + h - y0;
}

function steps(c: Ctx, f: Extract<Figure, {form: 'steps'}>, y0: number) {
  const D = 34, valued = f.steps.filter(s => s.value !== undefined).length >= 2;
  const max = Math.max(...f.steps.map(s => s.value ?? 0), 1e-9);
  const vals = f.steps.map(s => (s.text || s.value !== undefined ? wrap(c, s.text || fmt(s.value!), 160) : null)), valW = Math.max(0, ...vals.map(v => v?.w ?? 0));
  const labW = valued ? Math.min(170, Math.max(...f.steps.map(s => wrap(c, s.label, 170).w))) : FIG_W - D - GAP - (valW ? valW + GAP : 0);
  const x1 = D + GAP, xb = x1 + labW + GAP, room = FIG_W - xb - valW - GAP;
  let y = y0, prev = -1;
  f.steps.forEach((s, i) => {
    const lab = wrap(c, s.label, labW), h = Math.max(D, lab.h);
    if (prev >= 0) line(c, [[D / 2, prev + 4], [D / 2, y - 4]], FAINT, 'arrow', 1);
    shape(c, 'ellipse', 0, y + (h - D) / 2, D, D, HUES[0]);
    text(c, wrap(c, String(i + 1), D, SMALL), D / 2, y + (h - SMALL * LH) / 2, 'center');
    text(c, lab, x1, y + (h - lab.h) / 2);
    const v = vals[i];
    if (valued && s.value !== undefined && s.value > 0) {
      const len = Math.max(6, room * s.value / max);
      shape(c, 'rectangle', xb, y + (h - 26) / 2, len, 26, HUES[2], false);
      if (v) text(c, v, xb + len + 8, y + (h - v.h) / 2);
    } else if (v) text(c, v, FIG_W, y + (h - v.h) / 2, 'right');
    prev = y + (h + D) / 2;
    y += h + GAP * 2;
  });
  return y - y0 - GAP * 2;
}

function grid(c: Ctx, f: Extract<Figure, {form: 'grid'}>, y0: number) {
  let y = y0;
  if (f.label) { const t = wrap(c, f.label, FIG_W); text(c, t, FIG_W / 2, y, 'center'); y += t.h + GAP; }
  const S = Math.min(64, Math.floor(FIG_W / f.cols)), x0 = (FIG_W - S * f.cols) / 2, on = new Set(f.on ?? []);
  for (let r = 0; r < f.rows; r++) for (let k = 0; k < f.cols; k++) {
    const i = r * f.cols + k;
    shape(c, 'rectangle', x0 + k * S, y + r * S, S, S, on.has(i) ? HUES[0] : {stroke: FAINT, fill: 'transparent'}, false);
    const s = f.cells?.[i];
    if (s) {
      let size = SMALL;
      while (size > 10 && c.measure(s, size) > S - 8) size--;
      text(c, wrap(c, s, 999, size), x0 + k * S + S / 2, y + r * S + (S - size * LH) / 2, 'center');
    }
  }
  return y + f.rows * S - y0;
}

function curve(c: Ctx, f: Extract<Figure, {form: 'curve'}>, y0: number) {
  const all = f.curves.flatMap(k => k.points), xmin = Math.min(...all.map(p => p[0])), xmax = Math.max(...all.map(p => p[0]));
  const ymin = Math.min(0, ...all.map(p => p[1])), ymax = Math.max(...all.map(p => p[1]));
  const ends = f.curves.map(k => wrap(c, k.label, 130, SMALL)), endW = Math.max(...ends.map(e => e.w));
  const top_ = wrap(c, fmt(ymax), 120, SMALL), yl = wrap(c, f.y, FIG_W - 60, SMALL), H = 200, top = y0 + yl.h + 8, L = Math.max(44, top_.w + 12), R = FIG_W - endW - GAP, base = top + H;
  const px = (x: number) => L + (R - L) * (xmax > xmin ? (x - xmin) / (xmax - xmin) : 0), py = (v: number) => base - H * (ymax > ymin ? (v - ymin) / (ymax - ymin) : 0);
  text(c, yl, L - 10, y0, 'left', MUTED);
  line(c, [[L, top], [L, base], [R + 6, base]]);
  text(c, top_, L - 6, top - 2, 'right', MUTED);
  text(c, wrap(c, fmt(xmin), 80, SMALL), L, base + 6, 'center', MUTED);
  text(c, wrap(c, fmt(xmax), 80, SMALL), R, base + 6, 'center', MUTED);
  const xl = wrap(c, f.x, FIG_W - 120, SMALL);
  text(c, xl, (L + R) / 2, base + 10 + SMALL * LH, 'center', MUTED);
  // end labels beside the last point of each curve, pushed apart so they never touch
  const placed = f.curves.map((k, i) => ({i, y: py(k.points[k.points.length - 1][1]) - ends[i].h / 2})).sort((a, b) => a.y - b.y);
  for (let j = 1; j < placed.length; j++) placed[j].y = Math.max(placed[j].y, placed[j - 1].y + ends[placed[j - 1].i].h + 4);
  // (drawn smooth through its points, so three or four points of a growth curve read as a curve, not a bent stick;
  // monotone between points, so it never dips or bulges past what the points say)
  f.curves.forEach((k, i) => line(c, smooth(k.points.map(([x, v]) => [px(x), py(v)])), HUES[i % HUES.length].stroke, 'line', 3));
  for (const p of placed) text(c, ends[p.i], R + GAP, p.y, 'left', HUES[p.i % HUES.length].stroke);
  return Math.max(base + 10 + SMALL * LH + xl.h, ...placed.map(p => p.y + ends[p.i].h)) - y0;
}

/** Points along the monotone cubic through these (Fritsch and Carlson): smooth, and never past its neighbours. */
function smooth(p: [number, number][], per = 10): [number, number][] {
  const n = p.length;
  if (n < 3) return p;
  const d = p.slice(1).map((q, i) => (q[1] - p[i][1]) / (q[0] - p[i][0] || 1e-9));
  const m = p.map((_, i) => i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]));
  const out: [number, number][] = [p[0]];
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = p[i], [x1, y1] = p[i + 1], h = x1 - x0;
    for (let j = 1; j <= per; j++) {
      const t = j / per, t2 = t * t, t3 = t2 * t;
      out.push([x0 + h * t, (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m[i + 1]]);
    }
  }
  return out;
}

function table(c: Ctx, f: Extract<Figure, {form: 'table'}>, y0: number) {
  const n = f.head.length, P = 10, cellMax = FIG_W / n - 2 * P;
  const rows = [f.head, ...f.rows], ws = f.head.map((_, k) => Math.max(...rows.map(r => wrap(c, r[k] ?? '', cellMax).w)) + 2 * P);
  const scale = Math.min(1, FIG_W / ws.reduce((a, b) => a + b, 0)), cw = ws.map(w => w / scale > FIG_W ? FIG_W / n : w);
  const x0 = (FIG_W - cw.reduce((a, b) => a + b, 0)) / 2;
  let y = y0;
  rows.forEach((r, j) => {
    const ts = r.map((s, k) => wrap(c, s, cw[k] - 2 * P)), h = Math.max(...ts.map(t => t.h)) + 2 * P;
    let x = x0;
    ts.forEach((t, k) => { shape(c, 'rectangle', x, y, cw[k], h, j ? {stroke: FAINT, fill: 'transparent'} : {stroke: FAINT, fill: '#e9ecef'}, false); text(c, t, x + P, y + P); x += cw[k]; });
    y += h;
  });
  return y - y0;
}

/** The figure as skeletons, top-left at (0, 0). `title` is a heading above it (the board's step heading). */
export function layoutFigure(f: Figure, measure: Measure, opts: {fontFamily: number; tag?: string; title?: string}): Skeleton[] {
  const c: Ctx = {measure, font: opts.fontFamily, tag: opts.tag ?? 'f', out: [], n: 0, left: Infinity};
  let y = 0;
  if (opts.title) { const t = wrap(c, opts.title, FIG_W + 200, TITLE); text(c, t, 0, 0); y = t.h + 22; }
  ({bars, count, line: numberLine, change, steps, grid, curve, table} as Record<Figure['form'], (c: Ctx, f: never, y: number) => number>)[f.form](c, f as never, y);
  const ox = Math.min(c.left, ...c.out.filter(s => s.type !== 'text').map(s => s.x)), oy = Math.min(...c.out.map(s => s.y));
  return c.out.map(s => ({...s, x: s.x - ox, y: s.y - oy, customData: BY_TUTOR}));
}
