// Whether a lesson's finished screen may offer a test on its source (TestAfter.tsx), by the offer caps.
import {blocked, TRIGGERS, type Profile, type Raised} from '../triggers';

const midnight = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const WORDS = 'Test yourself on this source?';

/** Whether the line may show, from what was offered before and how much this map offers. Pure, for the test. */
export function testAfterLesson(a: {key: string; level: 0 | 1 | 2; shown: Raised[]; declined: string[]; boardId: string; now: number; sessionStart: number; profile: Pick<Profile, 'often' | 'recommendTest'>}): boolean {
  const mine = a.shown.find(o => o.key === a.key), others = a.shown.filter(o => o.key !== a.key);
  if (a.declined.includes(a.key) || mine?.end) return false;
  // (shown and not answered yet: it is still up, as a docked card stays up across a reload)
  if (mine) return true;
  // (no stacking: a card still up on this source's chat keeps the line away)
  if (others.some(o => !o.end && o.boardId === a.boardId)) return false;
  return blocked({trigger: TRIGGERS['test-line'], words: WORDS, level: a.level, profile: a.profile, shown: others, now: a.now, dayStart: midnight(a.now), sessionStart: a.sessionStart}) === null;
}

