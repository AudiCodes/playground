// The Graph page as an outline and a picture (his pick from round 5, "Outline and picture"). The outline says what he
// learned in words: each source, the ideas it gave, and the things he can do under each with their marks. The picture
// beside it puts each idea in a row below the ideas it leans on (the memory's "requires" links). One selection across
// both opens the card on the right: where it came from, its things, its lesson, and what it leans on. Nothing is locked.
// The data is ideas.ts outlineOf, over every map's lines and the memory.
import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {XMarkIcon} from '@heroicons/react/24/outline';
import {depthsOf, linksAmong, outlineOf, shortSource, shownOf, type IdeaRow, type Section} from './ideas';
import {LessonButton, Mark, MarksHelp, Things} from './IdeaParts';
import {SLOTS, type GraphData, type Place} from './graphView';
import type {LearnMap} from './map';
import './graphOutline.css';

type Picked = {key: string; section: string} | null;
const countOf = (r: IdeaRow) => (r.things.length ? `${shownOf(r)} of ${r.things.length}` : '');

function Outline({sections, slot, picked, pick, onSource}: {sections: Section[]; slot: Map<string, number>; picked: Picked; pick: (p: Picked) => void; onSource: (s: Section) => void}) {
  return (
    <div className="go-outline">{sections.map(s => {
      const all = s.ideas.flatMap(r => r.things), shown = all.filter(t => t.s.mark !== 'not').length;
      return (
        <section key={s.id} aria-label={s.title}>
          <h2 className="go-source"><span className="go-dot" style={{background: `var(--g-${(slot.get(s.id) ?? 0) + 1})`}} aria-hidden="true" />
            <button type="button" className="go-source-title" onClick={() => onSource(s)}>{s.title}</button>
            <span className="go-count">{all.length ? `${shown} of ${all.length}` : s.done ? 'done' : ''}</span></h2>
          {s.ideas.map(r => (
            <div key={r.key} className="go-idea" data-picked={picked?.key === r.key || undefined}>
              <button type="button" className="go-idea-name" aria-pressed={picked?.key === r.key} onClick={() => pick(picked?.key === r.key ? null : {key: r.key, section: s.id})}>
                {!r.things.length && r.own && <Mark s={r.own} />}{r.name}</button>
              <Things row={r} />
            </div>))}
          {s.also.length > 0 && <p className="go-also">Also here: {s.also.map((r, i) => <span key={r.key}>{i > 0 && ', '}<button type="button" onClick={() => pick({key: r.key, section: s.id})}>{r.name}</button></span>)}</p>}
        </section>);
    })}</div>
  );
}

/** Rows by what leans on what: an arrow runs from an idea down to the ideas that lean on it. Pressing a box traces what
 *  it leans on (solid) and what leans on it (dashed). */
