import {useEffect, useRef, useState, type ReactNode, type RefObject} from 'react';
import {useMutation, useQuery} from 'convex/react';
import {useAuthToken} from '@convex-dev/auth/react';
import {api} from '../../convex/_generated/api';
import type {Doc, Id} from '../../convex/_generated/dataModel';
import {
  isCold, isReviewItem, mixPool, nextStep, restartKey, reteachPairs, reviewStep, usedTerms,
  type Atom, type Bars, type Pair, type ReviewStep, type Step, passes,
} from './engine';
import {gradeText} from './grade';
import {Scratch} from './Scratch';
import './drill.css';

export type DrillItem = {item: string; question: string; answer: string; missed: string[]; rule: string};

export type DrillProps = {
  subjectId: Id<'subjects'>;
  /** The task to drill. Defaults to the subject's Now task. */
  taskId?: Id<'tasks'>;
  /** "Work it through" after a miss: open a Guided board on this item. */
  onWorkItThrough: (taskId: Id<'tasks'>, item: DrillItem) => void;
  /** "Make me a board on this task". */
  /** makes the explainer board for this task; resolves with a message when it could not */
  onMakeBoard: (taskId: Id<'tasks'>) => Promise<string | void> | void;
  /** A test in easy mode: a written answer passes on the right verdict alone, and the why is shown, not required. Same questions, same order. */
  easy?: boolean;
  /** Renders the Dictate pill for a text box; text lands at that box's caret. */
  dictate?: (target: RefObject<HTMLTextAreaElement | null>) => ReactNode;
};

const PHASE: Record<string, string> = {
  first: '', retry: 'Read the rule, then try again',
  replay: 'An earlier question again', again: 'Back to the one you missed',
  model: 'Read the model answer, then say it in your own words', variant: 'New example, same rule',
  practice: 'Practice', mixed: 'Mixed practice: which rule applies?', review: 'Review from memory',
  fix: 'Hint: read the rule, then try again',
};

type NodeCheck = {kind: 'node'; item: string; nodeId: Id<'nodes'>; label: string; statement: string};
type Shown = Step | ReviewStep | NodeCheck;
type Answer = string | {a: string; b: string};
type Result = {
  step: Shown; taskId?: Id<'tasks'>; owner?: Atom; result: 'right' | 'wrong' | 'error'; feedback: string;
  points?: {point: string; hit: boolean}[]; right?: string; given: string;
};

const localMidnight = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

type TaskDoc = Doc<'tasks'>;
const atomOf = (t?: TaskDoc | null) => (t?.atom ?? null) as Atom | null;

