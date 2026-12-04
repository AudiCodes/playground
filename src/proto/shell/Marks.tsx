// Highlights with notes (markdata.ts). <Marks> sits inside a scrolling area (a paper's pages, a chat's thread): it paints each
// mark's words with the CSS Custom Highlight API, so the page's own elements are never touched, and puts a small note icon
// at the end of each one. <NoteIcon> is that icon and its popover, also used for notes on a sketch.
import {useEffect, useLayoutEffect, useRef, useState, type CSSProperties} from 'react';
import {ChatBubbleBottomCenterTextIcon, PencilSquareIcon, TrashIcon} from '@heroicons/react/20/solid';
import {COLORS, colorOf, findQuote, lastColor, MAX_NOTE, MAX_QUOTE, occurrence, withColor, withMark, withNote, withoutMark, type Color, type Mark} from './markdata';

const newId = () => Math.random().toString(36).slice(2, 10);

type Reg = {set: (k: string, h: unknown) => void};
const registry = (): Reg | null => (typeof CSS !== 'undefined' && 'highlights' in CSS && typeof (globalThis as {Highlight?: unknown}).Highlight === 'function' ? (CSS as unknown as {highlights: Reg}).highlights : null);
type HL = {add: (r: Range) => void; delete: (r: Range) => void};
let shared: {paint: (c: Color, r: Range) => void; heat: (c: Color, r: Range) => void; cool: (r: Range) => void; drop: (r: Range) => void} | null = null;
// one registry entry per colour for every panel's marks, and one more per colour for the mark being pointed at
function highlights() {
  const reg = registry();
  if (!reg) return null;
  if (!shared) {
    const make = (name: string) => { const h = new (globalThis as unknown as {Highlight: new () => HL}).Highlight(); reg.set(name, h); return h; };
    const all = Object.fromEntries(COLORS.map(c => [c, make(`pg-mark-${c}`)])) as Record<Color, HL>;
    const hot = Object.fromEntries(COLORS.map(c => [c, make(`pg-mark-${c}-hot`)])) as Record<Color, HL>;
    const cool = (r: Range) => { for (const c of COLORS) hot[c].delete(r); };
    shared = {paint: (c, r) => all[c].add(r), heat: (c, r) => hot[c].add(r), cool, drop: r => { cool(r); for (const c of COLORS) all[c].delete(r); }};
  }
  return shared;
}

// the text of an element as one squeezed string (no white space), with where each of its characters lives
function letters(el: Element) {
  const nodes: Text[] = [], offs: number[] = [];
  let text = '';
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {acceptNode: n => (n.parentElement?.closest('.p-marks, .p-hover-actions, .p-msg-actions, button, textarea') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)});
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    const s = n.data;
    for (let i = 0; i < s.length; i++) if (!/\s/.test(s[i])) { nodes.push(n); offs.push(i); text += s[i]; }
  }
  return {text, nodes, offs};
}
/** Scrolls to the words a message quoted, in the newest answer under `root` that holds them, and flashes them. False when no answer does. */
/** Brings the first of these messages that is on screen into view and marks it for a moment. ids: as the thread names its
 *  rows (data-mark). False when none of them is drawn (yet). */
