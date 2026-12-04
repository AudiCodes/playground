// A mock test: one sitting of mixed written questions across every lesson of a test, answered with no hints and graded only
// at the end (../mocks.ts keeps the sittings). prompts/mock.md writes the questions from, in order of preference, the test's
// past papers, then its lessons and the material they were written from; the learner's own notes on it (memory nodes) are
// listed either way. A test with no lessons ("Test only") gets its questions from the material alone.
import {generateText, type LanguageModel} from 'ai';
import {z} from 'zod';
import {fill, parseJson} from './core';
import {shuffle, verdictOf, type Atom} from '../../src/drill/engine';

export const MAX_PAPERS = 60_000;  // characters of past papers read
export const MIN_QUESTIONS = 3;  // a sitting with fewer is not worth sitting: the writing counts as failed

export type MockLesson = {taskId: string; title: string; question: string; atom: Atom};
export type MockMaterial = {title: string; lessons: MockLesson[]; source: string; papers: string; nodes: string[]};
/** One question of a sitting, whole: the grader and the end screen need nothing else.
 *  options: the verdicts to choose from. points: the answer key, verdict first. why: the one line shown at the end.
 *  rule: what the grader is told the lesson teaches. taskId: the lesson it tests, absent in a test with no lessons. */
export type MockQuestion = {q: string; options: string[]; points: string[]; why: string; rule: string; taskId?: string};
export type MockMark = {right: boolean; hits: boolean[]; note?: string};

/** How many questions a sitting has: two a lesson, 6 to 12; 8 when the test has no lessons. */
export const mockSize = (lessons: number) => (lessons ? Math.min(12, Math.max(6, lessons * 2)) : 8);

const text = z.string().min(1);
export const Written = z.object({
  title: z.string().optional(),
  questions: z.array(z.object({lesson: z.number().optional(), q: text, verdicts: z.array(text).optional(), must_include: z.array(text).min(1), why: text})).min(1),
});
export type Written = z.infer<typeof Written>;

const bare = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Every case a lesson has already shown the learner in the drill: a mock question must not be one of them. */
export const seenCases = (a: Atom) => [
  ...(a.pairs ?? []).flatMap(p => [p.a.case, p.b.case]),
  ...(a.questions ?? []).map(q => q.q),
  ...(a.practice ?? []).map(p => p.q),
];

// what a lesson's own data can add when the writer left it short: its variants first (the drill shows a variant only after
// a miss), then practice items that carry a key. (A stored lesson is any JSON, and an imported one may lack a list.)
const spares = (l: MockLesson): MockQuestion[] => [
  ...(l.atom.questions ?? []).flatMap(q => (q.variants ?? []).map(v => ({q: v.q, points: v.must_include}))),
  ...(l.atom.practice ?? []).flatMap(p => (p.must_include ? [{q: p.q, points: p.must_include}] : [])),
].flatMap(x => {
  const verdict = verdictOf(x.points, l.atom.classes);
  return verdict ? [{q: x.q, options: l.atom.classes, points: [verdict, ...x.points.slice(1)], why: l.atom.rule, rule: l.atom.rule, taskId: l.taskId}] : [];
});

/** The sitting, from what the writer wrote. A question is kept when its key names exactly one of its verdicts and its case
 *  is not one the drill already showed. With lessons: every lesson is covered (its own variants fill in where the writer
 *  wrote nothing usable for it), the lessons take turns so none crowds the others out, and the order is then mixed by seed.
 *  With no lessons: the written questions in the writer's order. Never more than size. */
