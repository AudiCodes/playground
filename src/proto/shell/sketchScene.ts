// How a sketch is stored. The drawing surface is Excalidraw (SketchEngine.tsx); what it holds is kept on the sketch's own
// pane as one string, `scene`, beside the part of the canvas the panel shows (`view`).
//
//   scene = JSON of {v: 1, els: StoredEl[], files?: {[fileId]: {src, type}}}
//
// els:   Excalidraw's elements with everything left out that restoreElements puts back by itself (its defaults, version
//        counters), numbers rounded, and a pen stroke's points packed into a string (inkspace.ts encode).
// files: a pasted image is never stored inline. It goes to file storage and the scene keeps only its lasting address.
//        An image still on its way there is left out of the stored scene until it lands.
// A scene lasts as long as its pane: nothing here expires.
//
// A sketch saved before this (strokes, notes, one old bitmap: `strokes`, `notes`, `ink`) is converted when it is opened
// (fromOld). Its old fields stay on the pane until the learner first changes the sketch.
// Pure: no DOM, no Excalidraw. Element shapes are Excalidraw 0.18's.
import {decode, encode, unpack, type Stored, type View} from './inkspace';
import type {Note} from './notes';
import type {Mark} from './markdata';
import type {SketchSpec} from './sketchSpec';
import type {Pic} from '../../../convex/memory/figures';

/** An Excalidraw element, as loosely as this file needs it. */
export type El = {id: string; type: string; x: number; y: number; width: number; height: number; isDeleted?: boolean; [key: string]: unknown};
/** An element as stored: defaults left out, a pen stroke's points as `d`, one shared pressure as `p`. */
export type StoredEl = {id: string; type: string; x: number; y: number; [key: string]: unknown};
/** An image in file storage: where it lives for good, and what kind of image it is. */
export type StoredFile = {src: string; type: string};
export type SketchScene = {v: 1; els: StoredEl[]; files?: Record<string, StoredFile>};

/** What one sketch may store, in bytes: it rides in its pane's record, which the server caps at 1 MiB. */
export const SCENE_MAX = 700_000;

// What restoreElements fills in when a field is missing: a field holding exactly this is not stored.
const BASE: Record<string, unknown> = {
  angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100,
  groupIds: [], frameId: null, roundness: null, boundElements: [], link: null, locked: false,
};
const BY_TYPE: Record<string, Record<string, unknown>> = {
  text: {textAlign: 'left', verticalAlign: 'top', containerId: null, autoResize: true},
  arrow: {startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: 'arrow'},
  line: {startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: null},
  image: {scale: [1, 1], crop: null},
  frame: {name: null},
};
// counters and bookkeeping Excalidraw makes afresh on load
const VOLATILE = new Set(['version', 'versionNonce', 'updated', 'index', 'isDeleted', 'lastCommittedPoint']);
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const r2 = (n: number) => Math.round(n * 100) / 100;

function packEl(e: El): StoredEl {
  const out: StoredEl = {id: e.id, type: e.type, x: r2(e.x), y: r2(e.y)};
  const typed = BY_TYPE[e.type] ?? {};
  for (const [k, v] of Object.entries(e)) {
    if (k in out || VOLATILE.has(k) || v === undefined) continue;
    if (k in typed ? same(v, typed[k]) : k in BASE && (same(v, BASE[k]) || (k === 'boundElements' && v === null))) continue;
    out[k] = typeof v === 'number' && (k === 'width' || k === 'height') ? r2(v) : k === 'angle' && typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v;
  }
  if (e.type === 'text' && out.originalText === out.text) delete out.originalText;
  if (e.type === 'freedraw') {
    const pts = (e.points as number[][] | undefined) ?? [], pr = (e.pressures as number[] | undefined) ?? [];
    delete out.points; delete out.pressures; delete out.seed;
    out.d = encode(pts.flat());
    // a mouse stroke has no pressures; a stroke of one even pressure stores it once
    if (pr.length) out.p = pr.every(v => v === pr[0]) ? pr[0] : pr.map(r2);
  } else if (Array.isArray(e.points)) out.points = (e.points as number[][]).map(p => p.map(r2));
  return out;
}

function unpackEl(s: StoredEl): El {
  const {d, p, ...rest} = s;
  if (s.type !== 'freedraw') return {width: 0, height: 0, ...rest};
  const flat = decode(typeof d === 'string' ? d : ''), points: number[][] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) points.push([flat[i], flat[i + 1]]);
  const pressures = Array.isArray(p) ? p : typeof p === 'number' ? points.map(() => p) : [];
  return {width: 0, height: 0, ...rest, points, pressures};
}

