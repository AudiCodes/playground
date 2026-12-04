import './pdf-text-layer.css';
import {useEffect, useRef, useState, type ComponentType, type RefObject} from 'react';
import {getDocument, GlobalWorkerOptions, TextLayer, type PDFDocumentProxy} from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {VStack} from '@astryxdesign/core/Layout';
import {Button} from '@astryxdesign/core/Button';
import {ChevronLeftIcon, ChevronRightIcon, MinusIcon, PlusIcon} from '@heroicons/react/20/solid';
import {Text} from '@astryxdesign/core/Text';
import {Spinner} from '@astryxdesign/core/Spinner';
import {DocText} from './Answer';
import {T} from '../App';
import type {SourceKind, ViewerProps} from './types';

GlobalWorkerOptions.workerSrc = workerSrc;

// pdf.js's own viewer trick: while a drag is selecting, an end-of-content block covers the text layer, so a pointer that
// leaves the glyphs (into a margin or the column gap) does not extend the selection to the end of the page.
document.addEventListener('pointerup', () => {
  for (const el of document.querySelectorAll('.textLayer.selecting')) el.classList.remove('selecting');
});

const PAGE_GAP = 12;
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];  // times the width that fits the pane

// The position in view: the last section whose top is above the upper third of the scroller.
function useScrollPosition(scroller: RefObject<HTMLDivElement | null>, onAt: (at: number) => void, deps: unknown[]) {
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const line = el.scrollTop + el.clientHeight / 3;
      let at: number | null = null;
      for (const s of el.querySelectorAll<HTMLElement>('[data-at]')) {
        if (s.offsetTop <= line) at = Number(s.dataset.at);
        else break;
      }
      if (at != null) onAt(at);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(read); };
    el.addEventListener('scroll', onScroll, {passive: true});
    return () => { el.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame); };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}

function scrollToAt(scroller: HTMLElement | null, at: number) {
  const target = scroller?.querySelector<HTMLElement>(`[data-at="${at}"]`);
  if (scroller && target) scroller.scrollTop = target.offsetTop - PAGE_GAP;
}

function PdfView({doc, at, onAt, jump}: ViewerProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [ratio, setRatio] = useState(11 / 8.5);
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState(1);
  const pageWidth = Math.round(width * zoom);
  const [failed, setFailed] = useState<string | null>(null);
  const key = doc.source.key;
  const atRef = useRef(at);
  atRef.current = at;

  useEffect(() => {
    let live = true;
    const task = getDocument({url: `/desk/file?t=${T}&k=${key}`});
    task.promise.then(async p => {
      const vp = (await p.getPage(1)).getViewport({scale: 1});
      if (!live) return;
      setRatio(vp.height / vp.width);
      setPdf(p);
      if (!doc.segments.length) sendText(p, key);
    }).catch(e => live && setFailed(String(e)));
    return () => { live = false; task.destroy(); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let timer = 0;
    const ro = new ResizeObserver(([e]) => {
      clearTimeout(timer);
      const w = Math.floor(e.contentRect.width - 2 * PAGE_GAP);
      timer = window.setTimeout(() => setWidth(w), width ? 150 : 0);
    });
    ro.observe(el);
    return () => { ro.disconnect(); clearTimeout(timer); };
  }, [width]);

  useScrollPosition(scroller, onAt, [pdf, pageWidth]);

  const laidOut = Boolean(pdf && width);
  useEffect(() => {
    if (jump && laidOut) scrollToAt(scroller.current, jump.at);
  }, [jump, laidOut]);

  // A new width re-lays out every page; stay on the page being read.
  useEffect(() => {
    if (laidOut && atRef.current != null) scrollToAt(scroller.current, atRef.current);
  }, [pageWidth]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div style={{height: '100%', position: 'relative'}}>
      <div ref={scroller} style={{height: '100%', overflow: 'auto', background: 'var(--color-background-muted)', padding: PAGE_GAP,
        paddingBottom: 64}}>
        {failed ? <Text type="supporting">This PDF would not render: {failed}</Text>
          : !pdf || !width ? <Spinner size="sm" />
          : Array.from({length: pdf.numPages}, (_, i) => (
            <PdfPage key={i} pdf={pdf} n={i + 1} width={pageWidth} height={Math.round(pageWidth * ratio)} root={scroller} />
          ))}
      </div>
      {pdf && (
        <PdfControls page={at ?? 1} pages={pdf.numPages} zoom={zoom} onPage={n => scrollToAt(scroller.current, n)}
          onZoom={setZoom} />
      )}
    </div>
  );
}

function PdfControls({page, pages, zoom, onPage, onZoom}: {
  page: number; pages: number; zoom: number; onPage: (n: number) => void; onZoom: (z: number) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const z = ZOOMS.indexOf(zoom);
  const go = (n: number) => onPage(Math.min(pages, Math.max(1, n)));
  return (
    <div className="desk-pdf-controls" role="toolbar" aria-label="Page and zoom">
      <Button size="sm" variant="ghost" isIconOnly icon={<ChevronLeftIcon />} label="Previous page" isDisabled={page <= 1} onClick={() => go(page - 1)} />
      <form onSubmit={e => { e.preventDefault(); if (typed) go(Number(typed)); setTyped(null); }}>
        <label className="desk-page-field">
          <input aria-label="Page number" inputMode="numeric" value={typed ?? String(page)} size={String(pages).length}
            onChange={e => setTyped(e.target.value.replace(/\D/g, ''))} onBlur={() => setTyped(null)}
            onFocus={e => e.target.select()} />
          <span>/ {pages}</span>
        </label>
      </form>
      <Button size="sm" variant="ghost" isIconOnly icon={<ChevronRightIcon />} label="Next page" isDisabled={page >= pages} onClick={() => go(page + 1)} />
      <span className="desk-pdf-sep" aria-hidden />
      <Button size="sm" variant="ghost" isIconOnly icon={<MinusIcon />} label="Zoom out" isDisabled={z <= 0} onClick={() => onZoom(ZOOMS[z - 1])} />
      <button type="button" className="desk-zoom" title="Fit width" onClick={() => onZoom(1)}>{Math.round(zoom * 100)}%</button>
      <Button size="sm" variant="ghost" isIconOnly icon={<PlusIcon />} label="Zoom in" isDisabled={z >= ZOOMS.length - 1} onClick={() => onZoom(ZOOMS[z + 1])} />
    </div>
  );
}

async function sendText(pdf: PDFDocumentProxy, k: string) {
  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent();
    pages.push(content.items.map(it => ('str' in it ? it.str + (it.hasEOL ? '\n' : ' ') : '')).join(''));
  }
  await fetch('/desk/text', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({t: T, k, pages})});
}