export function Drill({subjectId, taskId, onWorkItThrough, onMakeBoard, dictate, easy = false}: DrillProps) {
  const tasks = useQuery(api.tasks.list, {subjectId});
  const rows = useQuery(api.drill.evidence, {subjectId});
  const [today] = useState(() => localMidnight(Date.now()));
  const due = useQuery(api.memory.review.dueChecks, {subjectId, surface: 'tasks'});
  const append = useMutation(api.memory.evidence.append);
  const update = useMutation(api.tasks.update);
  const skipTask = useMutation(api.tasks.skip);
  const token = useAuthToken();
  const [graded, setGraded] = useState<Result | null>(null);
  const [fix, setFix] = useState<{taskId: Id<'tasks'>; local: string} | null>(null);
  const [scratch, setScratch] = useState(false);
  const [making, setMaking] = useState(false), [makeErr, setMakeErr] = useState('');
  const makeBoard = async (id: Id<'tasks'>) => { if (making) return; setMaking(true); setMakeErr(''); try { setMakeErr((await onMakeBoard(id)) || ''); } finally { setMaking(false); } };
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [turn, setTurn] = useState(0);
  const [pinned, setPinned] = useState<Id<'tasks'> | null>(taskId ?? null);

  const ordered = [...(tasks ?? [])].sort((a, b) => a.order - b.order);
  const stateOf = (id?: Id<'tasks'>) => ordered.find(t => t._id === id)?.state;
  // Reviews are for firm tasks (a task mid-set re-asks its own misses), once a day: a missed review stays due, and comes back tomorrow.
  const reviewedToday = new Set((rows ?? []).filter(r => r.source === 'drill' && isReviewItem(r.item) && r.at >= today).map(r => r.taskId));
  const checks = (due?.gated ? due.checks : []).filter(c => !c.taskId || (stateOf(c.taskId) === 'firm' && !reviewedToday.has(c.taskId)));
  const reviewTask = fix ? ordered.find(t => t._id === fix.taskId) : ordered.find(t => t._id === checks[0]?.taskId);
  const nodeCheck = !fix && checks[0] && !checks[0].taskId ? checks[0] : undefined;
  const drilled = (pinned && ordered.find(t => t._id === pinned)) || ordered.find(t => t.state === 'now') || ordered.find(t => t.state !== 'firm');
  useEffect(() => { if (!pinned && drilled) setPinned(drilled._id); }, [pinned, drilled?._id]);
  const task = reviewTask ?? drilled;
  const atom = atomOf(task);
  const mine = (rows ?? []).filter(r => r.taskId === task?._id);

  let live: Shown | null = null;
  let setRows = 0;  // answers in this task's current set
  if (nodeCheck?.nodeId) live = {kind: 'node', item: `node:${nodeCheck.label}`, nodeId: nodeCheck.nodeId, label: nodeCheck.label, statement: nodeCheck.question};
  else if (reviewTask && atom) live = reviewStep(atom, mine.filter(r => isReviewItem(r.item) && r.source === 'drill').length, fix?.local);
  else if (task && atom && rows) {
    const mix = mixPool(ordered.filter(t => t.order < task.order && t.atom).map(t => ({atom: t.atom as Atom, firm: t.state === 'firm'})));
    const n = nextStep(atom, mine.filter(r => !isReviewItem(r.item)), mix);
    live = n.step; setRows = n.setRows;
  }

  // The set's outcome moves the task. The engine only reaches firm when the set's last cold answer was right.
  const outcome = !reviewTask && live?.kind === 'outcome' ? live.outcome : null;
  useEffect(() => {
    if (!task || task.state !== 'now' || !outcome) return;
    if (outcome === 'split') { update({id: task._id, state: 'split'}); return; }
    update({id: task._id, state: 'firm'});
    // the next waiting task; a test's rewritten earlier lesson waits too, and is served once the later ones are done
    const next = ordered.find(t => t.order > task.order && t.state === 'locked') ?? ordered.find(t => t.state === 'locked');
    if (next) update({id: next._id, state: 'now'});
  }, [task?._id, task?.state, outcome]);

  if (!tasks || !rows || !due) return <div className="d-drill"><p className="p-muted">Loading…</p></div>;
  if (!task) return <div className="d-drill"><p className="p-muted">No lessons yet.</p></div>;
  if (!atom) return <div className="d-drill"><p className="p-muted">This lesson is still being written.</p></div>;

  const shown = graded?.step ?? live!;
  // a fresh set for this task: earlier answers stay on record, the set counts from here
  const restart = async () => { if (!atom || !task) return; setGraded(null); await append({item: restartKey(atom), source: 'drill', result: 'skip', taskId: task._id, subjectId}); if (task.state === 'split') await update({id: task._id, state: 'now'}); };  // only a split task goes back to Now; a previewed locked one stays locked
  const gating = Boolean(reviewTask || nodeCheck);
  const started = !gating && task.state !== 'firm' && setRows > 0;
  const owner = shown.kind === 'practice' ? shown.owner : atom;

  async function send(answer: Answer, confidence: number | null, thinking: string, ms: number) {
    if (sending.current || !task || !atom || shown.kind === 'outcome') return;
    sending.current = true;
    const step = shown;
    setBusy(true);
    let r: Result;
    const given = typeof answer === 'string' ? answer : `A: ${answer.a}; B: ${answer.b}`;
    try {
      if (step.kind === 'lesson') {
        const ok = typeof answer !== 'string' && answer.a === step.pair.a.verdict && answer.b === step.pair.b.verdict;
        r = {step, result: ok ? 'right' : 'wrong', feedback: ok ? 'Both right.' : 'Look again: only one thing differs between A and B.', given};
      } else if (step.kind === 'node') {
        r = {step, result: answer === 'right' ? 'right' : 'wrong', feedback: answer === 'right' ? 'Marked as known.' : 'Marked as missed. You will see it again tomorrow.', given};
      } else if (step.mode === 'pick') {
        const ok = answer === step.answer;
        r = {step, result: ok ? 'right' : 'wrong', feedback: ok ? 'Right.' : `It is: ${step.answer}.`, right: step.answer, given};
      } else {
        const g = await gradeText(token, {taskId: task._id, item: step.item, answer: given});
        const missed = g.points.filter(p => !p.hit).map(p => p.point);
        const ok = passes(g.points.map(p => p.hit), g.points.map(p => p.point), owner.classes, easy);
        r = {step, result: ok ? 'right' : 'wrong', points: g.points, given,
          feedback: (!missed.length ? 'Nothing missing.' : ok ? `Right answer. Reason you left out: ${missed.join('; ')}.` : `Missing: ${missed.join('; ')}.`) + (g.wrong ? ` ${g.wrong}` : '')};
      }
      // A lesson pick is ungraded: its skip row only marks the pair seen, so it is never evidence of knowing.
      const cold = step.kind === 'node' || (step.kind !== 'lesson' && isCold(step));
      await append({
        item: step.item, source: cold || step.kind === 'lesson' ? 'drill' : 'guided', result: step.kind === 'lesson' ? 'skip' : r.result === 'right' ? 'right' : 'wrong',
        subjectId, ...(step.kind === 'node' ? {nodeId: step.nodeId} : {taskId: task._id}),
        ...(confidence != null && {confidence}), ...(thinking.trim() && {thinking: thinking.trim()}), ms,
      });
      r.taskId = task._id;
    } catch (e) {
      r = {step, result: 'error', feedback: e instanceof Error ? e.message : String(e), given};
    }
    sending.current = false;
    setBusy(false);
    setGraded(r);
  }

  function next() {
    const g = graded;
    if (!g) return;
    if (g.step.kind === 'review' && g.taskId) setFix(g.step.phase === 'review' && g.result === 'wrong' ? {taskId: g.taskId, local: g.step.local} : null);
    setGraded(null);
    setTurn(t => t + 1);
  }

  return (
    <div className={`d-drill${scratch ? ' d-with-scratch' : ''}`}>
      <div className="d-main">
        <header className="d-head">
          <div className="d-head-text">
            <span className="d-eyebrow">{gating ? `Quick review first: ${checks.length} ${checks.length === 1 ? 'question' : 'questions'} from earlier lessons` : `Lesson ${task.order + 1} of ${ordered.length}`}</span>
            <h2 className="d-title">{nodeCheck ? nodeCheck.label : task.title}</h2>
          </div>
          <div className="d-head-actions">
            <button className="p-btn p-btn-sm d-quiet" aria-pressed={scratch} onClick={() => setScratch(!scratch)}>{scratch ? 'Hide scratch pad' : 'Scratch pad'}</button>
            <button className="p-btn p-btn-sm d-quiet" disabled={making} aria-busy={making} onClick={() => makeBoard(task._id)}>{making ? 'Making your whiteboard…' : 'Explain on a whiteboard'}</button>
            {started && <button className="p-btn p-btn-sm d-quiet" disabled={busy} onClick={restart}>Restart lesson</button>}
            {!gating && task.state === 'now' && ordered.some(t => t._id !== task._id && t.state === 'locked') &&
              <button className="p-btn p-btn-sm d-quiet" onClick={async () => { if (await skipTask({id: task._id})) { setGraded(null); setPinned(null); } }}>Skip for now</button>}
          </div>
        </header>
        {makeErr && <p className="p-err" role="alert">{makeErr}</p>}
        {gating && <p className="d-note">Answer these review questions first. Then this lesson opens.</p>}
        {'bars' in shown && <Progress bars={shown.bars} />}
        <StepView key={`${turn}:${shown.kind}:${'item' in shown ? shown.item : ''}:${'phase' in shown ? shown.phase : ''}`} step={shown} atom={owner} graded={graded} busy={busy} onSend={send} easy={easy} dictate={dictate}
          onNextTask={() => { setPinned(null); setTurn(t => t + 1); }}
          onRestart={restart} />
        {graded && (
          <GradedCard g={graded} atom={owner} onNext={next}
            onWorkItThrough={() => {
              const s = graded.step;
              if (s.kind === 'outcome') return;
              onWorkItThrough(task._id, {
                item: s.item, question: s.kind === 'lesson' ? s.pair.subject : s.kind === 'node' ? s.statement : s.q,
                answer: graded.given, missed: graded.points?.filter(p => !p.hit).map(p => p.point) ?? (graded.right ? [graded.right] : []), rule: owner.rule,
              });
            }} />
        )}
      </div>
      {scratch && <Scratch onClose={() => setScratch(false)} />}
    </div>
  );
}

