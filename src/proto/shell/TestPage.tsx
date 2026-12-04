// A kept test, on a page of its own (madeTest.ts, convex/madeTests.ts). The page is the whole screen, so his sources
// and the chat stay closed until he finishes. Three steps: the start page (what it covers and the rules, in two
// lines), one question at a time with nothing marked, and the result (every answer with the right one and why, the
// score, and a lesson lined up for each miss). A finished test opens straight to its result, and can be taken again.
import {createContext, useContext, useEffect, useRef, useState} from 'react';
import {useMutation, useQuery} from 'convex/react';
import {useAuthToken} from '@convex-dev/auth/react';
import {ArrowLeftIcon, BookOpenIcon} from '@heroicons/react/24/outline';
import {api} from '../../../convex/_generated/api';
import type {Id} from '../../../convex/_generated/dataModel';
import type {IdeaMark} from '../../../convex/memory/ideaMark';
import {keyed} from './keyed';
import {noteOf, sourceOf, type RunItem} from './checks';
import {answers, askOrder, coversOf, dayOf, phaseOf, scoreLine, type Draft, type TestScope} from './madeTest';
import {Mark} from './IdeaParts';
import {openLesson} from './testLessons';
import './tests.css';

type Stored = NonNullable<ReturnType<typeof useTest>>;
/** What the page reads of a test. */
export type Test = Pick<Stored, '_id' | 'title' | 'scope' | 'again' | 'run' | 'seats' | 'spares' | 'names' | 'answers' | 'startedAt' | 'finishedAt' | 'at' | 'score' | 'xp' | 'missed' | 'noLessons' | 'marks' | 'session'>;
const useTest = (id: string) => useQuery(api.madeTests.get, {id: id as Id<'madeTests'>});
const LETTER = ['A', 'B', 'C', 'D'];

/** Opens a kept test (App.tsx listens). */
export const OPEN_TEST = 'pg:open-kept-test';
export const openTest = (id: string) => dispatchEvent(new CustomEvent(OPEN_TEST, {detail: id}));

/** Every question not written yet is asked for in one request as the page opens, with every spare; the server writes
 *  them side by side (checkWrite.ts write), so they are ready together, before he reaches them. One request, because
 *  several at once each make the backend verify the sign-in against itself, which stalled them on the local backend. */
function useWriter(t: Stored | undefined, items: RunItem[] | undefined) {
  const token = useAuthToken(), asked = useRef(new Set<string>()), busy = useRef(false), [err, setErr] = useState(''), [tick, setTick] = useState(0);
  useEffect(() => {
    if (!t || !items || t.finishedAt || busy.current) return;
    const todo = t.seats.map((_, k) => k).filter(k => !items.some(i => i.seat === k) && !asked.current.has(`${t.run}:${k}`));
    if (!todo.length) return;
    todo.forEach(s => asked.current.add(`${t.run}:${s}`));
    busy.current = true;
    const spares = t.spares.slice(0, 10).map(({idea, form, format}) => ({idea, form, format}));
    void keyed(token, '/check/write', {boardId: t.writeOn, run: t.run, source: 'check', seats: todo.map(s => ({seat: s, ...t.seats[s]})), ...(spares.length && {spares})})
      .catch(e => setErr(`${(e as Error).message} A question could not be written.`))
      .finally(() => { busy.current = false; setTick(n => n + 1); });
  }, [t?._id, t?.finishedAt, items, token, tick]);
  return {err, retry: () => { setErr(''); asked.current.clear(); setTick(n => n + 1); }};
}

/** Everything the page asks of the server. The app's are the stored test's (useStoredOps); the walk-through a new
 *  account clicks gives its own, which keep a fixed test in memory and write nothing (src/proto/shell/walk/). */
