// Pure: which source lines of a map still say nothing of what they teach, and putting written ideas on them
// (convex/lineIdeas.ts writes them; the map panel asks for them).
import {walk, type Idea, type LearnMap, type MapNode} from './map';

const MAX_LINES = 6;
/** Less than this of a source is a title and a line of description: no ideas are written from it. */
export const THIN = 160;

export type Span = {from: number; to: number};
export type Want = {id: string; url: string; text: string; key: string; part?: Span};

const secs = (m: string, s: string) => Number(m) * 60 + Number(s);
/** The part of a video a line is about, in seconds, or null for the whole of it: a start in its address (t=, start=) or
 *  "first part", "first 20 minutes", "12:30 to 31:00" in its words, running for the line's minutes. */
export function partOf(n: Pick<MapNode, 'text' | 'url' | 'mins'>): Span | null {
  if (!n.url || !youtubeId(n.url)) return null;
  const range = n.text.match(/(\d{1,3}):(\d{2})\s*(?:-|–|to)\s*(\d{1,3}):(\d{2})/);
  if (range) return {from: secs(range[1], range[2]), to: secs(range[3], range[4])};
  const firstMins = n.text.match(/\bfirst (\d{1,3}) ?min/i);
  if (firstMins) return {from: 0, to: Number(firstMins[1]) * 60};
  const at = n.url.match(/[?&#](?:t|start)=(\d+)s?\b/)?.[1];
  const from = at !== undefined ? Number(at) : /\b(first (part|half|section|chapter)|opening)\b/i.test(n.text) ? 0 : null;
  return from === null || !n.mins ? null : {from, to: from + n.mins * 60};
}

/** What is said in a video, or in the part of it a line is about. */
export const cuesIn = (cues: {t: number; text: string}[], part: Span | null) => cues.filter(c => !part || (c.t >= part.from && c.t < part.to)).map(c => c.text).join(' ');
const keyOf = (n: MapNode) => `${n.id}|${n.url}`;

/** The source lines that say nothing of what they teach: not cut, not a project, with an address and no ideas. A line
 *  tried before is left out, unless it is the one named (its channel was just opened). */
export function linesWanting(m: LearnMap, tried: string[], only?: string): Want[] {
  return walk(m.nodes).filter(({node, path}) => node.url && !node.ideas?.length && !node.project && node.state !== 'cut' && !path.some(p => p.state === 'cut')
    && (only ? node.id === only : !tried.includes(keyOf(node))))
    .slice(0, MAX_LINES).map(({node}) => { const part = partOf(node); return {id: node.id, url: node.url!, text: node.text, key: keyOf(node), ...(part && {part})}; });
}

/** The map with these ideas on their lines: only a line that still has the same address and still has no ideas. */
export function withIdeas(m: LearnMap, got: {id: string; url: string; ideas: Idea[]}[]): LearnMap {
  const put = (ns: MapNode[]): MapNode[] => ns.map(n => {
    const g = got.find(x => x.id === n.id && x.url === n.url && x.ideas.length);
    const next = g && !n.ideas?.length ? {...n, ideas: g.ideas} : n;
    return n.children ? {...next, children: put(n.children)} : next;
  });
  return {...m, nodes: put(m.nodes)};
}

export const youtubeId = (url: string) => (/^https:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//.test(url) && url.match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/)([\w-]{11})/)?.[1]) || null;
export const arxivId = (url: string) => url.match(/arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5})/)?.[1] ?? null;
