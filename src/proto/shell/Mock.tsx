// A test's mock test: the last thing in it, after its tasks. One sitting of mixed questions with no hints and no feedback,
// graded only when it is handed in; then the score and, for each question, the verdict, the right answer and why.
// Sittings are kept (convex/mocks.ts), so it can be taken again and each past score reopened.
import {useEffect, useRef, useState} from 'react';
import {useMutation, useQuery} from 'convex/react';
import {api} from '../../../convex/_generated/api';
import type {Id} from '../../../convex/_generated/dataModel';
import {useAi} from '../../lib/ai';
import {Dictate} from '../../ui/Dictate';
import type {Subject} from './data';
import {scoreLine, sittingsOf} from './mockview';
import {GRADING, gradingName} from './gather';

const STALE_MS = 10 * 60 * 1000;  // the same wait the server uses (convex/mocks.ts)
import '../../drill/drill.css';

const when = (t: number) => new Date(t).toLocaleString(undefined, {day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'});
const modeLine = (easy: boolean) => { const [, name, line] = GRADING[easy ? 0 : 1]; return `Grading: ${name}. ${line}`; };

export function Mock({s, toTasks}: {s: Subject; toTasks?: () => void}) {
  const ai = useAi();
  const all = useQuery(api.mocks.list);
  const start = useMutation(api.mocks.start);
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const [reading, setReading] = useState<string | null>(null);  // a graded sitting opened to read
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  if (!all) return <div className="p-page"><p className="p-muted">Loading…</p></div>;
  // a sitting cut off mid-write is shown as failed once it is stale: the list itself does not change as time passes
  const {writing, open, failed, past} = sittingsOf(all.map(m => m.state === 'writing' && now - m.createdAt > STALE_MS ? {...m, state: 'failed' as const, reason: 'Writing this mock test was cut off. Try again.'} : m), s.id);
  const write = async () => {
    if (busy) return;
    setBusy(true); setErr('');
    try { await ai.mock(s.id); } catch (e) { setErr(e instanceof Error && e.message ? e.message : 'The mock test could not be written. Try again.'); }
    setBusy(false);
  };
  const head = <div className="p-page-head"><h1>{s.title}</h1><span className="p-meta">Mock test</span></div>;
  if (reading) return <div className="p-page p-mock">{head}<Result id={reading as Id<'mocks'>} onBack={() => setReading(null)} /></div>;
  if (open?.startedAt) return <div className="p-page p-mock">{head}<Sitting id={open._id as Id<'mocks'>} easy={s.easy} onDone={() => setReading(open._id)} /></div>;
  const unfinished = s.tasks.length > 0 && s.tasks.some(t => t.status !== 'firm');
  return (
    <div className="p-page p-mock">
      {head}
      <p>Mixed questions {s.tasks.length ? 'from every lesson' : 'on what you studied'}. No hints. You see your score and every answer when you submit.</p>
      <p className="p-muted">{modeLine(s.easy)}</p>
      {writing || busy ? <p role="status">Writing your mock test (about a minute). You can leave this page.</p>
        : open ? <div className="p-mock-go"><p>{open.total} questions are ready.</p><button className="p-btn p-btn-primary" onClick={() => start({id: open._id as Id<'mocks'>})}>Start the test</button></div>
        : <div className="p-mock-go">
            {(failed || err) && <p className="p-err" role="alert">{err || failed?.reason || 'The mock test could not be written.'}</p>}
            {unfinished && !failed && !err && <p className="p-muted">You haven't finished every lesson yet, and the mock test covers all of them.{toTasks && <> <button type="button" className="p-link" onClick={toTasks}>Go to lessons</button></>}</p>}
            <button className="p-btn p-btn-primary" onClick={write}>{failed || err ? 'Try again' : past.length ? 'Write a new one' : 'Write a mock test'}</button>
          </div>}
      {past.length > 0 && <section className="p-mock-past" aria-label="Earlier attempts">
        <h2 className="p-section">Earlier attempts</h2>
        <ul>{past.map(m => <li key={m._id}><button type="button" onClick={() => setReading(m._id)}>
          <span>{when(m.finishedAt ?? m.createdAt)}</span><span className="p-mock-score">{scoreLine(m)}</span><span className="p-muted">{gradingName(m.mode ?? 'easy')}</span>
        </button></li>)}</ul>
      </section>}
    </div>
  );
}

// the sitting itself: one question at a time, nothing shown about any answer until it is handed in
function Sitting({id, easy, onDone}: {id: Id<'mocks'>; easy: boolean; onDone: () => void}) {
  const ai = useAi();
  const m = useQuery(api.mocks.get, {id});
  const save = useMutation(api.mocks.save);
  const [answers, setAnswers] = useState<string[] | null>(null);
  const [at, setAt] = useState(0);
  const [sure, setSure] = useState(false);  // handing in with questions unanswered was confirmed
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  // the answers kept so far come back once, on opening: the first unanswered question is where the sitting resumes
  useEffect(() => {
    if (!m || answers) return;
    setAnswers(m.answers); setAt(Math.max(0, m.answers.findIndex(a => !a.trim())));
  }, [m, answers]);
  useEffect(() => { if (m?.state === 'done') onDone(); }, [m?.state]);
  useEffect(() => { box.current?.focus(); }, [at]);
  if (m === null) return <p className="p-err" role="alert">This mock test is gone.</p>;
  if (!m || !answers) return <p className="p-muted">Loading…</p>;
  const n = m.questions.length, q = m.questions[at], blank = answers.filter(a => !a.trim()).length;
  const move = (to: number) => { save({id, answers}).catch(() => undefined); setSure(false); setAt(Math.min(n - 1, Math.max(0, to))); };
  const handIn = async () => {
    if (busy) return;
    if (blank && !sure) return setSure(true);
    setBusy(true); setErr('');
    try { await save({id, answers}); await ai.gradeMock({mockId: id, answers}); onDone(); }
    catch (e) { setErr(e instanceof Error && e.message ? e.message : 'Couldn\'t grade it. Submit again.'); setBusy(false); }
  };
  return (
    <div className="p-mock-sitting">
      <div className="p-mock-progress"><span className="d-eyebrow">Question {at + 1} of {n}</span><progress value={n - blank} max={n} aria-label={`${n - blank} of ${n} answered`} /><span className="p-muted">{n - blank} answered</span></div>
      <section className="d-card">
        <p className="d-q">{q.q}</p>
        <p className="p-muted">Choose from: {q.options.join(', ')}</p>
        <div className="d-field" onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !busy) { e.preventDefault(); if (at < n - 1) move(at + 1); } }}>
          <label htmlFor="p-mock-answer">{easy ? 'Your answer. Add a reason if you can (only the answer is graded).' : 'Your answer and your reason'}</label>
          <textarea id="p-mock-answer" key={at} ref={box} rows={5} value={answers[at]} disabled={busy} onChange={e => setAnswers(answers.map((a, i) => (i === at ? e.target.value : a)))} />
          <Dictate target={box} />
        </div>
        <div className="d-actions">
          <button className="p-btn" disabled={busy || at === 0} onClick={() => move(at - 1)}>Back</button>
          {at < n - 1 ? <button className="p-btn p-btn-primary" disabled={busy} onClick={() => move(at + 1)}>Next</button>
            : <button className="p-btn p-btn-primary" disabled={busy} onClick={handIn}>{busy ? 'Grading your answers…' : sure ? 'Submit anyway' : 'Submit'}</button>}
          {at < n - 1 && blank === 0 && <button className="p-btn" disabled={busy} onClick={handIn}>{busy ? 'Grading your answers…' : 'Submit'}</button>}
        </div>
        {sure && !busy && <p className="p-muted" role="status">{blank} question{blank === 1 ? ' has' : 's have'} no answer and will count as missed.</p>}
        {busy && <p className="p-muted" role="status">Every answer is being graded. This takes up to a minute.</p>}
        {err && <p className="p-err" role="alert">{err}</p>}
      </section>
    </div>
  );
}

