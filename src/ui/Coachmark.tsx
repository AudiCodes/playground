import {useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject} from 'react';
import {createPortal} from 'react-dom';
import {useReducedMotion} from './Popup';

/** A CSS selector, a ref, or null for a centered box with no arrow. */
export type CoachTarget = string | RefObject<Element | null> | null;
/** A DOM event name fired on the target ("click", "pointerup"), a custom watcher, or null for a Next button. */
export type WaitFor = string | ((el: Element, done: () => void) => (() => void) | void) | null;
/** How a tour was left before its end: Escape, the Skip button, or a click away from the mark and the panel it points at. */
export type SkipHow = 'escape' | 'button' | 'outside';

export type CoachmarkProps = {
  target: CoachTarget;
  text: ReactNode;
  waitFor?: WaitFor;
  onDone: () => void;
  /** Escape, "Skip tour", or a click outside the mark and the area its target sits in. */
  onSkip: (how: SkipHow) => void;
  step?: number;
  total?: number;
  nextLabel?: string;
  /** False for a closing note: it has only its Next button, since there is no tour left to skip. */
  skippable?: boolean;
};

type Box = {x: number; y: number; side: 'right' | 'bottom' | 'top' | 'left' | 'center'};
const GAP = 44, PAD = 10, W = 264, CELL = 24;
// what a mark never sits on: the place the user types, the chat's messages and the panels' live content
const AVOID = '.p-chat-composer, .p-msg-me, .p-msg-ai, .p-msg-err, .p-ask, iframe, canvas, video, .u-popup';
// a click inside the area the target lives in (its panel, the board's title bar, the sidebar; else the open menu it is in) is part of the step, not a dismissal
const SCOPE = '.p-pane, .p-board-head, .p-side, .p-rail';

const resolve = (t: CoachTarget) => (t == null ? null : typeof t === 'string' ? document.querySelector(t) : t.current);

const CONTENT = 'img,svg,canvas,video,iframe,input,textarea,select,button,a,[role=button],[contenteditable]';
const isContent = (el: Element) => !!el.closest(CONTENT) || [...el.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());

// Samples the page on a CELL grid; the result counts the cells under a box that show text, media or a control.
function contentUnder() {
  const cols = Math.ceil(innerWidth / CELL), rows = Math.ceil(innerHeight / CELL), sum = new Int32Array((cols + 1) * (rows + 1));
  const at = (i: number, j: number) => sum[j * (cols + 1) + i];
  const coach = [...document.querySelectorAll<HTMLElement>('.u-coach')];
  coach.forEach(c => (c.style.visibility = 'hidden'));  // hit-test the page, not the coach mark on it
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const el = document.elementFromPoint(i * CELL + CELL / 2, j * CELL + CELL / 2);
    sum[(j + 1) * (cols + 1) + i + 1] = (el && isContent(el) ? 1 : 0) + at(i + 1, j) + at(i, j + 1) - at(i, j);
  }
  coach.forEach(c => (c.style.visibility = ''));
  return (x: number, y: number, w: number, h: number) => {
    const i0 = Math.floor(x / CELL), j0 = Math.floor(y / CELL), i1 = Math.min(cols, Math.ceil((x + w) / CELL)), j1 = Math.min(rows, Math.ceil((y + h) / CELL));
    return at(i1, j1) - at(i0, j1) - at(i1, j0) + at(i0, j0);
  };
}

