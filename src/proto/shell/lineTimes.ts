// Pure: when each line of a map was first opened and when it was marked done, with where it stood on the map then. Kept
// on the line (openedAt, openedPos, doneAt, donePos) and never shown. Every write of a map goes through it (convex/maps.ts
// putMap), so the times follow the state, whoever changed it: the learner by hand, the tutor, a channel opening.
import {walk, type LearnMap, type MapNode} from './map';

type Times = Pick<MapNode, 'openedAt' | 'openedPos' | 'doneAt' | 'donePos'>;

/** The map with its lines' times brought forward from the map before and stamped where a line just opened (it got its
 *  channel) or was just marked done. A line taken back from done loses its done time. Position: the line's place, from
 *  1, among the map's lines that are not cut, in the order the map reads. */
export function timed(before: LearnMap | null | undefined, after: LearnMap, now: number): LearnMap {
  const was = new Map(before ? walk(before.nodes).map(p => [p.node.id, p.node] as const) : []);
  const order = walk(after.nodes).filter(p => p.node.state !== 'cut' && !p.path.some(a => a.state === 'cut')).map(p => p.node.id);
  const pos = (id: string) => order.indexOf(id) + 1 || undefined;
  const put = (ns: MapNode[]): MapNode[] => ns.map(n => {
    const w = was.get(n.id);
    const t: Times = {openedAt: n.openedAt ?? w?.openedAt, openedPos: n.openedPos ?? w?.openedPos, doneAt: n.doneAt ?? w?.doneAt, donePos: n.donePos ?? w?.donePos};
    if (n.boardId && !w?.boardId && t.openedAt === undefined) Object.assign(t, {openedAt: now, openedPos: pos(n.id)});
    if (n.state === 'done' && w?.state !== 'done') Object.assign(t, {doneAt: now, donePos: pos(n.id)});
    if (n.state !== 'done') Object.assign(t, {doneAt: undefined, donePos: undefined});
    const {openedAt: _a, openedPos: _b, doneAt: _c, donePos: _d, ...rest} = n;
    const out: MapNode = {...rest, ...Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined))};
    return n.children ? {...out, children: put(n.children)} : out;
  });
  return {...after, nodes: put(after.nodes)};
}