export type TestOps = {
  start: (id: Test['_id']) => Promise<unknown>;
  draft: (a: {id: Test['_id']; item: Id<'checkItems'>} & Draft) => Promise<unknown>;
  finish: (id: Test['_id']) => Promise<{typed: {item: string; text: string; ms: number}[]} | null>;
  grade: (a: {id: string; answer: string; ms?: number}) => Promise<unknown>;
  lessons: (a: {id: Test['_id']; off: boolean}) => Promise<unknown>;
  /** none: the result offers no retake */
  again?: (id: Test['_id']) => Promise<{id: string} | {empty: string}>;
  remark: (a: {id: Id<'evidence'>; as: 'self' | 'bad'}) => Promise<boolean | null | undefined | void>;
  openLesson: typeof openLesson;
  /** the question now on screen: a chat message while it is, then an answer to it, is recorded with help (practice.ts) */
  shown?: (a: {id: Test['_id']; item: Id<'checkItems'>}) => Promise<unknown>;
  /** the result's way out */
  backLabel?: string;
};
const Ops = createContext<TestOps | null>(null);
export const TestOpsProvider = Ops.Provider;
const useOps = () => useContext(Ops)!;
function useStoredOps(): TestOps {
  const start = useMutation(api.madeTests.start), draft = useMutation(api.madeTests.draft), finish = useMutation(api.madeTests.finish);
  const lessons = useMutation(api.madeTests.lessons), make = useMutation(api.madeTests.make), remark = useMutation(api.checks.remark), token = useAuthToken();
  const shown = useMutation(api.practice.shown);
  return {start: id => start({id}), draft, finish: id => finish({id}), grade: a => keyed(token, '/check/grade', a), lessons, again: id => make({again: id}), remark, openLesson, shown};
}

export function TestPage({id, onBack}: {id: string; onBack: (session: string) => void}) {
  const t = useTest(id), items = useQuery(api.checks.run, t ? {run: t.run} : 'skip') as RunItem[] | undefined;
  const writer = useWriter(t, items);
  if (t === undefined || !items) return <div className="t-page"><p className="t-quiet" role="status">Opening the test…</p></div>;
  const back = () => onBack(t.session);
  const phase = phaseOf(t);
  return <div className="t-page">
    <div className="t-col">
      <button type="button" className="p-btn p-btn-quiet p-btn-sm t-leave" onClick={back}><ArrowLeftIcon aria-hidden="true" />{phase === 'taking' ? 'Leave, keep my place' : 'Back to Tests'}</button>
      <StoredOps><TestSteps t={t} items={items} back={back} /></StoredOps>
      {writer.err && phase !== 'done' && <p className="t-err" role="alert">{writer.err} <button type="button" className="u-link" onClick={writer.retry}>Try again</button></p>}
    </div>
  </div>;
}

function StoredOps({children}: {children: React.ReactNode}) { return <Ops.Provider value={useStoredOps()}>{children}</Ops.Provider>; }

/** The test's three steps, for whatever test and server the page is given (TestOpsProvider). */
export function TestSteps({t, items, back}: {t: Test; items: RunItem[]; back: () => void}) {
  const phase = phaseOf(t);
  return phase === 'start' ? <Start t={t} items={items} back={back} />
    : phase === 'taking' ? <Run t={t} items={items} />
    : <Result t={t} items={items} back={back} />;
}

function Head({t, label}: {t: Test; label: string}) {
  return <header className="t-head">
    <p className="t-label">{label}</p>
    <h1 className="t-title">{t.title}</h1>
    <p className="t-covers">{coversOf(t.scope as TestScope)}</p>
  </header>;
}

/** How long the first question of a test usually takes to be written on the bridge, measured (R6-ALL.md, Second polish). */
const FIRST_USUAL = 'about 15 seconds';

/** A wait, said plainly, with the seconds counting. */
function Writing({lead}: {lead: string}) {
  const [s, setS] = useState(0);
  useEffect(() => { const h = setInterval(() => setS(x => x + 1), 1000); return () => clearInterval(h); }, []);
  return <p className="t-working" role="status">{lead} <span className="t-meta">{s} s</span></p>;
}
const order = (t: Test, items: RunItem[]) => askOrder(t.seats.length, items, t.at);
const ofCount = (seats: (RunItem | undefined)[]) => (seats.some(s => !s) ? `up to ${seats.length}` : `${seats.length}`);