// The spot nearest the target (or the bottom-left corner, with no target) that covers the least content, never the target itself,
// and never the composer or a panel's video, frame or canvas.
function place(r: DOMRect | null, w: number, h: number): Box {
  const vw = innerWidth, vh = innerHeight, cover = contentUnder();
  const avoid = [...document.querySelectorAll(AVOID)].filter(e => !e.closest('.u-coach')).map(e => e.getBoundingClientRect()).filter(a => a.width && a.height);
  const hits = (x: number, y: number) => avoid.filter(a => x < a.right && x + w > a.left && y < a.bottom && y + h > a.top).length;
  let best = {x: PAD, y: vh - h - PAD}, bestScore = Infinity;
  // with a target, only spots a short arrow away: a far spot draws a long line across everything between
  for (const reach of r ? [GAP * 1.6, Infinity] : [Infinity]) {
    for (let y = PAD; y <= vh - h - PAD; y += CELL) for (let x = PAD; x <= vw - w - PAD; x += CELL) {
      const dx = r ? Math.max(r.left - x - w, x - r.right, 0) : 0, dy = r ? Math.max(r.top - y - h, y - r.bottom, 0) : 0;
      const dist = r ? Math.hypot(dx, dy) : Math.hypot(x - PAD, vh - h - PAD - y);
      if (r && (dist < GAP * 0.6 || dist > reach)) continue;  // room for the arrow, never over the target
      // a box straight beside, above or below the target gets a straight arrow; a corner spot draws it across neighbours
      const score = hits(x, y) * 1e6 + cover(x, y, w, h) * 1000 + Math.abs(dist - (r ? GAP : 0)) + Math.min(dx, dy) * 4;
      if (score < bestScore) { bestScore = score; best = {x, y}; }
    }
    if (bestScore < 1e6) break;  // a near spot clear of the composer and panel media; else look further out
  }
  if (!r) return {...best, side: 'center'};
  const {x, y} = best, sideways = Math.max(r.left - x - w, x - r.right), upDown = Math.max(r.top - y - h, y - r.bottom);
  return {x, y, side: upDown >= sideways ? (y >= r.bottom ? 'bottom' : 'top') : x >= r.right ? 'right' : 'left'};
}

// A short curve from the box edge to the target edge, ending in an arrowhead.
function arrowPath(r: DOMRect, b: Box, w: number, h: number) {
  const ty = r.top + r.height / 2, tx = r.left + r.width / 2;
  const y = Math.max(b.y + 14, Math.min(ty, b.y + h - 14)), x = Math.max(b.x + 14, Math.min(tx, b.x + w - 14));
  const [s, e] =
    b.side === 'right' ? [[b.x - 4, y], [r.right + 6, ty]]
    : b.side === 'left' ? [[b.x + w + 4, y], [r.left - 6, ty]]
    : b.side === 'bottom' ? [[x, b.y - 4], [tx, r.bottom + 6]]
    : [[x, b.y + h + 4], [tx, r.top - 6]];
  const [mx, my] = [(s[0] + e[0]) / 2, (s[1] + e[1]) / 2];
  const bend = b.side === 'right' || b.side === 'left' ? [0, -14] : [14, 0];
  return {d: `M${s[0]},${s[1]} Q${mx + bend[0]},${my + bend[1]} ${e[0]},${e[1]}`, end: e};
}

