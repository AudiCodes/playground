// A check as the chat draws it (checks.ts): the open question sits on the chat box as a card, in the docked prompt's
// place and look. He answers, sees at once whether he was right with the reason and the line of his source, and
// presses Next. When it ends the thread keeps one row that unfolds to every question. The hook holds a chat's check:
// it asks the server what to ask, has the questions written, and sends each answer to be graded and recorded there.
import {useEffect, useRef, useState} from 'react';
import {useConvex, useMutation, useQuery} from 'convex/react';
import {api} from '../../../convex/_generated/api';
import type {Id} from '../../../convex/_generated/dataModel';
import {keyed} from './keyed';
import {answered, batches, emptyLine, endLine, isOver, noteOf, remarksFor, REMARKS, saidOf, showing, sourceOf, type CheckAsk, type Plan, type Remark, type RunItem, type Showing} from './checks';
export type {CheckAsk};

type Row = {id?: string; who: 'me' | 'ai'; text: string; at?: number; check?: Plan};
type Answered = RunItem & {answer: NonNullable<RunItem['answer']>};
export type From = Answered['answer']['from'];
const isPlan = (c: unknown): c is Plan => !!c && typeof (c as Plan).run === 'string' && Array.isArray((c as Plan).seats);

export function useCheck<M extends Row>({msgs, setMsgs, boardId, token, onEnd}: {msgs: M[]; setMsgs: (f: (m: M[]) => M[]) => void; boardId?: string; token: string | null;
  /** a check ended (finished or stopped), with what was asked and answered */
  onEnd?: (p: Plan, items: RunItem[]) => void}) {
  const convex = useConvex(), answer = useMutation(api.checks.answer), release = useMutation(api.checks.release);
  const [tick, setTick] = useState(0);
  const [grading, setGrading] = useState(false), [err, setErr] = useState(''), [seen, setSeen] = useState<ReadonlySet<string>>(new Set()), [resumed, setResumed] = useState('');
  let at = -1;
  for (let i = msgs.length - 1; i >= 0; i--) if (isPlan(msgs[i].check)) { at = i; break; }
  const plan = at >= 0 ? msgs[at].check! : null, rowId = at >= 0 ? msgs[at].id : undefined;
  const items = useQuery(api.checks.run, plan ? {run: plan.run} : 'skip') as RunItem[] | undefined;
  const put = (f: (p: Plan) => Plan) => setMsgs(ms => ms.map(m => (m.check && m.id === rowId ? {...m, check: f(m.check)} : m)));

  const ended = useRef('');
  // a check found already under way (a reload): what was answered before is not shown again as fresh feedback
  const loaded = useRef('');
  useEffect(() => { if (plan && items && loaded.current !== plan.run) { loaded.current = plan.run; ended.current = isOver(plan, items) ? plan.run : ''; setSeen(new Set(answered(plan, items).map(i => i.id))); } }, [plan?.run, items]);
  // the questions not written yet are asked for: one, one, then threes. A seat is asked for once from this page; the
  // server keeps one item to a seat, so a reload asking again changes nothing.
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!plan || !items || !boardId || plan.stopped) return;
    batches(plan, items).forEach((seats, k) => {
      const todo = seats.filter(s => !asked.current.has(`${plan.run}:${s}`));
      if (!todo.length) return;
      todo.forEach(s => asked.current.add(`${plan.run}:${s}`));
      // a spare idea for a seat nothing fair can be written for: one each for the first two questions, two for the rest
      const spares = seats[0] === 0 ? (plan.spares ?? []).slice(0, 1) : seats[0] === 1 ? (plan.spares ?? []).slice(1, 2) : seats[0] === 2 ? (plan.spares ?? []).slice(2, 4) : [];
      void keyed(token, '/check/write', {boardId, run: plan.run, source: plan.source, ...(plan.tag && {tag: plan.tag}), seats: todo.map(s => ({seat: s, ...plan.seats[s]})), ...(spares.length && {spares})})
        // (a request that never reached the server leaves its seats unasked, so "Try again" can ask for them)
        .catch(e => { todo.forEach(s => asked.current.delete(`${plan.run}:${s}`)); setErr(`${(e as Error).message} The question could not be written.`); });
    });
  }, [plan?.run, plan?.stopped, items, boardId, tick]);
  const stop = () => { if (plan && !plan.stopped) { put(p => ({...p, stopped: true})); void release({run: plan.run}).catch(() => undefined); } };

  const live = plan && items && loaded.current === plan.run ? showing(plan, items, seen) : null;
  // he wrote to the tutor in the middle of it: the card folds to a chip until he resumes
  const paused = !!live && at !== msgs.length - 1 && resumed !== plan!.run;
  useEffect(() => {
    if (!plan || !items || loaded.current !== plan.run || ended.current === plan.run || !isOver(plan, items) || showing(plan, items, seen)) return;
    ended.current = plan.run;
    onEnd?.(plan, items);
    // one in the chamber: while he reads the end line, the question the next check would open on is written and
    // checked, so that check starts at once. Two small calls; nothing waits on them.
    if (boardId && plan.source === 'check' && !plan.tag) void keyed(token, '/check/write', {boardId, chamber: true}).catch(() => undefined);
  }, [plan, items, seen]);

  const shownAt = useRef<{id: string; t: number}>({id: '', t: 0});
  const openItem = live?.phase === 'asking' ? live.item : null;
  if (openItem && shownAt.current.id !== openItem.id) shownAt.current = {id: openItem.id, t: Date.now()};
  const ms = () => Math.max(0, Date.now() - shownAt.current.t);
  const send = (a: {pick?: number; dontknow?: boolean; skip?: boolean}) => {
    if (!openItem || grading) return;
    setErr('');
    if (a.skip) setSeen(s => new Set([...s, openItem.id]));  // a skip has no feedback to read
    void answer({id: openItem.id as Id<'checkItems'>, ...a, ms: ms()}).catch(() => setErr('That answer was not saved. Try it again.'));
  };

  return {
    plan, items, live: paused ? null : live, grading, err,
    /** ask again for the questions a failed request left unwritten */
    retry: () => { setErr(''); setTick(t => t + 1); },
    /** the chip while he talks to the tutor mid-check: "Check paused, 2 of 5" */
    paused: paused && live ? {n: live.n, of: live.of} : null,
    resume: () => { if (plan) setResumed(plan.run); },
    /** Starts a check: the plan goes into the thread and its questions are written. Returns the one line to show when
     *  there is nothing to ask, or null when it started. */
    start: async (a: CheckAsk, shown: string): Promise<string | null> => {
      if (!boardId) return 'A check needs a saved whiteboard. Ask or open something here first.';
      const p = await convex.query(api.checks.plan, {boardId: boardId as Id<'whiteboards'>, kind: a.kind, ...('n' in a && {n: a.n}), ...(a.kind === 'test' && {all: a.all, words: a.words}), ...('only' in a && {only: a.only}), ...(a.kind === 'sayback' && a.next && {next: a.next})});
      if (!p.seats.length) return emptyLine(p.empty, a.kind === 'test' ? a.words : undefined);
      const run = crypto.randomUUID(), now = Date.now();
      const check: Plan = {run, source: a.kind === 'sayback' ? 'sayback' : 'check', ...(a.kind === 'retest' && {tag: 'retest' as const}), seats: p.seats, ...(p.spares.length && {spares: p.spares}), names: p.names};
      setErr(''); setResumed(run);
      // (a check still open here ends where it stands: one check on the box at a time)
      // (one that is already over keeps its own end line: it was not stopped)
      const open = !!plan && !plan.stopped && !!items && !isOver(plan, items);
      if (open) void release({run: plan!.run}).catch(() => undefined);
      setMsgs(ms => [...ms.map(m => (open && m.check && m.id === rowId ? {...m, check: {...m.check, stopped: true as const}} : m)), {id: crypto.randomUUID(), who: 'me', text: shown, at: now} as M, {id: crypto.randomUUID(), who: 'ai', text: '', at: now + 1, check} as M]);
      return null;
    },
    tap: (i: number) => send({pick: i}),
    skip: () => send({skip: true}),
    dunno: () => send({dontknow: true}),
    next: () => { if (live?.phase === 'feedback') setSeen(s => new Set([...s, live.item.id])); },
    stop,
    /** A typed answer to the open question: graded against the stored key, then shown. False when there was nothing to answer. */
    typed: async (text: string): Promise<boolean> => {
      if (openItem?.form !== 'words' || grading) return false;
      setGrading(true); setErr('');
      try { await keyed(token, '/check/grade', {id: openItem.id, answer: text, ms: ms()}); return true; }
      catch (e) { setErr(`${(e as Error).message} Your answer is still in the box.`); return false; }
      finally { setGrading(false); }
    },
  };
}