function Progress({bars}: {bars: Bars}) {
  return (
    <div className="d-bars">
      {Object.entries(bars).map(([part, [done, total]]) => (
        <div key={part} className="d-bar">
          <span className="p-muted">{part === 'lesson' ? 'Examples (not graded)' : part[0].toUpperCase() + part.slice(1)} · {done} of {total}</span>
          <progress value={done} max={total} />
        </div>
      ))}
    </div>
  );
}

function Rule({eyebrow, text, tone = 'now'}: {eyebrow: string; text: string; tone?: 'now' | 'warn'}) {
  return <section className={`d-card d-rule d-${tone}`}><span className="d-eyebrow">{eyebrow}</span><p>{text}</p></section>;
}

function LookUp({atom, texts}: {atom: Atom; texts: string[]}) {
  const terms = usedTerms(atom, ...texts);
  if (!terms.length) return null;
  return (
    <section className="d-card d-lookup">
      <span className="d-eyebrow">Words used here (no need to memorize)</span>
      {terms.map(([t, m]) => <p key={t} className="p-muted"><b>{t}</b>: {m}</p>)}
    </section>
  );
}

function PairCard({pair, title, picks}: {pair: Pair; title: string; picks?: {a?: string; b?: string}}) {
  return (
    <section className="d-card">
      <span className="d-eyebrow">{title}</span>
      <h3 className="d-subject">{pair.subject}</h3>
      {(['a', 'b'] as const).map(s => {
        const ok = !picks || picks[s] === pair[s].verdict;
        return (
          <div key={s} className="d-side">
            <p><b>{s.toUpperCase()}.</b> {pair[s].case}</p>
            <p className={ok ? 'd-ok' : 'd-bad'}>{pair[s].verdict}{picks && !ok ? ` (you said ${picks[s]})` : ''}</p>
          </div>
        );
      })}
      <p className="p-muted">The only difference: {pair.differs_in}.</p>
    </section>
  );
}