function Start({t, items, back}: {t: Test; items: RunItem[]; back: () => void}) {
  const {start} = useOps();
  const seats = order(t, items), writing = seats.some(s => !s), n = seats.length, asked = t.seats.length, first = !!seats[0];
  return <>
    <Head t={t} label={t.again ? 'Test, again with new questions' : 'Test'} />
    <p className="t-size">{writing ? `Up to ${n} questions` : `${n} ${n === 1 ? 'question' : 'questions'}`}, about {Math.max(2, n * 2)} minutes. No clock.{!writing && n < asked ? ` ${asked - n === 1 ? 'One question' : `${asked - n} questions`} of the ${asked} could not be written fairly from your source, so it is shorter.` : ''}</p>
    <div className="t-rules">
      <p>One question at a time, from memory, with your sources closed until you finish. Nothing is marked until the end. XP is one point for each minute of work.</p>
      <p>Every question is marked against an answer we wrote down before you saw it, and if you think we got one wrong you can overrule us with one press.</p>
    </div>
    {!first ? <Writing lead={`Writing the first question from your source. It usually takes ${FIRST_USUAL}.`} />
      : writing ? <p className="t-quiet" role="status">The first question is ready. The rest are being written now, while you answer.</p> : <p className="t-quiet" role="status">{n === 1 ? 'The question is written.' : `All ${n} questions are written.`}</p>}
    <div className="t-foot">
      <button type="button" className="p-btn p-btn-primary t-big" autoFocus onClick={() => void start(t._id)}>Start the test</button>
      <button type="button" className="p-btn p-btn-quiet" onClick={back}>Not now</button>
    </div>
  </>;
}

function Run({t, items}: {t: Test; items: RunItem[]}) {
  const {draft, finish, grade, shown} = useOps();
  const seats = order(t, items), n = seats.length, writing = seats.some(s => !s);
  // (he comes back to the first question he has not answered)
  const [at, setAt] = useState(() => Math.max(0, seats.findIndex(i => !i || !answers(t.answers[i.id]))));
  const k = Math.min(at, n - 1), item = seats[k], last = k === n - 1, past = at >= n && n > 0;
  const saved = item ? t.answers[item.id] : undefined;
  const [pick, setPick] = useState<number | undefined>(saved?.pick), [text, setText] = useState(saved?.text ?? '');
  const shownAt = useRef(Date.now()), [busy, setBusy] = useState(''), [err, setErr] = useState('');
  useEffect(() => { setPick(saved?.pick); setText(saved?.text ?? ''); shownAt.current = Date.now(); if (item) void shown?.({id: t._id, item: item.id as Id<'checkItems'>}).catch(() => undefined); }, [item?.id]);
  const ms = () => Date.now() - shownAt.current;

  const done = async () => {
    setBusy('Marking your answers…');
    try {
      const r = await finish(t._id);
      if (!r) { setBusy(''); return setErr('Every question needs an answer first. "I don\'t know" is one.'); }
      await Promise.all(r.typed.map(x => grade({id: x.item, answer: x.text, ms: x.ms}).catch(() => undefined)));
    } catch { setBusy(''); setErr('That did not go through. Your answers are kept: try again.'); }
  };
  const go = async (d: Omit<Draft, 'ms'>) => {
    if (!item || busy) return;
    setErr('');
    const ok = await draft({id: t._id, item: item.id as Id<'checkItems'>, ...d, ms: ms()}).catch(() => false);
    if (!ok) return setErr('That answer was not saved. Try again.');
    if (last && !writing) return void done();
    setAt(k + 1);
  };
  const has = item?.form === 'tap' && !item.fact ? pick !== undefined : !!text.trim();

  if (busy) return <><p className="t-label">Question {n} of {n}</p><p className="t-working" role="status">{busy}</p></>;
  // (the questions after the one he answered last could not be written fairly: the test is shorter, and over)
  if (past) return <><p className="t-label">{n} of {n} answered</p>
    <p className="t-working" role="status">That was the last question. {t.seats.length - n === 1 ? 'One more' : `${t.seats.length - n} more`} could not be written fairly from your source, so the test is shorter.</p>
    {err && <p className="t-err" role="alert">{err}</p>}
    <div className="t-foot"><button type="button" className="p-btn p-btn-primary" onClick={() => void done()}>Finish and see my marks</button>
      <button type="button" className="p-btn p-btn-quiet" onClick={() => setAt(n - 1)}>Back</button></div></>;
  // (every seat was dropped: nothing fair could be written from his source, and nothing is recorded)
  if (!n) return <p className="t-working" role="status">Nothing to ask yet. No question could be written that your source answers in its own words, so this test was not kept and nothing was recorded. Take a lesson on it or ask about it in its chat, then try again.</p>;
  return <>
    <header className="t-run-head">
      <p className="t-label">Question {k + 1} of {ofCount(seats)}</p>
      <ol className="t-dots" aria-hidden="true">{seats.map((s, i) => <li key={i} data-done={(s && answers(t.answers[s.id])) || undefined} data-now={i === k || undefined} />)}</ol>
    </header>
    {!item ? <Writing key={k} lead={k === 0 ? `Writing the first question from your source. It usually takes ${FIRST_USUAL}.` : 'This question is still being written from your source. It shows here the moment it is ready.'} /> : <>
      <p className="t-stem">{item.stem}</p>
      {item.fact
        ? <div className="t-typed"><label className="t-fact-label" htmlFor={`a-${item.id}`}>Type the answer: a number, a name or a few words</label>
            <input id={`a-${item.id}`} className="u-input t-fact" autoComplete="off" spellCheck={false} value={text} onChange={e => setText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && text.trim()) void go({text}); }} /></div>
        : item.form === 'tap'
        ? <div className="p-ask-opts t-opts" role="radiogroup" aria-label="Choices">{(item.choices ?? []).map((c, i) =>
            <button key={i} type="button" role="radio" aria-checked={pick === i} className="p-ask-opt" onClick={() => setPick(i)}>
              <span className="t-letter">{LETTER[i]}</span><span>{c}</span></button>)}</div>
        : <div className="t-typed"><label className="p-sr" htmlFor={`a-${item.id}`}>Your answer</label>
            <textarea id={`a-${item.id}`} className="u-input t-area" rows={4} placeholder="In your own words, a sentence or two" value={text} onChange={e => setText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text.trim()) void go({text}); }} /></div>}
    </>}
    {err && <p className="t-err" role="alert">{err}</p>}
    <div className="t-foot">
      <button type="button" className="p-btn p-btn-primary" disabled={!item || !has} onClick={() => void go(item?.form === 'tap' && !item.fact ? {pick} : {text})}>{last && !writing ? 'Finish and see my marks' : 'Next question'}</button>
      <button type="button" className="p-btn" disabled={!item} onClick={() => void go({dontknow: true})}>I don't know</button>
      {k > 0 && <button type="button" className="p-btn p-btn-quiet" onClick={() => setAt(k - 1)}>Back</button>}
    </div>
  </>;
}

