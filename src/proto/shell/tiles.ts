// What a new panel offers (Board.tsx draws it). One table: a tile either opens a panel at once, or branches into a row of
// options with the chat box under them. A stored panel's kind is untouched by any of this.
import {AcademicCapIcon, ArrowUpTrayIcon, AtSymbolIcon, BookOpenIcon, ChatBubbleOvalLeftIcon, CodeBracketIcon, CommandLineIcon, CursorArrowRaysIcon, DocumentCheckIcon, DocumentTextIcon, GlobeAltIcon, LightBulbIcon, MapIcon, PencilIcon, PlayCircleIcon, RectangleStackIcon} from '@heroicons/react/24/outline';
import type {Kind} from './Board';
import {toUrl} from './browse';

type Icon = typeof PlayCircleIcon;
/** The panel a tile or an option opens. */
export type Open = {kind: Kind; src?: string; title?: string; asked?: string};
/** What a whiteboard is about, as far as it shows: its title when it was given one, and what its other panels hold. */
export type Topic = {title?: string; holds: string[]};
/** What an option does: opens a panel, takes a PDF from this Mac, has the tutor steer a browser (`steer` is what is asked
 *  when nothing was typed), or says something to the tutor about this whiteboard. */
type Does = {open: Open} | {upload: 'pdf'} | {steer: string} | {say: (topic: Topic) => string};
/** off: why this cannot be picked here. It is shown in place of the hint. */
export type Option = {id: string; label: string; hint: string; Icon: Icon; off?: string} & Does;
/** A tile's second step. example: what the chat box suggests asking. link: the panel a pasted address opens, if it reads as one. */
export type Branch = {options: Option[]; example: string; link: (typed: string) => Open | null};
export type Tile = {id: string; label: string; hint?: string; Icon: Icon; open: Open | Branch};
/** What the learner was choosing when they asked: it rides on their first message, for the tutor only.
 *  topic: sent along when the tutor is left to choose, so it knows what to choose for. */
export type Picking = {tile: string; steer?: true; topic?: Topic};
/** What picking an option or sending the chat box comes to. */
export type Outcome = {open: Open} | {upload: 'pdf'} | {ask: {text: string; picking: Picking}};

export const ICONS: Record<Kind, Icon> = {chat: ChatBubbleOvalLeftIcon, video: PlayCircleIcon, sketch: PencilIcon, doc: DocumentTextIcon, code: CodeBracketIcon, vscode: CodeBracketIcon, web: GlobeAltIcon, reading: BookOpenIcon, brief: DocumentCheckIcon, post: AtSymbolIcon, map: MapIcon};

