// What the map teaches, drawn on the Map panel (MapPanel.tsx): under a line, its ideas and the things he will be able to
// do (open on the line that is next, one quiet row on the others); and the Ideas tab, the same map as a list of ideas in
// learning order. The data is ideas.ts's; nothing here asks him to prove anything.
import {ChevronDownIcon, ChevronRightIcon} from '@heroicons/react/24/outline';
import {IdeaBlock, LessonButton, Mark, Things} from './IdeaParts';
import {lineIdeas, mapIdeas, shownOf, type IdeaRow, type Memory} from './ideas';
import {offerLevel, upNext, walk, type LearnMap, type MapNode} from './map';
import type {GraphEdge} from './graphView';

const ideaScope = (r: IdeaRow, map: string) => ({kind: 'idea' as const, name: r.name, ...(r.id && {nodeId: r.id}), things: r.things.map(t => t.text), map, ...(r.from[0]?.line && {line: r.from[0].line})});

/** Under a line: open, each idea as a quiet heading with its things; closed, one row naming its ideas. */
export function LineLearn({n, mem, open, onOpen, map}: {n: MapNode; mem: Memory; open: boolean; onOpen: (open: boolean) => void; map: string}) {
  const rows = lineIdeas(n, mem, !!n.boardId), done = n.state === 'done';
  if (!rows.length) return null;
  const things = rows.reduce((k, r) => k + r.things.length, 0), shown = rows.reduce((k, r) => k + shownOf(r), 0);
  const label = <span className="p-map-why">{done ? 'From this' : 'You will learn'}</span>;
  if (!open) return (
    <button type="button" className="i-learn-line" aria-expanded={false} onClick={() => onOpen(true)}>{label}
      <span>{rows.map(r => r.name).join(', ')}{shown > 0 && ` · ${shown} of ${things}`}</span><ChevronRightIcon aria-hidden="true" /></button>);
  return (
    <div className="i-learn">
      <p className="i-learn-head">{label}<button type="button" className="i-learn-less" aria-expanded onClick={() => onOpen(false)}>Show less</button></p>
      {rows.map(r => <IdeaBlock key={r.key} row={r} count={done || shown > 0} lesson={ideaScope(r, map)} />)}
    </div>
  );
}

/** The next line's ideas while its source is being read: the same head, and rows that hold their place, so the ideas
 *  land where these sit instead of pushing the map down. */
export function LineReading() {
  return <div className="i-learn i-reading" role="status">
    <p className="i-learn-head"><span className="p-map-why">You will learn</span><span className="i-reading-say">Reading what it teaches…</span></p>
    {[0, 1, 2].map(k => <span key={k} className="i-reading-block" aria-hidden="true"><span className="i-reading-row" /><span className="i-reading-row i-reading-thing" /><span className="i-reading-row i-reading-thing" /></span>)}
  </div>;
}

/** The Ideas tab: every idea the map teaches, once, in learning order, each with where it comes from. The ideas of the
 *  lines he finished and of the line that is next are open; the rest are one row each until pressed. */
export function IdeasTab({m, mem, edges, map, shown, setShown, onLine}: {m: LearnMap; mem: Memory; edges: GraphEdge[]; map: string;
  shown: Record<string, boolean>; setShown: (f: (s: Record<string, boolean>) => Record<string, boolean>) => void; onLine?: (n: MapNode) => void}) {
  const rows = mapIdeas(m, mem, edges);
  if (!rows.length) return <p className="i-empty">No ideas on this map yet. Once a line says what it teaches, its ideas are listed here in the order to learn them.</p>;
  const next = upNext(m), byId = new Map(walk(m.nodes).map(p => [p.node.id, p.node]));
  const near = (r: IdeaRow) => r.from.some(f => f.line && (f.line === next?.id || byId.get(f.line)?.state === 'done'));
  const lead = offerLevel(m) === 2;
  const later = rows.find(r => !near(r) && shown[`i:${r.key}`] === undefined)?.key;
  return (
    <ol className="i-list" aria-label="Ideas, in the order to learn them">
      {rows.map(r => {
        const folded = !(shown[`i:${r.key}`] ?? near(r));
        return (
          <li key={r.key} className="i-row" data-folded={folded || undefined}>
            {later === r.key && <span className="i-later">Later</span>}
            <div className="i-row-top">
              {!r.things.length && r.own && <Mark s={r.own} />}
              <span className="i-row-name">{r.name}</span>
              {r.things.length > 0 && (shownOf(r) > 0 || r.from.some(f => f.line && byId.get(f.line)?.state === 'done')) && <span className="i-row-count">{shownOf(r)} of {r.things.length}</span>}
              <button type="button" className="i-row-fold" aria-expanded={!folded} aria-label={folded ? `Show what ${r.name} holds` : `Show less of ${r.name}`} onClick={() => setShown(s => ({...s, [`i:${r.key}`]: folded}))}>
                {folded ? <ChevronRightIcon aria-hidden="true" /> : <ChevronDownIcon aria-hidden="true" />}</button>
              <LessonButton scope={ideaScope(r, map)} lead={lead && !folded} />
            </div>
            <p className="i-row-from"><span className="p-map-why">From</span>{r.from.map((f, i) => <span key={f.line ?? i}>{i > 0 && ', '}
              {onLine && f.line && byId.get(f.line) ? <button type="button" onClick={() => onLine(byId.get(f.line!)!)}>{f.text}</button> : f.text}</span>)}</p>
            {!folded && <Things row={r} />}
          </li>
        );
      })}
    </ol>
  );
}
