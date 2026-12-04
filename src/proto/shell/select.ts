// The sketch's Select tool. Ink is one bitmap, not a list of strokes, so "an item" is a blob: the ink pixels that touch each
// other. A selection is a mask over the bitmap (one byte per pixel) plus the box around it, all in bitmap pixels.

export type Box = {x: number; y: number; w: number; h: number};
export type Mask = {w: number; h: number; bits: Uint8Array; box: Box | null};
type Rgba = ArrayLike<number>;

export const INK = 16;  // alpha at or above this is ink; fainter is the soft edge of an erased stroke

export const rectOf = (a: [number, number], b: [number, number]): Box => ({x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1])});
export const touches = (a: Box, b: Box) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
export const inBox = (b: Box, x: number, y: number, pad = 0) => x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad;
export const emptyMask = (w: number, h: number): Mask => ({w, h, bits: new Uint8Array(w * h), box: null});
export const has = (m: Mask, x: number, y: number) => x >= 0 && y >= 0 && x < m.w && y < m.h && m.bits[y * m.w + x] === 1;

const grow = (b: Box | null, x: number, y: number): Box => {
  if (!b) return {x, y, w: 1, h: 1};
  const x0 = Math.min(b.x, x), y0 = Math.min(b.y, y);
  return {x: x0, y: y0, w: Math.max(b.x + b.w, x + 1) - x0, h: Math.max(b.y + b.h, y + 1) - y0};
};

/** The box around a mask's set pixels, found by looking at every pixel (after pixels were taken out of it). */
export function boxOfMask(m: Mask): Box | null {
  let x0 = m.w, y0 = m.h, x1 = -1, y1 = -1;
  for (let y = 0, i = 0; y < m.h; y++) for (let x = 0; x < m.w; x++, i++) if (m.bits[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : {x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1};
}

// adds the blob holding (sx, sy) to the mask; the pixels it added come back so a caller can take them out again
function flood(rgba: Rgba, m: Mask, sx: number, sy: number): number[] {
  const {w, h, bits} = m, start = sy * w + sx, added: number[] = [];
  if (bits[start] || rgba[start * 4 + 3] < INK) return added;
  const stack = [start];
  bits[start] = 1;
  while (stack.length) {
    const i = stack.pop()!, x = i % w, y = (i - x) / w;
    added.push(i);
    m.box = grow(m.box, x, y);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (!bits[j] && rgba[j * 4 + 3] >= INK) { bits[j] = 1; stack.push(j); }
    }
  }
  return added;
}

/** The ink pixel nearest (x, y) and no further than reach from it: a click selects a thin stroke without landing exactly on it. */
export function inkNear(rgba: Rgba, w: number, h: number, x: number, y: number, reach: number): [number, number] | null {
  x = Math.round(x); y = Math.round(y);
  let best: [number, number] | null = null, top = reach * reach + 1;
  for (let py = Math.max(0, y - reach); py <= Math.min(h - 1, y + reach); py++) for (let px = Math.max(0, x - reach); px <= Math.min(w - 1, x + reach); px++) {
    if (rgba[(py * w + px) * 4 + 3] < INK) continue;
    const d = (px - x) ** 2 + (py - y) ** 2;
    if (d < top) { top = d; best = [px, py]; }
  }
  return best;
}

/** Adds the blob at a pixel to the selection; false when that pixel is not ink or is already selected. */
export const addBlob = (rgba: Rgba, m: Mask, x: number, y: number) => flood(rgba, m, x, y).length > 0;

/** Takes the blob at a pixel out of the selection. */
export function removeBlob(rgba: Rgba, m: Mask, x: number, y: number) {
  const t = emptyMask(m.w, m.h);
  for (const i of flood(rgba, t, x, y)) m.bits[i] = 0;
  m.box = boxOfMask(m);
}

/** Adds every blob with ink inside the rectangle (the marquee selects what it touches); the count of blobs added. */
export function addBlobsIn(rgba: Rgba, m: Mask, r: Box): number {
  let n = 0;
  const x1 = Math.min(m.w - 1, Math.floor(r.x + r.w)), y1 = Math.min(m.h - 1, Math.floor(r.y + r.h));
  for (let y = Math.max(0, Math.floor(r.y)); y <= y1; y++) for (let x = Math.max(0, Math.floor(r.x)); x <= x1; x++) if (flood(rgba, m, x, y).length) n++;
  return n;
}

/** Selects all the ink. */
export function addAll(rgba: Rgba, m: Mask) {
  for (let i = 0; i < m.bits.length; i++) m.bits[i] = rgba[i * 4 + 3] >= INK ? 1 : 0;
  m.box = boxOfMask(m);
}

/** The selection after its pixels moved by (dx, dy); what leaves the bitmap is dropped. */
export function shifted(m: Mask, dx: number, dy: number): Mask {
  const out = emptyMask(m.w, m.h), b = m.box;
  if (!b) return out;
  for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) {
    if (!m.bits[y * m.w + x]) continue;
    const nx = x + dx, ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < m.w && ny < m.h) out.bits[ny * m.w + nx] = 1;
  }
  const x0 = Math.max(0, b.x + dx), y0 = Math.max(0, b.y + dy), x1 = Math.min(m.w, b.x + b.w + dx), y1 = Math.min(m.h, b.y + b.h + dy);
  out.box = x1 > x0 && y1 > y0 ? {x: x0, y: y0, w: x1 - x0, h: y1 - y0} : null;
  return out;
}

