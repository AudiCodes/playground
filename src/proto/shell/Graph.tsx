// The Graph page: everything the memory extractor has saved. It leads with the ideas themselves as a list you can read
// (name and statement, under the test or whiteboard they came from, newest first), and beside it the picture: a dot is
// an idea, an arrow runs from a premise to what it leads to, colour is where it came from. The picture can be put away.
// The list and the picture are one selection: an idea picked in either is marked in both and opens the same card.
// The filter shows what came from one whiteboard or test, or one or several subjects (fields of knowledge that cut
// across whiteboards) together, coloured by subject. What is showing, or a set of ideas picked by hand, can be acted on:
// a test on exactly those ideas, a chat on how they connect. Beside the picture is a short list of bridges, the ideas
// that link two subjects.
// The rules for what is shown are in graphView.ts, what the actions hand over in graphActs.ts, the positions in
// graphLayout.ts and the frame in graphDraw.ts; this file is the list, the card, the filter, and pan and zoom.
import {useEffect, useMemo, useRef, useState} from 'react';
import {useMutation} from 'convex/react';
import {api} from '../../../convex/_generated/api';
import {openLessonForIdea} from './lesson/store';
import {XMarkIcon, PlusIcon, MinusIcon, ArrowsPointingInIcon, Squares2X2Icon, ChatBubbleLeftRightIcon, CheckIcon} from '@heroicons/react/24/outline';
import {bridgesOf, fieldsIn, filtersOf, listOf, onlyFields, SLOTS, SUBJECTS, subjectLine, subjectsLabel, toggleField, viewOf, type Field, type FilterGroup, type GraphData, type Place, type Seen, yoursLine} from './graphView';
import {connectAsk, targetOf, type GraphAsk} from './graphActs';
import {fit, layout, nodeAt, reveal, zoomAt, type View} from './graphLayout';
import {draw, sceneOf, type Ink} from './graphDraw';
import './graph.css';

const PIC_KEY = 'pg.graph.picture';  // '0' once the learner has put the picture away

// the canvas cannot read CSS variables by itself: the theme's colours are looked up on the stage and handed to the frame
function inkOf(el: Element): Ink {
  const css = getComputedStyle(el), v = (name: string) => css.getPropertyValue(name).trim();
  return {bg: v('--bg'), text: v('--text'), muted: v('--muted'), faint: v('--faint-ui'), series: Array.from({length: SLOTS}, (_, i) => v(`--g-${i + 1}`))};
}

/** The backfill that sorts ideas into subjects, as the page shows it. left: ideas with no subject yet, of total. */
export type Sorting = {running: boolean; left: number; total: number; error?: string; start: () => void};

const BRIDGES = 8;  // the list beside the picture is short: the most linked bridges

// The filter: one button and a list under it. Subjects first, by size, each a tick box, so several can show together;
// then where things were learned, of which one shows at a time.
function Filter({groups, only, label, onOnly}: {groups: FilterGroup[]; only?: string; label: string; onOnly: (only?: string) => void}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null), btn = useRef<HTMLButtonElement>(null);
  const chosen = fieldsIn(only);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [open]);
  const shut = () => { setOpen(false); btn.current?.focus(); };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(); return; }
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role^=menuitem]')], i = items.indexOf(document.activeElement as HTMLElement);
    const to = {ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1}[e.key];
    if (to === undefined) return;
    e.preventDefault(); items[(to + items.length) % items.length]?.focus();
  };
  return (
    <div className="g-filter" ref={box}>
      <button ref={btn} className="u-input u-select g-filter-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`Show: ${label}`} onClick={() => setOpen(!open)}><span className="p-trunc">{label}</span></button>
      {open && <div className="p-pop g-filter-pop" role="menu" aria-label="Show" onKeyDown={key}>
        <button role="menuitemradio" aria-checked={!only} className="p-menu-item" autoFocus onClick={() => { onOnly(undefined); shut(); }}><span className="g-filter-name">Everything</span></button>
        {groups.map(g => <div key={g.label} role="group" aria-label={g.label}>
          <div className="p-menu-label">{g.label}{g.label === SUBJECTS && <span> · choose one or several</span>}</div>
          {g.options.map(o => g.label === SUBJECTS
            ? <button key={o.id} role="menuitemcheckbox" aria-checked={chosen.includes(o.id.slice(2))} className="p-menu-item" onClick={() => onOnly(toggleField(only, o.id.slice(2)))}>
                <i className="g-tick" style={{'--g': `var(--g-${(o.slot ?? 0) + 1})`} as React.CSSProperties} aria-hidden="true">{chosen.includes(o.id.slice(2)) && <CheckIcon />}</i>
                <span className="g-filter-name p-trunc">{o.title}</span><span className="g-filter-n">{o.count}</span>
              </button>
            : <button key={o.id} role="menuitemradio" aria-checked={only === o.id} className="p-menu-item" onClick={() => { onOnly(o.id); shut(); }}>
                <span className="g-filter-name p-trunc">{o.title}</span><span className="g-filter-n">{o.count}</span>
              </button>)}
        </div>)}
      </div>}
    </div>
  );
}