export function jumpToMessage(root: Element | null | undefined, ids: string[]): boolean {
  const el = ids.map(id => root?.querySelector<HTMLElement>(`[data-mark="${CSS.escape(id)}"]`)).find(Boolean);
  if (!el) return false;
  el.scrollIntoView({block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  if ('highlights' in CSS) { const r = document.createRange(); r.selectNodeContents(el); CSS.highlights.set('pg-jump', new Highlight(r)); setTimeout(() => CSS.highlights.delete('pg-jump'), 2200); }
  return true;
}

export function jumpToQuote(root: Element | null | undefined, quote: string): boolean {
  if (!root) return false;
  // a quote that ran over several paragraphs is found by its first line
  const tries = [quote, quote.split('\n').find(l => l.trim().length > 12) ?? ''].filter(Boolean);
  for (const el of [...root.querySelectorAll('.p-msg-ai')].reverse()) for (const q of tries) {
    const r = rangeOf(el, q);
    if (!r) continue;
    const box = r.getBoundingClientRect(), scroller = el.closest<HTMLElement>('.p-thread');
    if (scroller) { const s = scroller.getBoundingClientRect(); scroller.scrollTo({top: scroller.scrollTop + box.top - s.top - s.height / 3, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'}); }
    else (r.startContainer.parentElement ?? el).scrollIntoView({block: 'center'});
    if ('highlights' in CSS) { CSS.highlights.set('pg-jump', new Highlight(r)); setTimeout(() => CSS.highlights.delete('pg-jump'), 2200); }
    return true;
  }
  return false;
}

function rangeOf(el: Element, quote: string, nth = 0): Range | null {
  const {text, nodes, offs} = letters(el), at = findQuote(text, quote, nth), len = quote.replace(/\s+/g, '').length;
  if (at < 0 || !len) return null;
  const r = document.createRange();
  r.setStart(nodes[at], offs[at]); r.setEnd(nodes[at + len - 1], offs[at + len - 1] + 1);
  return r;
}

type Spot = {x: number; y: number};

const ICON = 20, STEP = 24, SCROLLBAR = 16;
/** attr names the elements a mark can sit in (its value is the mark's `on`). Rendered as a child of the scrolling element.
 *  Each icon sits to the side of its line, never over the text: inside the right margin of a page (side "in"), or just
 *  past the right edge of a chat message (side "out"). Two marks on one line step down the margin. */
export function Marks({marks, onChange, attr, side = 'out'}: {marks: Mark[]; onChange: (m: Mark[]) => void; attr: string; side?: 'in' | 'out'}) {
  const layer = useRef<HTMLDivElement>(null);
  const [spots, setSpots] = useState<Record<string, Spot>>({});
  const [pick, setPick] = useState<{on: string; quote: string; nth: number; x: number; y: number} | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);  // the mark just made: its note opens for typing
  const [hot, setHot] = useState<string | null>(null);
  const ranges = useRef(new Map<string, Range>());
  const hotRef = useRef<string | null>(null); hotRef.current = hot;
  const lastSpots = useRef<Record<string, Spot>>({});
  const cur = useRef({marks, onChange}); cur.current = {marks, onChange};

  // find every mark's words again and place its icon; run when the marks change and whenever the area re-draws
  const place = () => {
    const root = layer.current?.parentElement, hl = highlights();
    if (!root) return;
    const box = root.getBoundingClientRect(), next: Record<string, Spot> = {};
    for (const r of ranges.current.values()) { hl?.drop(r); }
    ranges.current.clear();
    for (const m of cur.current.marks) {
      const el = root.querySelector(`[${attr}="${CSS.escape(m.on)}"]`);
      const r = el && rangeOf(el, m.quote, m.nth);
      const rects = r ? [...r.getClientRects()].filter(q => q.width > 0 && q.height > 0) : [];
      if (!r || !rects.length) continue;
      ranges.current.set(m.id, r); hl?.paint(colorOf(m), r);
      const last = rects[rects.length - 1], edge = el!.getBoundingClientRect().right;
      // (kept clear of the scroller's right edge, where an overlay scrollbar takes the clicks: in a narrow chat the icon sat under it)
      const x = Math.min(side === 'in' ? edge - ICON - 6 : edge + 4, box.left + root.clientLeft + root.clientWidth - ICON - SCROLLBAR);
      next[m.id] = {x: Math.round(x - box.left + root.scrollLeft - root.clientLeft), y: Math.round(last.top + (last.height - ICON) / 2 - box.top + root.scrollTop - root.clientTop)};
    }
    // marks that share a line step down the margin, so no icon sits on another
    const order = Object.keys(next).sort((a, b) => next[a].y - next[b].y || next[a].x - next[b].x);
    for (let i = 1; i < order.length; i++) { const p = next[order[i - 1]], q = next[order[i]]; if (Math.abs(q.x - p.x) < ICON && q.y < p.y + STEP) q.y = p.y + STEP; }
    // a note open for reading or typing keeps its place while its words are being re-drawn (a zoom, a streamed answer)
    const open = hotRef.current;
    if (open && !next[open] && lastSpots.current[open] && cur.current.marks.some(m => m.id === open)) next[open] = lastSpots.current[open];
    const again = open ? ranges.current.get(open) : null;
    if (again && open) hl?.heat(colorOf(cur.current.marks.find(m => m.id === open) ?? {}), again);
    lastSpots.current = next;
    setSpots(old => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
  };
  useLayoutEffect(place, [marks, attr, side]);
  useEffect(() => {
    const root = layer.current?.parentElement;
    if (!root) return;
    let frame = 0;
    const later = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; place(); }); };
    const mo = new MutationObserver(list => { if (list.some(m => !layer.current?.contains(m.target))) later(); });
    mo.observe(root, {childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style']});
    const ro = new ResizeObserver(later); ro.observe(root);
    return () => { mo.disconnect(); ro.disconnect(); cancelAnimationFrame(frame); const hl = highlights(); for (const r of ranges.current.values()) { hl?.drop(r); } ranges.current.clear(); };
  }, [attr]);
  // the mark being pointed at, or whose note is open, is painted stronger
  useEffect(() => {
    const hl = highlights(), r = hot ? ranges.current.get(hot) : null, m = cur.current.marks.find(x => x.id === hot);
    if (!hl || !r || !m) return;
    hl.heat(colorOf(m), r);
    return () => hl.cool(r);
  }, [hot, spots, marks]);

  // a selection inside one markable element offers "Add note" under its last line
  useEffect(() => {
    const read = () => {
      const root = layer.current?.parentElement, sel = getSelection();
      if (!root || !sel || sel.isCollapsed || !sel.rangeCount) return setPick(null);
      const r = sel.getRangeAt(0), from = (r.startContainer.nodeType === 1 ? r.startContainer as Element : r.startContainer.parentElement)?.closest(`[${attr}]`);
      const to = (r.endContainer.nodeType === 1 ? r.endContainer as Element : r.endContainer.parentElement)?.closest(`[${attr}]`);
      const quote = sel.toString().replace(/\s+/g, ' ').trim();
      if (!from || from !== to || !root.contains(from) || layer.current?.contains(r.startContainer) || !quote || quote.length > MAX_QUOTE) return setPick(null);
      const rects = [...r.getClientRects()].filter(q => q.width > 0 && q.height > 0), last = rects[rects.length - 1];
      if (!last) return setPick(null);
      // which occurrence this is: the squeezed letters of the element that come before the selection's start
      // which occurrence this is: how many of the element's own letters (the ones a mark can cover) come before the selection
      const {text, nodes, offs} = letters(from);
      let lead = nodes.findIndex((n, i) => r.comparePoint(n, offs[i]) >= 0);
      if (lead < 0) lead = text.length;
      const nth = occurrence(text, quote, lead);
      if (findQuote(text, quote, nth) < 0) return setPick(null);  // it takes in something a mark cannot cover (a button's label, another control)
      const box = root.getBoundingClientRect();
      setPick({on: from.getAttribute(attr)!, quote, nth,
        x: Math.round(Math.min(Math.max(last.left + last.width / 2 - box.left, 52), box.width - 52) + root.scrollLeft), y: Math.round(last.bottom - box.top + root.scrollTop + 6)});
    };
    let t = 0;
    const soon = () => { clearTimeout(t); t = window.setTimeout(read, 120); };
    document.addEventListener('selectionchange', soon);
    return () => { document.removeEventListener('selectionchange', soon); clearTimeout(t); };
  }, [attr]);

  const add = () => {
    if (!pick) return;
    const m: Mark = {id: newId(), on: pick.on, quote: pick.quote, ...(pick.nth && {nth: pick.nth}), note: '', at: Date.now(), color: lastColor()};
    getSelection()?.removeAllRanges(); setPick(null); setFresh(m.id);
    onChange(withMark(marks, m));
  };
  const width = layer.current?.parentElement?.clientWidth ?? 600;
  return (
    <div ref={layer} className="p-marks">
      {marks.map(m => spots[m.id] && (
        <NoteIcon key={m.id} note={m.note} quote={m.quote} color={colorOf(m)} onColor={c => cur.current.onChange(withColor(cur.current.marks, m.id, c))} startOpen={fresh === m.id} flip={spots[m.id].x > Math.min(width - 280, width / 2)}
          style={{left: spots[m.id].x, top: spots[m.id].y}} onHot={on => setHot(h => (on ? m.id : h === m.id ? null : h))}
          onSave={note => { if (fresh === m.id) setFresh(null); if (note !== m.note) cur.current.onChange(withNote(cur.current.marks, m.id, note)); }}
          onDelete={() => cur.current.onChange(withoutMark(cur.current.marks, m.id))} />
      ))}
      {pick && <button type="button" className="p-mark-add" style={{left: pick.x, top: pick.y}} onMouseDown={e => e.preventDefault()} onClick={add}><PencilSquareIcon />Add note</button>}
    </div>
  );
}

/** The note icon and its popover. Pointing at the icon shows the note and leaving hides it; a click opens it for typing,
 *  and it stays until Done, Escape or a click elsewhere. */
export function NoteIcon({note, quote, color = 'yellow', onColor, style, flip, startOpen, onSave, onDelete, onHot}: {note: string; quote?: string; color?: Color; onColor?: (c: Color) => void; style?: CSSProperties; flip?: boolean; startOpen?: boolean;
  onSave: (note: string) => void; onDelete: () => void; onHot?: (on: boolean) => void}) {
  const [mode, setMode] = useState<'shut' | 'peek' | 'edit'>(startOpen ? 'edit' : 'shut');
  const [draft, setDraft] = useState(note);
  const box = useRef<HTMLSpanElement>(null), timer = useRef(0), live = useRef({draft, mode, onSave}); live.current = {draft, mode, onSave};
  useEffect(() => { if (mode !== 'edit') setDraft(note); }, [note, mode]);
  useEffect(() => { onHot?.(mode !== 'shut'); }, [mode]);
  useEffect(() => () => { clearTimeout(timer.current); onHot?.(false); if (live.current.mode === 'edit') live.current.onSave(live.current.draft.trim()); }, []);
  const shut = () => { if (live.current.mode === 'edit') onSave(live.current.draft.trim()); setMode('shut'); };
  // open for typing: a press anywhere else saves and closes it
  useEffect(() => {
    if (mode !== 'edit') return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) shut(); };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [mode]);
  const peek = () => { clearTimeout(timer.current); if (mode === 'shut') timer.current = window.setTimeout(() => setMode(m => (m === 'shut' ? 'peek' : m)), 120); };
  const leave = () => { clearTimeout(timer.current); if (mode === 'peek') timer.current = window.setTimeout(() => setMode(m => (m === 'peek' ? 'shut' : m)), 180); };
  const label = note ? `Note: ${note.slice(0, 80)}` : 'Highlight with no note yet';
  const swatches = onColor && <span className="p-mark-colors" role="radiogroup" aria-label="Highlight colour">
    {COLORS.map(c => <button key={c} type="button" role="radio" aria-checked={c === color} aria-label={c} data-color={c} className="p-mark-swatch" onClick={() => onColor(c)} />)}
  </span>;
  return (
    <span ref={box} className="p-mark" data-color={color} style={style} data-open={mode !== 'shut' || undefined} data-empty={!note || undefined} onPointerEnter={peek} onPointerLeave={leave}>
      <button type="button" className="p-mark-icon" aria-label={label} aria-expanded={mode !== 'shut'} onClick={() => { clearTimeout(timer.current); setMode(m => (m === 'edit' ? 'shut' : 'edit')); if (mode === 'edit') onSave(draft.trim()); }}
        onFocus={e => { if (e.currentTarget.matches(':focus-visible')) peek(); }} onBlur={leave}><ChatBubbleBottomCenterTextIcon /></button>
      {mode !== 'shut' && (
        <span className="p-mark-pop" role={mode === 'edit' ? 'dialog' : 'group'} aria-label="Note" data-peek={mode === 'peek' || undefined} data-flip={flip || undefined}
          onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(); box.current?.querySelector('button')?.focus(); } }}>
          {mode === 'edit' ? <>
            {quote && <span className="p-mark-quote p-trunc">{quote}</span>}
            <textarea className="p-mark-text" autoFocus rows={3} maxLength={MAX_NOTE} placeholder="Write a note" aria-label="Note text" value={draft} onChange={e => setDraft(e.target.value)}
              onFocus={e => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
              onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); shut(); } }} />
            {swatches}
            <span className="p-mark-row">
              <button type="button" className="p-btn p-btn-sm p-btn-danger" onClick={onDelete}>Remove</button>
              <button type="button" className="p-btn p-btn-sm" onClick={shut}>Done</button>
            </span>
          </> : <>
            <span className="p-mark-note">{note || 'No note yet.'}</span>
            <span className="p-mark-acts">
              <button type="button" className="p-icon-btn" aria-label="Edit note" data-tip="Edit" onClick={() => { clearTimeout(timer.current); setMode('edit'); }}><PencilSquareIcon /></button>
              <button type="button" className="p-icon-btn" aria-label="Delete note" data-tip="Delete" onClick={onDelete}><TrashIcon /></button>
            </span>
          </>}
        </span>
      )}
    </span>
  );
}
