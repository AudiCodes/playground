// Where a chat is, as the slash commands' skills need it (commands.ts Place): on a Map page with its finished lines,
// beside an open source, or alone. Pure, so the same rule holds in Board.tsx and in a test.
import type {Place} from './commands';
import type {LearnMap, MapNode} from './map';

type Shown = {kind: string | null; src?: string; title?: string; pdf?: unknown};
const flat = (nodes: MapNode[]): MapNode[] => nodes.flatMap(n => [n, ...flat(n.children ?? [])]);
// (a line that only groups others is not something to finish or check)
const lines = (m: LearnMap) => flat(m.nodes).filter(n => !(n.children ?? []).length);

/** map: the Map page's map, when this chat is on one. panes: the whiteboard's panels (side chats left out). */
export function placeOf(map: LearnMap | null | undefined, panes: Shown[]): Place {
  if (map) {
    const all = lines(map);
    return {kind: 'map', goal: map.goal, done: all.filter(n => n.state === 'done').map(n => ({text: n.text, ...(n.verdict && {verdict: n.verdict})})), open: all.filter(n => n.state === 'open').length};
  }
  const src = panes.find(p => (p.kind === 'video' || p.kind === 'doc' || p.kind === 'post' || p.kind === 'web') && p.src);
  if (!src) return {kind: 'chat'};
  const what = src.kind === 'video' ? 'video' : src.kind === 'doc' ? 'paper' : 'page';
  return {kind: 'source', what, title: src.title ?? `the ${what}`, sources: panes.filter(p => (p.kind === 'video' || p.kind === 'doc') && p.src).length};
}