// One subject showing: its name can be changed, and it can be folded into another. Renaming onto a name another
// subject has is the same fold, which the server does (convex/memory/sorter.ts).
function SubjectTools({field, others, onRename, onMerge}: {field: Field; others: Field[]; onRename: (name: string) => Promise<unknown>; onMerge: (into: string) => Promise<unknown>}) {
  const [mode, setMode] = useState<'rename' | 'merge' | null>(null);
  const [name, setName] = useState(field.name), [into, setInto] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  useEffect(() => { setMode(null); setName(field.name); setInto(''); setErr(''); }, [field.id, field.name]);
  const run = (f: () => Promise<unknown>) => { setBusy(true); setErr(''); f().then(() => setMode(null), e => setErr(e instanceof Error ? e.message : 'That did not work. Try again.')).finally(() => setBusy(false)); };
  if (mode === 'rename') return (
    <form className="g-tools-form" onSubmit={e => { e.preventDefault(); if (name.trim() && name.trim() !== field.name) run(() => onRename(name)); else setMode(null); }}>
      <input className="u-input" aria-label="Subject name" value={name} maxLength={40} autoFocus onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setMode(null); } }} />
      <button className="p-btn" type="submit" disabled={busy || !name.trim()}>Save</button>
      <button className="p-btn p-btn-quiet" type="button" onClick={() => setMode(null)}>Cancel</button>
      {err && <span className="g-bar-err" role="alert">{err}</span>}
    </form>
  );
  if (mode === 'merge') return (
    <form className="g-tools-form" onSubmit={e => { e.preventDefault(); if (into) run(() => onMerge(into)); }}>
      <label htmlFor="g-merge-into">Merge {field.name} into</label>
      <select id="g-merge-into" className="u-input u-select" value={into} autoFocus onChange={e => setInto(e.target.value)}>
        <option value="">Choose a subject</option>
        {others.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
      <button className="p-btn" type="submit" disabled={busy || !into}>Merge</button>
      <button className="p-btn p-btn-quiet" type="button" onClick={() => setMode(null)}>Cancel</button>
      {err && <span className="g-bar-err" role="alert">{err}</span>}
    </form>
  );
  return <>
    <button className="p-btn p-btn-quiet" onClick={() => setMode('rename')}>Rename</button>
    {others.length > 0 && <button className="p-btn p-btn-quiet" onClick={() => setMode('merge')}>Merge into…</button>}
  </>;
}

// what the ring and the filled dot mean, said once on the idea's card
const HOLD = {seen: 'Seen. The tutor covered this; you have not used it yet. Explain it back or highlight it and it becomes yours.', yours: 'Yours. You explained it, highlighted it, or answered it in your own words or on two different days.'} as const;

/** "Stop bringing this back" on an idea, and "Bring it back" to undo it: no check asks a retired idea. */
function Retire({id, retired}: {id: string; retired: boolean}) {
  const retire = useMutation(api.checks.retire);
  return retired
    ? <p className="g-card-retired">Checks no longer ask about this. <button type="button" className="p-btn p-btn-sm" onClick={() => void retire({nodeId: id, on: false})}>Bring it back</button></p>
    : <button type="button" className="p-btn p-btn-sm p-btn-quiet g-card-retire" data-tip="No check will ask about this idea" onClick={() => void retire({nodeId: id, on: true})}>Stop bringing this back</button>;
}

