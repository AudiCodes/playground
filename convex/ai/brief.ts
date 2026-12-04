// A field brief: one page on what a person now knows about a field, written only from what is on one whiteboard.
// Pure, and read on both sides. Three shapes, in the order the data moves:
//   Material  what the whiteboard holds (materialOf reads it off the stored panels and the ideas saved from its chats)
//   Reply     what the model sent back, already parsed (briefAsk.ts), every point naming a source by id
//   Brief     what is stored and drawn (briefOf): only the points whose source is on the whiteboard, and whose quote,
//             when they carry one, is really in that source
import {v, type Infer} from 'convex/values';
import type {ReadingList} from './reading';

const source = v.object({
  id: v.string(),
  kind: v.union(v.literal('paper'), v.literal('video'), v.literal('chat')),
  title: v.string(),
  by: v.optional(v.string()),
  /** the panel it opens in on the whiteboard; a chat has none */
  open: v.optional(v.object({kind: v.union(v.literal('doc'), v.literal('video')), src: v.string()})),
});
const cited = v.object({text: v.string(), source: v.string()});
const quoted = v.object({text: v.string(), quote: v.string(), source: v.string()});

/** A brief as it is stored with its whiteboard. `sources` holds every source a point names, so the brief still reads
 *  (and still links) after a panel is closed. */
export const briefShape = v.object({
  topic: v.string(),
  at: v.number(),
  sources: v.array(source),
  what: v.array(cited),
  ideas: v.array(cited),
  bull: v.array(quoted),
  bear: v.array(quoted),
  /** shown in place of an empty bear case: that nothing skeptical was opened, and what kind of source would be */
  bearGap: v.optional(v.string()),
  questions: v.array(v.string()),
  next: v.array(v.object({source: v.string(), why: v.optional(v.string())})),
  /** points the model wrote that named no source on the whiteboard, or quoted words its source does not hold */
  dropped: v.number(),
});
export type Brief = Infer<typeof briefShape>;
export type Source = Infer<typeof source>;
export type Cited = Infer<typeof cited>;
export type Quoted = Infer<typeof quoted>;

export type Highlight = {source: string; quote: string; note: string};
export type Idea = {name: string; statement: string};
export type Material = {
  topic: string;
  /** what was opened, and the chat when anything came from it */
  sources: Source[];
  /** by source id, opened or not: the abstract of a paper that a reading list here holds */
  abstracts: Record<string, string>;
  highlights: Highlight[];
  ideas: Idea[];
  /** on a reading list here and never opened */
  unopened: Source[];
  /** how many messages the person sent in this whiteboard's chats */
  asked: number;
};

/** The passages of a source that a point may quote, each on its own: a paper's abstract, each passage highlighted in
 *  it, and each idea saved from their notes and chats. The person's own notes are not a source's words. */
export const quotable = (m: Material, id: string): string[] =>
  [m.abstracts[id], ...m.highlights.filter(h => h.source === id).map(h => h.quote)].filter(Boolean);  // saved ideas can be the tutor's words, so a bull or bear point never quotes one

/** What asking for a brief comes to: it was written and stored, or the one line saying what the whiteboard lacks. */
export type Written = {written: true} | {lacking: string};

export type Reply = {
  what: Cited[]; ideas: Cited[]; bull: Quoted[]; bear: Quoted[]; bearMissing?: string;
  questions: string[]; next: {source: string; why?: string}[];
};

export const CHAT = 'chat';
const MAX = {highlights: 60, ideas: 60, quote: 600, note: 400, abstract: 2400, what: 5, points: 8, cases: 5, questions: 6, next: 5};