const VERDICT = {right: 'Right', partial: 'Partly', wrong: 'Not right', dontknow: 'You did not know', cant: 'Could not mark', skip: 'Skipped'} as const;

function Result({t, items, back}: {t: Test; items: RunItem[]; back: () => void}) {
  const {again: make, lessons, grade, openLesson, backLabel} = useOps();
  const seats = order(t, items).filter((i): i is RunItem => !!i);
  // a typed answer the grader has not heard yet (the page closed while marking): it is sent again, once
  const sent = useRef(new Set<string>());
  useEffect(() => { for (const i of seats) { const d = t.answers[i.id]; if (!i.answer && d?.text && !sent.current.has(i.id)) { sent.current.add(i.id); void grade({id: i.id, answer: d.text, ms: d.ms}).catch(() => undefined); } } }, [items]);
  const [again, setAgain] = useState(''), [asked, setAsked] = useState('');
  const marking = seats.some(i => !i.answer);
  const missed = t.missed.map(idea => ({idea, name: t.names[idea] ?? ''})).filter(x => x.name);
  const retake = async () => { if (!make) return; setAgain('Writing a new test on the same ground…'); const r = await make(t._id).catch(() => ({empty: 'That did not go through. Try again.'})); if ('empty' in r) setAgain(r.empty); else openTest(r.id); };
  return <>
    <header className="t-head">
      <p className="t-label">Test result · {dayOf(t.finishedAt!)}</p>
      <h1 className="t-title t-score">{marking ? 'Marking…' : scoreLine(t.score)}</h1>
      <p className="t-covers">{t.title}. {t.xp ? `${t.xp} XP for ${t.xp === 1 ? 'one minute' : `${t.xp} minutes`} of work.` : 'Under a minute of work, so no XP.'}</p>
    </header>

    {missed.length > 0 && <section className="t-lessons" aria-label="Lessons lined up">
      <div className="t-lessons-head"><h2 className="t-h2">{t.noLessons ? 'No lessons lined up' : 'A lesson lined up for each miss'}</h2>
        {!t.noLessons && <button type="button" className="p-btn p-btn-quiet p-btn-sm" onClick={() => void lessons({id: t._id, off: true})}>No lessons for these</button>}</div>
      {t.noLessons
        ? <p className="t-quiet">You can still ask for one in the chat. <button type="button" className="u-link" onClick={() => void lessons({id: t._id, off: false})}>Line them up again</button></p>
        : <>
          <ul className="t-lesson-list">{missed.map(m => <li key={m.idea}>
            <button type="button" className="t-lesson" disabled={asked === `opening:${m.idea}`} onClick={() => { setAsked(`opening:${m.idea}`); void openLesson({idea: m.idea, name: m.name, test: t._id, session: t.session}).then(ok => setAsked(ok ? '' : m.idea)); }}>
              <BookOpenIcon aria-hidden="true" /><span className="t-lesson-name">{m.name}</span><span className="t-meta">Lesson</span></button>
            {asked === m.idea && <p className="t-quiet" role="status">Nothing to teach this from yet. Open its source first, then ask again.</p>}
          </li>)}</ul>
        </>}
    </section>}

    <section aria-label="Your answers" className="t-answers">
      <h2 className="t-h2">Your answers</h2>
      <ol>{seats.map((i, n) => <Answered key={i.id} i={i} n={n + 1} draft={t.answers[i.id]} name={t.names[i.idea]} mark={t.marks[i.idea]} />)}</ol>
    </section>

    {again && <p className="t-quiet" role="status">{again}</p>}
    <div className="t-foot">
      <button type="button" className="p-btn p-btn-primary" onClick={back}>{backLabel ?? 'Back to Tests'}</button>
      {make && <button type="button" className="p-btn" onClick={() => void retake()}>Take it again, with new questions</button>}
    </div>
  </>;
}