function Card({node, fields, hrefOf, open, onClose, onField, picked, onPick}: {node: Seen; fields: Field[]; hrefOf: (p: Place) => string; open: (p: Place, ideaId?: string) => void; onClose: () => void;
  onField: (id: string) => void; picked: boolean; onPick: () => void}) {
  const mine = fields.filter(f => node.fields?.includes(f.id));
  return (
    <aside className="g-card" aria-label={node.name}>
      <button className="p-icon-btn g-card-x" aria-label="Close" onClick={onClose}><XMarkIcon /></button>
      <h2>{node.name}</h2>
      <p className="g-card-say">{node.statement}</p>
      {node.hold && <p className="g-card-hold" data-hold={node.hold}>{HOLD[node.hold]}</p>}
      {(node.facts || node.back) && <p className="g-card-facts">{[node.facts, node.back && 'Coming back: your last answer on it was a miss.'].filter(Boolean).join('. ').replace(/\.\.$/, '.')}</p>}
      <Retire id={node.id} retired={!!node.retired} />
      {mine.length > 0 && <>
        <h3>{mine.length === 1 ? 'Subject' : 'Subjects'}</h3>
        <ul className="g-card-fields">{mine.map(f => <li key={f.id}><button className="g-chip" data-tip={`Show everything in ${f.name}`} onClick={() => onField(f.id)}>{f.name}</button></li>)}</ul>
      </>}
      {node.aliases.length > 0 && <>
        <h3>Also called</h3>
        <ul className="g-card-alias">{node.aliases.map(a => <li key={a}>{a}</li>)}</ul>
      </>}
      <h3>Where it came up</h3>
      {node.sessions.length
        ? <ul className="g-card-from">{node.sessions.map(p => <li key={p.id}>
            <a href={hrefOf(p)} onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); open(p, node.id); }}>
              <Squares2X2Icon aria-hidden="true" /><span className="p-trunc">{p.test ? `${p.test.title}: ${p.title}` : p.title}</span>
            </a></li>)}</ul>
        : <p className="g-card-none">The whiteboard it came from was deleted.</p>}
      <div className="g-card-acts">
        {node.sessions.length > 0 && <button className="p-btn" onClick={() => open(node.sessions[0], node.id)}>Open where I learned it</button>}
        {node.sessions.length > 0 && !node.retired && <button className="p-btn p-btn-quiet" data-tip="A short lesson on this idea, beside the source it came from" onClick={() => void openLessonForIdea(node.id)}>A lesson on this</button>}
        <button className="p-btn p-btn-quiet" aria-pressed={picked} data-tip="Pick several ideas, then test yourself on them or ask how they connect" onClick={onPick}>{picked ? 'Remove from picked' : 'Pick this idea'}</button>
      </div>
    </aside>
  );
}

/** open: a whiteboard, at the message the idea came from when one is given. onAsk: a chat opened on a set of ideas, one
 *  that makes a test or one that explains. sort: the backfill, when the app can run it. onRename answers with the id the
 *  subject has afterwards (another's, when the new name was already taken and the two became one). */