/** The text a learner or the tutor typed into a sketch, for what the tutor is told about the whiteboard (a few short lines). */
export function typedOf(els: readonly El[], max = 40): {id: string; text: string}[] {
  return els.filter(e => e.type === 'text' && !e.isDeleted && typeof e.text === 'string' && e.text.trim()).slice(0, max)
    .map(e => ({id: e.id, text: (e.text as string).replace(/\s+/g, ' ').trim().slice(0, 200)}));
}

/** The scene as it is stored. An image whose file is not in `files` yet is left out (`waiting` names those files), and a
 *  scene over the budget is not written at all (`full`). */
export function writeScene(els: readonly El[], files: Record<string, StoredFile>, budget = SCENE_MAX): {scene: string; waiting: string[]; full: boolean} {
  const waiting: string[] = [], used: Record<string, StoredFile> = {};
  const kept = els.filter(e => {
    if (e.isDeleted) return false;
    if (e.type !== 'image') return true;
    const id = e.fileId as string | null;
    if (id && files[id]) { used[id] = files[id]; return true; }
    if (id) waiting.push(id);
    return false;
  });
  const body: SketchScene = {v: 1, els: kept.map(packEl), ...(Object.keys(used).length && {files: used})};
  const scene = JSON.stringify(body);
  return {scene, waiting, full: new TextEncoder().encode(scene).length > budget};
}

/** What a save writes to the sketch's pane: the scene, the text typed into it, and, for a sketch that was stored the old
 *  way, its old fields taken off. The old bitmap alone stays until its copy is in file storage (or it was removed from the
 *  sketch): until then it exists nowhere else. Null when the scene is over its budget, and then nothing is written. */
export function savedPane(els: readonly El[], files: Record<string, StoredFile>, pane: OldSketch, budget = SCENE_MAX): Partial<SketchPane> | null {
  const live = els.filter(e => !e.isDeleted), {scene, full} = writeScene(live, files, budget);
  if (full) return null;
  const typed = typedOf(live), keepInk = !!pane.ink && live.some(e => e.fileId === OLD_INK) && !files[OLD_INK];
  return {scene: live.length ? scene : undefined, typed: typed.length ? typed : undefined,
    ...(hasOld(pane) && {strokes: undefined, notes: undefined, marks: undefined, ink: keepInk ? pane.ink : undefined, inkAt: keepInk ? pane.inkAt : undefined})};
}

/** A stored scene as elements for restoreElements, and its images' addresses; null when the string is not a scene. */
export function readScene(scene: string | undefined): {els: El[]; files: Record<string, StoredFile>} | null {
  if (!scene) return null;
  try {
    const o = JSON.parse(scene) as Partial<SketchScene>;
    if (o?.v !== 1 || !Array.isArray(o.els)) return null;
    const els = o.els.filter(e => e && typeof e.id === 'string' && typeof e.type === 'string' && Number.isFinite(e.x) && Number.isFinite(e.y)).map(unpackEl);
    const files: Record<string, StoredFile> = {};
    for (const [id, f] of Object.entries(o.files ?? {})) if (f && typeof f.src === 'string' && typeof f.type === 'string') files[id] = {src: f.src, type: f.type};
    return {els, files};
  } catch { return null; }
}

/** The panel's view (inkspace.ts View: the world point at its top-left corner, and the scale) as Excalidraw's scroll and zoom, and back. */
export const toScroll = (v: View) => ({scrollX: -v.x, scrollY: -v.y, zoom: v.z});
export const toView = (s: {scrollX: number; scrollY: number; zoom: number}): View => ({x: Math.round(-s.scrollX * 100) / 100, y: Math.round(-s.scrollY * 100) / 100, z: Math.round(s.zoom * 1e4) / 1e4});

// ---- sketches saved before the scene existed

export type OldSketch = {strokes?: Stored[]; notes?: Note[]; ink?: string; inkAt?: {x: number; y: number}; marks?: Mark[]};
/** A drawing asked for and not drawn yet (the tutor's draw_sketch, or a lesson explained on a board). It waits on the pane,
 *  so it is drawn even if the sketch was not on screen when it was asked for. `n` tells one request from the next;
 *  `replace` takes the tutor's earlier drawing off first; `prose` is for labels written in whole sentences; `below` puts it
 *  under what is there (a lesson's steps read down the board), not to its right. */
