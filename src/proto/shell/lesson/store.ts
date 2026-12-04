// Which lesson is open, and his three remembered choices about lessons: where it opens (beside the source, or given the
// whole panel), whether it runs with drawings, and whether to stop asking him to say it back at the end. Other parts of the app start one through startLesson (an idea or a
// whole source) and openLessonForIdea (a missed test question); the app binds the Convex client and its navigation once.
import {useSyncExternalStore} from 'react';
import type {ConvexReactClient} from 'convex/react';
import {api} from '../../../../convex/_generated/api';
import type {Id} from '../../../../convex/_generated/dataModel';
import {upNext} from '../map';

/** What to start a lesson on. idea: one idea of a source (its words, and its id when it is a saved idea). material:
 *  the whole source. A source is its whiteboard, the channel a map line opens. */
export type LessonScope = {kind: 'idea'; boardId: string; idea: string; nodeId?: string} | {kind: 'material'; boardId: string};
export type Where = 'beside' | 'whole';
type Open = {id: string; boardId: string};
type State = {open: Open | null; where: Where; draw: boolean; noBack: boolean};

const KEY = {open: 'pg.lesson.open', where: 'pg.lesson.where', draw: 'pg.lesson.draw', noBack: 'pg.lesson.noBack'} as const;
const read = <T,>(k: string, fallback: T): T => { try { const v = localStorage.getItem(k); return v === null ? fallback : JSON.parse(v) as T; } catch { return fallback; } };
let state: State = {open: read<Open | null>(KEY.open, null), where: read<Where>(KEY.where, 'beside'), draw: read<boolean>(KEY.draw, false), noBack: read<boolean>(KEY.noBack, false)};
const subs = new Set<() => void>();
const put = (next: Partial<State>) => {
  state = {...state, ...next};
  try { localStorage.setItem(KEY.open, JSON.stringify(state.open)); localStorage.setItem(KEY.where, JSON.stringify(state.where)); localStorage.setItem(KEY.draw, JSON.stringify(state.draw)); localStorage.setItem(KEY.noBack, JSON.stringify(state.noBack)); } catch { /* private mode: it lasts this visit */ }
  subs.forEach(f => f());
};
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useLessonState = () => useSyncExternalStore(subscribe, () => state);

let client: ConvexReactClient | null = null, go: ((boardId: string) => void) | null = null;
/** Called once by the app: the Convex client, and how to show a source's whiteboard. */
export function bindLessons(c: ConvexReactClient, navigate: (boardId: string) => void) { client = c; go = navigate; }
/** Takes him to a whiteboard, as the app's own navigation does (the talk-through after a second miss, talk.ts). */
export const goToBoard = (boardId: string) => go?.(boardId);

/** Start a lesson (or resume the one already kept for the same scope) and open it beside its source. */
export async function startLesson(scope: LessonScope, opts: {navigate?: boolean} = {}): Promise<string> {
  if (!client) throw new Error('Lessons are not ready yet.');
  const {boardId, ...rest} = scope;
  const {id} = await client.mutation(api.lessons.start, {boardId: boardId as Id<'whiteboards'>, scope: rest.kind === 'idea' ? {kind: 'idea', idea: rest.idea, ...(rest.nodeId && {nodeId: rest.nodeId})} : {kind: 'material'}});
  put({open: {id, boardId}});
  if (opts.navigate !== false) go?.(boardId);
  return id;
}

/** Open a lesson on one of his saved ideas, on the source it came from. False when the idea has no source to teach from. */
export async function openLessonForIdea(nodeId: string): Promise<boolean> {
  if (!client) return false;
  const got = await client.mutation(api.lessons.forIdea, {nodeId});
  if (!got) return false;
  put({open: {id: got.id, boardId: got.boardId}});
  go?.(got.boardId);
  return true;
}

/** Start a lesson from a line of a map: its channel is opened first (made, the first time), then the lesson on the whole
 *  of its source or on one idea of it. */
export async function startLessonOnLine(map: string, line: string, scope: {kind: 'idea'; idea: string; nodeId?: string} | {kind: 'material'}): Promise<string> {
  if (!client) throw new Error('Lessons are not ready yet.');
  const {id: boardId} = await client.mutation(api.maps.openChannel, {boardId: map as Id<'whiteboards'>, nodeId: line});
  return startLesson({...scope, boardId} as LessonScope);
}

/** "A short lesson on the next idea": the next line of the map, on its first idea, or on all of it when it names none. */
export async function startLessonOnNext(map: string): Promise<boolean> {
  if (!client) return false;
  const m = await client.query(api.maps.get, {boardId: map as Id<'whiteboards'>}), n = m && upNext(m);
  if (!n) return false;
  const idea = n.ideas?.[0]?.name ?? n.learn?.[0];
  await startLessonOnLine(map, n.id, idea ? {kind: 'idea', idea} : {kind: 'material'});
  return true;
}

export const openLesson = (id: string, boardId: string) => put({open: {id, boardId}});
/** Leaving is one press and loses nothing: the place is kept on the lesson. */
export const closeLesson = () => put({open: null});
export const setWhere = (where: Where) => put({where});
export const setDraw = (draw: boolean) => put({draw});
/** "Don't ask me to say it back": one press, kept on this device, for every lesson. */
export const setNoBack = (noBack: boolean) => put({noBack});
