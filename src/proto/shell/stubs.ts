// The seams the box's offers read through, owned by the other round 6 builds: tests (madeTests.ts), lessons
// (lesson/store.ts), the map's offer number (map.ts) and the video panel. Once stubs (R6-BOX.md), now the real ones.
import {openLessonForIdea, startLesson as startStored, startLessonOnLine, startLessonOnNext} from './lesson/store';
import {PROFILE, type Profile} from './triggers';

const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode: this page only */ } };

/** What a test or a lesson covers: a line of the map, one idea, or a piece of material. */
export type Scope = {kind: 'line'; nodeId: string; text: string; boardId?: string} | {kind: 'idea'; ideaId: string; name: string} | {kind: 'piece'; boardId: string; text: string} | {kind: 'map'; mapId: string};

// ---- How much the app offers unasked on a map is the map's own number (map.ts offerLevel, set by the map tutor and
// moved by what he does): it rides on the ledger (convex/offers.ts) and moves through maps.change (Bank.ts).

// ---- A kept test (madeTests.ts) on the scope: a line's or a piece's source, or a map's finished lines. make is the
// chat's maker (Board.tsx makeKept), given the whiteboard the test is on; here is the whiteboard the chat is on.
export function startTest(scope: Scope, make: (boardId: string) => void, here: string | undefined) {
  const on = scope.kind === 'map' ? scope.mapId : scope.kind === 'idea' ? here : scope.boardId ?? here;
  if (on) make(on);
}

// ---- A lesson (lesson/store.ts) on the scope, opened beside its source. False when there is nothing to teach it from.
export async function startLesson(scope: Scope, map?: string): Promise<boolean> {
  if (scope.kind === 'idea') return openLessonForIdea(scope.ideaId);
  if (scope.kind === 'map') return startLessonOnNext(scope.mapId);
  if (scope.boardId) { await startStored({kind: 'material', boardId: scope.boardId}); return true; }
  if (scope.kind === 'line' && map) { await startLessonOnLine(map, scope.nodeId, {kind: 'material'}); return true; }
  return false;
}

// ---- the profile (Settings, "How you like to learn"). Kept on this device, like the suggestions setting before it.
const KEY = 'pg.learnProfile', OFTEN = 'pg.suggestions';
export function profile(): Profile {
  let p: Partial<Profile> = {};
  try { p = JSON.parse(get(KEY) ?? '{}') as Partial<Profile>; } catch { /* a hand-edited value: the defaults */ }
  const often = get(OFTEN);
  return {briefs: p.briefs ?? PROFILE.briefs, recommendTest: p.recommendTest ?? PROFILE.recommendTest, often: often === 'off' || often === 'fewer' ? often : 'on'};
}
export function setProfile(p: Partial<Profile>) {
  const {often, ...rest} = {...profile(), ...p};
  put(KEY, JSON.stringify(rest)); put(OFTEN, often);
  dispatchEvent(new CustomEvent('pg:profile'));
}

// ---- Whether a video is playing beside the chat (never interrupt a video): the video panel says so (Board.tsx Video).
let playing = false;
export const videoPlaying = (): boolean => playing;
export const setVideoPlaying = (on: boolean) => { playing = on; };
/** A piece of material finished: the video played to its end. Board.tsx turns it into a moment for the offers. */
export const PIECE_DONE = 'pg:piece-done';
