// A paper in a document panel (an arXiv paper, or a PDF the learner uploaded): the PDF itself, drawn by pdf.js in place of
// the browser's built-in viewer in a frame.
// That viewer takes the whole 15 MB file before it shows a page and repaints every image as it scrolls. Here the file is
// read in ranges (page 1 needs a few hundred KB), only the pages near the view hold a canvas, pages are drawn off the main
// thread, and each page carries pdf.js's text layer so its words select and copy. Because the words are this page's own, a
// highlight can be read: it is handed to the board (onPick), which lets the chat ask about it.
import {readFor} from './watch';
import {Marks} from './Marks';
import type {Mark} from './markdata';
import '../../desk/pdf-text-layer.css';
import './paper.css';
import {useEffect, useLayoutEffect, useRef, useState, type RefObject} from 'react';
// The legacy build: the same pdf.js with what it needs filled in for browsers a year or two old. The plain build uses
// features (Map getOrInsert, Math.sumPrecise, Uint8Array.fromBase64) that the desktop app's Chromium does not have yet;
// there it threw on load and the panel fell back to the browser's own viewer.
import {getDocument, GlobalWorkerOptions, PDFDataRangeTransport, TextLayer, type PDFDocumentLoadingTask, type PDFDocumentProxy} from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerSrc from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import rendererSrc from 'pdfjs-dist/legacy/build/pdf.renderer.min.mjs?url';
import {ArrowTopRightOnSquareIcon, ChatBubbleBottomCenterTextIcon, MinusIcon, PlusIcon} from '@heroicons/react/24/outline';
import {pageAt, pageDensity} from './arxiv';
import {CHUNK, getLength, getRange, RangeLoader, Refused} from './ranges';
import {cleanPassage, trimPassage} from '../../../convex/ai/passage';

/** What the reader highlighted: the words as prose, and the page (or pages) they are on. */
export type Picked = {text: string; trimmed?: boolean; page: number; pageEnd?: number};

GlobalWorkerOptions.workerSrc = workerSrc;
GlobalWorkerOptions.rendererSrc = rendererSrc;  // pages are drawn in a worker, so drawing one never holds up a scroll

// pdf.js's own viewer trick: while a drag is selecting, an end-of-content block covers the text layer, so a pointer that
// leaves the glyphs (into a margin or the column gap) does not extend the selection to the end of the page.
document.addEventListener('pointerup', () => {
  for (const el of document.querySelectorAll('.p-paper .textLayer.selecting')) el.classList.remove('selecting');
});

const GAP = 12;
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4];  // the buttons' stops, times the width that fits the panel
const Z_MIN = ZOOMS[0], Z_MAX = ZOOMS[ZOOMS.length - 1];
/** The next stop up or down from any zoom (a pinch can leave it between two stops). */
export const zoomStop = (z: number, dir: 1 | -1) => (dir > 0 ? ZOOMS.find(s => s > z + .005) : [...ZOOMS].reverse().find(s => s < z - .005)) ?? (dir > 0 ? Z_MAX : Z_MIN);
const READ_STEP_S = 5, READ_SAY_S = 15;  // reading time is counted every 5 seconds and passed on every 15 (at once when the page changes)
const LETTER = 11 / 8.5;  // the page shape held before the file says its own

// arXiv answers range requests to any site but does not let a page read the Accept-Ranges or Content-Range headers, so pdf.js
// cannot tell on its own that ranges work. The length comes from a HEAD (Content-Length is readable) and the ranges are asked
// here (ranges.ts): each is tried again when arXiv is slow or busy, and one that still fails is owed, not the end of the paper.
class Ranges extends PDFDataRangeTransport {
  loader: RangeLoader;
  constructor(url: string, length: number, first: Uint8Array, onOwed: (owed: boolean) => void) {
    super(length, first);
    this.loader = new RangeLoader(url, (begin, bytes) => this.onDataRange(begin, bytes), onOwed);
  }
  requestDataRange(begin: number, end: number) { this.loader.request(begin, end); }
  abort() { this.loader.abort(); }
}

// What pdf.js fetches for itself while it draws: character maps (without them a paper with CJK or some embedded fonts
// draws blank text), the standard 14 fonts, its image decoders and a colour profile. All from this app's own build
// (vite.config.ts pdfAssets), never a CDN.
const BASE = import.meta.env.BASE_URL;
const DATA = {cMapUrl: `${BASE}pdfjs/cmaps/`, cMapPacked: true, standardFontDataUrl: `${BASE}pdfjs/standard_fonts/`, wasmUrl: `${BASE}pdfjs/wasm/`, iccUrl: `${BASE}pdfjs/iccs/`};