export function compose(lessons: MockLesson[], written: Written['questions'], size: number, seed: string): MockQuestion[] {
  if (!lessons.length) {
    return written.flatMap((w): MockQuestion[] => {
      const options = [...new Set((w.verdicts ?? []).map(v => v.trim()).filter(Boolean))].slice(0, 4), verdict = options.length >= 2 ? verdictOf(w.must_include, options) : null;
      return verdict ? [{q: w.q, options, points: [verdict, ...w.must_include.slice(1, 3)], why: w.why, rule: w.why}] : [];
    }).filter((x, i, all) => all.findIndex(y => bare(y.q) === bare(x.q)) === i).slice(0, size);
  }
  const buckets = lessons.map((l, i) => {
    const seen = new Set(seenCases(l.atom).map(bare));
    const own = written.filter(w => w.lesson === i + 1).flatMap((w): MockQuestion[] => {
      const verdict = verdictOf(w.must_include, l.atom.classes);
      return verdict && !seen.has(bare(w.q)) ? [{q: w.q, options: l.atom.classes, points: [verdict, ...w.must_include.slice(1, 3)], why: w.why, rule: l.atom.rule, taskId: l.taskId}] : [];
    });
    return [...own, ...spares(l)].filter((x, k, all) => all.findIndex(y => bare(y.q) === bare(x.q)) === k);
  });
  const picked: MockQuestion[] = [];
  for (let round = 0; picked.length < size && buckets.some(b => b.length > round); round++)
    for (const b of buckets) if (b[round] && picked.length < size) picked.push(b[round]);
  return shuffle(picked.length, seed).map(i => picked[i]);
}

/** The cold answers a graded sitting adds to what the learner knows: one per question that tests a lesson. The item never
 *  starts with a lesson's id, so the drill, which replays a lesson from its own rows, does not read these as its steps. */
export const mockEvidence = (mockId: string, questions: MockQuestion[], marks: MockMark[], answers?: string[]) =>
  // (a question left blank counts against the score, but it is not an answer: it says nothing about what the learner knows)
  questions.flatMap((q, i) => (q.taskId && marks[i] && (!answers || answers[i]?.trim()) ? [{item: `mock:${mockId}:${i}`, taskId: q.taskId, result: marks[i].right ? 'right' as const : 'wrong' as const}] : []));

const lessonsBlock = (lessons: MockLesson[]) => !lessons.length ? 'This test has no lessons: write the questions from the material alone, and give each its own verdicts.'
  : `The test's lessons. Every lesson gets at least one question, and each question tests exactly one lesson, using that lesson's rule and verdicts.\n\n${lessons.map((l, i) =>
    `Lesson ${i + 1}: ${l.title}\nDeciding question: ${l.question}\nRule: ${l.atom.rule}\nVerdicts: ${l.atom.classes.join('; ')}\nCases the learner has already seen (never reuse or reword one):\n${seenCases(l.atom).map(c => `- ${c}`).join('\n')}`).join('\n\n')}`;

export const mockPrompt = (m: MockMaterial, size: number) => fill('mock', {
  test: m.title, count: String(size), lessons: lessonsBlock(m.lessons),
  nodes: m.nodes.length ? `What the learner was taught, from their own study notes, one idea a line. Make sure the sitting covers these ideas where the material supports them:\n${m.nodes.map(n => `- ${n}`).join('\n')}` : '',
  papers: m.papers.trim() ? `Past papers for this test, set by the learner's school. Model the questions on them first: the same topics, the same kind of ask and the same difficulty, with new cases. Never copy a past-paper question word for word.\n\n${m.papers.slice(0, MAX_PAPERS)}` : '',
  source: m.source.trim() || '(nothing beyond the lessons above)',
});

/** One sitting written, with one more try when the first leaves too few usable questions. */
export async function write(model: LanguageModel, m: MockMaterial, seed: string, signal?: AbortSignal): Promise<{title?: string; questions: MockQuestion[]} | {error: string}> {
  const size = mockSize(m.lessons.length), prompt = mockPrompt(m, size);
  let last = 'The questions could not be written.';
  for (let round = 0; round < 2; round++) {
    try {
      const got = parseJson((await generateText({model, prompt: round ? `${prompt}\n\nYour last answer could not be used: ${last} Write every question again.` : prompt, maxRetries: 1, abortSignal: signal})).text, Written);
      const questions = compose(m.lessons, got.questions, size, seed);
      if (questions.length >= MIN_QUESTIONS) return {title: got.title?.trim() || undefined, questions};
      last = 'Too few of the questions had a key that names one of the verdicts.';
    } catch (e) { if (signal?.aborted) throw e; last = e instanceof Error ? e.message.slice(0, 200) : last; }
  }
  return {error: last};
}
