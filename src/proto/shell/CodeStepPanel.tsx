// The Code panel of a code step (codeStep.ts, convex/code.ts): the goal and where he is, the task in one sentence, a
// worked example the first time the idea appears, the editor with his blank highlighted and holding the cursor, Run, what
// it printed, the checks, and the hints. Python runs in this page (py/runner.ts).
import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {useMutation, useQuery} from 'convex/react';
import {api} from '../../../convex/_generated/api';
import type {Id} from '../../../convex/_generated/dataModel';
import {EditorState, EditorSelection} from '@codemirror/state';
import {EditorView, Decoration, MatchDecorator, ViewPlugin, keymap, lineNumbers, highlightActiveLine, drawSelection, type DecorationSet, type ViewUpdate} from '@codemirror/view';
import {defaultKeymap, history, historyKeymap, indentWithTab} from '@codemirror/commands';
import {bracketMatching, indentOnInput, indentUnit, syntaxHighlighting, HighlightStyle} from '@codemirror/language';
import {python} from '@codemirror/lang-python';
import {tags} from '@lezer/highlight';
import {CheckIcon, PlayIcon, StopIcon, XMarkIcon, ExclamationTriangleIcon} from '@heroicons/react/20/solid';
import * as py from './py/runner';
import {BLANK, HINTS, canHint, solution, type StepDef, type Work} from './codeStep';
import './codeStep.css';

const hl = HighlightStyle.define([
  {tag: tags.keyword, color: 'var(--cs-kw)'},
  {tag: [tags.string, tags.special(tags.string)], color: 'var(--cs-str)'},
  {tag: tags.comment, color: 'var(--cs-com)', fontStyle: 'italic'},
  {tag: [tags.number, tags.bool, tags.null], color: 'var(--cs-num)'},
  {tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: 'var(--cs-fn)'},
]);
// his blank: drawn as a highlighted slot wherever ____ stands
const blanks = new MatchDecorator({regexp: new RegExp(BLANK, 'g'), decoration: Decoration.mark({class: 'cs-blank', attributes: {title: 'Your part: type here'}})});
const blankMarks = ViewPlugin.fromClass(class { d: DecorationSet; constructor(v: EditorView) { this.d = blanks.createDeco(v); } update(u: ViewUpdate) { this.d = blanks.updateDeco(u, this.d); } }, {decorations: p => p.d});

function Editor({value, onChange, onRun, errLine, focusBlank}: {value: string; onChange: (s: string) => void; onRun: () => void; errLine: number | null; focusBlank: number}) {
  const host = useRef<HTMLDivElement>(null), view = useRef<EditorView | null>(null);
  const cb = useRef({onChange, onRun}); cb.current = {onChange, onRun};
  useEffect(() => {
    const v = new EditorView({parent: host.current!, state: EditorState.create({doc: value, extensions: [
      lineNumbers(), highlightActiveLine(), drawSelection(), history(), indentOnInput(), bracketMatching(), indentUnit.of('    '), python(), syntaxHighlighting(hl), blankMarks,
      EditorView.contentAttributes.of({'aria-label': 'Your code'}),
      keymap.of([{key: 'Mod-Enter', preventDefault: true, run: () => { cb.current.onRun(); return true; }}, {key: 'Shift-Enter', preventDefault: true, run: () => { cb.current.onRun(); return true; }}, indentWithTab, ...defaultKeymap, ...historyKeymap]),
      EditorView.updateListener.of(u => { if (u.docChanged) cb.current.onChange(u.state.doc.toString()); }),
    ]})});
    view.current = v;
    return () => v.destroy();
  }, []);  // eslint-disable-line react-hooks/exhaustive-deps
  // a new starter from More help or Less help, or his earlier code brought back: undoable, like any edit
  useEffect(() => { const v = view.current; if (v && v.state.doc.toString() !== value) v.dispatch({changes: {from: 0, to: v.state.doc.length, insert: value}}); }, [value]);
  // the cursor goes into his blank, selected, so typing fills it
  useEffect(() => {
    const v = view.current; if (!v) return;
    const at = v.state.doc.toString().indexOf(BLANK);
    v.focus();
    if (at >= 0) v.dispatch({selection: EditorSelection.single(at, at + BLANK.length), scrollIntoView: true});
  }, [focusBlank]);
  useEffect(() => {
    const el = host.current; if (!el) return;
    el.querySelectorAll('.cs-errline').forEach(n => n.classList.remove('cs-errline'));
    if (errLine) el.querySelectorAll('.cm-line')[errLine - 1]?.classList.add('cs-errline');
  });
  return <div className="cs-editor" ref={host} />;
}