const one = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const arxivIn = (src: string) => src.match(/^https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|html|pdf)\/([^?#\s]+?)(?:v\d+)?(?:\.pdf)?\/?(?:[?#].*)?$/)?.[1];
const people = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(', ')} and others` : names.join(', '));

type Panel = {type: string; state: unknown};
type State = {src?: unknown; title?: unknown; reading?: ReadingList; marks?: {quote?: unknown; note?: unknown}[]};

/** What a whiteboard holds for a brief. A paper or a video counts as opened while its panel is on the whiteboard, shown
 *  or minimized. */
export function materialOf(board: {title: string}, panels: Panel[], ideas: Idea[], asked: number): Material {
  const lists = panels.flatMap(p => { const r = p.type === 'reading' ? (p.state as State | null)?.reading : undefined; return r ? [r] : []; });
  const papers = new Map(lists.flatMap(r => r.papers ?? []).map(p => [p.arxivId, p]));
  const videos = new Map(lists.flatMap(r => r.videos ?? []).map(x => [x.id, x]));
  const sources: Source[] = [], abstracts: Record<string, string> = {}, highlights: Highlight[] = [];
  const opened = new Map<string, string>();  // a paper or a video, by what it is, to its source id: two panels on one paper are one source

  for (const p of panels) {
    const s = (p.state ?? {}) as State, src = typeof s.src === 'string' ? s.src.trim() : '';
    const paper = p.type === 'doc' && src ? arxivIn(src) ?? src : null, video = p.type === 'youtube' && src ? src : null;
    const key = paper ? `paper:${paper}` : video ? `video:${video}` : null;
    if (!key && p.type !== 'chat') continue;
    let id = key ? opened.get(key) : CHAT;
    if (!id) {
      id = `s${opened.size + 1}`;
      opened.set(key!, id);
      if (paper) {
        const listed = papers.get(paper);
        sources.push({id, kind: 'paper', title: one(s.title, 200) || listed?.title || 'Untitled paper', ...(listed?.authors.length && {by: people(listed.authors)}),
          ...(/^https?:\/\//i.test(src) && {open: {kind: 'doc' as const, src}})});
        if (listed?.summary) abstracts[id] = one(listed.summary, MAX.abstract);
      } else {
        const listed = videos.get(video!);
        sources.push({id, kind: 'video', title: one(s.title, 200) || listed?.title || 'Untitled video', ...(listed?.channel && {by: listed.channel}), open: {kind: 'video', src}});
      }
    }
    for (const m of Array.isArray(s.marks) ? s.marks : []) {
      const quote = one(m?.quote, MAX.quote), note = one(m?.note, MAX.note);
      if (quote || note) highlights.push({source: id, quote, note});
    }
  }

  const kept = ideas.slice(0, MAX.ideas).map(i => ({name: one(i.name, 120), statement: one(i.statement, 400)})).filter(i => i.statement);
  const marked = highlights.slice(0, MAX.highlights);
  if (kept.length || marked.some(h => h.source === CHAT)) sources.push({id: CHAT, kind: 'chat', title: 'Your notes and chats here'});

  const unopened: Source[] = [];
  for (const p of papers.values()) if (!opened.has(`paper:${p.arxivId}`)) {
    const id = `r${unopened.length + 1}`;
    unopened.push({id, kind: 'paper', title: p.title, ...(p.authors.length && {by: people(p.authors)}), open: {kind: 'doc', src: `https://arxiv.org/abs/${p.arxivId}`}});
    if (p.summary) abstracts[id] = one(p.summary, MAX.abstract);
  }
  for (const x of videos.values()) if (!opened.has(`video:${x.id}`))
    unopened.push({id: `r${unopened.length + 1}`, kind: 'video', title: x.title, ...(x.channel && {by: x.channel}), open: {kind: 'video', src: x.id}});

  return {topic: one(lists[0]?.topic, 120) || one(board.title, 120), sources, abstracts, highlights: marked, ideas: kept, unopened, asked};
}

/** Why no brief can be written from this yet, in one line; null when there is enough. */
export function lacking(m: Material): string | null {
  const opened = m.sources.filter(s => s.kind !== 'chat').length;
  if (opened < 2) return `A brief needs at least two papers or videos open on this whiteboard, and ${opened === 1 ? 'one is' : 'none are'} so far.`;
  if (!m.highlights.length && !m.ideas.length && !m.asked) return 'A brief is written from your highlights, notes and chats, and this whiteboard has none yet. Highlight a passage, or ask the tutor about what you opened.';
  return null;
}

