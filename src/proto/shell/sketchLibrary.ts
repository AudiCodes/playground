// The shapes every sketch's library starts with: the ones Excalidraw has no tool for, and a few a learner draws again and
// again when studying. Each is a handful of Excalidraw element skeletons (what convertToExcalidrawElements takes), drawn
// from (0, 0). Pure: the engine turns them into library items.
import type {Skeleton} from './sketchSpec';

export type LibraryShape = {name: string; els: Skeleton[]};

const INK = '#1e1e1e';
const base = {strokeColor: INK, backgroundColor: 'transparent', strokeWidth: 2, roughness: 1};
type Pt = [number, number];
const round = (p: Pt): Pt => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];
/** A closed outline through these points (it ends where it began, which is what lets Excalidraw fill it). */
const outline = (id: string, pts: Pt[], more: Record<string, unknown> = {}): Skeleton =>
  ({id, type: 'line', x: pts[0][0], y: pts[0][1], points: [...pts, pts[0]].map(p => round([p[0] - pts[0][0], p[1] - pts[0][1]])), ...base, ...more});
const stroke = (id: string, type: 'line' | 'arrow', from: Pt, to: Pt, more: Record<string, unknown> = {}): Skeleton =>
  ({id, type, x: from[0], y: from[1], points: [[0, 0], round([to[0] - from[0], to[1] - from[1]])], ...base, ...(type === 'line' && {endArrowhead: null}), ...more});
const word = (id: string, x: number, y: number, text: string, more: Record<string, unknown> = {}): Skeleton => ({id, type: 'text', x, y, text, fontSize: 16, strokeColor: INK, ...more});
/** n points evenly round a centre, the first straight up; every other one at the inner radius when one is given. */
const ring = (n: number, cx: number, cy: number, r: number, inner?: number): Pt[] =>
  Array.from({length: n}, (_, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n, d = inner !== undefined && i % 2 ? inner : r; return [cx + d * Math.cos(a), cy + d * Math.sin(a)] as Pt; });
const together = (group: string, els: Skeleton[]): Skeleton[] => els.map(e => ({...e, groupIds: [group]}));

const cloud: Pt[] = [[30, 70], [8, 62], [4, 40], [24, 30], [30, 10], [58, 6], [74, 20], [100, 12], [118, 30], [112, 46], [128, 58], [112, 72], [84, 70], [60, 78]];
const curved = {roundness: {type: 2}};

export const LIBRARY: LibraryShape[] = [
  {name: 'Triangle', els: [outline('tri', [[60, 0], [120, 104], [0, 104]])]},
  {name: 'Star', els: [outline('star', ring(10, 60, 60, 60, 24))]},
  {name: 'Hexagon', els: [outline('hex', ring(6, 60, 60, 60))]},
  {name: 'Cloud', els: [outline('cloud', cloud, curved)]},
  {name: 'Cylinder', els: together('cyl', [
    {id: 'cyl-top', type: 'ellipse', x: 0, y: 0, width: 110, height: 32, ...base},
    stroke('cyl-l', 'line', [0, 16], [0, 116]),
    stroke('cyl-r', 'line', [110, 16], [110, 116]),
    {id: 'cyl-base', type: 'line', x: 0, y: 116, points: [[0, 0], [28, 13], [55, 16], [82, 13], [110, 0]], ...base, ...curved, endArrowhead: null},
  ])},
  {name: 'Speech bubble', els: [outline('say', [[0, 0], [170, 0], [170, 90], [74, 90], [40, 126], [46, 90], [0, 90]])]},
  {name: 'Graph axes', els: together('axes', [
    stroke('axes-y', 'arrow', [30, 200], [30, 0]),
    stroke('axes-x', 'arrow', [30, 200], [260, 200]),
    word('axes-yl', 6, 0, 'y'), word('axes-xl', 250, 208, 'x'), word('axes-0', 12, 204, '0'),
  ])},
  {name: 'Number line', els: together('line', [
    stroke('line-axis', 'arrow', [0, 12], [320, 12], {startArrowhead: 'arrow'}),
    ...[0, 1, 2, 3, 4, 5].flatMap(n => [stroke(`line-t${n}`, 'line', [35 + n * 50, 4], [35 + n * 50, 20]), word(`line-n${n}`, 30 + n * 50, 26, String(n))]),
  ])},
  {name: 'Venn diagram', els: together('venn', [
    {id: 'venn-a', type: 'ellipse', x: 0, y: 0, width: 150, height: 150, ...base},
    {id: 'venn-b', type: 'ellipse', x: 90, y: 0, width: 150, height: 150, ...base},
  ])},
];

/** A sticky note: a square of soft colour with its text inside, flat (no hand-drawn wobble) so it reads as paper. */
export const STICKY = {fill: '#ffec99', w: 190, h: 150, font: 16};
export const stickyNote = (id: string, x: number, y: number, text: string, fontFamily: number): Skeleton => ({
  id, type: 'rectangle', x, y, width: STICKY.w, height: STICKY.h, strokeColor: 'transparent', backgroundColor: STICKY.fill, fillStyle: 'solid', roughness: 0, strokeWidth: 1,
  roundness: {type: 3}, customData: {sticky: true}, label: {text, fontSize: STICKY.font, fontFamily, strokeColor: INK, textAlign: 'left', verticalAlign: 'top'},
});

/** The highlighter: a wide see-through pen. Width is Excalidraw's stroke width, opacity its 0 to 100. */
export const HIGHLIGHTER = {width: 6, opacity: 50, colors: [{name: 'Yellow', hex: '#ffd43b'}, {name: 'Green', hex: '#69db7c'}, {name: 'Pink', hex: '#f783ac'}, {name: 'Blue', hex: '#74c0fc'}]} as const;