/** A move kept inside the bitmap, so nothing selected is pushed off it and lost. */
export const clampMove = (b: Box | null, w: number, h: number, dx: number, dy: number): [number, number] =>
  b ? [Math.max(-b.x, Math.min(w - b.x - b.w, dx)) + 0, Math.max(-b.y, Math.min(h - b.y - b.h, dy)) + 0] : [dx, dy];  // + 0: never a negative zero

/** Whether any pixel is ink (not just the faint edge an eraser or a lift leaves behind). */
export function anyInk(rgba: Rgba): boolean {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] >= INK) return true;
  return false;
}

/** The faint pixels around a selection: alpha above zero but below ink, within reach of a selected pixel. They are the soft
 *  edge of the selected strokes, so a move or a delete clears them too and leaves no ghost behind. region is the rgba of
 *  the rectangle r of the bitmap (the selection's box, padded by reach); the result marks pixels of that rectangle. */
export function softEdge(region: Rgba, r: Box, m: Mask, reach = 2): Uint8Array {
  const out = new Uint8Array(r.w * r.h);
  let near = new Uint8Array(r.w * r.h);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (has(m, r.x + x, r.y + y)) near[y * r.w + x] = 1;
  for (let pass = 0; pass < reach; pass++) {
    const next = near.slice();
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
      const i = y * r.w + x, a = region[i * 4 + 3];
      if (near[i] || a === 0 || a >= INK) continue;
      let touch = false;
      for (let dy = -1; dy <= 1 && !touch; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < r.w && ny < r.h && near[ny * r.w + nx]) { touch = true; break; }
      }
      if (touch) { next[i] = 1; out[i] = 1; }
    }
    near = next;
  }
  return out;
}

/** A box padded by n pixels on every side, kept inside a w by h bitmap. */
export function padBox(b: Box, n: number, w: number, h: number): Box {
  const x = Math.max(0, b.x - n), y = Math.max(0, b.y - n);
  return {x, y, w: Math.min(w, b.x + b.w + n) - x, h: Math.min(h, b.y + b.h + n) - y};
}

/** Undo history held to a byte budget: the newest steps that fit, never fewer than one and never more than max steps. */
export function capHistory<T extends {bytes: number}>(steps: T[], budget: number, max = 6): T[] {
  const out: T[] = [];
  let used = 0;
  for (let i = steps.length - 1; i >= 0 && out.length < max; i--) {
    used += steps[i].bytes;
    if (out.length && used > budget) break;
    out.unshift(steps[i]);
  }
  return out;
}

/** A point kept inside a w by h area, leaving room so what sits there (a typed note) stays reachable. */
export const clampPoint = (x: number, y: number, w: number, h: number, room = 24): [number, number] =>
  [Math.max(0, Math.min(Math.max(0, w - room), x)), Math.max(0, Math.min(Math.max(0, h - room), y))];
