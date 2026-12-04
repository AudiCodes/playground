// The Sketch panel's drawing surface, run by the Excalidraw editor (MIT). This file is the only one that imports Excalidraw,
// so the editor, its styles and the layout code all land in one chunk that loads when a sketch is first opened (Sketch.tsx).
// What it stores and how an older sketch is read: sketchScene.ts.
import '@excalidraw/excalidraw/index.css';
import './sketchx.css';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {CaptureUpdateAction, Excalidraw, FONT_FAMILY, MainMenu, convertToExcalidrawElements, exportToBlob, hashElementsVersion, restoreElements} from '@excalidraw/excalidraw';
import type {ExcalidrawElementSkeleton} from '@excalidraw/excalidraw/data/transform';
import type {ExcalidrawElement, FileId} from '@excalidraw/excalidraw/element/types';
import type {AppState, BinaryFileData, BinaryFiles, DataURL, ExcalidrawImperativeAPI, ExcalidrawInitialDataState, LibraryItems} from '@excalidraw/excalidraw/types';
import {useImageUpload} from '../../lib/upload';
import {useTheme} from '../../lib/theme';
import {IMAGE_TYPES} from './images';
import {legacySize} from './inkspace';
import {isFigure} from '../../../convex/memory/figures';
import {layoutFigure} from './lesson/figureLayout';
import {BY_TUTOR, LIMITS, MIN_FONT, PROSE_LIMITS, PROSE_WRAP, layoutSketch, parseSpec, type Measure, type Skeleton} from './sketchSpec';
import {HIGHLIGHTER, LIBRARY, STICKY, stickyNote} from './sketchLibrary';
import {NOTE_FONT, NOTE_LINE, NOTE_SIZE, OLD_INK, fromOld, hasOld, readScene, savedPane, toScroll, toView, type DrawRequest, type El, type SketchPane, type StoredFile} from './sketchScene';

// Excalidraw fetches its canvas fonts at run time. They are served by this app (vite.config.ts copies them into the build).
Object.assign(window, {EXCALIDRAW_ASSET_PATH: `${import.meta.env.BASE_URL}excalidraw/`});
if (FONT_FAMILY.Nunito !== NOTE_FONT) console.error('[sketch] Excalidraw renumbered its fonts: an old note would open in the wrong face (sketchScene.ts NOTE_FONT)');

const HAND = {id: FONT_FAMILY.Excalifont, css: 'Excalifont'};
const SAVE_MS = 400, OLD_INK_COLOR = '#868e96';
const READABLE = 0.6, TOP_CLEAR = 96, EDGE_CLEAR = 28;  // the smallest zoom a new drawing opens at, the room Excalidraw's tool row takes at the top, and a margin at the left
const FULL = 'This sketch is full. New changes are not being saved until something is removed.';
const els = (list: readonly El[]) => list as unknown as ExcalidrawElement[];
const make = (skeletons: Skeleton[]) => convertToExcalidrawElements(skeletons as unknown as ExcalidrawElementSkeleton[], {regenerateIds: false});