/** "That's not right" on one answer: one quiet control that opens two or three choices in place, never a form. */
function Say({item}: {item: Answered}) {
  const remark = useMutation(api.checks.remark), [open, setOpen] = useState(false), [failed, setFailed] = useState(false);
  const choices = remarksFor(item), called = item.answer.remark;
  if (called) return <span className="p-check-called" role="status">{REMARKS[called].after}</span>;
  if (failed) return <span className="p-check-called" role="alert">That could not be changed just now. The answer stands as it was.</span>;
  if (!choices.length) return null;
  if (!open) return <button type="button" className="p-btn p-btn-sm p-btn-quiet" aria-expanded={false} onClick={() => setOpen(true)}>That's not right</button>;
  const pick = (as: Remark) => { setOpen(false); void remark({id: item.answer.row!, as}).then(ok => { if (!ok) setFailed(true); }).catch(() => setFailed(true)); };
  return (
    <span className="p-check-say" role="group" aria-label="That's not right" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } }}>
      {choices.map((r, k) => <button key={r} type="button" className="p-btn p-btn-sm" autoFocus={k === 0} onClick={() => pick(r)}>{REMARKS[r].label}</button>)}
      <button type="button" className="p-btn p-btn-sm p-btn-quiet" onClick={() => setOpen(false)}>Cancel</button>
    </span>
  );
}

