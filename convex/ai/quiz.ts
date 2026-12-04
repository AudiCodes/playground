// A test on something the learner studied on a whiteboard (a paper's pages, a chat): a few lessons in the same shape as a
// subject's tasks (src/drill/engine.ts Atom), so the drill, the grader and the memory serve them unchanged. The material is
// sent inline; two prompts write it: prompts/test-plan.md picks the lessons, prompts/test-atom.md writes each one.
import {generateText, type LanguageModel} from 'ai';
import {z} from 'zod';
import {fill, parseJson} from './core';
import type {Atom} from '../../src/drill/engine';

export const MAX_SOURCE = 120_000;  // characters of material read (about 30 pages of a paper)
export const MAX_LESSONS = 6;

const text = z.string().min(1);
export const TestPlan = z.object({
  title: text,
  lessons: z.array(z.object({title: text, question: text, classes: z.array(text).min(2).max(4)})).min(1).max(MAX_LESSONS),
});
export type TestPlan = z.infer<typeof TestPlan>;

const side = z.object({case: text, verdict: text, locator: z.string().optional()});
const points = z.array(text).min(1);
export const Lesson = z.object({
  title: text, rule: text,
  terms: z.array(z.object({term: text, meaning: text})).max(8).default([]),
  pairs: z.array(z.object({subject: text, differs_in: text, a: side, b: side})).min(1).max(4),
  questions: z.array(z.object({q: text, rule: z.string().optional(), must_include: points, variants: z.array(z.object({q: text, must_include: points})).min(1).max(3)})).min(1).max(4),
  practice: z.array(z.object({q: text, answer: text, must_include: z.array(text).optional()})).min(8).max(16),
});
export type Lesson = z.infer<typeof Lesson>;

const ask = async <T>(model: LanguageModel, prompt: string, schema: z.ZodType<T>, signal?: AbortSignal) =>
  parseJson((await generateText({model, prompt, maxRetries: 1, abortSignal: signal})).text, schema);

/** How many lessons a test gets when none was asked for: about one per 12,000 characters, 2 to 4. */
export const lessonCount = (chars: number, asked?: number) =>
  asked ? Math.min(MAX_LESSONS, Math.max(1, Math.floor(asked))) : Math.min(4, Math.max(2, Math.round(chars / 12_000)));

export const plan = (model: LanguageModel, a: {source: string; ask: string; count: number}, signal?: AbortSignal) =>
  ask(model, fill('test-plan', {ask: a.ask, count: `exactly ${a.count}`, source: a.source, note: ''}), TestPlan, signal);

/** One lesson planned again after the learner said what was wrong with it: a different decision, never one the other lessons teach. */
export async function replan(model: LanguageModel, a: {source: string; test: string; lessons: {title: string; question: string}[]; index: number; complaint: string}, signal?: AbortSignal) {
  const old = a.lessons[a.index], others = a.lessons.filter((_, i) => i !== a.index);
  const note = `\n\nThis plans a replacement for one lesson of the test "${a.test}". The lesson being replaced: "${old.title}" (${old.question}). `
    + `The learner said this about it: ${a.complaint}\nFix exactly that. If the complaint is about the lesson's idea, pick a different idea from the material; if it is about wording or cases, keep the idea and say it better.`
    + (others.length ? ` The test's other lessons, which it must not repeat: ${others.map(l => `"${l.title}"`).join(', ')}.` : '');
  return (await ask(model, fill('test-plan', {ask: `a replacement lesson for the test "${a.test}"`, count: 'exactly 1', source: a.source, note}), TestPlan, signal)).lessons[0];
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A written lesson as the drill's atom, or why it cannot be served. Verdicts are matched to the planned classes whatever
 *  their case; a pair must show two different verdicts; items keyed to no class are dropped, and at least 10 must remain
 *  (the drill serves 10 practice items before it can call a lesson firm). */
export function toAtom(id: string, classes: string[], l: Lesson): {atom: Atom} | {error: string} {
  const cls = (v: string) => classes.find(c => same(c, v));
  const pairs = l.pairs.flatMap(p => { const a = cls(p.a.verdict), b = cls(p.b.verdict); return a && b && a !== b ? [{...p, a: {...p.a, verdict: a}, b: {...p.b, verdict: b}}] : []; });
  const practice = l.practice.flatMap(p => { const answer = cls(p.answer); return answer ? [{q: p.q, answer, ...(p.must_include?.length && {must_include: p.must_include})}] : []; });
  if (!pairs.length) return {error: 'The lesson has no example pair with two different answers.'};
  if (practice.length < 10) return {error: 'The lesson has too few practice questions matched to its answers: it needs at least 10.'};
  const terms = Object.fromEntries(l.terms.map(t => [t.term, t.meaning]));
  return {atom: {id, title: l.title, rule: l.rule, classes, pairs, questions: l.questions.map(q => ({...q, rule: q.rule || undefined})), practice, ...(l.terms.length && {terms})}};
}

/** One lesson written, with one more try when the first cannot be served. */
export async function lesson(model: LanguageModel, a: {source: string; plan: TestPlan; index: number; id?: string; complaint?: string}, signal?: AbortSignal): Promise<{atom: Atom} | {error: string}> {
  const it = a.plan.lessons[a.index];
  const prompt = fill('test-atom', {
    test: a.plan.title, lessons: a.plan.lessons.map((l, i) => `${i + 1}. ${l.title}`).join('; '), index: String(a.index + 1),
    title: it.title, question: it.question, classes: JSON.stringify(it.classes), source: a.source,
    note: a.complaint ? `\n\nThis lesson replaces one the learner rejected. They said: ${a.complaint}\nDo not repeat that fault.` : '',
  });
  let last = 'The lesson could not be written.';
  for (let round = 0; round < 2; round++) {
    try {
      const got = toAtom(a.id ?? `t${a.index + 1}`, it.classes, await ask(model, round ? `${prompt}\n\nYour last answer could not be used: ${last} Write the whole lesson again.` : prompt, Lesson, signal));
      if ('atom' in got) return got;
      last = got.error;
    } catch (e) { if (signal?.aborted) throw e; last = e instanceof Error ? e.message.slice(0, 200) : last; }
  }
  return {error: last};
}
