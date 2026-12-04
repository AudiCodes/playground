// A main session's Map (map.ts) as a panel beside its chat: the goal, how much is left, and the outline, where the line
// that is next is marked. Each line reads at three levels: its title, what the learner will learn, and why it is here.
// The map describes and the chat edits: on the map a line is finished by pressing its circle (again to undo), cut, and
// dragged to another place; adding a line, renaming one and changing what it holds are asked for in the planning chat. Each change
// here is one small edit kept by the backend (convex/maps.ts), drawn at once and settled when the backend answers.
// Pressing a line opens its channel.
import {useEffect, useMemo, useRef, useState} from 'react';
import {flushSync} from 'react-dom';
import {useMutation, useQuery} from 'convex/react';
import {ArrowUturnLeftIcon, ChatBubbleLeftIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, ClipboardDocumentIcon, MapIcon, WrenchScrewdriverIcon, XMarkIcon} from '@heroicons/react/24/outline';
import {api} from '../../../convex/_generated/api';
import type {Id} from '../../../convex/_generated/dataModel';
import {countering, cutLines, edit, inFull, offerLevel, isRough, kindOf, leftLine, minsWords, stepsOf, subMap, toText, upNext, walk, waylines, whyOf, MAX, type Edit, type LearnMap, type MapNode, type Origin} from './map';
import type {LinkKind} from './links';
import {IdeasTab, LineLearn, LineReading} from './MapIdeas';
import {LessonButton, MarksHelp} from './IdeaParts';
import {TestsTab, useTestCount, useTestsTab} from './TestsTab';
import {lineIdeas, memoryOf} from './ideas';
import {linesWanting} from './lineIdeas';
import {useLineIdeas} from './memory';
import './map.css';

const KIND: Record<LinkKind, string> = {video: 'Video', paper: 'Paper', post: 'Post', page: 'Page'};
const ORIGIN: Record<Origin, string> = {primary: 'Primary', review: 'Review', vendor: 'Vendor', commentary: 'Commentary'};

export function useMap(boardId: string | undefined) {
  return useQuery(api.maps.get, boardId ? {boardId: boardId as Id<'whiteboards'>} : 'skip');
}

/** One line of text edited in place: Enter keeps it, Escape or an empty line leaves it as it was. */
function InPlace({value, label, max, onDone, className, placeholder}: {value: string; label: string; max: number; onDone: (text: string | null) => void; className?: string; placeholder?: string}) {
  return <input className={`p-map-edit ${className ?? ''}`} aria-label={label} placeholder={placeholder} defaultValue={value} maxLength={max} autoFocus onFocus={e => e.currentTarget.select()}
    onBlur={e => onDone(e.currentTarget.value.trim() && e.currentTarget.value.trim() !== value ? e.currentTarget.value : null)}
    onKeyDown={e => {
      if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
      if (e.key === 'Escape') { e.stopPropagation(); e.currentTarget.value = value; e.currentTarget.blur(); }
    }} />;
}

/** Puts the map on the clipboard as plain text; the icon turns to a check for two seconds once it is there. */
function CopyMap({map}: {map: LearnMap}) {
  const [said, setSaid] = useState<'copied' | 'blocked' | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try { await navigator.clipboard.writeText(toText(map)); setSaid('copied'); }
    catch { setSaid('blocked'); }
    clearTimeout(timer.current); timer.current = setTimeout(() => setSaid(null), 2000);
  };
  const tip = said === 'copied' ? 'Copied' : said === 'blocked' ? 'Copying is blocked in this browser' : 'Copy the map as text';
  return <><button type="button" className="p-icon-btn p-map-copy" aria-label="Copy the map as text" data-tip={tip} onClick={() => void copy()}>
    {said === 'copied' ? <CheckIcon aria-hidden="true" /> : <ClipboardDocumentIcon aria-hidden="true" />}</button>
    <span className="p-sr" role="status">{said === 'copied' ? 'Copied' : said === 'blocked' ? tip : ''}</span></>;
}