/** "Stop bringing this back" on the idea a question was about, in the unfolded end row; "Bring it back" undoes it. */
function Gone({item}: {item: Answered}) {
  const retire = useMutation(api.checks.retire);
  return item.gone
    ? <span className="p-check-called" role="status">This idea won't come back. <button type="button" className="p-btn p-btn-sm p-btn-quiet" onClick={() => void retire({nodeId: item.idea, on: false})}>Bring it back</button></span>
    : <button type="button" className="p-btn p-btn-sm p-btn-quiet" data-tip="No check will ask about this idea again" onClick={() => void retire({nodeId: item.idea, on: true})}>Stop bringing this back</button>;
}

/** One answered question: what he said, the line or two of feedback, and the line of his source, which opens that place. */
function Feedback({item, onSource}: {item: Answered; onSource?: (f: From) => void}) {
  const a = item.answer;
  return <>
    {item.form === 'tap' && a.result !== 'skip' ? <div className="p-ask-opts p-check-marked">
      {item.choices!.map((o, k) => <div key={k} className="p-ask-opt" data-mark={k === a.right ? 'right' : k === a.pick ? 'picked' : undefined}>
        <span className="p-need-n" aria-hidden="true">{k + 1}</span><span className="p-ask-text"><span className="p-ask-label">{o}</span></span>
        {k === a.right ? <span className="p-check-tag">Right answer</span> : k === a.pick ? <span className="p-check-tag">Your pick</span> : null}</div>)}
    </div> : a.result !== 'skip' && a.said ? <p className="p-msg-me p-ask-said">{a.said}</p> : null}
    <p className="p-check-fb" role="status">{noteOf(item)}</p>
    {a.result !== 'skip' && (onSource
      ? <button type="button" className="p-check-src" data-tip="Open that place" onClick={() => onSource(a.from)}>{sourceOf(item)}</button>
      : <p className="p-check-src">{sourceOf(item)}</p>)}
  </>;
}

/** The check on the chat box. Asking: taps are pressed or picked with 1 to 3, a typed answer goes in the box below, and
 *  "I don't know" and Stop are always there, neither held against him; there is no skip (round 6: a question he cannot
 *  answer is one he does not know). Escape is Stop. After an answer: the feedback, and Next. */
