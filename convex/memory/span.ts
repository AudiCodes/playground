// Pure: the passage of his source a question is written from (learning-design-v2.md 3.1). The first that exists: a
// passage he highlighted that the idea came from, the video's captions around where the idea is said, the paper's page
// text, the tutor's own message that taught it. None of these: the idea is not asked. Nothing is ever written from a
// model's general knowledge.
import {contentWords} from './items';

export const SPAN_MAX = 1500;
const MIN_HIGHLIGHT_WORDS = 18, MIN_SHARED = 3, MIN_CHAT = 2;

export type Passage = {
  kind: 'highlight' | 'captions' | 'page' | 'chat';
  text: string;
  /** where it is from, as the source line says it: "12:40 in Lukin's talk", "your highlight in Evered 2023", "the chat" */
  label: string;
  /** automatic captions misspell names: a quote is matched nine words in ten */
  fuzzy?: boolean;
  /** what opens that place: a video's second, a panel, a message of the thread */
  videoId?: string; t?: number; panelId?: string; messageId?: string; boardId?: string; page?: number;
};

export type Sources = {
  highlights?: {quote: string; where: string; panelId?: string; boardId?: string}[];
  captions?: {videoId: string; title: string; cues: {t: number; text: string}[]; auto: boolean; boardId?: string}[];
  pages?: {title: string; text: string; page?: number; panelId?: string; boardId?: string}[];
  /** the passages a lesson taught this idea from (lessons.ts finished ties each point to one idea) */
  taught?: {text: string; label: string; kind: Passage["kind"]; videoId?: string; t?: number; page?: number; panelId?: string; fuzzy?: boolean; boardId?: string}[];
  /** the tutor's messages the idea was saved from, oldest first */
  chat?: {id: string; text: string; boardId?: string}[];
};

type IdeaText = {name: string; statement: string; aliases: string[]};
const clock = (t: number) => { const s = Math.max(0, Math.floor(t)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/** The stretch of consecutive chunks that says most about the idea, at most `max` characters: the best chunk, grown
 *  with its neighbours. Null when no stretch of three chunks shares three content words with the idea. */
function best(chunks: string[], idea: IdeaText, max: number, need = MIN_SHARED): {from: number; to: number; text: string; score: number} | null {
  const want = new Set(contentWords([idea.name, ...idea.aliases, idea.statement].join(' ')));
  const hits = chunks.map(c => new Set(contentWords(c).filter(w => want.has(w))));
  // (an idea is rarely said in one caption line: a chunk is scored with its two neighbours, each word once)
  const around = hits.map((h, i) => new Set([...h, ...(hits[i - 1] ?? []), ...(hits[i + 1] ?? [])]).size + h.size / 10);
  const at = around.indexOf(Math.max(...around));
  if (at < 0 || Math.floor(around[at]) < need) return null;
  let from = at, to = at, len = chunks[at].length;
  for (;;) {
    const before = from > 0 ? chunks[from - 1].length + 1 : Infinity, after = to < chunks.length - 1 ? chunks[to + 1].length + 1 : Infinity;
    // grow forward first: what follows a term is usually its explanation
    if (after !== Infinity && len + after <= max && (to - at <= at - from + 1 || before === Infinity || len + before > max)) { to++; len += after; }
    else if (before !== Infinity && len + before <= max) { from--; len += before; }
    else break;
  }
  return {from, to, text: squash(chunks.slice(from, to + 1).join(' ')).slice(0, max), score: around[at]};
}

const paragraphs = (text: string) => text.split(/\n\s*\n|(?<=[.!?])\s+(?=[A-Z0-9"“(])/).map(squash).filter(Boolean);

/** The passage to write a question on this idea from, or null when there is none and the idea is not asked. */
export function spanFor(idea: IdeaText, s: Sources, max = SPAN_MAX): Passage | null {
  for (const h of s.highlights ?? []) {
    const text = squash(h.quote);
    if (text.split(' ').length >= MIN_HIGHLIGHT_WORDS) return {kind: 'highlight', text: text.slice(0, max), label: `your highlight in ${h.where}`, ...(h.panelId && {panelId: h.panelId}), ...(h.boardId && {boardId: h.boardId})};
  }
  // (a lesson taught it from this passage: the question asks from the same lines)
  for (const p of s.taught ?? []) if (p.text.trim()) return {kind: p.kind, text: squash(p.text).slice(0, max), label: p.label, ...(p.videoId && {videoId: p.videoId}), ...(p.t !== undefined && {t: p.t}), ...(p.page && {page: p.page}), ...(p.panelId && {panelId: p.panelId}), ...(p.fuzzy && {fuzzy: true}), ...(p.boardId && {boardId: p.boardId})};
  for (const c of s.captions ?? []) {
    const cues = c.cues.filter(q => q.text.trim()), got = best(cues.map(q => q.text), idea, max);
    if (got) return {kind: 'captions', text: got.text, label: `${clock(cues[got.from].t)} in ${c.title}`, videoId: c.videoId, t: Math.floor(cues[got.from].t), ...(c.auto && {fuzzy: true}), ...(c.boardId && {boardId: c.boardId})};
  }
  // (a paper's pages: the page that says it best, not the first that mentions it, or every idea lands on the abstract)
  const top = (s.pages ?? []).map(p => ({p, got: best(paragraphs(p.text), idea, max)})).filter(x => x.got).sort((a, b) => b.got!.score - a.got!.score)[0];
  if (top) {
    const {p, got} = top as {p: NonNullable<Sources['pages']>[number]; got: NonNullable<typeof top.got>};
    return {kind: 'page', text: got.text, label: `${p.page ? `page ${p.page} of ` : ''}${p.title}`, ...(p.page && {page: p.page}), ...(p.panelId && {panelId: p.panelId}), ...(p.boardId && {boardId: p.boardId})};
  }
  for (const m of s.chat ?? []) {
    // (the idea was saved from this message, but a message teaches several: the stretch must still be about this one)
    const parts = paragraphs(m.text.replace(/```[\s\S]*?```/g, ' ').replace(/[*_#>`]+/g, ' ')), got = best(parts, idea, max, MIN_CHAT);
    if (got && got.text.split(' ').length >= MIN_HIGHLIGHT_WORDS) return {kind: 'chat', text: got.text, label: 'the chat', messageId: m.id, ...(m.boardId && {boardId: m.boardId})};
  }
  return null;
}

/** The line under an answer that says where the question came from: From 12:40 in Lukin's talk: "..." */
export const sourceLine = (p: Pick<Passage, 'label'>, quote: string) => `From ${p.label}: "${squash(quote)}"`;