export const ytId = (s: string) => s.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/)?.[1];
export const paperSrc = (url: string) => (/^https?:\/\/\S+$/i.test(url.trim()) ? url.trim() : undefined);
/** A link to a paper or a page, as the reader panel that opens it. */
export function paperPane(typed: string): Open | null {
  const u = paperSrc(typed);
  if (!u || !/^https?:\/\/\S+\.\S+$/.test(u)) return null;
  try { const at = new URL(u); return {kind: 'doc', src: u, title: at.hostname.replace(/^www\./, '') + at.pathname}; } catch { return null; }
}
/** Material: a YouTube link is a video, any other link is a paper, and plain words are a search for a video. */
export function material(typed: string): Open | null {
  const t = typed.trim(), id = ytId(t);
  if (!t) return null;
  if (id) return {kind: 'video', src: id};
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return paperPane(t);
  if (!/\s/.test(t) && /^[^\s/]+\.[a-z]{2,}(?:[/?#]|$)/i.test(t)) return paperPane(`https://${t}`);  // a link pasted without its https
  return {kind: 'video', asked: t};
}
// one address and nothing else: words, an address inside a sentence, or a bare name like main.py are for the tutor
const address = (typed: string) => { const t = typed.trim(); return t && !/\s/.test(t) && (/^https?:\/\//i.test(t) || /^(?:www\.[^\s/:]+|[^\s/:]+\.[a-z]{2,}\/)/i.test(t)) ? t : null; };
// (toUrl refuses this Mac and its network, which a reader panel must not be pointed at either)
const paper = (typed: string): Open | null => { const t = address(typed), o = t ? material(t) : null; return o && !o.asked && (o.kind !== 'doc' || toUrl(o.src ?? '')) ? o : null; };
const page = (typed: string): Open | null => { const t = address(typed), src = t ? toUrl(t) : null; return src ? {kind: 'web', src} : null; };
/** A document is written in a Browser panel at its address; a PDF is read in the reader. */
const written = (typed: string): Open | null => (/\.pdf(?:[?#]|$)/i.test(typed.trim()) ? paper(typed) : page(typed));

/** local: the owner's dev server, where the Code and VS Code panels exist. desktop: the app, where a Browser panel is a real browser. */
export function tilesFor({local, desktop}: {local: boolean; desktop: boolean}): Tile[] {
  // these sites refuse to be shown inside another page, and a Browser panel outside the app is one framed page (Web.tsx)
  const site = (id: string, label: string, hint: string, Icon: Icon, src: string): Option => ({id, label, hint, Icon, open: {kind: 'web', src, title: label}, ...(!desktop && {off: 'Mac app only'})});
  // the tutor's browser tools drive the app's own browser (local/board-tools.mjs browser_*): there is none to drive on the web
  const steer = (ask: string): Option => ({id: 'steer', label: 'Steer a browser', hint: 'I click, you watch', Icon: CursorArrowRaysIcon, steer: ask, ...(!desktop && {off: 'Mac app only'})});
  return [
    {id: 'chat', label: 'Chat', Icon: ICONS.chat, open: {kind: 'chat'}},
    {id: 'web', label: 'Browser', Icon: ICONS.web, open: {kind: 'web'}},
    {id: 'material', label: 'Video or paper', Icon: RectangleStackIcon, open: {example: 'find a good video on backpropagation', link: paper, options: [
      site('arxiv', 'arXiv', 'Find a paper', AcademicCapIcon, 'https://arxiv.org/'),
      // outside the app YouTube cannot be framed, so the Video panel's own search stands in for it
      desktop ? site('youtube', 'YouTube', 'Find a video', PlayCircleIcon, 'https://www.youtube.com/') : {id: 'youtube', label: 'YouTube', hint: 'Find a video', Icon: PlayCircleIcon, open: {kind: 'video'}},
      {id: 'pick', label: 'You pick', hint: 'I choose for you', Icon: LightBulbIcon, say: t => (t.title ? `Pick the best video or paper on "${t.title}" and open it.` : t.holds.length ? 'Pick the best video or paper to go with what is on this whiteboard, and open it.' : 'Pick a video or paper for me. Ask me what this whiteboard is about first.')},
      steer('Steer the browser to material for what this whiteboard is about. If you cannot tell what it is about, ask me first.'),
    ]}},
    {id: 'document', label: 'Document', hint: 'Where you write', Icon: ICONS.doc, open: {example: 'open my bio lecture notes', link: written, options: [
      site('gdocs', 'Google Doc', 'Write in Docs', DocumentTextIcon, 'https://docs.google.com/document/u/0/'),
      site('notion', 'Notion', 'Your workspace', BookOpenIcon, 'https://www.notion.so/'),
      {id: 'pdf', label: 'PDF or file', hint: 'A PDF from this Mac, opened in the reader', Icon: ArrowUpTrayIcon, upload: 'pdf'},
      steer('Steer the browser to the document I want to work in. Ask me which one first.'),
    ]}},
    {id: 'code', label: 'Code', hint: 'Where you practice', Icon: ICONS.code, open: {example: 'open a notebook for my stats homework', link: page, options: [
      ...(local ? [{id: 'mac', label: 'On this Mac', hint: 'Files and a terminal', Icon: CommandLineIcon, open: {kind: 'code' as const}}, {id: 'vscode', label: 'VS Code', hint: 'The editor, in a panel', Icon: ICONS.vscode, open: {kind: 'vscode' as const}}] : []),
    ]}},
    {id: 'sketch', label: 'Sketch', Icon: ICONS.sketch, open: {kind: 'sketch'}},
  ];
}

export const branchOf = (t: Tile): Branch | null => ('kind' in t.open ? null : t.open);

/** A whiteboard's title is a topic only once it was named: by hand, or by its first question. */
const PLACEHOLDER = /^(Whiteboard|Chat|Project|Test) \d+$/;
export const topicOf = (title: string | undefined, holds: string[]): Topic => {
  const t = title?.replace(/\s+/g, ' ').trim();
  return {...(t && !PLACEHOLDER.test(t) && {title: t.slice(0, 120)}), holds: holds.slice(0, 8).map(h => h.slice(0, 120))};
};

/** What picking an option comes to. `typed` is what sits in the chat box: Steer a browser carries it out when there is any.
 *  `topic` is the whiteboard's: it goes with every request that leaves the choosing to the tutor. */
export function chosen(tile: Tile, o: Option, typed = '', topic: Topic = {holds: []}): Outcome | null {
  if (o.off) return null;
  if ('open' in o) return {open: o.open};
  if ('upload' in o) return {upload: o.upload};
  const known = (topic.title || topic.holds.length) && {topic};
  if ('steer' in o) return {ask: {text: typed.trim() || o.steer, picking: {tile: tile.label, steer: true, ...(!typed.trim() && known)}}};
  return {ask: {text: o.say(topic), picking: {tile: tile.label, ...known}}};
}

/** What sending the chat box under a tile's options comes to: an address alone opens as its panel, anything else is asked of
 *  the tutor. With pictures attached it is always asked: a picture is for the tutor, and a panel cannot take it. */
export function typedInto(tile: Tile, typed: string, pictures = false): Outcome | null {
  const t = typed.trim(), open = t && !pictures ? branchOf(tile)?.link(t) : null;
  return !t && !pictures ? null : open ? {open} : {ask: {text: t, picking: {tile: tile.label}}};
}

/** The learner's message as the tutor reads it: what they were choosing is named first, then their words as they wrote them. */
export function forTutor(text: string, p: Picking | undefined): string {
  if (!p) return text;
  const how = p.steer
    ? 'They picked "Steer a browser": do what they ask in the Browser panel beside this chat with your browser tools (browser_open, browser_read, browser_click, browser_type) while they watch. If you have no browser tools, say so in one line and help another way.'
    : 'Their message says what they want in that panel: open it as a panel when you can, otherwise help them get to it.';
  const board = p.topic && [p.topic.title && `This whiteboard is titled "${p.topic.title}".`, p.topic.holds.length && `Its other panels hold: ${p.topic.holds.join('; ')}.`].filter(Boolean).join(' ');
  return `[The learner was adding a ${p.tile} panel to this whiteboard when they sent this. ${how}${board ? ` ${board}` : ''}]\n\n${text.trim()}`;
}