/** The title bar's entry, once a map exists: shows the Map panel, and says what is next. */
export function MapButton({map, onShow}: {map: LearnMap; onShow: () => void}) {
  const next = upNext(map);
  return <button type="button" className="p-btn p-btn-quiet p-map-btn" onClick={onShow} data-tip={next ? `Next: ${next.text}` : 'Your map'}><MapIcon aria-hidden="true" /><span>Map</span></button>;
}

const GRIP = <svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true" fill="currentColor">{[3, 8, 13].flatMap(y => [2.5, 7.5].map(x => <circle key={`${x}/${y}`} cx={x} cy={y} r="1.25" />))}</svg>;

/** Where a dragged line can land: before `before` in the lines under `into` (the top level when ''), or at their end. */
type Slot = {y: number; left: number; width: number; into: string; before: string | null; same: boolean};

/** Dragging a line by its grip to any place on the map: among the lines beside it, into the lines under a heading, or
 *  out of them. What is in the hand is the line's title alone, so it hides one row of the map and not five; the line
 *  itself stays where it was, dimmed. A bar shows where it will land (indented to the list it points into), and nothing
 *  else moves until it is let go: `drop` is told the heading it landed under and the line it landed before. Then every
 *  line glides from where it was to where it now is, the dropped one from the hand, so nothing jumps.
 *  Where a heading's last line and the line after the heading share a gap, the side the row is held toward decides:
 *  pulled right it stays under the heading, pulled left it leaves. A heading moves only among the lines beside it.
 *  The pointer is held by the grip (setPointerCapture), a drag starts only past a few pixels so a press is not one, the
 *  panel scrolls when the row is held near its top or bottom edge, and Escape puts the row back. All of it is written
 *  to the page directly: a pointer move never re-renders the map. */