// A paper that was opened stays loaded for the session, by address: a panel that is minimized and shown again, or a test
// written from the paper being read, uses what is already here and fetches only what it has not got. The few used
// longest ago are let go once nothing shows them.
type Held = {url: string; pdf: Promise<PDFDocumentProxy>; task: PDFDocumentLoadingTask | null; ranges: Ranges | null;
  /** some range failed every try: pdf.js is still waiting for it, and `ranges.loader.again()` asks once more */
  owed: boolean; watch: Set<() => void>; users: number; stop: AbortController};
const HELD = new Map<string, Held>(), KEEP = 4;

/** By ranges when the server gives them, the whole file otherwise. */
async function open(h: Held): Promise<PDFDocumentProxy> {
  const {url} = h, signal = h.stop.signal;
  const length = await getLength(url, signal);
  // a server that answers the first range with the whole file (or refuses ranges) is read whole
  const first = length && length > CHUNK ? await getRange(url, 0, CHUNK, signal).catch(e => { if (e instanceof Refused) return null; throw e; }) : null;
  if (first) h.ranges = new Ranges(url, length!, first, owed => { h.owed = owed; for (const f of [...h.watch]) f(); });
  h.task = first ? getDocument({range: h.ranges!, rangeChunkSize: CHUNK, disableAutoFetch: true, disableStream: true, ...DATA}) : getDocument({url, ...DATA});
  if (signal.aborted) { h.ranges?.abort(); void h.task.destroy().catch(() => undefined); throw signal.reason; }
  return h.task.promise;
}
function drop(h: Held) {
  if (HELD.get(h.url) === h) HELD.delete(h.url);
  h.stop.abort(); h.ranges?.abort();
  void h.task?.destroy().catch(() => undefined);
}
function paperFor(url: string): Held {
  let h = HELD.get(url);
  if (h) { HELD.delete(url); h.ranges?.loader.again(); }  // shown again: what it was owed is asked for once more
  else {
    const made: Held = h = {url, pdf: null!, task: null, ranges: null, owed: false, watch: new Set(), users: 0, stop: new AbortController()};
    h.pdf = open(h);
    h.pdf.catch(() => drop(made));  // a paper that could not be opened is not kept: the next try starts over
  }
  HELD.set(url, h); h.users++;
  for (const old of HELD.values()) { if (HELD.size <= KEEP) break; if (!old.users) drop(old); }
  return h;
}
function letGo(h: Held) {
  h.users--;
  if (h.users) return;
  if (HELD.get(h.url) !== h) return drop(h);
  void h.pdf.then(p => { if (!h.users) return p.cleanup(); }).catch(() => undefined);  // the drawn pages' memory goes; the file's bytes stay
}

/** url: the PDF. link: the page "Open on arXiv" goes to (none for an uploaded file). onPick: the reader highlighted words (null: they
 *  clicked the highlight away). onAsk: they pressed "Ask about this" beside a highlight. */
/** The text of pages `from` to `to` (1-based, inclusive) of the PDF at `url`, each page headed "[Page n]": what a test is
 *  written from. Pages past the end are left out; a page with no text layer (a scan) comes back empty. Reading stops before
 *  the page that would pass `budget` characters; `last` is the last page actually read. */
export async function pagesText(url: string, from: number, to: number, budget = Infinity): Promise<{text: string; pages: number; last: number}> {
  const h = paperFor(url);
  // A range that could not be had leaves pdf.js waiting for good, so a read still waiting a moment after one is owed ends
  // there. (The owed range may belong to another page, in which case this read finishes and nothing is lost.)
  const got = <T,>(p: Promise<T>) => new Promise<T>((done, fail) => {
    let t = 0;
    const seen = () => { clearTimeout(t); if (h.owed) t = window.setTimeout(() => fail(new Error('The paper did not finish loading.')), 3000); };
    h.watch.add(seen); seen();
    p.then(done, fail).finally(() => { clearTimeout(t); h.watch.delete(seen); });
  });
  try {
    const pdf = await got(h.pdf), end = Math.min(Math.max(to, from), pdf.numPages), parts: string[] = [];
    let size = 0, last = Math.max(1, from) - 1;
    for (let n = Math.max(1, from); n <= end; n++) {
      const items = (await got(pdf.getPage(n).then(pg => pg.getTextContent()))).items as {str?: string; hasEOL?: boolean}[];
      const body = items.map(i => (i.str ?? '') + (i.hasEOL ? '\n' : ' ')).join('').replace(/-\n(?=[a-z])/g, '').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();
      if (size && size + body.length > budget) break;
      size += body.length + 12; last = n;
      if (body) parts.push(`[Page ${n}]\n${body}`);
    }
    return {text: parts.join('\n\n').slice(0, budget), pages: pdf.numPages, last};
  } finally { letGo(h); }
}