export type DrawRequest = {n: number; spec: Pic; replace?: boolean; prose?: boolean; below?: boolean};
/** What a sketch keeps on its pane. */
export type SketchPane = OldSketch & {scene?: string; view?: View; typed?: {id: string; text: string}[]; draw?: DrawRequest[]};
/** The id the old bitmap takes, as an element and as a file. */
export const OLD_INK = 'old-ink';
// Excalidraw's own numbers (FONT_FAMILY.Nunito; the engine checks it): an old note keeps a plain face at its old size,
// so it wraps where it did and stays inside any box drawn around it.
export const NOTE_FONT = 6, NOTE_SIZE = 15, NOTE_LINE = 1.35, NOTE_MAX_W = 360;
const COMMENT_H = 150;  // a sticky note's height (sketchLibrary.ts STICKY)
const NOTE_CHAR = 7.5;  // about how wide one character of an old note drew
const GAP = 6;          // Excalidraw draws a pen stroke a little behind its points; points this close keep it on the line

export const hasOld = (p: OldSketch) => !!(p.strokes?.length || p.notes?.length || p.ink);

// the same line with a point at least every GAP units, ending on its last point
function dense(pts: number[]): number[][] {
  const out: number[][] = [[pts[0], pts[1]]];
  for (let i = 2; i + 1 < pts.length; i += 2) {
    const ax = pts[i - 2], ay = pts[i - 1], bx = pts[i], by = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / GAP));
    for (let k = 1; k <= n; k++) out.push([ax + (bx - ax) * k / n, ay + (by - ay) * k / n]);
  }
  const last = out[out.length - 1];
  return [...out, last, last, last];
}

/** An old sketch as elements for restoreElements: each stroke a pen stroke through the same points, each typed note a
 *  text at the same place and width, the old bitmap an image where it sat (its size is known only once it is decoded, so
 *  it is 0 here and the engine fills it in). A mark's highlight is not carried over, but a comment the learner wrote on
 *  one is: `comments` are those, each beside the note it was on, for the engine to add as sticky notes. */
export function fromOld(p: OldSketch): {els: El[]; comments: {x: number; y: number; text: string}[]} {
  const els: El[] = [];
  if (p.ink) els.push({id: OLD_INK, type: 'image', x: p.inkAt?.x ?? 0, y: p.inkAt?.y ?? 0, width: 0, height: 0, fileId: OLD_INK, status: 'saved'});
  for (const s of unpack(p.strokes)) {
    const pts = dense(s.pts), x = Math.min(...pts.map(q => q[0])), y = Math.min(...pts.map(q => q[1]));
    els.push({id: `old-${s.id}`, type: 'freedraw', x, y, width: Math.max(...pts.map(q => q[0])) - x, height: Math.max(...pts.map(q => q[1])) - y,
      points: pts.map(q => [q[0] - x, q[1] - y]), simulatePressure: false, pressures: pts.map(() => 0), strokeWidth: s.w <= 2.3 ? 1 : 2, roughness: 0});
  }
  const notes = (p.notes ?? []).filter(n => n.text.trim());
  for (const n of notes) {
    const widest = Math.max(...n.text.split('\n').map(l => l.length)) * NOTE_CHAR;
    const fixed = n.w ?? (widest > NOTE_MAX_W ? NOTE_MAX_W : undefined);
    els.push({id: `old-${n.id}`, type: 'text', x: n.x, y: n.y, width: fixed ?? widest, height: n.text.split('\n').length * NOTE_SIZE * NOTE_LINE,
      text: n.text, originalText: n.text, fontSize: NOTE_SIZE, fontFamily: NOTE_FONT, lineHeight: NOTE_LINE, autoResize: fixed === undefined});
  }
  // each comment sits to the right of its note, below the comment before it when the two would touch
  let free = -Infinity;
  const comments = (p.marks ?? []).flatMap(m => ({m, on: notes.find(n => n.id === m.on)})).filter(c => c.on && c.m.note.trim())
    .sort((a, b) => a.on!.y - b.on!.y).map(({m, on}) => {
      const y = Math.max(on!.y, free);
      free = y + COMMENT_H + 16;
      return {x: on!.x + (on!.w ?? NOTE_MAX_W) + 28, y, text: m.quote ? `"${m.quote}": ${m.note.trim()}` : m.note.trim()};
    });
  return {els, comments};
}