function PdfPage({pdf, n, width, height, root}: {pdf: PDFDocumentProxy; n: number; width: number; height: number; root: RefObject<HTMLDivElement | null>}) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [size, setSize] = useState<{w: number; h: number} | null>(null);

  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), {root: root.current, rootMargin: '150% 0px'});
    io.observe(box.current!);
    return () => io.disconnect();
  }, [root]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    if (!near) return el.replaceChildren();  // pages far from view give back their canvas memory
    let cancelled = false;
    let renderTask: {cancel: () => void} | null = null;
    let textLayer: TextLayer | null = null;
    (async () => {
      const page = await pdf.getPage(n);
      if (cancelled) return;
      const viewport = page.getViewport({scale: width / page.getViewport({scale: 1}).width});
      const dpr = window.devicePixelRatio || 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.cssText = `width:${viewport.width}px;height:${viewport.height}px;display:block`;
      const text = document.createElement('div');
      text.className = 'textLayer';
      const task = page.render({canvas, viewport, transform: dpr === 1 ? undefined : [dpr, 0, 0, dpr, 0, 0]});
      renderTask = task;
      await task.promise;
      if (cancelled) return;
      el.replaceChildren(canvas, text);
      el.style.setProperty('--scale-factor', String(viewport.scale));
      el.style.setProperty('--total-scale-factor', String(viewport.scale));
      el.style.setProperty('--user-unit', '1');
      setSize({w: viewport.width, h: viewport.height});
      textLayer = new TextLayer({textContentSource: page.streamTextContent(), container: text, viewport});
      await textLayer.render();
      const end = document.createElement('div');
      end.className = 'endOfContent';
      text.append(end);
      text.addEventListener('mousedown', () => text.classList.add('selecting'));
    })().catch(() => undefined);
    return () => { cancelled = true; renderTask?.cancel(); textLayer?.cancel(); };
  }, [near, pdf, n, width]);

  return (
    <div data-at={n} style={{marginBottom: PAGE_GAP}}>
      <div ref={box} className="desk-page" aria-label={`Page ${n}`}
        style={{position: 'relative', width, height: size && Math.abs(size.w - width) < 1 ? size.h : height, margin: '0 auto', background: 'white',
          boxShadow: 'var(--shadow-low)', borderRadius: 2, overflow: 'hidden'}} />
    </div>
  );
}

