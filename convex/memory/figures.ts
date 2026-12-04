// A lesson step's picture as one of a few drawing forms, each laid out by code (src/proto/shell/lesson/figureLayout.ts),
// so the writer chooses what to show and never where anything goes. Pure: the writer's reply is checked here, on the
// server when the lesson is written and on the page before it is drawn.
import type {SketchSpec} from '../../local/sketch-spec.mjs';

export type Bar = {label: string; value: number; text?: string};
export type Figure =
  /** quantities side by side on one scale */
  | {form: 'bars'; bars: Bar[]; unit?: string}
  /** small whole numbers as rows of dots: one dot per thing */
  | {form: 'count'; groups: {label: string; n: number}[]}
  /** places on a number line */
  | {form: 'line'; min: number; max: number; marks: {at: number; label: string}[]; unit?: string}
  /** one thing before and after a change; drawn as two bars when both have values */
  | {form: 'change'; before: {label: string; value?: number; text?: string}; after: {label: string; value?: number; text?: string}; by: string}
  /** a process: steps in order, each with an optional value that is drawn to scale */
  | {form: 'steps'; steps: {label: string; value?: number; text?: string}[]}
  /** a grid of cells: every combination, every slot; some cells marked */
  | {form: 'grid'; rows: number; cols: number; cells?: string[]; on?: number[]; label?: string}
  /** how one amount moves with another: axes and one to three curves through given points */
  | {form: 'curve'; x: string; y: string; curves: {label: string; points: [number, number][]}[]}
  /** a few facts in rows and columns */
  | {form: 'table'; head: string[]; rows: string[][]};
export type FigureForm = Figure['form'];
export const FORMS: readonly FigureForm[] = ['bars', 'count', 'line', 'change', 'steps', 'grid', 'curve', 'table'];

/** A label's longest length. Longer ones are cut, never wrapped past their place. */
export const LABEL = 32;
const lab = (v: unknown) => { const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : typeof v === 'number' ? String(v) : ''; return s.length > LABEL ? `${s.slice(0, LABEL - 1).trimEnd()}…` : s; };
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v.replace(/[,$%\s]/g, ''))) ? Number(v.replace(/[,$%\s]/g, '')) : undefined);
const arr = (v: unknown) => (Array.isArray(v) ? v : []);
const obj = (v: unknown) => (v && typeof v === 'object' ? v as Record<string, unknown> : {});
const opt = (k: string, v: unknown) => (v === undefined || v === '' ? {} : {[k]: v});

/** The writer's picture as a figure the layout can trust, or null when it is not one. */
export function parseFigure(input: unknown): Figure | null {
  const o = obj(input);
  switch (o.form) {
    case 'bars': {
      const bars = arr(o.bars).map(obj).map(b => ({label: lab(b.label), value: num(b.value), text: lab(b.text)}))
        .filter((b): b is {label: string; value: number; text: string} => !!b.label && b.value !== undefined && b.value >= 0).slice(0, 6)
        .map(b => ({label: b.label, value: b.value, ...opt('text', b.text)}));
      return bars.length >= 2 && bars.some(b => b.value > 0) ? {form: 'bars', bars, ...opt('unit', lab(o.unit))} : null;
    }
    case 'count': {
      const groups = arr(o.groups).map(obj).map(g => ({label: lab(g.label), n: Math.round(num(g.n) ?? -1)})).filter(g => g.label && g.n >= 0 && g.n <= 64).slice(0, 4);
      return groups.length && groups.some(g => g.n > 0) ? {form: 'count', groups} : null;
    }
    case 'line': {
      const min = num(o.min), max = num(o.max);
      if (min === undefined || max === undefined || !(max > min) || !Number.isFinite(max - min)) return null;
      const marks = arr(o.marks).map(obj).map(m => ({at: num(m.at), label: lab(m.label)})).filter((m): m is {at: number; label: string} => m.at !== undefined && m.at >= min && m.at <= max && !!m.label).slice(0, 6);
      return marks.length ? {form: 'line', min, max, marks, ...opt('unit', lab(o.unit))} : null;
    }
    case 'change': {
      const side = (v: unknown) => { const s = obj(v), value = num(s.value); return {label: lab(s.label), ...opt('value', value), ...opt('text', lab(s.text))} as {label: string; value?: number; text?: string}; };
      const before = side(o.before), after = side(o.after);
      return before.label && after.label ? {form: 'change', before, after, by: lab(o.by)} : null;
    }
    case 'steps': {
      const steps = arr(o.steps).map(s => (typeof s === 'string' ? {label: s} : obj(s))).map(s => ({label: lab(s.label), value: num(s.value), text: lab(s.text)}))
        .filter(s => s.label).slice(0, 6).map(s => ({label: s.label, ...opt('value', s.value), ...opt('text', s.text)}));
      return steps.length >= 2 ? {form: 'steps', steps} : null;
    }
    case 'grid': {
      const rows = Math.round(num(o.rows) ?? 0), cols = Math.round(num(o.cols) ?? 0);
      if (rows < 1 || cols < 1 || rows > 8 || cols > 8 || rows * cols < 2) return null;
      const cells = arr(o.cells).map(c => lab(c).slice(0, 6)).slice(0, rows * cols), on = arr(o.on).map(num).filter((i): i is number => i !== undefined && Number.isInteger(i) && i >= 0 && i < rows * cols);
      return {form: 'grid', rows, cols, ...(cells.some(Boolean) && {cells}), ...(on.length && {on: [...new Set(on)]}), ...opt('label', lab(o.label))};
    }
    case 'curve': {
      const curves = arr(o.curves).map(obj).map(c => ({label: lab(c.label), points: arr(c.points).map(p => arr(p).map(num)).filter((p): p is [number, number] => p.length === 2 && p[0] !== undefined && p[1] !== undefined).slice(0, 40)}))
        .filter(c => c.label && c.points.length >= 2).slice(0, 3).map(c => ({...c, points: [...c.points].sort((a, b) => a[0] - b[0])}));
      const span = (v: number[]) => Number.isFinite(Math.max(...v) - Math.min(...v));
      if (!span(curves.flatMap(k => k.points.map(p => p[0]))) || !span(curves.flatMap(k => k.points.map(p => p[1])))) return null;
      return curves.length && lab(o.x) && lab(o.y) ? {form: 'curve', x: lab(o.x), y: lab(o.y), curves} : null;
    }
    case 'table': {
      const head = arr(o.head).map(lab).slice(0, 4);
      const rows = arr(o.rows).map(r => arr(r).map(lab).slice(0, head.length)).filter(r => r.length === head.length && r.some(Boolean)).slice(0, 6);
      return head.length >= 2 && rows.length ? {form: 'table', head, rows} : null;
    }
    default: return null;
  }
}

/** A step's picture: a figure, or (in lessons written before figures) a graph of boxes and arrows. A board heading may ride on either. */
export type Pic = SketchSpec | (Figure & {title?: string});

export const isFigure = (v: unknown): v is Figure => !!v && typeof v === 'object' && FORMS.includes((v as {form?: FigureForm}).form as FigureForm);