/** One question on the result: what he answered, the right answer, one line of why, where it came from, and his two
 *  ways to disagree. */
function Answered({i, n, draft, name, mark}: {i: RunItem; n: number; draft?: Draft; name?: string; mark?: IdeaMark}) {
  const {remark} = useOps(), [failed, setFailed] = useState(false);
  const a = i.answer;
  const his = draft?.dontknow ? 'I don\'t know' : i.fact ? draft?.text : i.form === 'tap' ? (draft?.pick !== undefined ? i.choices?.[draft.pick] : '') : draft?.text;
  if (!a) return <li className="t-ans"><p className="t-stem-sm"><span className="t-n">{n}</span>{i.stem}</p><p className="t-quiet" role="status">Marking your answer…</p></li>;
  const res = a.remark === 'self' ? 'right' : a.result, right = i.fact ? a.accept?.[0] : i.form === 'tap' ? i.choices?.[a.right ?? -1] : a.model;
  const why = i.form === 'tap' ? a.why : noteOf({...i, answer: a} as Parameters<typeof noteOf>[0]);
  const canHad = !a.remark && !!a.row && (a.result === 'wrong' || a.result === 'partial');
  const canBad = !a.remark && !!a.row;
  const call = (as: 'self' | 'bad') => a.row && void remark({id: a.row, as}).then(ok => { if (!ok) setFailed(true); }).catch(() => setFailed(true));
  return <li className="t-ans" data-res={a.remark === 'bad' ? 'none' : res}>
    <p className="t-stem-sm"><span className="t-n">{n}</span>{i.stem}</p>
    <dl className="t-ans-grid">
      <div><dt>You said</dt><dd className="t-his">{his || '(nothing)'}</dd></div>
      {res !== 'right' && right && <div><dt>{i.form === 'tap' ? 'Right answer' : 'A full answer'}</dt><dd>{right}</dd></div>}
      <div><dt>Why</dt><dd>{why}</dd></div>
    </dl>
    {a.quote && <p className="t-from">{sourceOf({...i, answer: a} as Parameters<typeof sourceOf>[0])}</p>}
    <div className="t-ans-foot">
      <span className="t-verdict" data-res={res}>{a.remark === 'bad' ? 'Not counted' : a.remark === 'self' ? 'Right, on your say' : a.remark === 'aided' ? 'Right, with help' : VERDICT[a.result]}</span>
      {name && mark && <span className="t-idea"><Mark s={mark} />{name}</span>}
      <span className="t-disagree">
        {failed ? <span className="t-quiet" role="alert">That could not be changed just now.</span> : <>
          {canHad && <button type="button" className="p-btn p-btn-sm p-btn-quiet" onClick={() => call('self')}>I had it</button>}
          {canBad && <button type="button" className="p-btn p-btn-sm p-btn-quiet" onClick={() => call('bad')}>Bad question</button>}
          {a.remark === 'bad' && <span className="t-quiet">Removed. It will not be asked again.</span>}
        </>}
      </span>
    </div>
  </li>;
}