export default function PaperPdf({url, link, title, onPick, onAsk, marks, onMarks, at, onWhere}: {url: string; link?: string; title?: string; onPick?: (p: Picked | null) => void; onAsk?: () => void;
  marks?: Mark[]; onMarks?: (m: Mark[]) => void;
  /** at: the page to open on. onWhere: told the page in view and the seconds the reader has been on the paper since it last said (watch.ts). */
  at?: number; onWhere?: (page: number, read: number) => void}) {
  const scroller = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const [askAt, setAskAt] = useState<{x: number; y: number} | null>(null);  // where "Ask about this" sits: over the highlight
  const pick = useRef(onPick); pick.current = onPick;
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [ratio, setRatio] = useState(LETTER);
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(1);
  // Two ways a paper is short of its bytes. `failed`: it could not be opened at all. `owed`: it is open and waiting on a range
  // that failed every try; pages already drawn stay up, and trying again asks for just that range.
  const [failed, setFailed] = useState(false);
  const [owed, setOwed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const held = useRef<Held | null>(null);
  const [drawn, setDrawn] = useState(1);  // the zoom the pages are drawn at: it follows `zoom` once a pinch settles, so a pinch stretches the page and draws it once
  const pageWidth = Math.round(width * zoom), drawWidth = Math.round(width * drawn);
  useEffect(() => { const t = window.setTimeout(() => setDrawn(zoom), 140); return () => clearTimeout(t); }, [zoom]);
  // the point of the paper that stays under the pointer (or the middle of the view) through a zoom
  const hold = useRef<{fx: number; fy: number; px: number; py: number} | null>(null);
  const zoomTo = (to: number, at?: {x: number; y: number}) => {
    const el = scroller.current, next = Math.min(Math.max(to, Z_MIN), Z_MAX);
    if (!el || next === zoom) return;
    const box = el.getBoundingClientRect(), px = at ? at.x - box.left : el.clientWidth / 2, py = at ? at.y - box.top : el.clientHeight / 2;
    const first = el.querySelector<HTMLElement>('[data-page]')?.getBoundingClientRect();
    hold.current = {fx: first?.width ? (box.left + px - first.left) / first.width : .5, fy: el.scrollHeight ? (el.scrollTop + py) / el.scrollHeight : 0, px, py};
    setZoom(next);
  };
  const zoomRef = useRef({zoom, zoomTo}); zoomRef.current = {zoom, zoomTo};

  useEffect(() => {
    let on = true;
    const h = held.current = paperFor(url);
    setPdf(null); setFailed(false); setOwed(h.owed); setPage(1);
    const seen = () => setOwed(h.owed);
    h.watch.add(seen);
    h.pdf.then(async p => {
      const vp = (await p.getPage(1)).getViewport({scale: 1});
      if (!on) return;
      setRatio(vp.height / vp.width);
      setPdf(p);
    }).catch(() => { if (on) setFailed(true); });
    return () => { on = false; h.watch.delete(seen); letGo(h); };
  }, [url, attempt]);
  const again = () => {
    const h = held.current;
    if (h?.owed) return h.ranges?.loader.again();
    if (h && HELD.get(h.url) === h) HELD.delete(h.url);  // it opened but could not show its first page: the next try starts over
    setAttempt(a => a + 1);
  };

  // the width the pages fit: read on the first layout, then followed once a resize settles (a dragged divider re-draws once)
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let timer = 0, first = true;
    const ro = new ResizeObserver(([e]) => {
      const w = Math.max(Math.floor(e.contentRect.width), 120);
      clearTimeout(timer);
      if (first) { first = false; setWidth(w); } else timer = window.setTimeout(() => setWidth(w), 150);
    });
    ro.observe(el);
    return () => { ro.disconnect(); clearTimeout(timer); };
  }, []);

  // a new width or zoom lays every page out again: the reader stays at the same place in the paper
  const place = useRef(0);
  useLayoutEffect(() => {
    const el = scroller.current;
    const h = hold.current; hold.current = null;
    if (!el) return;
    if (!h) { if (el.scrollHeight > el.clientHeight) el.scrollTop = place.current * el.scrollHeight; return; }
    el.scrollTop = h.fy * el.scrollHeight - h.py;
    const first = el.querySelector<HTMLElement>('[data-page]')?.getBoundingClientRect(), box = el.getBoundingClientRect();
    if (first) el.scrollLeft += first.left + h.fx * first.width - (box.left + h.px);
    place.current = el.scrollHeight ? el.scrollTop / el.scrollHeight : 0;
  }, [pageWidth, ratio]);

  // a paper opens on the page it was left at, or the one the tutor pointed to: once, when its pages first have a size
  const opened = useRef(false);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !pdf || !pageWidth || opened.current) return;
    opened.current = true;
    const to = at && at > 1 ? el.querySelector<HTMLElement>(`[data-page="${Math.min(Math.floor(at), pdf.numPages)}"]`) : null;
    if (!to) return;
    el.scrollTop = to.offsetTop;
    place.current = el.scrollHeight ? el.scrollTop / el.scrollHeight : 0;
  }, [pdf, pageWidth]);

  // where the reader is, and how long they have really been on the paper: said every few seconds while either changes
  const where = useRef({page, onWhere}); where.current = {page, onWhere};
  useEffect(() => {
    const el = scroller.current;
    if (!el || !pdf) return;
    let active = Date.now(), read = 0, said = 0;
    const touch = () => { active = Date.now(); };
    const tick = window.setInterval(() => {
      read += readFor(READ_STEP_S, Date.now() - active, document.visibilityState === 'visible');
      const {page, onWhere} = where.current;
      if (!onWhere || (page === said && read < READ_SAY_S)) return;
      onWhere(page, read); said = page; read = 0;
    }, READ_STEP_S * 1000);
    for (const ev of ['scroll', 'pointermove', 'pointerdown', 'keydown'] as const) el.addEventListener(ev, touch, {passive: true});
    return () => { clearInterval(tick); for (const ev of ['scroll', 'pointermove', 'pointerdown', 'keydown'] as const) el.removeEventListener(ev, touch); };
  }, [pdf]);

  // a pinch on the trackpad (it arrives as Control with the scroll), or Command with the scroll, zooms about the pointer;
  // Command with plus, minus and 0 zoom from the keys while the paper has focus
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomRef.current.zoomTo(zoomRef.current.zoom * Math.exp(-Math.max(-60, Math.min(60, dy)) * .01), {x: e.clientX, y: e.clientY});
    };
    const key = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const to = e.key === '=' || e.key === '+' ? zoomStop(zoomRef.current.zoom, 1) : e.key === '-' ? zoomStop(zoomRef.current.zoom, -1) : e.key === '0' ? 1 : 0;
      if (!to) return;
      e.preventDefault(); zoomRef.current.zoomTo(to);
    };
    el.addEventListener('wheel', wheel, {passive: false}); el.addEventListener('keydown', key);
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('keydown', key); };
  }, []);

  useEffect(() => {
    const el = scroller.current;
    if (!el || !pdf) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      place.current = el.scrollHeight ? el.scrollTop / el.scrollHeight : 0;
      setPage(pageAt([...el.querySelectorAll<HTMLElement>('[data-page]')].map(p => p.offsetTop), el.scrollTop, el.clientHeight));
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(read); };
    el.addEventListener('scroll', onScroll, {passive: true});
    return () => { el.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame); };
  }, [pdf]);

  // A highlight is read when the pointer or a key comes up over the pages. A plain click on the pages (nothing highlighted
  // after it) lets the passage go; a click anywhere else, such as into the chat box, clears the highlight on screen but not
  // the passage the board holds.
  useEffect(() => {
    const el = paper.current, pages = scroller.current;
    if (!el || !pages || !pdf) return;
    const within = (n: Node | null) => !!n && pages.contains(n);
    const pageOf = (n: Node) => Number((n instanceof Element ? n : n.parentElement)?.closest('[data-page]')?.getAttribute('data-page')) || 0;
    const read = () => {
      const s = document.getSelection();
      const range = s && s.rangeCount && !s.isCollapsed ? s.getRangeAt(0) : null;
      if (!range || !within(range.startContainer) || !within(range.endContainer)) { setAskAt(null); return pick.current?.(null); }
      const a = pageOf(range.startContainer), b = pageOf(range.endContainer);
      const first = Math.min(a || b, b || a) || 1, last = Math.max(a, b);
      // the page's own lines, so a compound it prints unbroken elsewhere keeps its hyphen when the highlight breaks it over a line
      const around = [first, last].flatMap(n => [...pages.querySelectorAll(`[data-page="${n}"] .textLayer span`)].map(x => x.textContent ?? '')).join('\n').slice(0, 60_000);
      const {text, trimmed} = trimPassage(cleanPassage(s!.toString(), around));
      if (!text) { setAskAt(null); return pick.current?.(null); }
      pick.current?.({text, ...(trimmed && {trimmed}), page: first, ...(last > first && {pageEnd: last})});
      const r = range.getBoundingClientRect(), box = el.getBoundingClientRect();
      setAskAt({x: Math.min(Math.max(r.left + r.width / 2 - box.left, 80), box.width - 80), y: Math.min(Math.max(r.top - box.top, 48), box.height - 56)});
    };
    const up = (e: Event) => { if (e.target instanceof Node && pages.contains(e.target)) setTimeout(read, 0); };
    const key = (e: KeyboardEvent) => { if (e.shiftKey || ((e.metaKey || e.ctrlKey) && e.key === 'a')) up(e); };
    const gone = () => { if (document.getSelection()?.isCollapsed) setAskAt(null); };
    const scrolled = () => setAskAt(null);
    document.addEventListener('pointerup', up);
    pages.addEventListener('keyup', key);
    document.addEventListener('selectionchange', gone);
    pages.addEventListener('scroll', scrolled, {passive: true});
    return () => { document.removeEventListener('pointerup', up); pages.removeEventListener('keyup', key); document.removeEventListener('selectionchange', gone); pages.removeEventListener('scroll', scrolled); };
  }, [pdf]);
  useEffect(() => () => pick.current?.(null), [url]);  // another paper, or the panel closing: its passage goes with it

  // A paper that has nothing to show yet and cannot get it says so, with a way on. It is never handed to the browser's own
  // PDF viewer in a frame: the desktop app's window has no such viewer (the frame stays white) while reporting that it
  // does, and a frame that failed cannot be told from one that loaded.
  const stuck = !pdf && (failed || owed);
  const arxiv = /arxiv\.org/.test(link ?? ''), openIt = arxiv ? 'Open on arXiv' : 'Open the original';
  const height = Math.round(pageWidth * ratio);
  return (
    <div ref={paper} className="p-paper">
      <div ref={scroller} className="p-paper-scroll" tabIndex={0} role="document" aria-label={title ?? 'Paper'} aria-busy={!pdf && !stuck}>
        {stuck ? null : !pdf || !width
          ? <div className="p-paper-page p-paper-wait" style={{width: width || '100%', aspectRatio: `1 / ${LETTER}`}}><span className="p-sr">Loading the paper</span></div>
          : Array.from({length: pdf.numPages}, (_, i) => <Page key={i} pdf={pdf} n={i + 1} width={pageWidth} draw={drawWidth} height={height} root={scroller} />)}
        {pdf && !!width && marks && onMarks && <Marks attr="data-page" side="in" marks={marks} onChange={onMarks} />}
      </div>
      {stuck && <div className="p-problem p-paper-problem" role="alert">
        <h2>This paper didn’t finish loading.</h2>
        <p className="p-muted">{arxiv ? 'arXiv was busy or the connection dropped.' : 'The connection dropped or the file could not be read.'}</p>
        <div className="p-problem-acts">
          <button type="button" className="p-btn" onClick={again}>Try again</button>
          <a className="p-btn" href={link ?? url} target="_blank" rel="noreferrer">{link ? openIt : 'Open the file'}</a>
        </div>
      </div>}
      {pdf && owed && <div className="p-paper-owed" role="status"><span>Part of this paper didn’t load.</span><button type="button" className="p-btn p-btn-sm" onClick={again}>Try again</button></div>}
      {!stuck && <div className="p-paper-bar" role="toolbar" aria-label="Page and zoom">
        {pdf && <span className="p-paper-count" aria-live="off">{page} / {pdf.numPages}</span>}
        <button type="button" className="p-icon-btn" aria-label="Zoom out" data-tip="Zoom out (pinch, or Command minus)" disabled={zoom <= Z_MIN + .001} onClick={() => zoomTo(zoomStop(zoom, -1))}><MinusIcon /></button>
        <button type="button" className="p-paper-zoom" aria-label={`Zoom ${Math.round(zoom * 100)}%: fit the width`} onClick={() => zoomTo(1)}>{Math.round(zoom * 100)}%</button>
        <button type="button" className="p-icon-btn" aria-label="Zoom in" data-tip="Zoom in (pinch, or Command plus)" disabled={zoom >= Z_MAX - .001} onClick={() => zoomTo(zoomStop(zoom, 1))}><PlusIcon /></button>
        {link && <a className="p-icon-btn" href={link} target="_blank" rel="noreferrer" aria-label={openIt} data-tip={openIt}><ArrowTopRightOnSquareIcon /></a>}
      </div>}
      {askAt && onAsk && <button type="button" className="p-quote p-paper-ask" style={{left: askAt.x, top: askAt.y}} onMouseDown={e => e.preventDefault()} onClick={() => { setAskAt(null); onAsk(); }}><ChatBubbleBottomCenterTextIcon />Ask about this</button>}
    </div>
  );
}