function useLineDrag(drop: (id: string, into: string | undefined, before: string | undefined) => void) {
  const bar = useRef<HTMLDivElement>(null);
  // (a drag under way when the panel goes is put down: its Escape listener and the panel's dragging state must not outlive it)
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const start = (e: React.PointerEvent<HTMLButtonElement>, id: string) => {
    if (e.button !== 0 || !e.isPrimary) return;
    const grip = e.currentTarget, li = grip.closest<HTMLElement>('li.p-map-line'), home = li?.parentElement, pane = li?.closest<HTMLElement>('.p-map'), mark = bar.current;
    if (!li || !home || !pane || !mark) return;
    const kids = (list: Element) => [...list.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.matches('li.p-map-line'));
    const order = () => [...pane.querySelectorAll<HTMLElement>('li.p-map-line')].map(r => `${r.parentElement?.closest<HTMLElement>('li.p-map-line')?.dataset.id ?? ''}>${r.dataset.id}`).join();
    const was = order(), box = pane.getBoundingClientRect();
    // where things sit in the panel's own scrolled space, read once: nothing but the dragged row moves during a drag
    const top = (el: Element) => el.getBoundingClientRect().top - box.top + pane.scrollTop, left = (el: Element) => el.getBoundingClientRect().left - box.left;
    // a line with lines of its own stays among the lines beside it; any other can land in every list but its own lines
    const lists = li.querySelector('ol.p-map-list') ? [home] : [...pane.querySelectorAll<HTMLElement>('ol.p-map-list')].filter(l => !li.contains(l));
    const after = kids(home)[kids(home).indexOf(li) + 1]?.dataset.id ?? null, alone = kids(home).length === 1, gapOf = (list: Element) => parseFloat(getComputedStyle(list).rowGap) || 0;
    const slot = (list: HTMLElement, y: number, before: string | null): Slot => ({y, left: left(list), width: list.clientWidth, into: list.closest<HTMLElement>('li.p-map-line')?.dataset.id ?? '', before, same: list === home && before === after});
    const beforeRow = (r: HTMLElement) => slot(r.parentElement!, top(r) - gapOf(r.parentElement!) / 2, r.dataset.id ?? null);
    const endOf = (list: HTMLElement) => { const last = kids(list).filter(r => r !== li).pop(); return slot(list, last ? top(last) + last.offsetHeight + gapOf(list) / 2 : top(li), null); };
    // every line it can land beside, in reading order, with the middle of its own row: above the middle is before that
    // line, below it is after (a heading's own row counts, not its lines, so below a heading's row is its first line)
    const own = (r: HTMLElement) => (lists.length > 1 ? r.querySelector<HTMLElement>(':scope > .p-map-row') ?? r : r);
    const rows = lists.flatMap(l => kids(l)).filter(r => r !== li).sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).map(el => ({el, mid: top(own(el)) + own(el).offsetHeight / 2}));
    if (!rows.length) return;
    const span = [top(li), top(li) + li.offsetHeight];
    grip.setPointerCapture(e.pointerId);
    const x0 = e.clientX, y0 = e.clientY, scroll0 = pane.scrollTop, slop = e.pointerType === 'mouse' ? 2 : 10;
    const grabY = top(li) + (y0 - li.getBoundingClientRect().top), rowLeft = left(li);
    let on = false, to: Slot | null = null, x = x0, y = y0, raf = 0, ghost: HTMLElement | null = null;
    // (the title sits under the pointer about where it was taken hold of)
    const hold = Math.min(Math.max(y0 - li.getBoundingClientRect().top, 6), 26);
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const glide = (el: HTMLElement, dx: number, dy: number) => { if (!still && (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5)) el.animate([{transform: `translate(${dx}px,${dy}px)`}, {transform: 'none'}], {duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)'}); };
    const place = () => {
      // (it lands where the pointer is, not where the middle of a tall row is: the bar sits by the grip in the hand)
      const dy = y - y0 + pane.scrollTop - scroll0, at = grabY + dy, held = rowLeft + x - x0;
      const i = rows.findIndex(r => r.mid > at), next = i < 0 ? undefined : rows[i], prev = rows[(i < 0 ? rows.length : i) - 1];
      // the lists that end between the line above and the line below: it can land at the end of each, or before the line below
      const ends: Slot[] = [];
      if (prev && !(next && prev.el.contains(next.el))) for (let l = prev.el.parentElement as HTMLElement | null; l && l !== next?.el.parentElement && lists.includes(l); l = l.parentElement?.closest<HTMLElement>('ol.p-map-list') ?? null) ends.push(endOf(l));
      const can = alone && at >= span[0] && at <= span[1] ? [endOf(home)] : [...ends, ...(next ? [beforeRow(next.el)] : [])];
      // (the deepest one the row is held far enough right for, or else the shallowest)
      const fits = can.filter(s => s.left <= held + 9);
      to = fits.length ? fits.reduce((a, b) => (b.left > a.left ? b : a)) : can.reduce((a, b) => (b.left < a.left ? b : a));
      if (ghost) ghost.style.transform = `translate(${rowLeft + x - x0}px,${at - hold}px)`;
      mark.style.cssText = `display:block;top:${to.y - 1}px;left:${to.left}px;width:${to.width}px`;
      mark.dataset.same = String(to.same); mark.dataset.into = to.into; mark.dataset.before = to.before ?? '';
    };
    const edge = () => {
      raf = 0;
      const r = pane.getBoundingClientRect(), zone = Math.max(40, r.height * 0.2);
      // (faster the nearer the edge, up to 14px a frame)
      const pull = y < r.top + zone ? -(r.top + zone - y) / zone : y > r.bottom - zone ? (y - (r.bottom - zone)) / zone : 0;
      if (!on || !pull) return;
      pane.scrollTop += Math.max(-1, Math.min(1, pull)) * 14;
      place();
      raf = requestAnimationFrame(edge);
    };
    const move = (ev: PointerEvent) => {
      x = ev.clientX; y = ev.clientY;
      if (!on) {
        // (either way: a pull to the side alone is how a line leaves or joins a heading it sits beside)
        if (Math.hypot(x - x0, y - y0) < slop) return;
        on = true; li.dataset.dragging = ''; pane.dataset.dragging = '';
        ghost = document.createElement('div'); ghost.className = 'p-map-ghost'; ghost.setAttribute('aria-hidden', 'true');
        ghost.textContent = li.querySelector(':scope > .p-map-row .p-map-text')?.textContent ?? ''; ghost.style.width = `${li.offsetWidth}px`;
        pane.append(ghost);
      }
      place();
      if (!raf) raf = requestAnimationFrame(edge);
    };
    const end = (keep: boolean) => {
      stop.current = null;
      grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', cancel); grip.removeEventListener('lostpointercapture', cancel); removeEventListener('keydown', key, true);
      if (grip.hasPointerCapture(e.pointerId)) grip.releasePointerCapture(e.pointerId);
      cancelAnimationFrame(raf);
      const all = () => [...pane.querySelectorAll<HTMLElement>('li.p-map-line')], hand = ghost?.getBoundingClientRect();
      // (not when the lines changed under the drag, by the tutor or another tab: the place would be in another list)
      if (on && keep && to && !to.same && order() === was) {
        // every line glides from where it was to where the new order puts it, and the dropped one from the hand
        const from = new Map(all().map(r => [r.dataset.id, r.getBoundingClientRect()])), t = to;
        if (hand) from.set(id, hand);
        flushSync(() => drop(id, t.into || undefined, t.before ?? undefined));
        const moved = new Map(all().map(r => { const a = from.get(r.dataset.id), b = r.getBoundingClientRect(); return [r, a ? {dx: r.dataset.id === id ? a.left - b.left : 0, dy: a.top - b.top} : {dx: 0, dy: 0}] as const; }));
        // (a line under a heading is carried by its heading's own glide: it adds only what is left over)
        for (const [r, d] of moved) { const up = r.parentElement?.closest<HTMLElement>('li.p-map-line'), carried = (up && moved.get(up)) || {dx: 0, dy: 0}; glide(r, d.dx - carried.dx, d.dy - carried.dy); }
      } else if (on && hand && ghost) {
        // put back: the title returns to its line before it goes
        const g = ghost, home = li.getBoundingClientRect(), back = still ? null : g.animate([{translate: '0 0'}, {translate: `${home.left - hand.left}px ${home.top - hand.top}px`}], {duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)'});
        ghost = null;
        if (back) back.onfinish = back.oncancel = () => g.remove(); else g.remove();
      }
      ghost?.remove(); ghost = null;
      on = false; mark.style.cssText = ''; delete li.dataset.dragging; delete pane.dataset.dragging;
    };
    const up = () => end(true), cancel = () => end(false);
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); end(false); } };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', cancel); grip.addEventListener('lostpointercapture', cancel); addEventListener('keydown', key, true);
    stop.current = cancel;
  };
  return {bar, start};
}

