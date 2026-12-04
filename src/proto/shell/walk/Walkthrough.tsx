// The walk-through a new account clicks before its first box: the real lesson card and the real test page, fed a
// fixed lesson and a fixed test (fixed.ts) through the same props. A lesson first, then a test; a miss on the test
// lines up the lesson again, as a real miss does. Everything lives in this component's state: no model call, no
// lesson, test, answer or memory row, nothing on his Graph or in his Tests tab. Skip is one press on every screen.
import './walk.css';
import {useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import type {Id} from '../../../../convex/_generated/dataModel';
import type {LessonView} from '../../../../convex/lessons';
import {factOf, freshPlace, step, type Act, type Place} from '../../../../convex/memory/lessons';
import {LessonCardView} from '../lesson/Lesson';
import {TestOpsProvider, TestSteps, type Test, type TestOps} from '../TestPage';
import {scoreOf, type Draft} from '../madeTest';
import type {RunItem} from '../checks';
import {IDEA, IDEA_NAME, LESSON, TEST} from './fixed';

/** Where he is: the lesson (first, or lined up by a miss), or the test. */
type Screen = {at: 'lesson'; from: 'start' | 'miss'} | {at: 'test'};
type Lesson = {place: Place; picks: Record<number, number>};
type Taken = {answers: Record<string, Draft>; finishedAt?: number; noLessons?: boolean};

const freshLesson = (): Lesson => ({place: freshPlace(1), picks: {}});
const QUESTIONS = [LESSON.questions.length];
const STARTED = Date.now();

function lessonView({place, picks}: Lesson): LessonView {
  return {id: 'walk' as Id<'lessons'>, boardId: 'walk' as Id<'whiteboards'>, scope: {kind: 'idea', idea: IDEA_NAME}, title: LESSON.title, state: 'ready', place,
    points: [{title: LESSON.title, intro: LESSON.intro, example: LESSON.example, draw: {intro: LESSON.draw}, quote: '', from: {kind: 'chat', label: ''},
      questions: LESSON.questions.map((q, j) => {
        const pick = picks[j];
        return pick === undefined ? {stem: q.stem, choices: q.choices}
          : {stem: q.stem, choices: q.choices, answer: {pick, right: pick === q.key, key: q.key, why: q.why, ...(pick !== q.key && q.because?.[pick] && {because: q.because[pick]})}};
      })}]};
}

const itemId = (k: number) => `walk-q${k}`;
function testItems(taken: Taken): RunItem[] {
  return TEST.questions.map((q, k) => {
    const d = taken.answers[itemId(k)];
    const result = !d ? undefined : d.dontknow ? 'dontknow' as const : d.pick === q.key ? 'right' as const : 'wrong' as const;
    return {id: itemId(k), seat: k, idea: IDEA, state: taken.finishedAt ? 'answered' as const : 'ready' as const, form: 'tap' as const, format: 'recall' as const, stem: q.stem, choices: q.choices,
      ...(taken.finishedAt && result && {answer: {result, at: taken.finishedAt, ...(d?.pick !== undefined && {pick: d.pick}), right: q.key, why: q.why, model: '', quote: '', from: {kind: 'chat' as const, label: ''}}})};
  });
}
function testOf(taken: Taken, items: RunItem[]): Test {
  const marked = items.map(i => i.answer);
  return {_id: 'walk' as Id<'madeTests'>, title: TEST.title, scope: {kind: 'source', boardId: 'walk' as Id<'whiteboards'>, title: TEST.title}, run: 'walk',
    seats: TEST.questions.map(() => ({idea: IDEA, form: 'tap' as const, format: 'recall'})), spares: [], names: {[IDEA]: IDEA_NAME}, answers: taken.answers,
    at: STARTED, startedAt: STARTED, finishedAt: taken.finishedAt, score: scoreOf(marked), xp: 0, marks: {}, session: 'walk' as Id<'whiteboards'>,
    missed: taken.finishedAt && marked.some(a => a && a.result !== 'right') ? [IDEA] : [], ...(taken.noLessons && {noLessons: true})};
}

/** The event that opens it again from Settings (main.tsx listens). */
export const WALK_AGAIN = 'pg:walk-again';

/** done: he finished or skipped. replay: opened again from Settings, so the way out closes it instead of going on to the first box. */
export function Walkthrough({onDone, replay}: {onDone: () => void; replay?: boolean}) {
  const [screen, setScreen] = useState<Screen>({at: 'lesson', from: 'start'});
  const [lesson, setLesson] = useState(freshLesson);
  const [taken, setTaken] = useState<Taken>({answers: {}});
  // (the drawing's engine is large: fetched while he reads the first lines)
  useEffect(() => { void import('../lesson/pictureEngine'); }, []);
  // It holds focus while open, so Enter and the letter keys reach it: the Settings popup that opened it hands focus back
  // to its own button as it closes, and the app under it keeps its shortcuts.
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const hold = () => page.current?.focus({preventScroll: true});
    const on = (e: FocusEvent) => { if (page.current && !page.current.contains(e.target as Node)) hold(); };
    hold();
    document.addEventListener('focusin', on);
    return () => document.removeEventListener('focusin', on);
  }, []);
  const out = replay ? 'Done' : 'Next: what you want to learn';

  const view = lessonView(lesson);
  const act = (a: Act | {t: 'pick'; i: number}) => setLesson(l => {
    if (a.t !== 'pick') return {...l, place: step(l.place, a, QUESTIONS)};
    const j = l.place.asked, right = a.i === LESSON.questions[j]?.key;
    return {picks: {...l.picks, [j]: a.i}, place: step(l.place, {t: 'pick', i: a.i, right}, QUESTIONS)};
  });
  const lived = {view, place: view.place, act, busy: false, err: '', back: 'none' as const, skip: () => undefined, say: async () => undefined};

  const items = useMemo(() => testItems(taken), [taken]);
  const t = testOf(taken, items);
  const ops: TestOps = {
    start: async () => undefined,
    draft: async ({item, ms: _ms, ...d}) => { setTaken(x => ({...x, answers: {...x.answers, [item]: {...d, ms: 0}}})); return true; },
    finish: async () => { setTaken(x => ({...x, finishedAt: Date.now()})); return {typed: []}; },
    grade: async () => undefined,
    lessons: async ({off}) => setTaken(x => ({...x, noLessons: off})),
    remark: async () => false,
    openLesson: async () => { setLesson(freshLesson()); setScreen({at: 'lesson', from: 'miss'}); return true; },
    backLabel: out,
  };

  const kp = lesson.place.kps[0];
  const end = <div className="l-finished">
    <h3 className="l-title">Lesson done</h3>
    <ul className="l-did"><li data-status={kp.status}><span>{LESSON.title}</span><small>{factOf(kp)}</small></li></ul>
    <p className="l-p l-quiet">{taken.finishedAt ? 'A miss on a test lines up a lesson like this one, on the idea you missed.' : 'One idea, a worked example, then a question. Next, a short test on it from memory.'}</p>
    <div className="p-ask-foot l-foot">
      <button type="button" className="p-btn p-btn-primary" autoFocus onClick={() => (taken.finishedAt ? onDone() : setScreen({at: 'test'}))}>{taken.finishedAt ? out : 'Next: a test'}</button>
    </div>
  </div>;

  return <div className="w-page" ref={page} tabIndex={-1} role="dialog" aria-modal="true" aria-label="How lessons and tests work">
    {screen.at === 'lesson'
      ? <Frame n={screen.from === 'start' ? 1 : undefined} say={screen.from === 'miss' ? 'This is the lesson a miss lines up. It teaches the idea you missed.' : 'This is a lesson. It teaches one idea.'} skip={onDone} replay={replay}>
          <div className="w-lesson"><LessonCardView lived={lived} pictures demo={{end}} /></div>
        </Frame>
      : <Frame n={2} say="This is a test. It shows what stuck." skip={onDone} replay={replay}>
          <div className="w-test"><TestOpsProvider value={ops}><TestSteps t={t} items={items} back={onDone} /></TestOpsProvider></div>
        </Frame>}
  </div>;
}

function Frame({n, say, skip, replay, children}: {n?: number; say: string; skip: () => void; replay?: boolean; children: ReactNode}) {
  return <div className="w-col">
    <header className="w-top">
      <p className="w-say">{n && <span className="w-n">{n} of 2</span>}{say}</p>
      <button type="button" className="p-btn p-btn-quiet p-btn-sm w-skip" onClick={skip}>{replay ? 'Close' : 'Skip'}</button>
    </header>
    {children}
  </div>;
}
