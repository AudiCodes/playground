import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MockLanguageModelV4} from 'ai/test';
import {compose, mockEvidence, mockPrompt, mockSize, write, type MockLesson, type Written} from './mock';
import {nextStep, passes, type Atom} from '../../src/drill/engine';
import {computeMastery} from '../memory/mastery';

const atom = (id: string, classes: string[]): Atom => ({
  id, title: `Lesson ${id}`, rule: `Look at the thing. It is ${classes.join(' or ')}.`, classes,
  pairs: [{subject: 's', differs_in: 'd', a: {case: `${id} pair case a`, verdict: classes[0]}, b: {case: `${id} pair case b`, verdict: classes[1]}}],
  questions: [{q: `${id} drill question`, must_include: [classes[0], 'a fact'], variants: [{q: `${id} variant`, must_include: [classes[1], 'another fact']}]}],
  practice: [{q: `${id} practice with a key`, answer: classes[0], must_include: [classes[0], 'fact']}, {q: `${id} practice pick`, answer: classes[1]}],
});
const lessons: MockLesson[] = [
  {taskId: 'task1', title: 'One', question: 'Which?', atom: atom('t1', ['hot', 'cold'])},
  {taskId: 'task2', title: 'Two', question: 'Which?', atom: atom('t2', ['wet', 'dry'])},
  {taskId: 'task3', title: 'Three', question: 'Which?', atom: atom('t3', ['fast', 'slow'])},
];
const w = (lesson: number | undefined, q: string, must_include: string[], verdicts?: string[]): Written['questions'][number] => ({lesson, q, must_include, why: `why ${q}`, ...(verdicts && {verdicts})});

const usage = {inputTokens: {total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined}, outputTokens: {total: 1, text: 1, reasoning: undefined}};
const replying = (...texts: string[]) => {
  const prompts: string[] = [];
  let n = 0;
  const model = new MockLanguageModelV4({doGenerate: async o => {
    prompts.push(JSON.stringify(o.prompt));
    return {content: [{type: 'text', text: texts[Math.min(n++, texts.length - 1)]}], finishReason: {unified: 'stop', raw: undefined}, usage, warnings: []};
  }});
  return {model, prompts};
};

test('a sitting has two questions a lesson, between 6 and 12, and 8 with no lessons', () => {
  assert.deepEqual([0, 1, 3, 4, 6, 9].map(mockSize), [8, 6, 6, 8, 12, 12]);
});

test('every lesson is in the sitting, with the writer\'s questions tied to its task and its verdicts', () => {
  const got = compose(lessons, [w(1, 'new case A', ['Hot', 'it glows']), w(2, 'new case B', ['dry', 'no water']), w(3, 'new case C', ['slow', 'it lags'])], 6, 'seed');
  assert.equal(got.length, 6);
  for (const l of lessons) assert.ok(got.some(q => q.taskId === l.taskId), `${l.title} is covered`);
  const a = got.find(q => q.q === 'new case A')!;
  assert.deepEqual([a.options, a.points, a.why, a.rule], [['hot', 'cold'], ['hot', 'it glows'], 'why new case A', lessons[0].atom.rule]);
});

test('a lesson the writer skipped is filled from its own variants, never from the drill\'s first question', () => {
  const got = compose(lessons, [w(1, 'new case A', ['hot', 'x']), w(1, 'new case A2', ['cold', 'y'])], 6, 'seed');
  assert.ok(got.some(q => q.taskId === 'task2' && q.q === 't2 variant'));
  assert.ok(got.some(q => q.taskId === 'task3'));
  assert.ok(!got.some(q => /drill question|pair case|practice pick/.test(q.q)));
});

test('a question is dropped when it repeats a case the drill showed, names no verdict, or names a lesson that is not there', () => {
  const got = compose(lessons, [w(1, 'T1 drill question!', ['hot', 'x']), w(1, 'no verdict here', ['warm', 'x']), w(9, 'lost', ['hot', 'x']), w(undefined, 'untied', ['hot', 'x'])], 12, 'seed');
  assert.ok(!got.some(q => /drill question|no verdict|lost|untied/i.test(q.q)));
});

test('one lesson never crowds the others out of a short sitting', () => {
  const many = [1, 2, 3, 4, 5, 6, 7, 8].map(i => w(1, `case ${i}`, ['hot', 'x']));
  const got = compose(lessons, many, 6, 'seed');
  assert.deepEqual(['task1', 'task2', 'task3'].map(t => got.filter(q => q.taskId === t).length), [2, 2, 2]);
});

test('the order is mixed, and the same for the same sitting', () => {
  const written = lessons.flatMap((_, i) => [1, 2, 3, 4].map(k => w(i + 1, `case ${i}.${k}`, [lessons[i].atom.classes[0], 'x'])));
  const a = compose(lessons, written, 12, 'one').map(q => q.q), b = compose(lessons, written, 12, 'one').map(q => q.q), c = compose(lessons, written, 12, 'two').map(q => q.q);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.deepEqual([...a].sort(), [...c].sort());
});