// Compared with white space, case and the shape of quote marks and dashes taken out: a PDF and a model both vary those.
const flat = (s: string) => s.toLowerCase().replace(/[‘’“”"'`]/g, '').replace(/[‐-―-]/g, '').replace(/\s+/g, '');
const MIN_QUOTE = 15;
/** Whether these words are in the text, as one run. A few characters prove nothing, so a very short quote is not one. */
export function holdsQuote(text: string | undefined, quote: string): boolean {
  const q = flat(quote.replace(/^[\s.…"'“‘]+|[\s.…"'”’]+$/g, ''));
  return q.length >= MIN_QUOTE && !!text && flat(text).includes(q);
}

export const NO_BEAR = 'Nothing you opened argues against it. A critique, a failed replication or a paper from a competing approach would fill this in.';

const line = (s: unknown, max = 400) => one(s, max).replace(/\s*—\s*/g, ', ');

/** The brief that is kept: the model's reply with every point checked against the whiteboard. A point that names no
 *  source here is dropped, and so is a bull or bear point whose quote is not in the source it names. */
export function briefOf(reply: Reply, m: Material, at: number): Brief {
  const opened = new Set(m.sources.map(s => s.id)), listed = new Map(m.unopened.map(s => [s.id, s]));
  let dropped = 0;
  const citedOnly = (points: Cited[], max: number) => points.flatMap(p => {
    const text = line(p.text);
    if (!text) return [];
    if (!opened.has(p.source)) { dropped++; return []; }
    return [{text, source: p.source}];
  }).slice(0, max);
  const quotedOnly = (points: Quoted[]) => points.flatMap(p => {
    const text = line(p.text), quote = one(p.quote, MAX.quote);
    if (!text) return [];
    if (!opened.has(p.source) || !quotable(m, p.source).some(t => holdsQuote(t, quote))) { dropped++; return []; }
    return [{text, quote, source: p.source}];
  }).slice(0, MAX.cases);

  const what = citedOnly(reply.what, MAX.what), ideas = citedOnly(reply.ideas, MAX.points);
  const bull = quotedOnly(reply.bull), bear = quotedOnly(reply.bear);
  const picked = new Set<string>();
  const asked = reply.next.flatMap(n => {
    if (!listed.has(n.source) || picked.has(n.source)) return [];
    picked.add(n.source);
    const why = line(n.why, 240);
    return [{source: n.source, ...(why && {why})}];
  }).slice(0, MAX.next);
  const next = asked.length ? asked : m.unopened.slice(0, 3).map(s => ({source: s.id}));
  return {
    topic: m.topic, at, what, ideas, bull, bear,
    ...(!bear.length && {bearGap: line(reply.bearMissing, 240) || NO_BEAR}),
    questions: reply.questions.map(q => line(q, 300)).filter(Boolean).slice(0, MAX.questions),
    next, dropped,
    sources: [...m.sources, ...next.map(n => listed.get(n.source)!)],
  };
}

/** A brief that says nothing: every sentence and idea was dropped, so there is nothing worth storing. */
export const isEmpty = (b: Brief) => !b.what.length && !b.ideas.length;

/** The whiteboard's material as the model reads it. Everything in it came from papers, pages and chats, so it is
 *  handed over as records, each under the id of its source. */
export function materialText(m: Material): {sources: string; material: string; unopened: string} {
  const name = (s: Source) => `[${s.id}] ${s.kind}: "${s.title}"${s.by ? ` by ${s.by}` : ''}`;
  const parts = m.sources.map(s => {
    const lines = [
      ...(m.abstracts[s.id] ? [`Abstract: ${m.abstracts[s.id]}`] : []),
      ...m.highlights.filter(h => h.source === s.id).map(h => (h.quote ? `Highlighted: "${h.quote}"${h.note ? `. Their note: ${h.note}` : ''}` : `Their note: ${h.note}`)),
      ...(s.id === CHAT ? m.ideas.map(i => `Saved idea: ${i.statement}`) : []),
    ];
    return `${name(s)}\n${lines.length ? lines.map(l => `- ${l}`).join('\n') : '- (opened; nothing in it was highlighted, and none of its text is held)'}`;
  });
  return {
    sources: m.sources.map(name).join('\n'),
    material: parts.join('\n\n'),
    unopened: m.unopened.length ? m.unopened.map(s => `${name(s)}${m.abstracts[s.id] ? `. Abstract: ${m.abstracts[s.id].slice(0, 500)}` : ''}`).join('\n') : '(nothing: every item on the reading list was opened, or there is no reading list)',
  };
}

const urlOf = (s: Source) => (!s.open ? null : s.open.kind === 'video' ? `https://youtu.be/${s.open.src}` : s.open.src);

/** The brief as Markdown, for the clipboard: the same sections in the same order, each source a link. */
export function toMarkdown(b: Brief): string {
  const by = new Map(b.sources.map(s => [s.id, s]));
  const link = (id: string) => { const s = by.get(id); if (!s) return ''; const u = urlOf(s); return u ? `[${s.title}](${u})` : s.title; };
  const cases = (points: Quoted[]) => points.map(p => `- ${p.text}\n  > "${p.quote}" (${link(p.source)})`).join('\n');
  const parts = [
    `# Field brief: ${b.topic}`,
    `## What it is\n${b.what.map(p => `${p.text} (${link(p.source)})`).join(' ')}`,
    `## Key ideas\n${b.ideas.map(p => `- ${p.text} (${link(p.source)})`).join('\n')}`,
    `## Bull case\n${b.bull.length ? cases(b.bull) : 'No line in what you opened makes the case for it yet.'}`,
    `## Bear case\n${b.bear.length ? cases(b.bear) : b.bearGap ?? NO_BEAR}`,
    `## Open questions\n${b.questions.length ? b.questions.map(q => `- ${q}`).join('\n') : 'None found.'}`,
    `## Read next\n${b.next.length ? b.next.map(n => `- ${link(n.source)}${n.why ? `: ${n.why}` : ''}`).join('\n') : 'Nothing on the reading list is left unopened.'}`,
  ];
  return `${parts.join('\n\n')}\n`;
}