// a graded sitting: the score, then every question with its verdict, the learner's answer, the right answer and one line of why
function Result({id, onBack}: {id: Id<'mocks'>; onBack: () => void}) {
  const m = useQuery(api.mocks.get, {id});
  if (m === null) return <p className="p-err" role="alert">This attempt was deleted.</p>;
  if (!m || m.state !== 'done' || !m.marks) return <p className="p-muted">Loading…</p>;
  const right = m.marks.filter(k => k.right).length;
  return (
    <div className="p-mock-result">
      <div className="p-mock-total" role="status"><strong>{right} of {m.questions.length}</strong><span className="p-muted">{m.finishedAt ? when(m.finishedAt) : ''} · {gradingName(m.mode ?? 'easy')}</span>
        <button className="p-btn" onClick={onBack}>Back to the mock test</button></div>
      <ol>{m.questions.map((q, i) => {
        const k = m.marks![i], points = ('points' in q && q.points) || [];
        return (
          <li key={i} className="d-card">
            <span className={k.right ? 'd-ok' : 'd-bad'}>{i + 1}. {k.right ? 'Right' : m.answers[i].trim() ? 'Missed' : 'Not answered'}</span>
            <p className="d-q">{q.q}</p>
            {m.answers[i].trim() && <p><span className="p-muted">Your answer: </span>{m.answers[i]}</p>}
            <div><span className="p-muted">The right answer:</span>
              <ul className="d-points">{points.map((p, j) => <li key={j} className={k.hits[j] ? 'd-ok' : 'd-bad'}><span aria-label={k.hits[j] ? 'You had this' : 'You missed this'}>{k.hits[j] ? '✓' : '✗'}</span> {p}</li>)}</ul></div>
            <p><span className="p-muted">Because: </span>{'why' in q ? q.why : ''}</p>
            {k.note && <p className="p-muted">{k.note}</p>}
          </li>
        );
      })}</ol>
    </div>
  );
}