export function CheckCard({plan, live, grading, err, onTap, onDunno, onStop, onNext, onSource, onRetry, toBox}: {plan: Plan; live: NonNullable<Showing>; grading: boolean; err: string; onRetry: () => void;
  onTap: (i: number) => void; onDunno: () => void; onStop: () => void; onNext: () => void; onSource?: (f: From) => void; toBox: () => void}) {
  const root = useRef<HTMLDivElement>(null), next = useRef<HTMLButtonElement>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const key = `${live.phase}:${live.n}`;
  useEffect(() => { setPicked(null); if (live.phase === 'asking' && live.item.form === 'words') toBox(); if (live.phase === 'feedback') next.current?.focus(); }, [key]);
  const pick = (i: number) => { if (picked !== null) return; setPicked(i); onTap(i); };
  const onKey = (e: React.KeyboardEvent) => {
    if (live.phase !== 'asking') return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return onStop(); }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const rows = [...(root.current?.querySelectorAll<HTMLElement>('[data-ask-row]') ?? [])], i = rows.indexOf(e.target as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const to = i + (e.key === 'ArrowDown' ? 1 : -1); return to >= rows.length ? toBox() : void rows[Math.max(0, to)]?.focus(); }
    if (/^[1-9]$/.test(e.key) && rows[+e.key - 1]) { e.preventDefault(); rows[+e.key - 1].click(); }
  };
  const chip = plan.source === 'sayback' ? 'Say it back' : plan.tag === 'retest' ? 'Asked another way' : 'Check';
  return (
    <div className="p-need p-check" ref={root} role="group" aria-labelledby="check-q" data-need="question" data-phase={live.phase} onKeyDown={onKey}>
      <div className="p-need-in" key={key}>
        <div className="p-need-head">
          <span className="p-need-chip">{chip}</span>
          {live.of > 1 && <span className="p-need-count">{live.n} of {live.of}</span>}
        </div>
        {live.phase === 'writing' ? <p className="p-need-q p-check-writing" id="check-q" role="status">{live.n === 1 ? 'Writing your first question' : 'Writing the next question'}</p>
        : <p className="p-need-q" id="check-q">{live.item.stem}</p>}
        {live.phase === 'asking' && (live.item.form === 'tap' ? <div className="p-ask-opts" role="group" aria-labelledby="check-q">
          {live.item.choices!.map((o, k) => <button key={k} type="button" className="p-ask-opt" data-ask-row data-on={picked === k || undefined} disabled={picked !== null && picked !== k} onClick={() => pick(k)}>
            <span className="p-need-n" aria-hidden="true">{k + 1}</span><span className="p-ask-text"><span className="p-ask-label">{o}</span></span></button>)}
        </div> : <p className="p-need-typed" role="status">{grading ? 'Checking' : 'Type your answer in the box below, or dictate it. A sentence or two.'}</p>)}
        {live.phase === 'feedback' && <Feedback item={live.item} onSource={onSource} />}
        {err && <p className="p-check-err" role="alert">{err}{live.phase === 'writing' && <> <button type="button" className="p-btn p-btn-sm" onClick={onRetry}>Try again</button></>}</p>}
        {live.phase === 'feedback' ? <div className="p-ask-foot p-check-foot">
          <Say item={live.item} />
          <button type="button" ref={next} className="p-btn p-check-next" onClick={onNext}>{live.n === live.of || plan.stopped ? 'Done' : 'Next'} <kbd>↵</kbd></button>
        </div> : <div className="p-ask-foot p-check-foot">
          {live.phase === 'asking' && <button type="button" className="p-btn p-btn-quiet" disabled={grading} onClick={onDunno}>I don't know</button>}
          <button type="button" className="p-btn p-btn-quiet p-check-stop" disabled={grading} onClick={onStop}>Stop <kbd>Esc</kbd></button>
        </div>}
      </div>
    </div>
  );
}

/** The chip a check folds to while he talks to the tutor in the middle of it. */
export function CheckChip({n, of, onResume, onStop}: {n: number; of: number; onResume: () => void; onStop: () => void}) {
  return (
    <div className="p-check-chip" role="group" aria-label="Check paused">
      <span>Check paused, {n} of {of}</span>
      <button type="button" className="p-btn p-btn-sm" onClick={onResume}>Resume</button>
      <button type="button" className="p-btn p-btn-sm p-btn-quiet" onClick={onStop}>Stop</button>
    </div>
  );
}

/** A check in the thread, once it is over: one row with the end line, which unfolds to each question, his answer, the
 *  key and the source. While it runs the card holds everything and the thread shows nothing. */
export function CheckRows({check, onSource}: {check: Plan; onSource?: (f: From) => void}) {
  const items = useQuery(api.checks.run, isPlan(check) ? {run: check.run} : 'skip') as RunItem[] | undefined;
  if (!isPlan(check) || !items || !isOver(check, items)) return null;
  const done = answered(check, items);
  if (!done.length) return <p className="p-check-end" role="status">{endLine(check, items)}</p>;
  return (
    <details className="p-check-set">
      <summary className="p-check-end" data-tip="Show each question">{endLine(check, items)}</summary>
      <div className="p-ask-set">
        {done.map(i => (
          <div key={i.id} className="p-ask-pair p-check-pair" data-result={i.answer.remark === 'bad' ? 'undone' : i.answer.result}>
            <p className="p-askq">{i.stem}</p>
            {i.form === 'tap' && i.answer.result !== 'skip' && <p className="p-msg-me p-ask-said" data-skipped={i.answer.result === 'dontknow' || undefined}>{saidOf(i)}</p>}
            {i.answer.result === 'skip' && <p className="p-msg-me p-ask-said" data-skipped>Skipped</p>}
            {i.answer.result !== 'skip' && <div className="p-check-note">
              {i.form === 'words' && i.answer.said && <p className="p-msg-me p-ask-said">{i.answer.said}</p>}
              <p className="p-check-fb">{noteOf(i)}</p>
              {onSource ? <button type="button" className="p-check-src" onClick={() => onSource(i.answer.from)}>{sourceOf(i)}</button> : <p className="p-check-src">{sourceOf(i)}</p>}
              <span className="p-check-calls"><Say item={i} /><Gone item={i} /></span>
            </div>}
          </div>))}
      </div>
    </details>
  );
}
