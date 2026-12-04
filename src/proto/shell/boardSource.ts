// What a test on a whiteboard is written from: the whole whiteboard. Every chat on it (main chats and their side chats)
// and what its other panels hold. A test is never written from one chat: there is no way to ask this for a single panel.
// Pure: the text the app could read out of a panel (a paper's pages, a code file) is handed in by Board.tsx.
import {withoutActions} from '../../../convex/ai/shownImages';

export type SourceMsg = {who: 'me' | 'ai'; text: string; ask?: boolean; file?: unknown; quiet?: boolean};
export type SourcePane = {id: number; kind: string | null; title?: string; src?: string; under?: number; msgs?: SourceMsg[]; asked?: string; file?: string;
  /** a sketch's words: typed (sketchScene.ts typedOf) on today's sketch, notes on one stored before it */
  notes?: {text: string}[]; typed?: {text: string}[]; chapters?: {title: string; start?: number}[]};

/** The most one test is written from (convex/ai/quiz.ts MAX_SOURCE). */
export const WHOLE_CAP = 120_000;
/** Under this much studied text there is nothing to test yet. */
export const MIN_STUDIED = 400;

type Part = {head: string; body: string; keep: 'start' | 'end'};

const said = (msgs: SourceMsg[] = []) => msgs.filter(m => m.text && !m.ask && !m.file)
  .map(m => `${m.who === 'me' ? 'Learner' : 'Tutor'}: ${m.who === 'ai' ? withoutActions(m.text) : m.text}`.trim()).join('\n\n');
const firstAsk = (p: SourcePane) => p.msgs?.find(m => m.who === 'me' && m.text && !m.quiet)?.text.replace(/^> .*$/gm, '').replace(/\s+/g, ' ').trim().slice(0, 60);
const named = (kind: string, name?: string) => (name?.trim() ? `${kind} "${name.trim().slice(0, 140)}"` : kind);
const sketchWords = (p: SourcePane) => [...(p.typed ?? []), ...(p.notes ?? [])].map(n => n.text.trim()).filter(Boolean).join('\n');
const where = (src?: string) => (src && /^https?:/.test(src) ? ` (${src.slice(0, 300)})` : '');

/** Every panel of the whiteboard as a part of the source, chats first (each with its side chats), then the rest in board order.
 *  read: the text the app read from a panel, by panel id. A panel whose inside the app cannot read is still named. */
function partsOf(panes: SourcePane[], read: ReadonlyMap<number, string>): Part[] {
  const out: Part[] = [];
  const mains = panes.filter(p => p.kind === 'chat' && p.under === undefined);
  for (const c of mains) {
    const name = c.title ?? firstAsk(c);
    if (said(c.msgs)) out.push({head: named('Chat', name), body: said(c.msgs), keep: 'end'});
    for (const s of panes.filter(p => p.kind === 'chat' && p.under === c.id)) {
      if (said(s.msgs)) out.push({head: `${named('Side chat', s.title ?? firstAsk(s))}, asked beside ${named('the chat', name)}`, body: said(s.msgs), keep: 'end'});
    }
  }
  // a side chat whose chat is gone is still part of the whiteboard
  for (const s of panes.filter(p => p.kind === 'chat' && p.under !== undefined && !mains.some(c => c.id === p.under))) {
    if (said(s.msgs)) out.push({head: named('Side chat', s.title ?? firstAsk(s)), body: said(s.msgs), keep: 'end'});
  }
  for (const p of panes) {
    const text = read.get(p.id)?.trim() ?? '';
    if (p.kind === 'doc' && p.src) out.push({head: `${named('Document', p.title)}${where(p.src)}`, body: text || '(Only its name and address are known here: its text could not be read.)', keep: 'start'});
    else if (p.kind === 'video' && p.src) {
      const ch = (p.chapters ?? []).map(c => `- ${c.title}`).join('\n');
      out.push({head: `${named('Video', p.title)} (https://youtu.be/${p.src})`, body: ch ? `Its chapters:\n${ch}` : '(Only its title is known here: the video itself was not read.)', keep: 'start'});
    }
    else if (p.kind === 'code' && (text || p.file)) out.push({head: `Code${p.file ? ` file ${p.file.slice(0, 200)}` : ''}`, body: text || '(The file is open in the code panel; its contents could not be read.)', keep: 'start'});
    else if (p.kind === 'sketch') { const words = sketchWords(p); if (words) out.push({head: named('Words on the sketch', p.title), body: words, keep: 'start'}); }
    else if (p.kind === 'web' && p.src && /^https?:/.test(p.src)) out.push({head: `${named('Web page', p.title)}${where(p.src)}`, body: text || '(Only its address is known here.)', keep: 'start'});
  }
  return out;
}