// One page: a box that always holds the page's place, and a canvas plus text layer only while it is near the view.
// `width` is the box on screen now; `draw` is the width the page is drawn at, which catches up once a zoom settles (until then the last drawing is stretched)
function Page({pdf, n, width, draw, height, root}: {pdf: PDFDocumentProxy; n: number; width: number; draw: number; height: number; root: RefObject<HTMLDivElement | null>}) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [own, setOwn] = useState<{w: number; h: number} | null>(null);  // this page's own height, once known (a landscape page)

  useEffect(() => {
    const io = new IntersectionObserver(es => setNear(es[es.length - 1].isIntersecting),  // several updates can arrive at once: the newest is the truth
      {root: root.current, rootMargin: '100% 0px'});
    io.observe(box.current!);
    return () => io.disconnect();
  }, [root]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    if (!near) {  // far from view: the canvas memory is given back, the box keeps the page's height
      for (const c of el.querySelectorAll('canvas')) c.width = c.height = 0;
      return el.replaceChildren();
    }
    let cancelled = false;
    let drawing: {cancel: () => void} | null = null;
    let words: TextLayer | null = null;
    (async () => {
      const page = await pdf.getPage(n);
      if (cancelled) return;
      const viewport = page.getViewport({scale: draw / page.getViewport({scale: 1}).width});
      const d = pageDensity(viewport.width, viewport.height, window.devicePixelRatio);
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width * d);
      canvas.height = Math.floor(viewport.height * d);
      const task = page.render({canvas, viewport, transform: d === 1 ? undefined : [d, 0, 0, d, 0, 0]});
      drawing = task;
      await task.promise;
      if (cancelled) return;
      const text = document.createElement('div');
      text.className = 'textLayer';
      // the page drawn at the last width stays up (stretched) until this one is ready, so a resize never blanks the page
      for (const c of el.querySelectorAll('canvas')) c.width = c.height = 0;
      el.replaceChildren(canvas, text);
      el.style.setProperty('--scale-factor', String(viewport.scale));
      el.style.setProperty('--total-scale-factor', String(viewport.scale));
      el.style.setProperty('--user-unit', '1');
      setOwn({w: viewport.width, h: viewport.height});
      words = new TextLayer({textContentSource: page.streamTextContent(), container: text, viewport});
      await words.render();
      if (cancelled) return;
      const end = document.createElement('div');
      end.className = 'endOfContent';
      text.append(end);
      text.addEventListener('mousedown', () => text.classList.add('selecting'));
    })().catch(() => undefined);  // a cancelled draw rejects; the next one replaces it
    return () => { cancelled = true; drawing?.cancel(); words?.cancel(); };
  }, [near, pdf, n, draw]);

  return <div ref={box} data-page={n} className="p-paper-page" aria-label={`Page ${n}`}
    style={{width, height: own ? Math.round(own.h * width / own.w) : height}} />;
}
