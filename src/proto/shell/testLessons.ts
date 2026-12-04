// Where a test's result hands a missed idea to its lesson: the one function between a test and the lessons build
// (lesson/store.ts openLessonForIdea, which opens the lesson on the source the idea came from).
import {openLessonForIdea} from './lesson/store';

/** A lesson lined up by a test: the idea it is on, its name, the test that lined it up, and that test's main session. */
export type LessonAsk = {idea: string; name: string; test: string; session: string};

/** Opens the lesson on one missed idea. False when the idea has no source to teach it from. */
export const openLesson = (a: LessonAsk): Promise<boolean> => openLessonForIdea(a.idea).catch(() => false);