type SendFn = (answer: Answer, confidence: number | null, thinking: string, ms: number) => void;

function StepView({step, atom, graded, busy, onSend, onRestart, onNextTask, dictate, easy}: {
  step: Shown; atom: Atom; graded: Result | null; busy: boolean; onSend: SendFn; easy: boolean; onRestart: () => void; onNextTask: () => void;
  dictate?: (target: RefObject<HTMLTextAreaElement | null>) => ReactNode;
}) {
  const [started] = useState(() => Date.now());
  const [pick, setPick] = useState<{a?: string; b?: string; one?: string}>({});
  const [text, setText] = useState('');
  const [confidence, setConfidence] = useState<number | null>(null);
  const [thinking, setThinking] = useState('');
  const answerRef = useRef<HTMLTextAreaElement>(null);
  const thinkRef = useRef<HTMLTextAreaElement>(null);
  const locked = Boolean(graded && graded.result !== 'error') || busy;
  const go = (a: Answer) => onSend(a, confidence, thinking, Date.now() - started);

  if (step.kind === 'outcome') {
    return step.outcome === 'firm' ? (
      <section className="d-card d-ok-card"><h3>Firm.</h3><p>{Math.round((step.firstTry ?? 1) * 100)}% right on the first try. You will get short review questions in 1, 3, 7 and 21 days.</p>
        <div className="d-actions"><button className="p-btn p-btn-primary" onClick={onNextTask}>Next lesson</button></div></section>
    ) : (
      <section className="d-card d-warn">
        <span className="d-eyebrow">Not firm yet</span>
        <p>{step.why}</p>
        <p>Go over what you missed, or start the lesson again.</p>
        <div className="d-actions"><button className="p-btn p-btn-primary" onClick={onRestart}>Start again</button></div>
      </section>
    );
  }

  const label = 'phase' in step ? PHASE[step.phase] : '';
  const extras = (
    <div className="d-extras">
      <label className="d-confidence">
        <span>How sure are you? <b>{confidence == null ? 'not set' : `${Math.round(confidence * 100)}%`}</b></span>
        <input type="range" min={0} max={100} step={5} value={confidence == null ? 50 : confidence * 100} disabled={locked}
          onChange={e => setConfidence(+e.target.value / 100)} aria-label="How sure are you" />
      </label>
      <div className="d-field">
        <label htmlFor="d-thinking">Notes to yourself (optional, not graded)</label>
        <textarea id="d-thinking" ref={thinkRef} rows={2} value={thinking} disabled={locked} onChange={e => setThinking(e.target.value)} />
        {dictate?.(thinkRef)}
      </div>
    </div>
  );

  if (step.kind === 'lesson') {
    const side = (s: 'a' | 'b') => (
      <div key={s} className="d-side">
        <p><b>{s.toUpperCase()}.</b> {step.pair[s].case}</p>
        {graded && graded.result !== 'error' ? (
          <p className={pick[s] === step.pair[s].verdict ? 'd-ok' : 'd-bad'}>{step.pair[s].verdict}{pick[s] !== step.pair[s].verdict ? ` (you said ${pick[s]})` : ''}</p>
        ) : (
          <div className="d-options" role="group" aria-label={`Answer for ${s.toUpperCase()}`}>
            {atom.classes.map(c => (
              <button key={c} className={`p-btn${pick[s] === c ? ' p-btn-primary' : ''}`} aria-pressed={pick[s] === c} disabled={locked || (s === 'b' && !pick.a)}
                onClick={() => { const n = {...pick, [s]: c}; setPick(n); if (s === 'b' && n.a) go({a: n.a, b: c}); }}>{c}</button>
            ))}
          </div>
        )}
      </div>
    );
    return (
      <>
        <Rule eyebrow="The rule" text={atom.rule} />
        {(atom.media ?? []).filter(m => (m.pair ?? step.idx) === step.idx && /^https?:/.test(m.src)).map(m => m.kind === 'image'
          ? <img key={m.src} className="d-media" src={m.src} alt={m.alt} width={m.width} height={m.height} />
          : <video key={m.src} className="d-media" src={m.src} poster={m.poster} aria-label={m.alt} controls playsInline preload="metadata" />)}
        <section className="d-card">
          <span className="d-eyebrow">Example {step.idx + 1} of {step.of}: pick the answer for A and B</span>
          <h3 className="d-subject">{step.pair.subject}</h3>
          {side('a')}
          {side('b')}
          {graded && <p className="p-muted">The only difference: {step.pair.differs_in}. Source: {[...new Set([step.pair.a.locator, step.pair.b.locator].filter(Boolean))].join('; ')}</p>}
        </section>
        <LookUp atom={atom} texts={[atom.rule, step.pair.subject, step.pair.a.case, step.pair.b.case]} />
      </>
    );
  }

  if (step.kind === 'node') {
    return (
      <section className="d-card">
        <span className="d-eyebrow">From memory</span>
        <p className="d-q">Say what you know about {step.label}, then check it.</p>
        <div className="d-field">
          <label htmlFor="d-answer">Your answer, in your own words</label>
          <textarea id="d-answer" ref={answerRef} rows={4} value={text} disabled={locked} onChange={e => setText(e.target.value)} />
          {dictate?.(answerRef)}
        </div>
        {text.trim() && <Rule eyebrow="What it says" text={step.statement} />}
        <div className="d-actions">
          <button className="p-btn p-btn-primary" disabled={locked || !text.trim()} onClick={() => go('right')}>I had it</button>
          <button className="p-btn" disabled={locked || !text.trim()} onClick={() => go('wrong')}>I missed it</button>
        </div>
        {extras}
      </section>
    );
  }

  const isText = step.mode === 'text';
  return (
    <>
      {'rule' in step && step.rule && <Rule eyebrow={step.kind === 'review' ? 'Hint: the rule' : 'The rule for this question'} text={step.rule} />}
      {step.kind === 'question' && step.model && <Rule eyebrow="Model answer" text={step.model} tone="warn" />}
      <section className="d-card">
        {label && <span className="d-eyebrow">{label}</span>}
        <p className="d-q">{step.q}</p>
        {isText ? (
          <div className="d-field" onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text.trim() && !locked) { e.preventDefault(); go(text); } }}>
            <label htmlFor="d-answer">{step.kind === 'question' && step.phase === 'model' ? 'The answer, in your own words' : easy ? 'Your answer. Add a reason if you can (only the answer is graded).' : step.kind === 'practice' ? 'Your answer and your reason' : 'Your answer, in your own words'}</label>
            <textarea id="d-answer" ref={answerRef} rows={5} value={text} disabled={locked} onChange={e => setText(e.target.value)} autoFocus />
            {dictate?.(answerRef)}
          </div>
        ) : (
          <div className="d-options" role="group" aria-label="Answer options">
            {step.options.map(o => (
              <button key={o} className={`p-btn${pick.one === o ? ' p-btn-primary' : ''}${graded && o === step.answer ? ' d-right' : ''}`} aria-pressed={pick.one === o}
                disabled={locked} onClick={() => { setPick({one: o}); go(o); }}>{o}</button>
            ))}
          </div>
        )}
        {extras}
        {isText && (
          <div className="d-actions">
            <button className="p-btn p-btn-primary" disabled={locked || !text.trim()} onClick={() => go(text)}>{busy ? 'Grading…' : 'Check answer'}</button>
            <span className="p-muted">{/Mac/.test(navigator.platform) ? 'Cmd' : 'Ctrl'}+Enter</span>
          </div>
        )}
      </section>
      <LookUp atom={atom} texts={[step.q]} />
    </>
  );
}