const usePy = () => useSyncExternalStore(py.subscribe, py.getStatus);
const STAGE = {download: 'Getting Python for this page (first time on this device, about 9 MB)', start: 'Starting Python in this page', numpy: 'Loading NumPy'} as const;
function PyStatus() {
  const s = usePy();
  return <span className="cs-status" data-state={s.state} role="status">
    {s.state === 'loading' && <><i className="cs-spin" aria-hidden />{STAGE[s.stage ?? 'download']}. The first time takes a few seconds.</>}
    {s.state === 'ready' && `Python is ready${s.bootMs ? `. It took ${(s.bootMs / 1000).toFixed(1)} s to start` : ''}`}
    {s.state === 'running' && <><i className="cs-spin" aria-hidden />Running</>}
    {s.state === 'off' && 'Python is starting again'}
    {s.state === 'failed' && `Python could not start: ${s.why}`}
  </span>;
}

type Out = {lines: {s: string; err: boolean}[]; figs: string[]; read: py.Read | null; checks: py.CheckResult[]; ms: number; running?: boolean};
const STOP_SAID = 'pg-code-stop-said';
const TODO: Record<number, string> = {1: 'Fill in the highlighted blank, then press Run.', 2: 'Fill in each highlighted blank, then press Run.', 3: 'Write the code under each numbered comment, then press Run.', 4: 'Write it in the empty editor, then press Run.'};

const Code = ({text}: {text: string}) => <pre className="cs-code">{text}</pre>;