export function GraphPage({data, places, only, onOnly, hrefOf, open, onAsk, sort, onRename, onMerge}: {
  data: GraphData | undefined; places: Place[]; only?: string; onOnly: (only?: string) => void; hrefOf: (p: Place) => string; open: (p: Place, ideaId?: string) => void;
  onAsk?: (kind: 'test' | 'chat', ask: GraphAsk) => void; sort?: Sorting;
  onRename?: (id: string, name: string) => Promise<{id: string}>; onMerge?: (from: string, into: string) => Promise<unknown>;
}) {
  const seen = useMemo(() => data ? viewOf(data, places, only) : null, [data, places, only]);
  const filters = useMemo(() => data ? filtersOf(data, places) : [], [data, places]);
  // positions depend only on which nodes, clusters and links there are, so a renamed whiteboard does not move anything
  const shape = seen ? JSON.stringify([seen.nodes.map(n => [n.id, n.cluster]), seen.edges.map(e => [e.from, e.to])]) : '';
  const lay = useMemo(() => seen ? layout(seen.nodes.map(n => ({id: n.id, cluster: n.cluster})), seen.edges) : null, [shape]);
  const scene = useMemo(() => seen && lay ? sceneOf(seen, lay) : null, [seen, lay]);

  const [query, setQuery] = useState('');
  const groups = useMemo(() => seen ? listOf(seen, query) : [], [seen, query]);
  const keep = useMemo(() => query.trim() ? new Set(groups.flatMap(g => g.ideas.map(n => n.id))) : null, [groups, query]);
  const [picture, setPicture] = useState(() => localStorage.getItem(PIC_KEY) !== '0');
  const togglePicture = () => { localStorage.setItem(PIC_KEY, picture ? '0' : '1'); setPicture(!picture); };

  const [picked, setPicked] = useState<string | null>(null);
  const card = picked ? seen?.nodes.find(n => n.id === picked) : undefined;
  useEffect(() => { if (picked && seen && !card) setPicked(null); }, [picked, seen, card]);
  // ideas picked by hand, to act on together: from the card, or with Shift, Cmd or Ctrl held on a row or a dot.
  // They belong to what is showing, so a change of filter lets them go.
  const [picks, setPicks] = useState<Set<string>>(() => new Set());
  const togglePick = (id: string) => setPicks(s => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  useEffect(() => setPicks(s => s.size ? new Set() : s), [only]);
  const chosen = fieldsIn(only), fields = data?.fields ?? [];
  const bridges = useMemo(() => data && seen ? bridgesOf(data, seen, only) : [], [data, seen, only]);

  const wrap = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), list = useRef<HTMLDivElement>(null);
  const view = useRef<View>({x: 0, y: 0, z: 1}), size = useRef({w: 0, h: 0}), lit = useRef<string | null>(null);
  const ink = useRef<Ink | null>(null), frame = useRef(0), fitted = useRef<string | null>(null), widths = useRef(new Map<string, number>());
  // (the fit is keyed on the filter and on whether there is anything yet, so a graph that fills while the page is open is brought into view)
  const now = useRef({scene, picked, keep, picks, only: ''}); now.current = {scene, picked, keep, picks, only: `${only ?? ''}|${scene?.lay.nodes.length ? 1 : 0}`};

  const paint = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const c = canvas.current, g = c?.getContext('2d'), {w, h} = size.current, s = now.current.scene;
      if (!c || !g || !w || !h) return;
      const dpr = window.devicePixelRatio || 1;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(g, w, h, s, view.current, {picked: now.current.picked, lit: lit.current, keep: now.current.keep, picks: now.current.picks, fitZ: s ? fit(s.lay.box, w, h).z : 1, widths: widths.current}, ink.current ??= inkOf(wrap.current!));
    });
  };
  const refit = () => { const {w, h} = size.current, box = now.current.scene?.lay.box; if (box && w && h) view.current = fit(box, w, h); paint(); };
  // the view is fitted when the page opens and when the filter changes, and otherwise left where the learner put it
  const settle = () => {
    if (now.current.scene && size.current.w && fitted.current !== now.current.only) { fitted.current = now.current.only; refit(); } else paint();
  };
  const zoom = (by: number, sx = size.current.w / 2, sy = size.current.h / 2) => { view.current = zoomAt(view.current, sx, sy, by); paint(); };
  const light = (id: string | null) => { if (lit.current !== id) { lit.current = id; paint(); } };
  // picked in the list: the picture is moved only if the dot is out of sight
  const pick = (id: string) => {
    const n = now.current.scene?.at.get(id), {w, h} = size.current;
    if (n && w && h && picked !== id) view.current = reveal(view.current, n, w, h);
    setPicked(picked === id ? null : id);
  };
  // closing the card from inside it hands the keyboard back to the idea's row, or to the picture, instead of dropping it on the page
  const close = () => {
    const row = picked ? list.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(picked)}"]`) : null;
    if (document.activeElement?.closest('.g-card')) (row ?? canvas.current)?.focus();
    setPicked(null);
  };

  useEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => {
      size.current = {w: el.clientWidth, h: el.clientHeight};
      settle();
    });
    ro.observe(el);
    // the theme is an attribute on the root: when it changes, the frame is drawn again in the new colours
    const mo = new MutationObserver(() => { ink.current = null; paint(); });
    mo.observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme', 'class', 'style']});
    return () => { ro.disconnect(); mo.disconnect(); cancelAnimationFrame(frame.current); };
  }, []);
  useEffect(settle, [scene, picked, only, keep, picks]);
  // names are measured once and kept; a width measured before the typeface arrived is thrown away when it does
  useEffect(() => { let on = true; document.fonts.ready.then(() => { if (on) { widths.current.clear(); paint(); } }); return () => { on = false; }; }, []);
  // a row that a search removes never hears the pointer leave it, so the idea it lit is let go here
  useEffect(() => { if (lit.current && keep && !keep.has(lit.current)) light(null); }, [keep]);
  // picked on the picture: its row is brought into view in the list
  useEffect(() => { if (picked) list.current?.querySelector(`[data-id="${CSS.escape(picked)}"]`)?.scrollIntoView({block: 'nearest'}); }, [picked]);

  useEffect(() => {
    const el = canvas.current!;
    const pts = new Map<number, {x: number; y: number}>();
    let moved = 0, spread = 0;
    const at = (e: {clientX: number; clientY: number}) => { const b = el.getBoundingClientRect(); return {x: e.clientX - b.left, y: e.clientY - b.top}; };
    const hover = (id: string | null) => { el.style.cursor = id ? 'pointer' : ''; light(id); };
    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId); pts.set(e.pointerId, at(e));
      if (pts.size === 1) moved = 0;
      if (pts.size === 2) { const [a, b] = [...pts.values()]; spread = Math.hypot(a.x - b.x, a.y - b.y); moved = 99; }
    };
    const move = (e: PointerEvent) => {
      const p = at(e), was = pts.get(e.pointerId), s = now.current.scene;
      if (!was) { hover(s ? nodeAt(s.lay.nodes, view.current, p.x, p.y)?.id ?? null : null); return; }
      pts.set(e.pointerId, p);
      if (pts.size === 1) {
        moved += Math.abs(p.x - was.x) + Math.abs(p.y - was.y);
        view.current = {...view.current, x: view.current.x + p.x - was.x, y: view.current.y + p.y - was.y};
      } else if (pts.size === 2) {
        const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (spread > 0 && d > 0) view.current = zoomAt(view.current, (a.x + b.x) / 2, (a.y + b.y) / 2, d / spread);
        spread = d;
      }
      paint();
    };
    const up = (e: PointerEvent) => {
      if (!pts.delete(e.pointerId)) return;
      const s = now.current.scene, p = at(e);
      if (e.type !== 'pointerup' || pts.size || moved >= 5 || !s) return;
      const id = nodeAt(s.lay.nodes, view.current, p.x, p.y, e.pointerType === 'touch' ? 22 : 12)?.id ?? null;
      if (id && (e.shiftKey || e.metaKey || e.ctrlKey)) togglePick(id); else setPicked(id);
    };
    // not passive: the page must not scroll or pinch-zoom while the graph does
    const wheel = (e: WheelEvent) => { e.preventDefault(); const p = at(e); zoom(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 16 : 1) * (e.ctrlKey ? 0.01 : 0.0018)), p.x, p.y); };  // deltaMode 1: lines, not pixels
    const leave = () => hover(null);
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', leave); el.addEventListener('wheel', wheel, {passive: false});
    return () => {
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      el.removeEventListener('pointerleave', leave); el.removeEventListener('wheel', wheel);
    };
  }, []);

  const key = (e: React.KeyboardEvent) => {
    const pan = ({ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60]} as Record<string, number[]>)[e.key];
    if (pan) { view.current = {...view.current, x: view.current.x + pan[0], y: view.current.y + pan[1]}; paint(); }
    else if (e.key === '+' || e.key === '=') zoom(1.25);
    else if (e.key === '-') zoom(0.8);
    else if (e.key === '0') refit();
    else if (e.key === 'Escape' && picked) close();
    else return;
    e.preventDefault();
  };

  const count = seen?.nodes.length ?? 0, links = seen?.edges.length ?? 0, found = keep?.size ?? count;
  const onlyTitle = only && (chosen.length ? (data && subjectsLabel(data, only)) || undefined : only.startsWith('b:') ? places.find(p => `b:${p.id}` === only)?.title : places.find(p => p.test && `s:${p.test.id}` === only)?.test?.title);
  const filterLabel = !only ? 'Everything' : filters.flatMap(g => g.options).find(o => o.id === only)?.title ?? onlyTitle ?? (chosen.length ? 'A subject' : 'This whiteboard');
  const target = data && seen ? targetOf(data, seen, {only, title: onlyTitle, query, keep, picks}) : null;
  const oneField = chosen.length === 1 ? fields.find(f => f.id === chosen[0]) : undefined;
  const sorting = sort && (sort.running || sort.left > 0 || sort.error) ? sort : undefined;
  // a subject that was folded into another takes its place in the filter
  const swap = (from: string, into: string) => { if (from !== into) onOnly(onlyFields([...new Set(chosen.map(f => f === from ? into : f))])); };
  return (
    <div className="g-page">
      <div className="g-head">
        <h1>Graph</h1>
        {count > 0 && <span className="g-count">{keep ? `${found} of ${count} idea${count === 1 ? '' : 's'}` : chosen.length ? subjectLine(data!, seen!, only) : `${count} idea${count === 1 ? '' : 's'}${links > 0 ? `, ${links} link${links === 1 ? '' : 's'}` : ''}`}</span>}
        <div className="g-head-end">
          {count > 0 && <input className="u-input g-search" type="search" aria-label="Search ideas" placeholder="Search ideas" value={query} onChange={e => setQuery(e.target.value)} />}
          {(filters.length > 0 || only) && <Filter groups={filters} only={only} label={filterLabel} onOnly={onOnly} />}
          {count > 0 && <button className="p-btn" onClick={togglePicture}>{picture ? 'Hide graph' : 'Show graph'}</button>}
        </div>
      </div>
      {(target || oneField || sorting) && <div className="g-bar">
        {target && onAsk && <div className="g-acts" role="group" aria-label={`With ${target.what}`}>
          {picks.size > 0 && <span className="g-acts-what">{target.what}</span>}
          <button className="p-btn" disabled={target.ideas.length < 2} onClick={() => onAsk('chat', connectAsk(target, seen!.edges))}><ChatBubbleLeftRightIcon aria-hidden="true" />Explain how these connect</button>
          {picks.size > 0 && <button className="p-btn p-btn-quiet" onClick={() => setPicks(new Set())}>Clear picked</button>}
        </div>}
        {oneField && onRename && onMerge && !picks.size && <div className="g-acts">
          <SubjectTools field={oneField} others={fields.filter(f => f.id !== oneField.id)}
            onRename={name => onRename(oneField.id, name).then(r => swap(oneField.id, r.id))} onMerge={into => onMerge(oneField.id, into).then(() => swap(oneField.id, into))} />
        </div>}
        {sorting && <div className="g-sort">
          {sorting.running
            ? <div role="status" className="g-sort-run"><span>Sorting your ideas into subjects</span><progress value={sorting.total - sorting.left} max={Math.max(1, sorting.total)} /><span className="g-sort-n">{sorting.total - sorting.left} of {sorting.total}</span></div>
            : <>
                {sorting.error ? <span className="g-bar-err" role="alert">{sorting.error}</span> : <span className="g-sort-n">{sorting.left} idea{sorting.left === 1 ? '' : 's'} not in a subject yet</span>}
                <button className="p-btn" onClick={sorting.start}>Sort my ideas into subjects</button>
              </>}
        </div>}
      </div>}
      <div className="g-body" onKeyDown={e => { if (e.key === 'Escape' && picked && !e.defaultPrevented) { e.preventDefault(); close(); } }} data-picture={picture && count > 0 ? '' : undefined} data-card={card ? '' : undefined}>
        {count > 0 && <div className="g-side"><div className="g-list" ref={list}>
          {groups.map(g => <section key={g.cluster?.id ?? ''} aria-label={g.cluster?.title ?? 'From deleted whiteboards'}>
            <h2 className="g-group">
              <i style={g.cluster && {background: `var(--g-${g.cluster.slot + 1})`}} aria-hidden="true" />
              <span className="p-trunc">{g.cluster?.title ?? 'From deleted whiteboards'}</span>
              <span className="g-group-n" data-tip="Yours: ideas you explained, highlighted or got right. The rest you have only seen.">{yoursLine(g.ideas)}</span>
            </h2>
            <ul>{g.ideas.map(n => <li key={n.id}>
              <button className="g-idea" data-id={n.id} data-hold={n.hold} data-retired={n.retired || undefined} aria-pressed={picked === n.id} data-picked={picks.has(n.id) || undefined} onClick={e => e.shiftKey || e.metaKey || e.ctrlKey ? togglePick(n.id) : pick(n.id)}
                onPointerEnter={() => light(n.id)} onPointerLeave={() => light(null)} onFocus={() => light(n.id)} onBlur={() => light(null)}>
                <span className="g-idea-name">{n.name}{n.hold === 'seen' && <span className="p-sr"> (seen, not yours yet)</span>}{picks.has(n.id) && <span className="g-idea-picked"> · picked</span>}</span>
                {n.statement && <span className="g-idea-say">{n.statement}</span>}
              </button>
            </li>)}</ul>
          </section>)}
          {!groups.length && <p className="g-list-none">No ideas match “{query.trim()}”.</p>}
        </div>
          {bridges.length > 0 && <details className="g-bridges" open>
            <summary>Bridges<span className="g-bridges-n">{bridges.length}</span></summary>
            <p>Ideas that link two subjects</p>
            <ul>{bridges.slice(0, BRIDGES).map(b => <li key={b.id}>
              <button className="g-bridge" aria-pressed={picked === b.id} onClick={() => pick(b.id)} onPointerEnter={() => light(b.id)} onPointerLeave={() => light(null)} onFocus={() => light(b.id)} onBlur={() => light(null)}>
                <span className="g-bridge-name p-trunc">{b.name}</span>
                <span className="g-bridge-of p-trunc">{b.between[0].name} and {b.between[1].name}</span>
              </button>
            </li>)}</ul>
          </details>}
        </div>}
        <div className="g-stage" ref={wrap}>
          <canvas ref={canvas} className="g-canvas" tabIndex={0} role="img" onKeyDown={key}
            aria-label={count ? `${count} ideas from ${seen!.clusters.length} ${chosen.length ? 'subjects' : 'whiteboards and tests'}, drawn as linked dots. The same ideas are in the list. Drag to move, scroll to zoom, click a dot to read it.` : 'The graph is empty'} />
          {count > 0 && <div className="g-tools">
            <button className="p-icon-btn" aria-label="Zoom in" data-tip="Zoom in" onClick={() => zoom(1.25)}><PlusIcon /></button>
            <button className="p-icon-btn" aria-label="Zoom out" data-tip="Zoom out" onClick={() => zoom(0.8)}><MinusIcon /></button>
            <button className="p-icon-btn" aria-label="Fit everything" data-tip="Fit everything" onClick={refit}><ArrowsPointingInIcon /></button>
          </div>}
        </div>
        {data && !count && <div className="g-empty">
          {only ? <>
            <h2>{chosen.length ? `No ideas in ${onlyTitle ?? 'this subject'} yet` : `No ideas from ${onlyTitle ?? 'this one'} yet`}</h2>
            <p>{chosen.length ? 'Ideas are sorted into subjects as they are saved.' : 'They are saved after you study there.'}</p>
            <button className="p-btn" onClick={() => onOnly(undefined)}>Show everything</button>
          </> : <>
            <h2>Nothing here yet</h2>
            <p>Ideas from your whiteboards and tests are saved here as you study.</p>
          </>}
        </div>}
        {card && <Card node={card} fields={fields} hrefOf={hrefOf} open={open} onClose={close} onField={id => onOnly(onlyFields([id]))} picked={picks.has(card.id)} onPick={() => togglePick(card.id)} />}
      </div>
    </div>
  );
}