function GradedCard({g, atom, onNext, onWorkItThrough}: {g: Result; atom: Atom; onNext: () => void; onWorkItThrough: () => void}) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const s = g.step;
  const missed = g.result === 'wrong';
  const reteach = missed && 'taughtBy' in s ? reteachPairs(atom, s.taughtBy) : [];
  const title = {right: 'Right', wrong: 'Missed', error: 'Not graded'}[g.result];
  return (
    <section className={`d-card d-graded d-${g.result}`} role="status">
      <h3>{title}</h3>
      <p>{g.feedback}</p>
      {g.points && (
        <ul className="d-points" aria-label="What a full answer includes">
          {g.points.map(p => <li key={p.point} className={p.hit ? 'd-ok' : 'd-bad'}><span aria-label={p.hit ? 'You had this' : 'You missed this'}>{p.hit ? '✓' : '✗'}</span> {p.point}</li>)}
        </ul>
      )}
      {reteach.length > 0 && (
        <div className="d-reteach">
          <span className="d-eyebrow">The example that shows this</span>
          {reteach.map(({idx, pair}) => <PairCard key={idx} pair={pair} title={`Example ${idx + 1}`} />)}
          {s.kind === 'question' && s.phase === 'first' && <p className="p-muted">One more example on this rule comes before this lesson can go firm.</p>}
        </div>
      )}
      {g.result !== 'error' ? (
        <div className="d-actions">
          <button ref={ref} id="d-next" className="p-btn p-btn-primary" onClick={onNext}>Continue</button>
          {missed && s.kind !== 'node' && <button className="p-btn" onClick={onWorkItThrough}>Go over this with the tutor</button>}
        </div>
      ) : <p className="p-muted">Not saved. Fix the problem above and answer again.</p>}
    </section>
  );
}