export function CodeStep({boardId, onOpenLine}: {boardId: string; onOpenLine?: (nodeId: string) => void}) {
  const id = boardId as Id<'whiteboards'>;
  const s = useQuery(api.code.step, {boardId: id});
  const save = useMutation(api.code.save), ran = useMutation(api.code.ran), hint = useMutation(api.code.hint), help = useMutation(api.code.help), restore = useMutation(api.code.restore), editGoal = useMutation(api.code.editGoal);
  const [code, setCode] = useState<string | null>(null), [out, setOut] = useState<Out | null>(null), [focus, setFocus] = useState(0);
  const [stopNote, setStopNote] = useState(false), [goalEdit, setGoalEdit] = useState<string | null>(null);
  const saved = useRef<string | null>(null), rev = useRef<number | null>(null), status = usePy();
  // Python starts while he reads the task, so the first Run waits as little as it can
  useEffect(() => { void py.boot(); }, []);
  // his code from the server on open, and again only when the app replaced it (rev: a new starter, his code brought
  // back). Every other change is his own typing, which only ever goes to the server.
  const serverRev = s ? s.work.rev ?? 0 : undefined;
  useEffect(() => {
    if (serverRev === undefined || serverRev === rev.current || !s) return;
    rev.current = serverRev; saved.current = s.work.code; setCode(s.work.code); setFocus(f => f + 1);
  }, [serverRev]);  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (code === null || code === saved.current) return;
    const t = setTimeout(() => { if (saved.current === code) return; saved.current = code; void save({boardId: id, code}); }, 400);
    return () => clearTimeout(t);
  }, [code]);  // eslint-disable-line react-hooks/exhaustive-deps
  if (s === undefined) return <div className="cs-panel" aria-busy="true" />;
  if (s === null || code === null) return <div className="cs-panel"><p className="cs-quiet cs-pad">The tutor is writing this step.</p></div>;
  const def: StepDef = s.def, w: Work = s.work, running = status.state === 'running' || !!out?.running;

  const run = async () => {
    if (running) return;
    const now = code;
    setOut({lines: [], figs: [], read: null, checks: [], ms: 0, running: true});
    const r = await py.run({prelude: s.prelude, given: w.retry ? def.retry : def.given, code: now, checks: def.checks}, lines => setOut(o => (o ? {...o, lines} : o)));
    const read = r.error ? py.readError(r.error, now) : null;
    setOut({lines: r.out, figs: r.figs, read, checks: r.checks, ms: r.wall});
    if (read?.type === 'Stopped') { if (!localStorage.getItem(STOP_SAID)) { localStorage.setItem(STOP_SAID, '1'); setStopNote(true); } return; }
    // only his own code's run counts: Python failing to start, or code written for him, is not a try of his
    if (r.error && (r.error.where !== 'code' || /^Python could not start/.test(r.error.text))) return;
    if (now !== saved.current) { saved.current = now; void save({boardId: id, code: now}); }
    await ran({boardId: id, run: {error: read ? `${read.type}${read.line ? ` on line ${read.line}` : ''}: ${read.plain}` : null, checks: r.checks}});
  };
  const checks = out && !out.running ? out.checks : s.last?.checks ?? null;
  const wrong = !w.passed && !!checks && (!!out?.read || checks.some(c => !c.ok) || !!s.last?.error);
  const need = (label: string) => def.checks.find(c => c.label === label)?.need;
  const sibling = w.hints >= HINTS;

  return (
    <div className="cs-panel">
      <header className="cs-goal">
        {goalEdit === null
          ? <button type="button" className="cs-goal-text" onClick={() => setGoalEdit(s.goal)} title="Change the goal"><span className="cs-quiet">Goal:</span> {s.goal}</button>
          : <form className="cs-goal-form" onSubmit={e => { e.preventDefault(); if (goalEdit.trim()) void editGoal({boardId: id, goal: goalEdit}); setGoalEdit(null); }}>
              <label className="cs-sr" htmlFor="cs-goal">Goal</label>
              <input id="cs-goal" autoFocus value={goalEdit} maxLength={160} onChange={e => setGoalEdit(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setGoalEdit(null); }} />
            </form>}
        <span className="cs-where">Step {s.index} of {s.total}</span>
      </header>
      <div className="cs-scroll">
        <h2 className="cs-task">{def.task}</h2>
        {w.retry && !w.passed && <p className="cs-note" role="status">The step is back with new values (they are in the code written for you). Your code is as you left it: run it again.</p>}
        {def.example && <details className="cs-example" open={s.exampleOpen}>
          <summary>A worked example: {def.example.title}</summary>
          <ol>{def.example.parts.map((p, i) => <li key={i}><span>{i + 1}. {p.label}</span><Code text={p.code} /></li>)}</ol>
        </details>}
        {(w.retry ? def.retry : def.given).trim() && <details className="cs-given" open>
          <summary>Already written for you</summary>
          <Code text={w.retry ? def.retry : def.given} />
        </details>}
        <p className="cs-todo">{TODO[w.rung]}</p>
        <div className="cs-ed">
          <Editor value={code} onChange={setCode} onRun={() => void run()} errLine={out?.read?.line ?? null} focusBlank={focus} />
          <div className="cs-bar">
            {running
              ? <button type="button" className="p-btn" onClick={() => py.stop()}><StopIcon />Stop</button>
              : <button type="button" className="p-btn p-btn-primary" onClick={() => void run()} title="Cmd+Enter"><PlayIcon />{status.state === 'loading' ? 'Run (Python is starting)' : 'Run'}</button>}
            <span className="cs-help">
              <button type="button" className="cs-link" disabled={w.rung === 1 || w.passed} onClick={() => { saved.current = code; void help({boardId: id, more: true, code}); }}>More help</button>
              <button type="button" className="cs-link" disabled={w.rung === 4 || w.passed} onClick={() => { saved.current = code; void help({boardId: id, more: false, code}); }}>Less help</button>
            </span>
          </div>
        </div>
        {s.before !== null && <p className="cs-quiet">Your earlier code is kept. <button type="button" className="cs-link" onClick={() => void restore({boardId: id})}>Bring it back</button></p>}
        {stopNote && <p className="cs-note" role="status">Stopped. Python started again, so the values it was holding are gone. Your code is all here, and the next Run makes them again.</p>}
        {out?.running && status.state === 'loading' && <p className="cs-quiet" role="status"><i className="cs-spin" aria-hidden /> {STAGE[status.stage ?? 'download']}, then your code runs.</p>}
        {out && !out.running && out.read?.type !== 'Stopped' && <Output out={out} />}
        <section className="cs-checks" aria-label="Done when">
          <h3>Done when</h3>
          <ul>{def.checks.map(c => {
            const r = checks?.find(x => x.label === c.label);
            return <li key={c.label} data-ok={r ? r.ok : undefined}>
              {r ? (r.ok ? <CheckIcon aria-label="Yes" /> : <XMarkIcon aria-label="Not yet" />) : <i className="cs-dot" aria-hidden />}
              <span>{c.label}{r && !r.ok && r.got !== null ? <em> Got {r.got}{need(c.label) ? `; it needs ${need(c.label)}` : ''}.</em> : null}</span>
            </li>;
          })}</ul>
          {!checks && <p className="cs-quiet">Checked each time you press Run. It never stops you moving on.</p>}
        </section>
        {w.passed && <section className="cs-passed" role="status">
          <p><CheckIcon aria-hidden /><strong>Done.</strong> Step {s.index} is ticked on the map.</p>
          <div className="cs-row">
            {s.next && onOpenLine && <button type="button" className="p-btn p-btn-primary" onClick={() => onOpenLine(s.next!.id)}>Next step: {s.next.text}</button>}
            <details className="cs-compare"><summary>Compare with the tutor's version</summary><Code text={solution(def)} /></details>
          </div>
        </section>}
        {w.hints > 0 && <ol className="cs-hints" aria-label="Hints">
          {def.hints.slice(0, Math.min(w.hints, 3)).map((h, i) => <li key={i}><span className="cs-quiet">Hint {i + 1}</span><p>{h}</p></li>)}
          {sibling && <li><span className="cs-quiet">Hint 4: the same move on other values</span><p>{def.sibling.title}</p><Code text={def.sibling.code} /></li>}
        </ol>}
        {wrong && canHint(w) && <button type="button" className="cs-link cs-want" onClick={() => void hint({boardId: id})}>Want a hint?</button>}
        {wrong && !canHint(w) && w.hints < HINTS && <p className="cs-quiet">The next hint opens after your next Run.</p>}
        {!w.passed && s.next && onOpenLine && <button type="button" className="cs-link cs-skip" onClick={() => onOpenLine(s.next!.id)}>Go to the next step</button>}
      </div>
      <footer className="cs-foot"><PyStatus /></footer>
    </div>
  );
}

function Output({out}: {out: Out}) {
  const empty = !out.lines.length && !out.figs.length && !out.read;
  return (
    <div className="cs-out">
      {out.read && <div className="cs-error" role="alert">
        <p className="cs-error-head"><ExclamationTriangleIcon aria-hidden />{out.read.line ? `Line ${out.read.line}` : 'Before your code'}</p>
        <p>{out.read.plain}</p>
        {out.read.codeLine && <pre className="cs-error-line"><span>{out.read.line}</span>{out.read.codeLine}</pre>}
        <details><summary>Show the error</summary><pre>{out.read.full}</pre></details>
      </div>}
      {out.lines.length > 0 && <pre className="cs-printed">{out.lines.map((l, i) => <span key={i} data-err={l.err || undefined}>{l.s}{'\n'}</span>)}</pre>}
      {out.figs.map((f, i) => <img key={i} className="cs-fig" alt="The chart your code drew" src={`data:image/png;base64,${f}`} />)}
      {empty && <p className="cs-quiet">It ran and printed nothing.</p>}
      <p className="cs-quiet cs-ms">Ran in {out.ms < 1000 ? `${out.ms} ms` : `${(out.ms / 1000).toFixed(1)} s`}</p>
    </div>
  );
}