test('with no lessons each question carries its own verdicts, and one without them is dropped', () => {
  const got = compose([], [w(undefined, 'q1', ['up', 'x'], ['up', 'down']), w(undefined, 'q2', ['up', 'x']), w(undefined, 'q3', ['sideways', 'x'], ['up', 'down']), w(undefined, 'q1', ['down', 'x'], ['up', 'down'])], 8, 'seed');
  assert.deepEqual(got.map(q => [q.q, q.options, q.points[0], q.taskId]), [['q1', ['up', 'down'], 'up', undefined]]);
});

test('the prompt lists the lessons with the cases already seen, the learner\'s notes, and past papers before the material', () => {
  const p = mockPrompt({title: 'Heat', lessons, source: 'THE SOURCE', papers: 'PAPER ONE', nodes: ['Heat flows from hot to cold']}, 6);
  assert.match(p, /Lesson 2: Two/);
  assert.match(p, /- t1 drill question/);
  assert.match(p, /- Heat flows from hot to cold/);
  assert.ok(p.indexOf('PAPER ONE') > 0 && p.indexOf('PAPER ONE') < p.indexOf('THE SOURCE'));
  const bare = mockPrompt({title: 'Heat', lessons: [], source: 'THE SOURCE', papers: '', nodes: []}, 8);
  assert.match(bare, /no lessons/);
  assert.doesNotMatch(bare, /Past papers for this test|study notes/);
});

test('a reply with too few usable questions is asked for once more, then the writing fails in plain words', async () => {
  const good = JSON.stringify({title: 'Heat mock', questions: [w(undefined, 'q1', ['up', 'a'], ['up', 'down']), w(undefined, 'q2', ['down', 'b'], ['up', 'down']), w(undefined, 'q3', ['up', 'c'], ['up', 'down'])]});
  const bad = JSON.stringify({questions: [w(undefined, 'q1', ['sideways'], ['up', 'down'])]});
  const m = {title: 'Heat', lessons: [], source: 'material', papers: '', nodes: []};
  const second = replying(bad, good), got = await write(second.model, m, 'seed');
  assert.ok('questions' in got && got.questions.length === 3 && got.title === 'Heat mock');
  assert.equal(second.prompts.length, 2);
  assert.match(second.prompts[1], /could not be used/);
  const never = await write(replying(bad).model, m, 'seed');
  assert.ok('error' in never && /verdicts/.test(never.error));
});

test('a graded sitting adds one cold answer per lesson question, and the drill does not read them as its own steps', () => {
  const qs = compose(lessons, [w(1, 'new case A', ['hot', 'x'])], 6, 'seed');
  const marks = qs.map((_, i) => ({right: i % 2 === 0, hits: [i % 2 === 0]}));
  const ev = mockEvidence('m1', qs, marks);
  assert.equal(ev.length, qs.length);
  assert.ok(ev.every((e, i) => e.item === `mock:m1:${i}` && e.taskId === qs[i].taskId && e.result === (marks[i].right ? 'right' : 'wrong')));
  const before = nextStep(lessons[0].atom, []).step, after = nextStep(lessons[0].atom, ev.map((e, i) => ({item: e.item, result: e.result, at: i + 1}))).step;
  assert.deepEqual(after, before);
  const mastery = computeMastery(ev.map((e, i) => ({_id: String(i), taskId: e.taskId, weight: 1, result: e.result, at: i + 1})));
  assert.deepEqual(mastery.map(r => 'taskId' in r && r.taskId).sort(), ['task1', 'task2', 'task3']);
  assert.deepEqual(mockEvidence('m1', compose([], [w(undefined, 'q1', ['up', 'x'], ['up', 'down'])], 8, 's'), [{right: true, hits: [true, true]}]), []);
});

test('easy passes on the verdict alone, normal needs every point', () => {
  assert.equal(passes([true, false], ['hot', 'it glows'], ['hot', 'cold'], true), true);
  assert.equal(passes([true, false], ['hot', 'it glows'], ['hot', 'cold'], false), false);
  assert.equal(passes([false, true], ['hot', 'it glows'], ['hot', 'cold'], true), false);
  assert.equal(passes([true, false], ['it glows', 'hot'], ['hot', 'cold'], true), false);  // a key that names no verdict first is graded in full
  assert.equal(passes([true, true], ['hot', 'it glows'], ['hot', 'cold'], false), true);
});

test('a question left blank is not recorded as an answer', () => {
  const qs = compose([], [w(undefined, 'q1', ['up', 'x'], ['up', 'down'])], 8, 's').map(q => ({...q, taskId: 't1'}));
  const marks = [{right: false, hits: [false, false]}];
  assert.equal(mockEvidence('m1', qs, marks, ['  ']).length, 0);
  assert.equal(mockEvidence('m1', qs, marks, ['down']).length, 1);
});