let pen: CanvasRenderingContext2D | null = null;
const widthIn = (css: string): Measure => (text, size) => {
  pen ??= document.createElement('canvas').getContext('2d')!;
  pen.font = `${size}px ${css}, sans-serif`;
  return pen.measureText(text).width;
};
const measure = widthIn(HAND.css);
// An old typed note as Excalidraw text: wrapped by words at the width it had (Excalidraw draws the lines it is given),
// and as tall as its lines. A note that never had a width set is as wide as its longest line.
function fitNote(e: El): El {
  if (e.type !== 'text') return e;
  const wide = widthIn('Nunito'), max = e.autoResize ? Infinity : e.width, lines: string[] = [];
  for (const para of String(e.text).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && wide(next, NOTE_SIZE) > max) { lines.push(line); line = word; } else line = next;
    }
    lines.push(line);
  }
  return {...e, text: lines.join('\n'), width: e.autoResize ? Math.max(...lines.map(l => wide(l, NOTE_SIZE))) : e.width, height: lines.length * NOTE_SIZE * NOTE_LINE};
}
// Excalidraw registers its canvas fonts a moment after it mounts. Text measured before then is sized for the wrong
// letters, so anything that measures waits for the face to exist and then to load.
async function fontReady(css: string) {
  for (let i = 0; i < 60 && ![...document.fonts].some(f => f.family.replace(/["']/g, '') === css); i++) await new Promise(r => setTimeout(r, 50));
  await document.fonts.load(`${MIN_FONT}px ${css}`).catch(() => []);
}

// Excalidraw's history only sees an element whose version moved, so a removal has to be a new version of the element.
const gone = (e: ExcalidrawElement): ExcalidrawElement => ({...e, isDeleted: true, version: e.version + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now()});

const asDataURL = (blob: Blob) => new Promise<string>((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result as string); r.onerror = () => fail(r.error); r.readAsDataURL(blob); });
const picture = (src: string) => new Promise<HTMLImageElement>((done, fail) => { const img = new Image(); img.onload = () => done(img); img.onerror = () => fail(new Error('That image could not be read.')); img.src = src; });
// file storage takes PNG, JPEG, WebP and GIF: anything else Excalidraw accepts (an SVG) is stored as a PNG of itself
async function storable(f: BinaryFileData): Promise<File> {
  if (IMAGE_TYPES.includes(f.mimeType)) return new File([await (await fetch(f.dataURL)).blob()], 'sketch-image', {type: f.mimeType});
  const img = await picture(f.dataURL), canvas = Object.assign(document.createElement('canvas'), {width: img.naturalWidth || 800, height: img.naturalHeight || 600});
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const png = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/png'));
  if (!png) throw new Error('That image could not be read.');
  return new File([png], 'sketch-image.png', {type: 'image/png'});
}
// The bitmap of a sketch from before strokes existed, in one grey that reads on light and dark paper (Excalidraw shows a
// picture's own colours in both themes, and the old ink was whatever colour the theme had when it was drawn).
async function oldInk(url: string): Promise<{dataURL: string; w: number; h: number}> {
  const img = await picture(url), canvas = Object.assign(document.createElement('canvas'), {width: img.width, height: img.height}), g = canvas.getContext('2d')!;
  g.drawImage(img, 0, 0);
  g.globalCompositeOperation = 'source-in'; g.fillStyle = OLD_INK_COLOR; g.fillRect(0, 0, canvas.width, canvas.height);
  return {dataURL: canvas.toDataURL('image/png'), ...legacySize(img.width, img.height, devicePixelRatio)};
}

const library = (): LibraryItems => LIBRARY.map((shape, i) => ({id: `pg-${i}`, status: 'unpublished' as const, created: 1, name: shape.name, elements: make(shape.els.map(e => ({...e, fontFamily: HAND.id})))})) as unknown as LibraryItems;

function HighlighterIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m9 14 7.5-9.5 3.5 3L12.5 17 9 14Zm0 0-1.5 3.5L10 19l2.5-2M4 20.5h5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
function StickyIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M5 4.5h14v9.5l-5.5 5.5H5v-15Zm14 9.5h-5.5v5.5M8.5 9h7M8.5 12.5h3.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

type Pen = Pick<AppState, 'currentItemStrokeColor' | 'currentItemStrokeWidth' | 'currentItemOpacity'>;

export default function SketchEngine({pane, set, onDrawn, onAsk}: {
  pane: SketchPane; set: (p: Partial<SketchPane>) => void;
  /** drawings that were asked for (pane.draw) are on the sketch now: the board takes them off the list */
  onDrawn: (ns: number[]) => void;
  /** hands a picture of the sketch to a chat on the board; answers with why it could not, or null */
  onAsk?: (png: File) => string | null;
}) {
  const theme = useTheme();
  const upload = useImageUpload();
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const [said, setSaid] = useState('');
  const [empty, setEmpty] = useState(!pane.scene && !hasOld(pane));
  const [marker, setMarker] = useState<string | null>(null);  // the highlighter is in hand, in this colour
  const [sidebar, setSidebar] = useState(false);  // Excalidraw's library or search drawer is open: our tools step aside
  const say = useCallback((text: string) => setSaid(text), []);
  useEffect(() => { if (!said || said === FULL) return; const t = setTimeout(() => setSaid(''), 7000); return () => clearTimeout(t); }, [said]);

  // ---- opening: a stored scene goes straight in; an older sketch is converted once the editor and its fonts are up
  const opened = useMemo(() => {
    const scene = readScene(pane.scene);
    // (an old bitmap whose upload never landed is still on the pane beside the scene: it is put back)
    const old = !scene ? fromOld(pane) : pane.ink && !scene.files[OLD_INK] ? fromOld({ink: pane.ink, inkAt: pane.inkAt}) : null;
    return {scene, old};
  }, []);  // the pane is read once: after that the editor is the truth
  const [initial] = useState<ExcalidrawInitialDataState>(() => ({
    elements: opened.scene ? restoreElements(els(opened.scene.els), null, {repairBindings: true}) : [],
    libraryItems: library(), scrollToContent: !pane.view && !!opened.scene,
    // a see-through canvas lets the panel's own dotted paper show, in either theme
    appState: {viewBackgroundColor: 'transparent', currentItemFontFamily: HAND.id, currentItemRoughness: 1,
      ...(pane.view && (({scrollX, scrollY, zoom}) => ({scrollX, scrollY, zoom: {value: zoom as AppState['zoom']['value']}}))(toScroll(pane.view)))},
  }));

  // ---- storing: the newest elements and view, written a moment after they settle and when the panel closes
  const stored = useRef<Record<string, StoredFile>>({...opened.scene?.files});
  const sending = useRef(new Set<string>()), failed = useRef(new Set<string>());
  const latest = useRef<{elements: readonly ExcalidrawElement[]; files: BinaryFiles; view: SketchPane['view']} | null>(null);
  // an older sketch is still being converted: nothing is stored until it is on the canvas, or a save would store a sketch without it
  const converting = useRef(!!opened.old && (opened.old.els.length > 0 || opened.old.comments.length > 0));
  const touched = useRef(false), dirty = useRef(false), base = useRef(0), viewSaved = useRef(JSON.stringify(pane.view ?? null));
  const timer = useRef(0), alive = useRef(true);
  // resolved once an older sketch is on the canvas (at once when there is none): a drawing asked for waits for it, to land beside it
  const converted$ = useRef<() => void>(() => {});
  const [whenConverted] = useState(() => (converting.current ? new Promise<void>(r => { converted$.current = r; }) : Promise.resolve()));
  const setRef = useRef(set); setRef.current = set;
  const paneRef = useRef(pane); paneRef.current = pane;
  const uploadRef = useRef(upload); uploadRef.current = upload;

  const save = useCallback(() => {
    clearTimeout(timer.current); timer.current = 0;
    const now = latest.current;
    if (!now) return;
    const view = now.view && (now.view.x || now.view.y || now.view.z !== 1) ? now.view : undefined;
    if (!dirty.current || converting.current) { viewSaved.current = JSON.stringify(view ?? null); return setRef.current({view}); }
    const live = now.elements.filter(e => !e.isDeleted) as unknown as El[];
    // a pasted image goes to file storage; until it lands it is left out of what is stored (writeScene), and its landing saves again
    for (const e of live) {
      const id = e.type === 'image' ? e.fileId as string | null : null, file = id ? now.files[id] : undefined;
      if (!id || !file || stored.current[id] || sending.current.has(id) || failed.current.has(id)) continue;
      sending.current.add(id);
      storable(file).then(f => uploadRef.current(f)).catch(e => ({error: e instanceof Error ? e.message : 'The upload failed.'})).then(r => {
        sending.current.delete(id);
        if ('error' in r) { failed.current.add(id); if (alive.current) say(`An image could not be saved: ${r.error} It will be missing when this sketch is opened again.`); return; }
        stored.current[id] = {src: r.src, type: file.mimeType};
        dirty.current = true; save();
      });
    }
    const write = savedPane(live, stored.current, paneRef.current);
    if (!write) { if (alive.current) say(FULL); return; }
    dirty.current = false; viewSaved.current = JSON.stringify(view ?? null);
    if (alive.current) setSaid(s => (s === FULL ? '' : s));
    setRef.current({...write, view});
  }, [say]);
  // a panel closed within the save delay still keeps its last edit
  useEffect(() => () => { alive.current = false; if (timer.current) save(); }, [save]);
  const later = () => { clearTimeout(timer.current); timer.current = window.setTimeout(save, SAVE_MS); };
  const edited = () => { touched.current = true; dirty.current = true; later(); };

  // ---- the highlighter: Excalidraw's pen, wide and see-through, until another tool is picked
  const penBefore = useRef<Pen | null>(null);
  const putDown = useCallback((a: ExcalidrawImperativeAPI) => {
    if (penBefore.current) a.updateScene({appState: penBefore.current});
    penBefore.current = null; setMarker(null);
  }, []);
  const highlight = (hex: string | null) => {
    if (!api) return;
    if (!hex) return putDown(api);
    const s = api.getAppState();
    penBefore.current ??= {currentItemStrokeColor: s.currentItemStrokeColor, currentItemStrokeWidth: s.currentItemStrokeWidth, currentItemOpacity: s.currentItemOpacity};
    api.setActiveTool({type: 'freedraw'});
    api.updateScene({appState: {currentItemStrokeColor: hex, currentItemStrokeWidth: HIGHLIGHTER.width, currentItemOpacity: HIGHLIGHTER.opacity}});
    setMarker(hex);
  };
  const markerRef = useRef(marker); markerRef.current = marker;

  const centre = (a: ExcalidrawImperativeAPI) => { const s = a.getAppState(); return {x: s.width / 2 / s.zoom.value - s.scrollX, y: s.height / 2 / s.zoom.value - s.scrollY}; };
  const addSticky = async () => {
    if (!api) return;
    await fontReady(HAND.css);
    const c = centre(api), n = api.getSceneElements().filter(e => e.customData?.sticky).length % 6, id = `sticky-${Date.now().toString(36)}`;
    const made = make([stickyNote(id, c.x - STICKY.w / 2 + n * 26, c.y - STICKY.h / 2 + n * 26, 'Note', HAND.id)]);
    api.setActiveTool({type: 'selection'});
    api.updateScene({elements: [...api.getSceneElementsIncludingDeleted(), ...made], appState: {selectedElementIds: {[id]: true}}, captureUpdate: CaptureUpdateAction.IMMEDIATELY});
    edited();
    // the note opens for typing with its placeholder selected, as if the learner had pressed Enter on it
    const editor = wrap.current?.querySelector<HTMLElement>('.excalidraw');
    requestAnimationFrame(() => {
      editor?.focus();
      editor?.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
      requestAnimationFrame(() => wrap.current?.querySelector<HTMLTextAreaElement>('textarea.excalidraw-wysiwyg')?.select());
    });
  };

  const ask = async () => {
    if (!api || !onAsk) return;
    const live = api.getSceneElements();
    if (!live.length) return say('There is nothing on this sketch to ask about yet.');
    try {
      const blob = await exportToBlob({elements: live, files: api.getFiles(), mimeType: 'image/png', maxWidthOrHeight: 1568, exportPadding: 24,
        appState: {exportBackground: true, viewBackgroundColor: '#ffffff', exportWithDarkMode: false}});
      say(onAsk(new File([blob], 'sketch.png', {type: 'image/png'})) ?? 'A picture of this sketch is on your next message. Type your question in the chat.');
    } catch { say('A picture of this sketch could not be made. Try again.'); }
  };

  // ---- once the editor is up: stored images are fetched, an older sketch is converted and shown
  useEffect(() => {
    if (!api) return;
    let off = false;
    for (const [id, f] of Object.entries(stored.current)) {
      fetch(f.src).then(r => (r.ok ? r.blob() : Promise.reject())).then(asDataURL)
        .then(dataURL => { if (!off) api.addFiles([{id: id as FileId, dataURL: dataURL as DataURL, mimeType: f.type as BinaryFileData['mimeType'], created: Date.now()}]); })
        .catch(() => { if (!off) say('An image on this sketch could not be loaded.'); });
    }
    // (a stored scene with no saved view, such as an older lesson's board, opens fitted to the panel's width, never past
    // 100%: scrolled to at full size, a wide drawing ran off the right edge)
    if (opened.scene && !paneRef.current.view) requestAnimationFrame(() => { if (!off) api.scrollToContent(undefined, {fitToViewport: true, viewportZoomFactor: 0.9, maxZoom: 1, animate: false}); });
    const old = opened.old;
    if (converting.current && old) (async () => {
      await Promise.all([fontReady(HAND.css), fontReady('Nunito')]);
      const ink = paneRef.current.ink ? await oldInk(paneRef.current.ink).catch(() => null) : null;
      if (off) return;
      if (ink) api.addFiles([{id: OLD_INK as FileId, dataURL: ink.dataURL as DataURL, mimeType: 'image/png', created: Date.now()}]);
      const converted = restoreElements(els(old.els.filter(e => e.id !== OLD_INK || ink).map(e => (e.id === OLD_INK && ink ? {...e, width: ink.w, height: ink.h} : fitNote(e)))), null);
      const comments = make(old.comments.map((c, i) => stickyNote(`old-comment-${i}`, c.x, c.y, c.text, HAND.id)));
      const all = api.getSceneElementsIncludingDeleted(), have = new Set(all.map(e => e.id));
      // (under whatever the learner drew while it loaded, as it always was)
      api.updateScene({elements: [...[...converted, ...comments].filter(e => !have.has(e.id)), ...all], captureUpdate: CaptureUpdateAction.NEVER});
      if (!paneRef.current.view && !opened.scene) api.scrollToContent(undefined, {fitToViewport: true, viewportZoomFactor: 0.9, maxZoom: 1, animate: false});
      converting.current = false;
      converted$.current();
      if (dirty.current) later();  // an edit made while it loaded is stored now, with the old sketch under it
    })().catch(e => { console.error('[sketch] an older sketch could not be converted', e); if (!off) say('This older sketch could not be opened in full. It is still stored as it was.'); });
    return () => { off = true; };
  }, [api, opened, say]);

  // ---- drawings asked for (the tutor's draw_sketch, a lesson explained on a board): drawn in turn, then taken off the list
  const drawn = useRef(new Set<number>()), drawing = useRef<Promise<void>>(whenConverted);
  const onDrawnRef = useRef(onDrawn); onDrawnRef.current = onDrawn;
  useEffect(() => {
    if (!api) return;
    for (const req of pane.draw ?? []) {
      if (drawn.current.has(req.n)) continue;
      drawn.current.add(req.n);
      // a request that could not be handled now (the panel closed first) stays on the pane, and is drawn when the sketch next opens
      drawing.current = drawing.current.then(() => draw(api, req)).then(done => { if (done) onDrawnRef.current([req.n]); }, e => { console.error('[sketch] a drawing failed', e); onDrawnRef.current([req.n]); });
    }
  }, [api, pane.draw]);
  const draw = async (a: ExcalidrawImperativeAPI, req: DrawRequest) => {
    const fig = isFigure(req.spec) ? req.spec : null, {spec} = fig ? {spec: null} : parseSpec(req.spec, req.prose ? PROSE_LIMITS : LIMITS), tag = `t${req.n.toString(36)}`;
    if (!spec && !fig) return true;
    await fontReady(HAND.css);
    if (!alive.current) return false;
    const everything = a.getSceneElementsIncludingDeleted(), before = everything.filter(e => !e.isDeleted);
    if (everything.some(e => e.id.startsWith(`${tag}:`))) return true;  // this very request was already drawn (the page reloaded before the list was cleared)
    // replace takes off what the tutor drew before, with the labels inside it; what the learner drew always stays
    const out = new Set(req.replace ? before.filter(e => e.customData?.by === BY_TUTOR.by).map(e => e.id) : []);
    for (const e of before) if ('containerId' in e && e.containerId && out.has(e.containerId)) out.add(e.id);
    const kept = before.filter(e => !out.has(e.id));
    const dx = !kept.length ? 0 : req.below ? Math.min(...kept.map(e => e.x)) : Math.max(...kept.map(e => e.x + e.width)) + 120;
    const dy = !kept.length ? 0 : req.below ? Math.max(...kept.map(e => e.y + e.height)) + 90 : Math.min(...kept.map(e => e.y));
    const skeleton = (fig ? layoutFigure(fig, measure, {fontFamily: HAND.id, tag, title: fig.title}) : layoutSketch(spec!, measure, {fontFamily: HAND.id, tag, ...(req.prose && {wrap: PROSE_WRAP})})).map(s => ({...s, x: s.x + dx, y: s.y + dy}));
    const made = make(skeleton);
    a.updateScene({elements: [...everything.map(e => (out.has(e.id) ? gone(e) : e)), ...made], captureUpdate: CaptureUpdateAction.IMMEDIATELY});
    show(a, made);
    edited();
    return true;
  };

  // A new drawing is shown whole when it stays readable at that size. One too long or too wide for that opens at its
  // start (its top, its left edge), large enough to read, and the learner scrolls along it.
  const show = (a: ExcalidrawImperativeAPI, made: readonly ExcalidrawElement[]) => {
    const s = a.getAppState(), x0 = Math.min(...made.map(e => e.x)), x1 = Math.max(...made.map(e => e.x + e.width)), y0 = Math.min(...made.map(e => e.y)), y1 = Math.max(...made.map(e => e.y + e.height));
    const across = s.width * 0.85 / (x1 - x0), down = s.height * 0.72 / (y1 - y0);
    if (Math.min(across, down) >= READABLE) return a.scrollToContent(made, {fitToViewport: true, viewportZoomFactor: 0.75, maxZoom: 1, animate: false});
    const zoom = Math.min(1, Math.max(READABLE, Math.min(across, down)));
    const scrollX = (x1 - x0) * zoom > s.width * 0.9 ? EDGE_CLEAR / zoom - x0 : s.width / 2 / zoom - (x0 + x1) / 2;
    const scrollY = (y1 - y0) * zoom > s.height * 0.75 ? TOP_CLEAR / zoom - y0 : s.height / 2 / zoom - (y0 + y1) / 2;
    a.updateScene({appState: {zoom: {value: zoom as AppState['zoom']['value']}, scrollX, scrollY}});
  };

  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = wrap.current!, on = () => { touched.current = true; };
    const kinds = ['pointerdown', 'keydown', 'wheel', 'paste', 'drop'] as const;
    kinds.forEach(k => el.addEventListener(k, on, {capture: true, passive: true}));
    return () => kinds.forEach(k => el.removeEventListener(k, on, {capture: true}));
  }, []);

  return (
    <div className="p-xd-stage" ref={wrap}>
      <Excalidraw
        excalidrawAPI={setApi} initialData={initial} theme={theme} name="Sketch" autoFocus={false} handleKeyboardGlobally={false} aiEnabled={false} isCollaborating={false}
        UIOptions={{canvasActions: {toggleTheme: false, changeViewBackgroundColor: false, saveToActiveFile: false, loadScene: true, export: {saveFileToDisk: true}, saveAsImage: true, clearCanvas: true}}}
        onChange={(elements, state, files) => {
          latest.current = {elements, files, view: toView({scrollX: state.scrollX, scrollY: state.scrollY, zoom: state.zoom.value})};
          setEmpty(!elements.some(e => !e.isDeleted)); setSidebar(!!state.openSidebar);
          if (markerRef.current && state.activeTool.type !== 'freedraw' && api) putDown(api);
          // Clear canvas resets the paper to white: it goes back to see-through
          if (state.viewBackgroundColor !== 'transparent' && api) api.updateScene({appState: {viewBackgroundColor: 'transparent'}});
          const version = hashElementsVersion(elements);
          // nothing is stored until the learner does something: fonts arriving re-measure text, and that is not an edit
          if (!touched.current) { base.current = version; return; }
          if (version !== base.current) { base.current = version; dirty.current = true; }
          if (dirty.current || JSON.stringify(latest.current.view ?? null) !== viewSaved.current) later();
        }}
      >
        <MainMenu>
          <MainMenu.DefaultItems.SaveAsImage />
          <MainMenu.DefaultItems.Export />
          <MainMenu.DefaultItems.LoadScene />
          <MainMenu.DefaultItems.SearchMenu />
          <MainMenu.Separator />
          <MainMenu.DefaultItems.ClearCanvas />
        </MainMenu>
      </Excalidraw>
      {/* our own tools sit over the canvas, not in Excalidraw's top row: a narrow panel has no room there */}
      {api && !sidebar && <div className="p-xd-tools" role="toolbar" aria-label="More sketch tools">
        {marker && HIGHLIGHTER.colors.map(c => <button key={c.hex} type="button" className="p-xd-ink" style={{background: c.hex}} aria-label={`${c.name} highlighter`} aria-pressed={marker === c.hex} data-tip={c.name} onClick={() => highlight(c.hex)} />)}
        <button type="button" className="p-icon-btn" data-xd="highlighter" aria-label="Highlighter" aria-pressed={!!marker} data-tip="Highlighter" onClick={() => highlight(marker ? null : HIGHLIGHTER.colors[0].hex)}><HighlighterIcon /></button>
        <button type="button" className="p-icon-btn" data-xd="sticky" aria-label="Add a sticky note" data-tip="Sticky note" onClick={() => void addSticky()}><StickyIcon /></button>
        {onAsk && <button type="button" className="p-btn p-btn-sm" data-xd="ask" onClick={() => void ask()}>Ask about this sketch</button>}
      </div>}
      {empty && !marker && <p className="p-xd-hint" aria-hidden="true">Draw, type, or ask the tutor to draw</p>}
      {said && <p className="p-xd-said" role="status">{said}</p>}
    </div>
  );
}