function WebView({doc, onAt, jump}: ViewerProps) {
  const scroller = useRef<HTMLDivElement>(null);
  useScrollPosition(scroller, onAt, [doc.source.key]);
  useEffect(() => { if (jump) scrollToAt(scroller.current, jump.at); }, [jump]);
  return (
    <div ref={scroller} style={{height: '100%', overflow: 'auto', padding: 'var(--spacing-6)', position: 'relative'}}>
      <VStack gap={4} style={{maxWidth: '72ch', marginInline: 'auto'}}>
        {doc.segments.length === 0 && <Text type="supporting">No readable text was found on this page.</Text>}
        {doc.segments.map(s => <section key={s.at} data-at={s.at}><DocText media={doc.source.key}>{s.text}</DocText></section>)}
      </VStack>
    </div>
  );
}

type YTPlayer = {getCurrentTime?(): number; seekTo?(s: number, allowAhead: boolean): void; pauseVideo?(): void; destroy(): void};
declare global {
  interface Window {
    YT?: {Player: new (el: HTMLElement, opts: object) => YTPlayer};
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytReady: Promise<void> | null = null;
function loadYouTube() {
  ytReady ??= new Promise(resolve => {
    if (window.YT?.Player) return resolve();
    window.onYouTubeIframeAPIReady = () => resolve();
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    document.head.append(s);
  });
  return ytReady;
}

function VideoView({doc, at, onAt, jump, active}: ViewerProps) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const start = useRef(at ?? 0);

  useEffect(() => {
    let live = true;
    let poll = 0;
    loadYouTube().then(() => {
      if (!live || !host.current) return;
      const mount = document.createElement('div');
      host.current.replaceChildren(mount);
      player.current = new window.YT!.Player(mount, {
        videoId: doc.video, width: '100%', height: '100%',
        playerVars: {start: Math.floor(start.current), rel: 0, origin: location.origin},
      });
      poll = window.setInterval(() => {
        const t = player.current?.getCurrentTime?.();
        if (typeof t === 'number' && t > 0) onAt(Math.floor(t));
      }, 1000);
    });
    return () => { live = false; clearInterval(poll); player.current?.destroy(); player.current = null; };
  }, [doc.video]); // eslint-disable-line react-hooks/exhaustive-deps

  // Methods exist only once the player is ready, so each call is optional.
  useEffect(() => { if (jump) player.current?.seekTo?.(jump.at, true); }, [jump]);
  useEffect(() => { if (!active) player.current?.pauseVideo?.(); }, [active]);

  const current = doc.segments.reduce((c, s, i) => (at != null && s.at <= at ? i : c), 0);
  useEffect(() => {
    transcript.current?.querySelector(`[data-i="${current}"]`)?.scrollIntoView({block: 'nearest'});
  }, [current]);

  return (
    <div style={{height: '100%', display: 'flex', flexDirection: 'column'}}>
      <div ref={host} style={{aspectRatio: '16 / 9', width: '100%', maxHeight: '60%', background: 'black', flex: 'none'}} />
      <div ref={transcript} style={{flex: 1, overflow: 'auto', padding: 'var(--spacing-4) var(--spacing-6)'}}>
        <VStack gap={2}>
          {doc.segments.length === 0 && <Text type="supporting">This video has no English captions, so the tutor cannot read it.</Text>}
          {doc.segments.map((s, i) => (
            <div key={s.at} data-i={i} style={{display: 'grid', gridTemplateColumns: '4.5em 1fr', gap: 'var(--spacing-3)',
              opacity: i === current ? 1 : 0.72, transition: 'opacity 150ms ease-out'}}>
              <button type="button" className="desk-time" onClick={() => player.current?.seekTo?.(s.at, true)}>
                <Text type="supporting" hasTabularNumbers>{s.label}</Text>
              </button>
              <Text textWrap="pretty">{s.text}</Text>
            </div>
          ))}
        </VStack>
      </div>
    </div>
  );
}

export const VIEWERS: Record<SourceKind, {View: ComponentType<ViewerProps>; where: (at: number, total: number) => string}> = {
  pdf: {View: PdfView, where: (at, total) => (total ? `Page ${at} of ${total}` : `Page ${at}`)},
  web: {View: WebView, where: (at, total) => `Part ${at} of ${total}`},
  doc: {View: WebView, where: (at, total) => `Part ${at} of ${total}`},
  video: {View: VideoView, where: at => clock(at)},
};

export function clock(s: number) {
  const t = Math.floor(s);
  const mm = `${Math.floor((t % 3600) / 60)}`.padStart(t >= 3600 ? 2 : 1, '0');
  return `${t >= 3600 ? `${Math.floor(t / 3600)}:` : ''}${mm}:${`${t % 60}`.padStart(2, '0')}`;
}
