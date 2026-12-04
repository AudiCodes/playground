// A link the learner or the tutor names, as the kind of source it is. Pure, and read on both sides: the chat box uses it
// to tell that a message hands in a source (Board.tsx), the backend to read that source (convex/handIn.ts), and a
// Map to say what one of its lines is (map.ts).
import {publicHttps} from '../../../convex/ai/publicHost';
import {arxivId, arxivPaper} from './arxiv';

/** video: YouTube. paper: arXiv, or any address that ends in .pdf. post: one post on X. page: anything else. */
export type LinkKind = 'video' | 'paper' | 'post' | 'page';
/** url: the address in its plain form (an arXiv paper as its abstract page, a post on x.com). id: the video's id, the
 *  paper's arXiv id, or the post's number; a PDF and a page have none. handle: who posted, for a post. */
export type Link = {kind: LinkKind; url: string; id?: string; handle?: string};

const YT = /^(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com)$|^youtu\.be$/;
const X = /^(?:www\.|mobile\.)?(?:x|twitter)\.com$/;

/** What a public https address points at; null for anything that is not one (this Mac, a bare IP, another scheme). */
export function linkOf(address: string): Link | null {
  const url = publicHttps(address.trim().replace(/^http:\/\//i, 'https://'));
  if (!url) return null;
  const u = new URL(url), host = u.hostname.toLowerCase();
  if (YT.test(host)) {
    const id = url.match(/(?:[?&]v=|youtu\.be\/|\/embed\/|\/shorts\/|\/live\/)([\w-]{11})(?![\w-])/)?.[1];
    return id ? {kind: 'video', url, id} : {kind: 'page', url};
  }
  const paper = arxivPaper(url);
  if (paper) return {kind: 'paper', url: `https://arxiv.org/abs/${paper}`, id: paper};
  if (X.test(host)) {
    const m = u.pathname.match(/^\/(\w{1,15})\/status(?:es)?\/(\d{5,25})(?:\/|$)/);
    return m ? {kind: 'post', url: `https://x.com/${m[1]}/status/${m[2]}`, id: m[2], handle: m[1]} : {kind: 'page', url};
  }
  return /\.pdf$/i.test(u.pathname) ? {kind: 'paper', url} : {kind: 'page', url};
}

const ADDRESS = /\bhttps?:\/\/[^\s<>"']+|(?<![\w@./-])(?:www\.)?(?:youtube\.com|youtu\.be|arxiv\.org|x\.com|twitter\.com)\/[^\s<>"']+/gi;
// an arXiv id typed by itself, or after the word arXiv: "2408.08292", "arxiv 2408.08292v2", "arXiv:2408.08292"
const BARE_ARXIV = /^(?:arxiv[:\s]\s*)?(\d{4}\.\d{4,5}(?:v\d+)?)$|\barxiv[:\s]\s*(\d{4}\.\d{4,5}(?:v\d+)?)(?![\w.])/i;

/** A message that hands in one source: a link by itself, or a link with words around it ("open this", "is this legit",
 *  or a whole question about it), which go to the tutor with it. words: what they wrote around it. null when the message
 *  holds no link, or more than one (which of them to open is the learner's to say). */
export function handedIn(message: string): {link: Link; words: string} | null {
  const text = message.trim(), found = text.match(ADDRESS) ?? [];
  if (found.length > 1) return null;
  let link: Link | null = null, rest = text;
  if (found.length === 1) {
    const raw = found[0].replace(found[0].includes('(') ? /[.,;:!?]+$/ : /[.,;:!?)]+$/, '');  // the sentence's own full stop or bracket is not part of the address
    link = linkOf(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    rest = text.replace(found[0], ' ');
  } else {
    const m = text.match(BARE_ARXIV), id = m && arxivId(m[1] ?? m[2]);
    if (id) { link = {kind: 'paper', url: `https://arxiv.org/abs/${id}`, id}; rest = text.replace(m![0], ' '); }
  }
  if (!link) return null;
  return {link, words: rest.replace(/\s+/g, ' ').trim()};
}

/** A message that is nothing but two or more links: their plain addresses in order, each once. Null with one link
 *  (handedIn), with words around them (which is a question for the tutor), or when one is not a public address. */
export function severalLinks(message: string): string[] | null {
  const text = message.trim(), urls: string[] = [];
  let rest = text;
  for (const found of text.match(ADDRESS) ?? []) {
    const raw = found.replace(found.includes('(') ? /[.,;:!?]+$/ : /[.,;:!?)]+$/, ''), link = linkOf(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!link) return null;
    if (!urls.includes(link.url)) urls.push(link.url);
    rest = rest.replace(found, ' ');
  }
  return urls.length < 2 || rest.replace(/[\s,;()]+/g, '') ? null : urls;
}

/** The link of a learner's message that handed one in and never got its source read (nothing in `handed`): the send
 *  that stored it was cut off before the source opened. Null for any other message, and for one the learner stopped.
 *  line: the address the app itself sent to open a line of the map (never shown as the learner's own message). */
export const unopenedHandIn = (m: {who: string; text: string; quiet?: boolean; line?: boolean; handed?: unknown; stopped?: boolean; images?: unknown[]; quote?: unknown}): Link | null =>
  (m.who === 'me' && (!m.quiet || m.line) && !m.handed && !m.stopped && !m.images?.length && !m.quote ? handedIn(m.text)?.link ?? null : null);

/** A line of the map opened by a press: its source opens beside the chat and the tutor is asked nothing. Looking is
 *  free; the brief waits for the learner's first question, or their press on Brief me. (A link the learner pasted is
 *  their own hand-in, and is briefed as before.) */
export const opensUnasked = (thread: {who: string; line?: boolean; text?: string}[]): boolean => thread.length === 1 && !!thread[0].line;
/** A channel resting there: it holds only the app's opening for its line, the source is read, and nothing was answered. */
export const awaitsBrief = (msgs: {who: string; text?: string; line?: boolean; handed?: unknown; stopped?: boolean}[]): boolean =>
  msgs.length === 1 && msgs[0].who === 'me' && !!msgs[0].line && !!msgs[0].handed && !msgs[0].stopped;
