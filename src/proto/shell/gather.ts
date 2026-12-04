// A test made in a chat (a whiteboard whose purpose is 'test'): the pure parts of what the shell shows for it.
// The rules for the sources themselves are in convex/gatherRules.ts; the card is Gathered.tsx.
import type {SourceView} from '../../../convex/gatherRules';
import type {TestParts} from './data';

/** What a test is made of (stored as 'both' | 'test' | 'tasks'): the name on the choice and the one line under it. */
export const PARTS: [TestParts, string, string][] = [
  ['both', 'Lessons + mock test', 'Short lessons with questions first, then a mock test at the end.'],
  ['test', 'Mock test only', 'Skip the lessons and go straight to the mock test.'],
  ['tasks', 'Lessons only', 'Short lessons with questions, and no mock test.'],
];

/** How written answers are graded (stored as the mode 'easy' | 'normal'): the name on the choice and the one line under it. */
export const GRADING: ['easy' | 'normal', string, string][] = [
  ['easy', 'Answer only', 'Only your answer is graded.'],
  ['normal', 'Answer and reason', 'Your answer and your reason are both graded.'],
];
export const gradingName = (mode: 'easy' | 'normal') => GRADING.find(([k]) => k === mode)![1];

/** What the tutor asked to be made (its make_test_from_sources), or the learner from the card: confirmed there before anything is written. */
export type BuildAsk = {title: string; goal: string; parts: TestParts; mode: 'easy' | 'normal'; count?: number};

/** A new request from the tutor while the card is already asking: the tutor's fields come in, and whatever the learner
 *  changed on the card by hand (touched) stays as they set it. */
export function mergeAsk(shown: BuildAsk | null, asked: BuildAsk, touched: ReadonlySet<keyof BuildAsk>): BuildAsk {
  if (!shown) return asked;
  return {...asked, ...Object.fromEntries([...touched].filter(k => k in shown).map(k => [k, shown[k]]))};
}

const n = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;

/** The card's one-line count of what is saved: "3 files, 1 old exam". */
export function gatheredLine(sources: Pick<SourceView, 'kind' | 'words'>[]): string {
  if (!sources.length) return 'No material yet';
  const papers = sources.filter(s => s.kind === 'paper').length;
  return [n(sources.length, 'file'), papers && n(papers, 'old exam')].filter(Boolean).join(', ');
}

/** What a finished test was written from, as the server reported it: never more than was used. */
export function madeFrom(r: {sources: number; papers: number; cut: number}): string {
  const from = [r.sources && n(r.sources, 'file'), r.papers && n(r.papers, 'old exam')].filter(Boolean).join(' and ');
  return `${from ? `Written from ${from}.` : ''}${r.cut ? ` ${n(r.cut, 'long file was', 'long files were')} shortened to fit.` : ''}`.trim();
}
