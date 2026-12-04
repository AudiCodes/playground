// Where an account is on its way in, read once from what is stored (profiles.onboarding) and never from a step number
// anywhere else. about and key are whole pages. walk: a short lesson and a short test to click through (walk/), skippable.
// board: the pages are done and the app opens the first whiteboard. done: every account after that.
export type Entry = 'about' | 'key' | 'walk' | 'board' | 'done';
/** The whole pages a new account passes through before the app. */
export type EntryPage = Extract<Entry, 'about' | 'key'>;
export type StoredOnboarding = {step: number; done: boolean};

// board keeps the number the first in-app step always had, so a tab still running an older build reads it as "in the app"
// (walk is 4: an older build reads any step past key as board, so it lets such an account straight in)
const STEP: Record<Exclude<Entry, 'done'>, number> = {about: 0, key: 1, walk: 4, board: 5};

/** Steps 2 and 3 were "name a course" and "approve its plan", which a new account is no longer asked; 5 and 6 were the
 *  course tour. An account stored on any of them has finished the pages, so it reads as board.
 *  An account that already has a course (an import, or one made before this) is not walked in again. */
export function entryOf(o: StoredOnboarding, hasCourse: boolean): Entry {
  if (o.done || hasCourse) return 'done';
  return o.step === STEP.about ? 'about' : o.step === STEP.key ? 'key' : o.step === STEP.walk ? 'walk' : 'board';
}

export const storedEntry = (e: Entry): StoredOnboarding => (e === 'done' ? {step: STEP.board, done: true} : {step: STEP[e], done: false});