/** Each part's share of a budget: a part shorter than an even share keeps all of it, and what it leaves goes to the longer ones. */
export function shares(sizes: number[], budget: number): number[] {
  const out = sizes.map(() => 0), order = sizes.map((_, i) => i).sort((a, b) => sizes[a] - sizes[b]);
  let left = Math.max(0, budget);
  order.forEach((i, k) => { const take = Math.min(sizes[i], Math.floor(left / (order.length - k))); out[i] = take; left -= take; });
  return out;
}

export type BoardSource = {
  /** what the test writer is sent */
  source: string;
  /** what the test is on, in the words the writer is asked in and a test with no name of its own is titled by ("Test on …") */
  about: string;
  /** how much of it is studied text: chats, and panel text the app could read */
  studied: number;
  /** how many parts were shortened to fit */
  cut: number};

/** The whole whiteboard as the test writer reads it: told plainly that it is the whole whiteboard, then every part under
 *  its own heading. Over the cap, each part gives way evenly: a chat keeps its newest part, a document its start. */
export function boardSource(title: string | undefined, panes: SourcePane[], read: ReadonlyMap<number, string> = new Map(), cap = WHOLE_CAP): BoardSource {
  const name = title?.replace(/\s+/g, ' ').trim().slice(0, 120), parts = partsOf(panes, read);
  const lead = `This is the whole whiteboard${name ? ` "${name}"` : ''}: every chat on it (main chats and side chats) and what its other panels hold. `
    + 'The test is on all of it together, never on one chat alone. Each part is under its own heading.';
  const CUT = '[Shortened to fit.]\n', frame = lead.length + parts.reduce((n, p) => n + p.head.length + 8 + CUT.length, 0);
  const room = shares(parts.map(p => p.body.length), cap - frame);
  let cut = 0;
  const blocks = parts.map((p, i) => {
    const whole = room[i] >= p.body.length;
    if (!whole) cut++;
    return `## ${p.head}\n${whole ? p.body : CUT + (p.keep === 'end' ? p.body.slice(p.body.length - room[i]) : p.body.slice(0, room[i]))}`;
  });
  const chats = panes.filter(p => p.kind === 'chat').reduce((n, p) => n + said(p.msgs).length, 0);
  const texts = panes.reduce((n, p) => n + (p.kind === 'chat' ? 0 : read.get(p.id)?.trim().length ?? 0), 0);
  return {source: [lead, ...blocks].join('\n\n'), about: name ? `everything on "${name}"` : 'everything on this whiteboard', studied: chats + texts, cut};
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What the setup card says the test covers: "2 chats, 4 side chats, 1 document and 1 code panel". */
export function holdsLine(panes: SourcePane[]): string {
  const has = (p: SourcePane) => !!said(p.msgs);
  const n = (f: (p: SourcePane) => unknown) => panes.filter(f).length;
  const list = [
    [n(p => p.kind === 'chat' && p.under === undefined && has(p)), 'chat'],
    [n(p => p.kind === 'chat' && p.under !== undefined && has(p)), 'side chat'],
    [n(p => p.kind === 'doc' && p.src), 'document'],
    [n(p => p.kind === 'video' && p.src), 'video'],
    [n(p => p.kind === 'code' && p.file), 'code file'],
    [n(p => p.kind === 'web' && p.src), 'web page'],
    [n(p => p.kind === 'sketch' && sketchWords(p)), 'sketch', 'sketches'],
  ].filter(([k]) => k).map(([k, word, many]) => count(k as number, word as string, many as string | undefined));
  return list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] ?? '';
}