export function Coachmark({target, text, waitFor = 'click', onDone, onSkip, step, total, nextLabel = 'Next', skippable = true}: CoachmarkProps) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [el, setEl] = useState<Element | null>(null);
  const [size, setSize] = useState({w: W, h: 96});
  const box = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const done = useRef(onDone);
  done.current = onDone;
  const skip = useRef(onSkip);
  skip.current = onSkip;

  // Track the target through layout changes, scrolling, resizing and late mounting.
  useEffect(() => {
    let raf = 0;
    const measure = () => {
      raf = 0;
      const t = resolve(target);
      setEl(prev => (prev === t ? prev : t));
      setRect(prev => {
        const r = t?.getBoundingClientRect() ?? null;
        return r && prev && r.x === prev.x && r.y === prev.y && r.width === prev.width && r.height === prev.height ? prev : r;
      });
    };
    const queue = () => { if (!raf) raf = requestAnimationFrame(measure); };
    measure();
    const ro = new ResizeObserver(queue);
    const mo = new MutationObserver(queue);
    ro.observe(document.documentElement);
    mo.observe(document.body, {childList: true, subtree: true, attributes: true});
    addEventListener('resize', queue);
    addEventListener('scroll', queue, true);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect(); mo.disconnect();
      removeEventListener('resize', queue);
      removeEventListener('scroll', queue, true);
    };
  }, [target]);

  useEffect(() => {
    if (!el || !waitFor) return;
    const fire = () => done.current();
    if (typeof waitFor === 'function') return waitFor(el, fire) ?? undefined;
    el.addEventListener(waitFor, fire, {once: true});
    return () => el.removeEventListener(waitFor, fire);
  }, [el, waitFor]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') skip.current('escape'); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);

  // a press away from the mark and from the area its target sits in dismisses it, so a tour never holds the page
  useEffect(() => {
    if (target != null && !el) return;  // nothing shown yet, so nothing to dismiss
    const down = (e: PointerEvent) => {
      // the element under the pointer: a pointerdown can report the root as its target (synthetic input, a captured pointer)
      const t = e.target as Element | null;
      const at = t && t !== document.documentElement && t !== document.body ? t : document.elementFromPoint(e.clientX, e.clientY);
      if (!at?.isConnected || box.current?.contains(at)) return;
      if (el && !el.isConnected) return;  // the target just went (a Yes that was pressed): the step is finishing, not being left
      const scope = el ? el.closest(SCOPE) ?? el.closest('.p-pop') ?? el : null;
      if (scope?.contains(at)) return;
      skip.current('outside');
    };
    addEventListener('pointerdown', down, true);
    return () => removeEventListener('pointerdown', down, true);
  }, [el, target]);

  useLayoutEffect(() => {
    const b = box.current;
    if (b && (b.offsetWidth !== size.w || b.offsetHeight !== size.h)) setSize({w: b.offsetWidth, h: b.offsetHeight});
  });

  const centered = target == null;
  const pos = useMemo(() => place(centered ? null : rect, size.w, size.h), [centered, rect, size.w, size.h]);
  if (!centered && !rect) return null;
  const arrow = rect && pos.side !== 'center' ? arrowPath(rect, pos, size.w, size.h) : null;
  const ring = 4;

  return createPortal(
    <div className="u-coach" data-reduce={reduce || undefined}>
      {rect && !centered && (
        <div className="u-coach-ring" style={{left: rect.left - ring, top: rect.top - ring, width: rect.width + ring * 2, height: rect.height + ring * 2}} />
      )}
      {arrow && (
        <svg className="u-coach-arrow" aria-hidden="true">
          <path d={arrow.d} />
          <circle cx={arrow.end[0]} cy={arrow.end[1]} r="3.5" />
        </svg>
      )}
      <div ref={box} className="u-coach-box" role="dialog" aria-live="polite" aria-label="Tour" data-side={pos.side}
        style={{left: pos.x, top: pos.y, width: W}}>
        {total != null && step != null && <p className="u-coach-meta">{step + 1} of {total}</p>}
        <p className="u-coach-text">{text}</p>
        <div className="u-coach-foot">
          {skippable && <button type="button" className="u-link" onClick={() => onSkip('button')}>Skip tour</button>}
          {!waitFor && <button type="button" className="p-btn p-btn-primary" onClick={onDone} autoFocus>{nextLabel}</button>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export type TourStep = {
  id: string;
  /** The step the user counts; sub-steps of one action share it. Defaults to id. */
  part?: string;
  target: CoachTarget;
  text: ReactNode;
  waitFor?: WaitFor;
  /** Text the integration should put in the composer when this step starts. */
  prefill?: string;
};

export type TourOptions = {
  /** Index to begin at, such as one saved before a reload. */
  start?: number;
  onStep?: (step: TourStep, index: number) => void;
  onFinish?: () => void;
  /** Escape, "Skip tour" or a click away; the caller logs it with how. */
  onSkip?: (step: TourStep, index: number, how: SkipHow) => void;
};

export function useTour(steps: TourStep[], {start = 0, onStep, onFinish, onSkip}: TourOptions = {}) {
  const [index, setIndex] = useState(start);
  const [status, setStatus] = useState<'running' | 'finished' | 'skipped'>('running');
  const step = status === 'running' ? steps[index] ?? null : null;
  useEffect(() => { if (step) onStep?.(step, index); }, [step?.id]);
  const advance = () => {
    if (status !== 'running') return;
    if (index + 1 < steps.length) setIndex(index + 1);
    else { setStatus('finished'); onFinish?.(); }
  };
  const skip = (how: SkipHow = 'button') => {
    if (status !== 'running') return;
    setStatus('skipped');
    onSkip?.(steps[index], index, how);
  };
  /** Moves to a later step, such as past a part whose result is already on the board. */
  const jump = (to: number) => { if (status === 'running' && to > index && to < steps.length) setIndex(to); };
  const restart = () => { setIndex(0); setStatus('running'); };
  return {steps, step, index, total: steps.length, status, advance, skip, jump, restart};
}

export type Tour = ReturnType<typeof useTour>;

export function TourView({tour}: {tour: Tour}) {
  const s = tour.step;
  if (!s) return null;
  const parts = [...new Set(tour.steps.map(x => x.part ?? x.id))];
  return (
    <Coachmark key={s.id} target={s.target} text={s.text} waitFor={s.waitFor === undefined ? 'click' : s.waitFor}
      onDone={tour.advance} onSkip={tour.skip} step={parts.indexOf(s.part ?? s.id)} total={parts.length}
      nextLabel={tour.index + 1 === tour.total ? 'Done' : 'Next'} />
  );
}