function Picture({rows, home, slot, links, picked, pick}: {rows: IdeaRow[]; home: Map<string, string>; slot: Map<string, number>; links: {from: string; to: string}[]; picked: Picked; pick: (p: Picked) => void}) {
  const stage = useRef<HTMLDivElement>(null);
  const [paths, setPaths] = useState<{from: string; to: string; d: string}[]>([]), [size, setSize] = useState({w: 0, h: 0});
  const depth = depthsOf(rows.map(r => r.key), links), layers = Array.from({length: Math.max(0, ...depth.values()) + 1}, (_, d) => rows.filter(r => depth.get(r.key) === d));
  const measure = () => {
    const el = stage.current; if (!el) return;
    const box = el.getBoundingClientRect(), at = (k: string) => el.querySelector<HTMLElement>(`[data-box="${CSS.escape(k)}"]`)?.getBoundingClientRect();
    setPaths(links.flatMap(l => { const a = at(l.from), b = at(l.to); if (!a || !b) return [];
      const x1 = a.left + a.width / 2 - box.left, y1 = a.bottom - box.top, x2 = b.left + b.width / 2 - box.left, y2 = b.top - box.top - 5, mid = (y1 + y2) / 2;
      return [{...l, d: `M${x1},${y1} C${x1},${mid} ${x2},${mid} ${x2},${y2}`}]; }));
    setSize({w: el.scrollWidth, h: el.scrollHeight});
  };
  const shape = JSON.stringify([rows.map(r => r.key), links]);
  useLayoutEffect(measure, [shape]);
  useEffect(() => { const ro = new ResizeObserver(measure); if (stage.current) ro.observe(stage.current); return () => ro.disconnect(); }, [shape]);
  const on = picked?.key, up = new Set<string>(), down = new Set<string>();
  const walkFrom = (k: string, dir: 'up' | 'down', seen: Set<string>) => { for (const l of links) { const nx = dir === 'up' ? (l.to === k ? l.from : null) : (l.from === k ? l.to : null); if (nx && !seen.has(nx)) { seen.add(nx); walkFrom(nx, dir, seen); } } };
  if (on) { walkFrom(on, 'up', up); walkFrom(on, 'down', down); }
  const lit = (k: string) => !on || k === on || up.has(k) || down.has(k);
  const kind = (l: {from: string; to: string}) => (!on ? 'plain' : (l.to === on || up.has(l.to)) && up.has(l.from) ? 'needs' : (l.from === on || down.has(l.from)) && down.has(l.to) ? 'leads' : 'dim');
  return (
    <div className="go-pic-scroll">
      <div className="go-pic" ref={stage}>
        <svg className="go-lines" width={size.w} height={size.h} aria-hidden="true">
          <defs>{['plain', 'needs', 'leads'].map(k => <marker key={k} id={`go-arrow-${k}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,1 L9,5 L0,9 z" className={`go-tip go-tip-${k}`} /></marker>)}</defs>
          {paths.map(p => { const k = kind(p); return <path key={`${p.from}>${p.to}`} d={p.d} className="go-line" data-kind={k} markerEnd={k === 'dim' ? undefined : `url(#go-arrow-${k})`} />; })}
        </svg>
        {layers.map((layer, d) => <div key={d} className="go-layer">{layer.map(r => (
          <div key={r.key} className="go-box" data-box={r.key} data-on={on === r.key || undefined} data-dim={!lit(r.key) || undefined}>
            <button type="button" className="go-box-head" aria-pressed={on === r.key} onClick={() => pick(on === r.key ? null : {key: r.key, section: home.get(r.key)!})}>
              <span className="go-box-from"><span className="go-dot" style={{background: `var(--g-${(slot.get(home.get(r.key)!) ?? 0) + 1})`}} aria-hidden="true" /><span title={r.from[0]?.text}>{shortSource(r.from[0]?.text ?? '')}</span></span>
              <span className="go-box-name">{r.name}</span>
              <span className="go-box-marks" aria-label={countOf(r) || undefined}>{r.things.length ? r.things.map(t => <Mark key={t.text} s={t.s} />) : r.own && <Mark s={r.own} />}</span>
            </button>
          </div>))}</div>)}
      </div>
      <p className="go-key">{on ? <><span className="go-key-line" data-kind="needs" />what it leans on<span className="go-key-line" data-kind="leads" />what leans on it</>
        : links.length ? 'An arrow runs from an idea to the ideas that lean on it. Press one to trace it. Nothing is locked.' : 'No idea leans on another yet. Links show here as they are found.'}</p>
    </div>
  );
}

function Card({row, section, rows, links, onSource, onPick, onClose}: {row: IdeaRow; section: Section; rows: Map<string, IdeaRow>; links: {from: string; to: string}[]; onSource: (s: Section) => void; onPick: (key: string) => void; onClose: () => void}) {
  const needs = links.filter(l => l.to === row.key).map(l => rows.get(l.from)).filter((r): r is IdeaRow => !!r);
  return (
    <aside className="go-card" aria-label={row.name}>
      <button type="button" className="p-icon-btn go-card-x" aria-label="Close" onClick={onClose}><XMarkIcon /></button>
      <p className="go-card-path"><button type="button" className="go-link" onClick={() => onSource(section)}>{section.title}</button>{row.from.length > 1 && <span> and {row.from.length - 1} more</span>}</p>
      <h2>{row.name}</h2>
      <Things row={row} gist />
      <div className="go-card-acts">
        <LessonButton scope={{kind: 'idea', name: row.name, ...(row.id && {nodeId: row.id}), things: row.things.map(t => t.text), ...(section.map && {map: section.map}), ...(section.line && {line: section.line})}} label="Open its lesson" big />
        <button type="button" className="p-btn p-btn-sm" onClick={() => onSource(section)}>Open {section.title.length > 32 ? `${section.title.slice(0, 31)}…` : section.title}</button>
      </div>
      <h3>Leans on</h3>
      {needs.length ? <ul className="go-needs">{needs.map(n => <li key={n.key}><button type="button" onClick={() => onPick(n.key)}><span>{n.name}</span><span className="go-count">{countOf(n)}</span></button></li>)}</ul>
        : <p className="go-quiet">Nothing that is known. It can be learned first.</p>}
    </aside>
  );
}

export function GraphOutline({maps, data, places, onLine, onPlace}: {maps: {boardId: string; map: LearnMap}[] | undefined; data: GraphData | undefined; places: Place[];
  /** opens a map's line in its channel */
  onLine: (map: string, line: {id: string; text: string}) => void;
  /** opens a whiteboard off any map */
  onPlace: (p: Place) => void}) {
  const [now] = useState(() => Date.now());
  const sections = useMemo(() => (maps && data ? outlineOf(maps, data, places, now) : null), [maps, data, places, now]);
  const [picked, setPicked] = useState<Picked>(null);
  if (!sections) return <div className="go-page"><p className="go-quiet go-wait" role="status">Opening the graph…</p></div>;
  const rows = sections.flatMap(s => s.ideas), byKey = new Map(rows.map(r => [r.key, r]));
  const home = new Map(sections.flatMap(s => s.ideas.map(r => [r.key, s.id] as const)));
  const slot = new Map(sections.map((s, i) => [s.id, i % SLOTS]));
  const links = linksAmong(rows, data?.edges ?? []);
  const things = rows.reduce((k, r) => k + r.things.length, 0), shown = rows.reduce((k, r) => k + shownOf(r), 0);
  const sel = picked && byKey.get(picked.key), selSection = picked && sections.find(s => s.id === (home.get(picked.key) ?? picked.section));
  const openSource = (s: Section) => {
    if (s.map && s.line) return onLine(s.map, {id: s.line, text: s.title});
    const p = s.boardId && places.find(x => x.id === s.boardId);
    if (p) onPlace(p);
  };
  return (
    <div className="go-page">
      <header className="go-head"><h1>Graph</h1>
        {rows.length > 0 && <span className="go-count">{sections.length} {sections.length === 1 ? 'source' : 'sources'} · {rows.length} {rows.length === 1 ? 'idea' : 'ideas'}{things > 0 && ` · ${shown} of ${things} things shown`}</span>}
        {rows.length > 0 && <span className="go-head-end"><MarksHelp /></span>}</header>
      {!rows.length ? <div className="go-empty"><p>Nothing here yet.</p><p className="go-quiet">When a map says what each line teaches, its ideas and the things you will be able to do show here, under the source they come from. The marks fill as you answer questions on them.</p></div>
        : <div className="go-body">
          <div className="go-main"><div className="go-both">
            <Outline sections={sections} slot={slot} picked={picked} pick={setPicked} onSource={openSource} />
            <Picture rows={rows} home={home} slot={slot} links={links} picked={picked} pick={setPicked} />
          </div></div>
          {sel && selSection ? <Card row={sel} section={selSection} rows={byKey} links={links} onSource={openSource} onPick={k => setPicked({key: k, section: home.get(k)!})} onClose={() => setPicked(null)} />
            : <aside className="go-card" data-empty=""><p className="go-quiet">Press an idea to see where it came from, what it leans on, and to open its lesson.</p></aside>}
        </div>}
    </div>
  );
}