/** Which lines of a map the learner opened or closed by hand (line id to open), kept in this browser per map. */
function useShown(boardId: string) {
  const key = `pg:map-shown:${boardId}`;
  const read = (): Record<string, boolean> => { try { const v: unknown = JSON.parse(localStorage.getItem(key) ?? '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, boolean> : {}; } catch { return {}; } };
  const [held, setHeld] = useState(() => ({key, shown: read()}));
  const shown = held.key === key ? held.shown : read();
  const set = (f: (s: Record<string, boolean>) => Record<string, boolean>) => {
    // (from what is stored now, not from the render this was made in)
    const next = f(read());
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* private mode: kept for this page only */ }
    setHeld({key, shown: next});
  };
  return [shown, set] as const;
}

export function MapPanel({boardId, root, busy, onOpen, onProject, onAsk}: {boardId: string;
  /** a project's heading, by id: only its steps are drawn, as a small map of their own (map.ts subMap). They are the same
   *  lines as on the whole map, and every change here is a change there. */
  root?: string;
  /** puts the cursor in the planning chat's box, to add to the map in words */
  onAsk?: () => void;
  /** the tutor is rewriting this map right now */
  busy?: boolean;
  /** opens the channel for a line, or returns to it when it has one */
  onOpen?: (node: MapNode) => void;
  /** a project was started: it is a heading on the map now (its id), and its steps are drafted in the planning chat */
  onProject?: (nodeId: string, aim: string) => void}) {
  const args = {boardId: boardId as Id<'whiteboards'>};
  const whole = useMap(boardId), map = whole && root ? subMap(whole, root) : whole;
  // what each line teaches, read against the memory (ideas.ts): the same subscription the Graph page holds
  const graph = useQuery(api.memory.graphView.all);
  // (read again when the map changes too, so a due date that passed shows without waiting for a new answer)
  const mem = useMemo(() => memoryOf(graph, Date.now()), [graph, whole]);
  const reading = useLineIdeas(root ? undefined : boardId, whole ? linesWanting(whole, []).map(w => w.key).join() : '');
  const change = useMutation(api.maps.change).withOptimisticUpdate((store, a) => {
    const now = store.getQuery(api.maps.get, {boardId: a.boardId});
    if (now) store.setQuery(api.maps.get, {boardId: a.boardId}, edit(now, a.edit as Edit, Date.now()));
  });
  // (any other change to the map takes the "Done. Undo" cue down: it never goes by a timer, which would move the lines under it unasked)
  // (a small map's title is its project's heading: renaming it renames that line)
  const act = (e0: Edit) => { const e: Edit = root && e0.op === 'goal' ? {op: 'rename', id: root, text: e0.text} : e0; if (e.op !== 'done' && e.op !== 'seen') setTicked(null); void change({...args, edit: e}); };
  // (a line is renamed by asking in the chat. A double-click on its title used to do it, and its first click opened the
  // line's channel and started the tutor on it.)
  const [renaming, setRenaming] = useState<'goal' | null>(null);
  const [starting, setStarting] = useState(false);
  // lines the learner opened or closed by hand, kept for this map on this device: a line stays as they left it across
  // pages and reloads, whatever the default (the next three open) would now make of it
  const [shown, setShown] = useShown(boardId);
  // one row of tabs on a main session: Material and Ideas (two views of the map, kept with it) and Tests (TestsTab.tsx)
  const [onTests, setTests] = useTestsTab(root ? undefined : boardId), testCount = useTestCount(root ? undefined : boardId);
  const latest = useRef<LearnMap | null>(null);
  const addProject = useMutation(api.maps.addProject);
  const addRef = useRef<HTMLButtonElement>(null);
  const [said, setSaid] = useState('');  // what a keyboard move did, for a screen reader
  // the line just marked done by a click: it says so in place, with Undo, until the next change to the map (one click is easy to make by mistake)
  const [ticked, setTicked] = useState<string | null>(null);
  const tick = (n: MapNode) => {
    const done = n.state === 'done';
    act({op: done ? 'undone' : 'done', id: n.id});
    setTicked(done ? null : n.id);
  };
  const drag = useLineDrag((id, under, before) => {
    // (a small map's top list is its project's own lines: a step dropped there stays under the project's heading)
    const into = under ?? root;
    const e: Edit = {op: 'place', id, ...(into && {into}), ...(before && {before})}, was = latest.current;
    // a drop never changes what a line looks like: the lines the new order would open or fold stay as they were
    if (was) { const a = inFull(was), b = inFull(edit(was, e, Date.now())), flipped = [...new Set([...a, ...b])].filter(x => a.has(x) !== b.has(x)); if (flipped.length) setShown(s => ({...Object.fromEntries(flipped.map(x => [x, a.has(x)])), ...s})); }
    act(e);
  });
  // Alt+ArrowUp and Alt+ArrowDown move the focused line one place among the lines beside it; focus stays on it
  const nudge = (e: React.KeyboardEvent<HTMLLIElement>, n: MapNode, at: number, of: number) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || (e.target as HTMLElement).closest('li.p-map-line') !== e.currentTarget || (e.target as HTMLElement).matches('input')) return;
    e.preventDefault(); e.stopPropagation();
    const by = e.key === 'ArrowUp' ? -1 : 1, to = at + by, held = e.target as HTMLElement;
    if (to < 0 || to >= of) return setSaid(`${n.text} is already ${by < 0 ? 'first' : 'last'}`);
    act({op: 'move', id: n.id, by});
    setSaid(`Moved ${n.text} ${by < 0 ? 'up' : 'down'}, now ${to + 1} of ${of}`);
    // (the row is the same element in its new place: what was focused in it is focused again)
    requestAnimationFrame(() => { if (held.isConnected) held.focus(); });
  };

  if (map === undefined) return <div className="p-map"><p className="p-muted p-map-said" role="status">Opening the map…</p></div>;
  if (map === null) return <div className="p-map" aria-busy={busy || undefined}><p className="p-muted p-map-said" role="status">{busy ? 'The tutor is drafting your map' : 'No map yet. Tell the tutor what you want to learn and it drafts one with you.'}</p></div>;

  if (root && !map.nodes.length) return <div className="p-map" data-mini="" aria-busy={busy || undefined}><header className="p-map-head"><div className="p-map-title"><h2><span className="p-map-goal">{map.goal}</span></h2></div></header>
    <p className="p-muted p-map-said" role="status">{busy ? 'The tutor is writing the steps' : 'No steps yet. The tutor drafts them with you in the chat.'}</p></div>;

  latest.current = map;
  const next = upNext(map), dropped = cutLines(map), way = waylines(map), full = inFull(map);
  const on = walk(map.nodes).filter(p => p.node.state !== 'cut' && p.path.every(a => a.state !== 'cut')), movable = on.length > 1;
  // A line further ahead than the next three is one quiet row (its circle, its title, its kind) until it is opened, and
  // one the learner opened or closed stays that way. The first of them is headed "Later": they are the plan, not offers.
  const isFolded = (n: MapNode) => !n.children?.some(c => c.state !== 'cut') && !n.project && !(shown[n.id] ?? full.has(n.id));
  const later = on.find(p => p.node.state === 'open' && isFolded(p.node))?.node.id;
  // a press is the learner's first act on a draft, as an edit is: the draft line goes and does not come back
  const press = onOpen && ((n: MapNode) => { if (map.draft) act({op: 'seen'}); onOpen(n); });
  const row = (n: MapNode, i: number, siblings: MapNode[]) => {
    if (n.state === 'cut') return null;
    const live = siblings.filter(s => s.state !== 'cut'), at = live.indexOf(n), kind = kindOf(n), isNext = next?.id === n.id;
    const kids = n.children?.filter(c => c.state !== 'cut') ?? [], rough = isRough(n) && !kids.length;
    // (a map written before lengths could be estimates says so in its note: read here, the caveat leaves the line)
    const why = whyOf(n.note), done = n.state === 'done';
    const meta = [n.own && 'Yours', n.origin && ORIGIN[n.origin], kind && KIND[kind], minsWords({mins: n.mins, guess: n.guess || why.hedged}), done && 'Done'].filter(Boolean).join(' · ');
    const folded = isFolded(n), closable = !folded && !kids.length && !n.project && (!full.has(n.id) || shown[n.id] !== undefined);
    return (
      <li key={n.id} className="p-map-line" data-id={n.id} data-state={n.state} data-folded={folded || undefined} data-rough={rough || undefined} data-next={isNext || undefined} data-heading={kids.length > 0 || undefined} data-project={n.project || undefined} aria-current={isNext ? 'step' : undefined} onKeyDown={e => nudge(e, n, at, live.length)}>
        {later === n.id && <span className="p-map-later">Later</span>}
        <div className="p-map-row">
          {movable && <button type="button" className="p-map-grip" aria-label={live.length > 1 ? `Move ${n.text}: drag, or press Alt and the up or down arrow` : `Move ${n.text}: drag`} onPointerDown={e => drag.start(e, n.id)}>{GRIP}</button>}
          {/* the circle is the done mark: press to fill it, press again to empty it */}
          <button type="button" className="p-map-mark" aria-pressed={done} aria-label={done ? `Mark ${n.text} as not done` : `Mark ${n.text} as done`} data-tip={done ? 'Done. Press to undo' : 'Mark done'} onClick={() => tick(n)} />
          <div className="p-map-main">
            <div className="p-map-top">
              {/* the title opens the line whether it is folded or not; the chevron after it shows more or less of it */}
              <span className="p-map-name">{onOpen
                ? <button type="button" className="p-map-text" onClick={() => press!(n)}
                    data-tip={n.boardId ? undefined : n.project && rough ? 'No steps yet. Press to draft them with the tutor in the chat' : rough ? 'No source yet. Press to work it out with the tutor in the chat' : undefined}>{folded ? <span className="p-trunc">{n.text}</span> : n.text}</button>
                : <span className="p-map-text" data-plain="">{folded ? <span className="p-trunc">{n.text}</span> : n.text}</span>}
                {folded
                  ? <button type="button" className="p-map-fold" aria-expanded={false} aria-label={`Show more of ${n.text}`} data-tip="Show what this line holds" onClick={() => setShown(s => ({...s, [n.id]: true}))}><ChevronRightIcon aria-hidden="true" /></button>
                  : closable && <button type="button" className="p-map-fold" aria-expanded aria-label={`Show less of ${n.text}`} data-tip="Show less" onClick={() => setShown(s => ({...s, [n.id]: false}))}><ChevronDownIcon aria-hidden="true" /></button>}</span>
              {(isNext || meta || n.project) && <span className="p-map-kind">{isNext && <span className="p-map-label">Next</span>}{n.project && <span className="p-map-project"><WrenchScrewdriverIcon aria-hidden="true" />Project{kids.length > 0 && ` · ${stepsOf(n).done} of ${stepsOf(n).total} steps`}</span>}{meta}
                {/* a lesson on the whole of a piece of material, instead of or before it; on a map that offers a lot, the next line leads with it */}
                {!root && !folded && !kids.length && !n.project && !rough && <LessonButton scope={{kind: 'material', map: boardId, line: n.id, text: n.text, ...(n.url && {url: n.url})}} lead={isNext && offerLevel(map) === 2} />}</span>}
              <span className="p-map-tools"><button type="button" className="p-icon-btn" aria-label={`Cut ${n.text}`} data-tip="Cut. It stays below, struck through" onClick={() => act({op: 'cut', id: n.id})}><XMarkIcon /></button></span>
            </div>
            {!folded && <>
            {lineIdeas(n, mem, !!n.boardId).length
              ? <LineLearn n={n} mem={mem} map={boardId} open={shown[`l:${n.id}`] ?? isNext} onOpen={o => setShown(s => ({...s, [`l:${n.id}`]: o}))} />
              : n.learn && n.learn.length > 0 ? <ul className="p-map-learn" aria-label="What you will learn">{n.learn.map((l, j) => <li key={j}>{l}</li>)}</ul>
              : isNext && reading && n.url && <LineReading />}
            {why.note && <p className="p-map-note"><span className="p-map-why">Why</span>{why.note}</p>}
            {rough && <p className="p-map-note p-map-rough">{n.project ? 'No steps yet. The tutor drafts them with you in the chat: press to ask again' : 'No source yet. Press to work it out with the tutor'}</p>}
            {countering(map, n) && <p className="p-map-against">Argues against {n.counters}: “{n.quote}”</p>}
            {done && n.verdict && <p className="p-map-verdict">You said: “{n.verdict}”</p>}
            </>}
            {ticked === n.id && done && <p className="p-map-ticked" role="status">Done.<button type="button" className="p-map-undo" onClick={() => tick(n)}>Undo</button></p>}
          </div>
        </div>
        {kids.length > 0 && <ol className="p-map-list">{n.children!.map(row)}</ol>}
      </li>
    );
  };
  // (the time he said he has is dropped once the lines carry their own total: two times side by side read as a sum to do)
  const left = leftLine(map), count = [way.done > 0 && `${way.done} done`, left].filter(Boolean).join(' · ');

  return (
    <article className="p-map" data-tips="below" data-mini={root ? '' : undefined} aria-label={`Map: ${map.goal}`} aria-busy={busy || undefined} data-busy={busy || undefined}>
      <p className="p-map-busy" role="status">{busy ? 'The tutor is rewriting this map' : ''}</p>
      <span className="p-sr" role="status">{said}</span>
      <div className="p-map-dropbar" ref={drag.bar} aria-hidden="true" />
      <header className="p-map-head">
        {renaming === 'goal'
          ? <InPlace className="p-map-goal-edit" value={map.goal} label="Your goal" max={MAX.goal} onDone={t => { setRenaming(null); if (t) act({op: 'goal', text: t}); }} />
          : <div className="p-map-title"><h2><button type="button" className="p-map-goal" onClick={() => setRenaming('goal')} data-tip="Your goal. Click to change it">{map.goal}</button></h2><CopyMap map={map} /></div>}
        {(map.why || map.budget || count) && <p className="p-map-meta">{[map.why, !/ about /.test(count) && map.budget, count].filter(Boolean).join(' · ')}</p>}
        {map.draft && <p className="p-map-draft">Draft</p>}
        {!next && <p className="p-map-draft">Nothing is left. Ask the tutor what next.</p>}
      </header>
      {!root && <div className="i-tabs" role="tablist" aria-label="Show the map as">
        {(['material', 'ideas'] as const).map(t => <button key={t} type="button" role="tab" aria-selected={!onTests && (map.tab ?? 'material') === t} onClick={() => { setTests(false); if ((map.tab ?? 'material') !== t) act({op: 'tab', tab: t}); }}>{t === 'material' ? 'Material' : 'Ideas'}</button>)}
        <button type="button" role="tab" aria-selected={onTests} onClick={() => setTests(true)}>Tests{testCount > 0 && <span className="t-tab-n">{testCount}</span>}</button>
        {!onTests && <MarksHelp />}</div>}
      {!root && onTests
        ? <TestsTab session={boardId} />
        : !root && map.tab === 'ideas'
        ? <IdeasTab m={map} mem={mem} edges={graph?.edges ?? []} map={boardId} shown={shown} setShown={setShown} onLine={press ?? undefined} />
        : <ol className="p-map-list p-map-top-list">{map.nodes.map(row)}</ol>}
      {starting
        ? <label className="p-map-start"><span className="p-map-start-what"><WrenchScrewdriverIcon aria-hidden="true" />New project</span>
          <InPlace value="" label="What you want to build, in a few words" placeholder="What do you want to build?" max={MAX.goal} onDone={t => { setStarting(false); if (t) { if (map.draft) act({op: 'seen'}); void addProject({...args, aim: t}).then(id => { if (id) onProject?.(id, t); }).catch(() => setSaid('The project was not added. Try again.')); } requestAnimationFrame(() => addRef.current?.focus()); }} />
          <span className="p-map-start-keys">Enter to start it. Esc to cancel.</span></label>
        : (onAsk || onProject) && <div className="p-map-acts">
          {/* adding goes through the chat: there the tutor can ask what it is for, and nothing lands on the map unexplained */}
          {onAsk && <button type="button" className="p-btn p-btn-quiet p-map-add" data-tip="Say or paste what you want, and the tutor puts it on the map" onClick={onAsk}><ChatBubbleLeftIcon aria-hidden="true" />Add in the chat</button>}
          {onProject && <button type="button" ref={addRef} className="p-btn p-btn-quiet p-map-add" data-tip="Something you want to build. It goes on the map, and the tutor drafts its steps with you in the chat" onClick={() => setStarting(true)}><WrenchScrewdriverIcon aria-hidden="true" />Start a project</button>}</div>}
      {dropped.length > 0 && (
        <details className="p-map-cut">
          <summary>Cut ({dropped.length})<ChevronRightIcon aria-hidden="true" /></summary>
          <ul>{dropped.map(n => (
            <li key={n.id}><s>{n.text}</s>
              <button type="button" className="p-icon-btn" aria-label={`Put ${n.text} back`} data-tip="Put it back" onClick={() => act({op: 'restore', id: n.id})}><ArrowUturnLeftIcon /></button></li>
          ))}</ul>
        </details>
      )}
    </article>
  );
}
