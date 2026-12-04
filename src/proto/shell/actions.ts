// What the tutor's own session asks the whiteboard to do (local/board-tools.mjs). Each request rides in the answer's text as
// one line, <pg-action>{"do":"open_video",...}</pg-action>, written by the local bridge when the session calls a whiteboard tool.

import {asClipRow, asImageRow, asMadeRow} from '../../../convex/ai/shownImages';

import {publicHttps} from '../../../convex/ai/publicHost';
import {asAsks, askNo, asTutorOffer, type Ask, type TutorOffer} from './asks';
import {parseSpec, type SketchSpec} from '../../../local/sketch-spec.mjs';

export type Action =
  // asked: the learner asked for it themselves, so it opens with no question (one an answer; Board.tsx act)
  | {do: 'open_video'; title: string; speaker?: string; part?: string; start_seconds?: number; asked?: true}
  | {do: 'open_page'; url: string; title?: string; asked?: true}
  | {do: 'seek_video'; seconds: number}
  // a channel's tutor was asked for the next line of the map (change_line): the app opens that line's channel
  | {do: 'open_line'; id: string}
  | {do: 'status'; text: string; map?: true}  // something slow is under way (a video being made, the map rewritten): shown while the answer streams, never stored
  // source 'whiteboard': everything on it (never one chat). asked: the learner asked for it; false is the tutor's own idea, which the whiteboard may drop (offer.ts)
  | {do: 'make_test'; source: 'paper' | 'whiteboard'; asked?: boolean; first?: number; last?: number; focus?: string; count?: number; mode?: 'easy' | 'normal'}
  | {do: 'fix_test'; tasks: number[]; complaint: string; test?: string}
  // the tutor's ask_learner: questions the chat box shows with choices to tap (asks.ts). no: the set's own way out ("Just draft it")
  | {do: 'ask'; questions: Ask[]; no?: string}
  // the tutor's offer_learner: a suggestion on the chat box that he may take, decline or ignore (asks.ts)
  | {do: 'offer'; offer: TutorOffer}
  // a diagram for the Sketch panel, as a graph with no coordinates; replace takes the tutor's earlier drawing off first
  | {do: 'draw_sketch'; spec: SketchSpec; replace: boolean}
  // a chat that makes a test asks for it to be made from what it gathered: the whiteboard shows a card to confirm (Gathered.tsx)
  | {do: 'build_test'; title: string; goal: string; parts: 'both' | 'test' | 'tasks'; mode: 'easy' | 'normal'; count?: number};

const OPEN = '<pg-action>', CLOSE = '</pg-action>';
const MARKER = /[ \t]*<pg-action>([\s\S]*?)<\/pg-action>[ \t]*\n?/g;

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : undefined);
const secs = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 86_400 ? Math.floor(v) : undefined);

/** A parsed marker as an action the board can carry out; null when it is not one (unknown kind, missing or wrong fields). */
export function asAction(raw: unknown): Action | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Record<string, unknown>;
  if (a.do === 'open_video') {
    const title = str(a.title, 200);
    if (!title) return null;
    const out: Action = {do: 'open_video', title};
    const speaker = str(a.speaker, 120), part = str(a.part, 200), start = secs(a.start_seconds);
    if (speaker) out.speaker = speaker;
    if (part) out.part = part;
    if (start !== undefined) out.start_seconds = start;
    if (a.asked === true) out.asked = true;
    return out;
  }
  if (a.do === 'open_page') {
    const url = str(a.url, 2000);
    if (!url || !publicHttps(url)) return null;  // never this Mac, the home network or a bare address
    const title = str(a.title, 200);
    return {do: 'open_page', url, ...(title && {title}), ...(a.asked === true && {asked: true as const})};
  }
  if (a.do === 'open_line') return typeof a.id === 'string' && /^n\d{1,6}$/.test(a.id) ? {do: 'open_line', id: a.id} : null;
  if (a.do === 'seek_video') {
    const seconds = secs(a.seconds);
    return seconds === undefined ? null : {do: 'seek_video', seconds};
  }
  if (a.do === 'status') return typeof a.text === 'string' && a.text.length <= 60 ? {do: 'status', text: a.text.trim(), ...(a.map === true && {map: true as const})} : null;  // '' takes the line down
  if (a.do === 'ask') { const questions = asAsks(a.questions), no = askNo(a.no); return questions ? {do: 'ask', questions, ...(no && {no})} : null; }
  if (a.do === 'offer') { const offer = asTutorOffer(a.offer); return offer ? {do: 'offer', offer} : null; }
  if (a.do === 'draw_sketch') {
    const {spec} = parseSpec(a.spec);  // the same check the tool ran before it wrote this line
    return spec ? {do: 'draw_sketch', spec, replace: a.replace === true} : null;
  }
  if (a.do === 'fix_test') {
    const tasks = Array.isArray(a.tasks) ? [...new Set(a.tasks.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 6))] : [];
    const complaint = str(a.complaint, 1000), test = str(a.test, 200);
    return tasks.length && complaint ? {do: 'fix_test', tasks, complaint, ...(test && {test})} : null;
  }
  if (a.do === 'build_test') {
    const title = str(a.title, 120), goal = str(a.goal, 600);
    if (!title || !goal || (a.parts !== 'both' && a.parts !== 'test' && a.parts !== 'tasks') || (a.mode !== 'easy' && a.mode !== 'normal')) return null;
    const count = typeof a.count === 'number' && Number.isInteger(a.count) && a.count >= 1 && a.count <= 6 ? a.count : undefined;
    return {do: 'build_test', title, goal, parts: a.parts, mode: a.mode, ...(count && {count})};
  }
  if (a.do === 'make_test') {
    const page = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 5000 ? v : undefined);
    const out: Action = {do: 'make_test', source: a.source === 'paper' ? 'paper' : 'whiteboard', ...(typeof a.asked === 'boolean' && {asked: a.asked})};
    const first = page(a.first), last = page(a.last), focus = str(a.focus, 600), count = page(a.count);
    if (first) out.first = first;
    if (last && last >= (first ?? 1)) out.last = last;
    if (focus) out.focus = focus;
    if (count && count <= 6) out.count = count;
    if (a.mode === 'easy' || a.mode === 'normal') out.mode = a.mode;
    return out;
  }
  return null;
}

/** The answer's text without its action lines, and the actions in the order they were asked for. With keepRows (the tutor's
 *  own session), the image rows it shows stay in the text where they were written. A marker still being
 *  streamed (an unclosed one, or the first characters of its opening tag at the very end) is hidden, not shown as text. */
export function takeActions(text: string, keepRows = false): {text: string; actions: Action[]} {
  const actions: Action[] = [];
  let out = text.replace(MARKER, (whole, json: string) => {
    try {
      const raw: unknown = JSON.parse(json), a = asAction(raw);
      if (a) actions.push(a);
      else if (keepRows && (asImageRow(raw) || asClipRow(raw) || asMadeRow(raw))) return `\n\n${whole.trim()}\n\n`;  // an image row is part of the answer (shownImages.ts), not a request
    } catch { /* a marker that is not JSON is dropped */ }
    return '';
  });
  const open = out.lastIndexOf(OPEN);
  if (open >= 0 && out.indexOf(CLOSE, open) < 0) out = out.slice(0, open);
  else for (let n = Math.min(OPEN.length - 1, out.length); n > 0; n--) {
    if (out.endsWith(OPEN.slice(0, n))) { out = out.slice(0, -n); break; }
  }
  return {text: out.replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').replace(/[ \t]+$/, ''), actions};
}
