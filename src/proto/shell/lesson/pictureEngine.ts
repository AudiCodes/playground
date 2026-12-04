// A step's drawing as a still picture: the spec laid out by the same code the sketch board uses (sketchSpec.ts) and
// drawn by Excalidraw's own SVG export, so a picture in the lesson card looks like the board. Loaded only when a lesson
// with drawings is on screen: Excalidraw is a large download.
import {FONT_FAMILY, convertToExcalidrawElements, exportToSvg} from '@excalidraw/excalidraw';
import type {ExcalidrawElementSkeleton} from '@excalidraw/excalidraw/data/transform';
import {isFigure, type Pic} from '../../../../convex/memory/figures';
import {layoutSketch, parseSpec, type SketchSpec} from '../sketchSpec';
import {layoutFigure} from './figureLayout';

Object.assign(window, {EXCALIDRAW_ASSET_PATH: `${import.meta.env.BASE_URL}excalidraw/`});
let pen: CanvasRenderingContext2D | null = null;
const measure = (text: string, size: number) => { pen ??= document.createElement('canvas').getContext('2d')!; pen.font = `${size}px Excalifont, sans-serif`; return pen.measureText(text).width; };

let fontsIn: Promise<unknown> | null = null;
// (the export inlines only the glyphs it draws: the warm-up draws every printable ASCII one, so all of them load)
const GLYPHS = Array.from({length: 95}, (_, i) => String.fromCharCode(32 + i)).join('') + '\u2013\u2014\u2019\u201c\u201d\u2026\u00d7\u221a\u2248\u2192';
/** The hand font must be loaded before text is measured, or boxes are sized for the fallback's letters. Excalidraw
 *  registers it only when its editor mounts, but its SVG export carries the font inline: that rule is lent to the page
 *  once, and then the font is loaded. */
const fonts = () => fontsIn ??= exportToSvg({elements: convertToExcalidrawElements([{type: 'text', x: 0, y: 0, text: GLYPHS, fontFamily: FONT_FAMILY.Excalifont}]), appState: {exportBackground: false}, files: null})
  .then((svg: SVGSVGElement) => {
    const rules = [...svg.querySelectorAll('style')].map(s => s.textContent ?? '').filter(t => t.includes('@font-face')).join('\n');
    if (rules && ![...document.fonts].some(f => f.family.replace(/["']/g, '') === 'Excalifont')) document.head.append(Object.assign(document.createElement('style'), {textContent: rules}));
    return document.fonts.load('16px Excalifont');
  }).catch(() => undefined);

export async function svgOf(pic: Pic, dark: boolean): Promise<SVGSVGElement | null> {
  const fig = isFigure(pic) ? pic : null, ok = fig ? null : parseSpec(pic as SketchSpec).spec;
  if (!fig && !ok) return null;
  await fonts();
  const skeleton = fig ? layoutFigure(fig, measure, {fontFamily: FONT_FAMILY.Excalifont, tag: 'p'}) : layoutSketch(ok!, measure, {fontFamily: FONT_FAMILY.Excalifont, tag: 'p'});
  const elements = convertToExcalidrawElements(skeleton as unknown as ExcalidrawElementSkeleton[], {regenerateIds: false});
  return exportToSvg({elements, appState: {exportBackground: false, exportWithDarkMode: dark}, files: null, exportPadding: 12});
}
