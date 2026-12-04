// A passage the learner highlighted in a paper and asked about. It rides on their message: the thread shows it as a quote
// above their words, and the tutor is told plainly which passage "this" and "they" refer to.
import {z} from 'zod';

export const MAX_PASSAGE = 1500;

export const Passage = z.object({
  text: z.string().min(1).max(MAX_PASSAGE + 40),
  title: z.string().max(300),
  page: z.number().int().min(1).max(100_000),
  pageEnd: z.number().int().min(1).max(100_000).optional(),  // set when the highlight runs onto a later page
  trimmed: z.boolean().optional(),  // the highlight was longer than MAX_PASSAGE: this is its start
});
export type Passage = z.infer<typeof Passage>;

/** A selection read off a PDF's text layer as running prose: lines joined, a word split over a line end rejoined, spaces
 *  single. A hyphen at a line end is taken as a split word when lowercase letters meet across it ("con-\nstrained"); one
 *  before a capital or a digit is kept ("Vision-\nLanguage"). `context` is the text around the selection, one line of the
 *  page per line: a compound the page also prints unbroken ("real-robot") keeps its hyphen, and so does one the selection
 *  itself repeats. A true compound that broke at its hyphen and appears nowhere else loses it: the page cannot tell the two apart. */
export function cleanPassage(raw: string, context = ''): string {
  const seen = `${context}\n${raw}`.toLowerCase();
  const printed = (a: string, b: string) => new RegExp(`(^|[^a-z])${a}[-\u2010\u2011]${b}([^a-z]|$)`, 'm').test(seen);
  return raw.replace(/\u00ad/g, '').replace(/\r/g, '')
    .replace(/([A-Za-z]*[a-z]{2})[-\u2010\u2011][ \t]*\n[ \t]*([a-z]+)/g, (_, a: string, b: string) => (printed(a.toLowerCase(), b) ? `${a}-${b}` : a + b))
    .replace(/\s+/g, ' ').trim();
}

/** The passage held to `max` characters, cut at a word end. */
export function trimPassage(text: string, max = MAX_PASSAGE): {text: string; trimmed: boolean} {
  if (text.length <= max) return {text, trimmed: false};
  const cut = text.slice(0, max + 1), at = cut.lastIndexOf(' ');
  return {text: cut.slice(0, at > max * 0.6 ? at : max).trimEnd(), trimmed: true};
}

/** A paper's name short enough for a chip: the part before its subtitle, else its first words. */
export function shortTitle(title: string, max = 36): string {
  const t = title.replace(/\s+/g, ' ').trim().replace(/\.pdf$/i, '');
  const head = t.split(/:\s|\s[-–—]\s/)[0];
  const use = head.length >= 3 && head.length <= max ? head : t;
  if (use.length <= max) return use || 'Paper';
  const cut = use.slice(0, max + 1), at = cut.lastIndexOf(' ');
  return `${cut.slice(0, at > max * 0.5 ? at : max).trimEnd()}…`;
}

export const pagesOf = (p: {page: number; pageEnd?: number}) => (p.pageEnd && p.pageEnd !== p.page ? `pp. ${p.page} to ${p.pageEnd}` : `p. ${p.page}`);

/** "EgoScale, p. 6": where the passage is from, as the chip and the thread say it. */
export const sourceLine = (p: {title: string; page: number; pageEnd?: number}) => `${shortTitle(p.title)}, ${pagesOf(p)}`;

/** The learner's message as the tutor reads it: the passage named as what their words are about, then their words. */
export function withReferent(text: string, p: Passage | undefined): string {
  if (!p) return text;
  const where = `${p.title.trim() ? `"${p.title.replace(/\s+/g, ' ').trim()}"` : 'the paper open beside this chat'}, ${p.pageEnd && p.pageEnd !== p.page ? `pages ${p.page} to ${p.pageEnd}` : `page ${p.page}`}`;
  return [`[The learner highlighted this passage in ${where}${p.trimmed ? ' (its start; the highlight ran on)' : ''}. Their message below is about it: "this", "they" and "it" refer to this passage.]`,
    `<passage>\n${p.text}\n</passage>`, text.trim()].filter(Boolean).join('\n\n');
}
