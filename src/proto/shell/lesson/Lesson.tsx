// A lesson as he sees it: one step on screen, Continue, a question marked at once, a wrong answer explained and then one
// more question on the same point. It opens beside the source as a card on the chat box, or takes the whole panel; with
// drawings, each step carries its picture, and given the whole panel the tutor draws each step down a sketch board as
// he goes. Leaving is one press and loses nothing; the place lives on the lesson (convex/lessons.ts).
import './lesson.css';
import {useEffect, useRef, useState, type ReactNode} from 'react';
import {useMutation, useQuery} from 'convex/react';
import {useAuthToken} from '@convex-dev/auth/react';
import {ArrowsPointingInIcon, ArrowsPointingOutIcon, BookOpenIcon, CheckIcon, MinusIcon} from '@heroicons/react/24/outline';
import {api} from '../../../../convex/_generated/api';
import type {Id} from '../../../../convex/_generated/dataModel';
import type {LessonView, PointView} from '../../../../convex/lessons';
import {backStage, factOf, freshPlace, step, type Act, type Place} from '../../../../convex/memory/lessons';
import {keyed} from '../keyed';
import {Sketch, type SketchPane} from '../Sketch';
import type {Pic} from '../../../../convex/memory/figures';
import {Picture} from './Picture';
import {cut, drawingFor} from './drawings';
import {closeLesson, openLesson, setDraw, setNoBack, setWhere, startLesson, useLessonState, type LessonScope} from './store';
import {TestAfter} from './TestAfter';

const LETTERS = ['A', 'B', 'C'];
/** Board.tsx seekVideo, without importing the board: the video on this whiteboard plays from there. */
const seekVideo = (t: number, src?: string) => dispatchEvent(new CustomEvent('pg:seek', {detail: {t, src}}));
// (asked again for longer than a writer's claim lasts, so a writer that died is taken over)
const RETRY_MS = 5000, RETRIES = 40;
const questionsOf = (v: LessonView) => v.points.map(p => p.questions.length);

/** The lesson's live state: the stored view, his place (moved here at once and confirmed by the server), and writing. */
function useLesson(id: string) {
  const view = useQuery(api.lessons.get, {id: id as Id<'lessons'>}) as LessonView | null | undefined;
  const send = useMutation(api.lessons.act), sendSay = useMutation(api.lessons.sayBack), sendSkip = useMutation(api.lessons.skipBack), token = useAuthToken();
  // (a Skip hides the card at once; the lesson keeps it)
  const [skipNow, setSkipNow] = useState(false);
  const {noBack} = useLessonState();
  const [local, setLocal] = useState<{place: Place; base: Place | null} | null>(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  // "Right. On to the next point" is said once, after a pick on this page: not again on a reload
  const [said, setSaid] = useState(false);
  // (the server's place wins once it moves past what this page last sent)
  const place = view ? (local && local.base === view.place ? local.place : view.place ?? (view.points.length ? freshPlace(view.points.length) : null)) : null;

  // a lesson waiting to be written is written now; a source whose words are not stored yet is asked about again shortly
  const tries = useRef(0), asking = useRef(false);
  useEffect(() => {
    if ((view?.state !== 'writing' && view?.state !== 'reading') || asking.current) return;
    asking.current = true;
    let timer = 0;
    const ask = () => keyed<{state: string; wait?: string}>(token, '/lesson/write', {id}).then(r => {
      if ((r.state === 'writing' || r.state === 'reading') && r.wait && tries.current++ < RETRIES) timer = window.setTimeout(() => void ask(), RETRY_MS);
      else if (r.state === 'writing' && r.wait === 'no-source') setErr('This source has no words stored to teach from yet. Play it for a moment, then try again.');
    }).catch(e => setErr((e as Error).message)).finally(() => { if (!timer) asking.current = false; });
    void ask();
    return () => { clearTimeout(timer); asking.current = false; };
  }, [view?.state, id]);

  const act = (a: Act | {t: 'pick'; i: number}) => {
    if (!view || !place || busy) return;
    setErr('');
    setSaid(a.t === 'pick');
    if (a.t !== 'pick') setLocal({place: step(place, a as Act, questionsOf(view)), base: view.place});
    else setBusy(true);
    void send({id: view.id, act: a}).then(v => { if (v && a.t === 'pick') setLocal(null); }).catch(() => { setLocal(null); setErr('That was not saved. Try it again.'); }).finally(() => setBusy(false));
  };
  const back = backStage(!!place?.done, {said: view?.said, skipped: view?.skippedBack || skipNow}, noBack);
  const skip = () => { setSkipNow(true); void sendSkip({id: id as Id<'lessons'>}).catch(() => setSkipNow(false)); };
  const say = (text: string) => sendSay({id: id as Id<'lessons'>, text});
  return {view, place: place && !said && place.right ? {...place, right: undefined} : place, act, busy, err, back, skip, say};
}

function SourceLine({p}: {p: PointView}) {
  if (!p.quote) return null;
  const text = `From ${p.from.label}: “${p.quote}”`;
  return p.from.videoId && p.from.t !== undefined
    ? <button type="button" className="p-check-src l-src" data-tip="Play it from there" onClick={() => seekVideo(p.from.t!, p.from.videoId)}>{text}</button>
    : <p className="p-check-src l-src">{text}</p>;
}

function Choices({q, onPick, busy}: {q: PointView['questions'][number]; onPick?: (i: number) => void; busy?: boolean}) {
  const a = q.answer;
  return <div className="p-ask-opts" role="group" aria-label="Choices">
    {q.choices.map((c, i) => <button key={i} type="button" className="p-ask-opt l-opt" data-ask-row disabled={!!a || busy} onClick={() => onPick?.(i)}
      data-mark={!a ? undefined : i === a.key ? 'right' : i === a.pick ? 'picked' : undefined}>
      <span className="p-need-n" aria-hidden="true">{LETTERS[i]}</span><span className="p-ask-text"><span className="p-ask-label">{c}</span></span>
      {a && (i === a.key || i === a.pick) && <span className="l-tag">{i === a.key ? 'Right answer' : 'Your pick'}</span>}
    </button>)}
  </div>;
}

/** One step: the same in the card, the whole panel and the board. pictures: draw the step's picture inline. */
function Step({view, place, act, busy, pictures}: {view: LessonView; place: Place; act: (a: Act | {t: 'pick'; i: number}) => void; busy: boolean; pictures: boolean}) {
  const p = view.points[place.at], q = p.questions[place.asked];
  if (place.stage === 'intro') return <>
    {place.right && <p className="l-flash" role="status"><CheckIcon aria-hidden="true" />Right. On to the next point.</p>}
    <h3 className="l-title">{p.title}</h3>
    {p.intro.map((t, i) => <p key={i} className="l-p">{t}</p>)}
    {pictures && drawingFor(p, 'intro') && <Picture spec={drawingFor(p, 'intro')!} label={`A drawing of: ${p.title}`} />}
    <SourceLine p={p} />
  </>;
  if (place.stage === 'example') return <>
    <p className="l-label">Example</p>
    <p className="l-p l-setup">{p.example.setup}</p>
    <ol className="l-steps">{p.example.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
    {pictures && drawingFor(p, 'example') && <Picture spec={drawingFor(p, 'example')!} label="A drawing of the example" />}
  </>;
  if (place.stage === 'ask') {
    if (!q) return view.state === 'ready' || p.written
      ? <p className="l-p l-quiet">No fair question could be written for this point from your source, so there is nothing to answer here. Continue moves on.</p>
      : <p className="p-need-q l-writing" role="status">Writing the question</p>;
    return <>
      <p className="l-label">{place.asked ? 'Another one like it' : 'Your turn'}</p>
      <p className="p-need-q" id="l-q">{q.stem}</p>
      <Choices q={q} busy={busy} onPick={i => act({t: 'pick', i})} />
    </>;
  }
  return <>
    <p className="p-need-q">{q.stem}</p>
    <Choices q={q} />
    <p className="p-check-fb">{q.answer?.why}</p>
    {q.answer?.because && <p className="l-wrong"><b>Your pick would be right if</b>{q.answer.because}</p>}
    <SourceLine p={p} />
  </>;
}

function Foot({view, place, act, busy}: {view: LessonView; place: Place; act: (a: Act) => void; busy: boolean}) {
  const p = view.points[place.at], more = place.asked + 1 < p.questions.length;
  const main = place.stage === 'intro' || place.stage === 'example' ? {label: 'Continue', a: {t: 'go'} as Act}
    : place.stage === 'explain' ? {label: more ? 'Another one like it' : 'Continue', a: {t: 'another'} as Act}
    : !p.questions[place.asked] && view.state === 'ready' ? {label: 'Continue', a: {t: 'go'} as Act} : null;
  return <div className="p-ask-foot l-foot">
    {main && <button type="button" className="p-btn p-btn-primary l-main" disabled={busy} onClick={() => act(main.a)}>{main.label}<kbd>↵</kbd></button>}
    {(place.stage === 'intro' || place.stage === 'example') && <button type="button" className="p-btn p-btn-quiet l-known" onClick={() => act({t: 'known'})}>I already know this</button>}
  </div>;
}

/** The points and where he is. Every one opens: nothing is locked. */
function Points({view, place, act, row}: {view: LessonView; place: Place; act: (a: Act) => void; row?: boolean}) {
  return <ol className="l-points" data-row={row || undefined} aria-label="The points of this lesson">
    {view.points.map((p, k) => { const s = place.kps[k], here = !place.done && k === place.at; return <li key={k}>
      <button type="button" className="l-point" aria-current={here ? 'step' : undefined} data-status={s.status} onClick={() => act({t: 'jump', k})} aria-label={`${k + 1}. ${p.title}. ${factOf(s)}`} data-tip={row ? p.title : undefined}>
        <span className="l-point-n">{s.status === 'done' ? <CheckIcon aria-hidden="true" /> : k + 1}</span>
        {!row && <span className="l-point-t">{p.title}{s.status !== 'todo' && <small>{factOf(s)}</small>}</span>}
      </button>
    </li>; })}
  </ol>;
}

/** After the last point, closed book: none of the lesson's points, quotes or pictures are on screen. No mark, no score. */
function SayBack({say, skip}: {say: (text: string) => Promise<unknown>; skip: () => void}) {
  const [text, setText] = useState(''), [saving, setSaving] = useState(false), [err, setErr] = useState('');
  const ok = text.trim().length > 0 && !saving;
  const save = () => { if (!ok) return; setSaving(true); setErr(''); void say(text).catch(() => setErr('That was not saved. Try it again.')).finally(() => setSaving(false)); };
  return <div className="l-finished l-say">
    <h3 className="l-title">Say it back in your own words</h3>
    <p className="l-p l-quiet">Book closed. What was this lesson about, as you would tell a friend? Nothing here is marked.</p>
    <textarea className="l-say-box" value={text} rows={5} aria-label="Your words" autoFocus onChange={e => setText(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } }} />
    {err && <p className="p-check-err" role="alert">{err}</p>}
    <div className="p-ask-foot l-foot">
      <button type="button" className="p-btn p-btn-primary" disabled={!ok} onClick={save}>Save</button>
      <button type="button" className="p-btn p-btn-quiet" onClick={skip}>Skip</button>
      <button type="button" className="p-btn p-btn-quiet l-known" onClick={() => { setNoBack(true); skip(); }}>Don't ask me to say it back</button>
    </div>
  </div>;
}

/** His words beside the lesson's own points, to compare against himself. */
function Compare({view}: {view: LessonView}) {
  return <div className="l-compare">
    <section className="l-mine"><p className="l-label">Your words</p><p className="l-p l-said">{view.said?.text}</p></section>
    <section className="l-theirs"><p className="l-label">The lesson said</p>
      <ol className="l-steps">{view.points.map((p, k) => <li key={k}>{p.title}</li>)}</ol></section>
  </div>;
}

function Finished({view, place, act, saved}: {view: LessonView; place: Place; act: (a: Act) => void; saved?: boolean}) {
  return <div className="l-finished">
    <h3 className="l-title">Lesson done</h3>
    {saved ? <><p className="l-p l-quiet">Compare them yourself. Your words stay with this lesson.</p><Compare view={view} /></> : <>
    <ul className="l-did">{view.points.map((p, k) => <li key={k} data-status={place.kps[k].status}><span>{p.title}</span><small>{factOf(place.kps[k])}</small></li>)}</ul>
    <p className="l-p l-quiet">It stays with this source, so you can read it again.</p></>}
    <TestAfter lesson={view.id} boardId={view.boardId} />
    <div className="p-ask-foot l-foot">
      <button type="button" className="p-btn p-btn-primary" onClick={closeLesson}>Back to the source</button>
      <button type="button" className="p-btn p-btn-quiet" onClick={() => act({t: 'reset'})}>Start it over</button>
    </div>
  </div>;
}

/** Enter presses the step's main button; A, B and C (or 1 to 3) pick. Ignored while he is typing somewhere. */
function useKeys(live: boolean, root: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!live) return;
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable || e.metaKey || e.ctrlKey || e.altKey || el.closest('.excalidraw')) return;
      const box = root.current;
      // (while the walk-through is open over the app, a lesson under it hears nothing: keys belong to the one on top)
      if (!box || (document.querySelector('.w-page') && !box.closest('.w-page'))) return;
      if (e.key === 'Enter' && el.tagName !== 'BUTTON') { const b = box.querySelector<HTMLButtonElement>('.l-main:not(:disabled)'); if (b) { e.preventDefault(); b.click(); } return; }
      const at = 'abc'.indexOf(e.key.toLowerCase()) >= 0 ? 'abc'.indexOf(e.key.toLowerCase()) : '123'.indexOf(e.key);
      if (at >= 0 && e.key.length === 1) { const rows = box.querySelectorAll<HTMLButtonElement>('[data-ask-row]:not(:disabled)'); if (rows[at]) { e.preventDefault(); rows[at].click(); } }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [live, root]);
}

function Head({view, place, act, whole, draw, closed, controls = true}: {view: LessonView; place: Place | null; act: (a: Act) => void; whole: boolean; draw: boolean; closed?: boolean; controls?: boolean}) {
  return <div className="l-head">
    <span className="p-need-chip">Lesson</span>
    {place && !closed && view.points.length > 0 && <Points view={view} place={place} act={act} row />}
    {controls && <span className="l-head-end">
      {!closed && <button type="button" className="l-toggle" aria-pressed={draw} data-tip={draw ? 'Drawings are on' : 'Draw each step as it goes'} onClick={() => setDraw(!draw)}>With drawings</button>}
      <button type="button" className="p-icon-btn" aria-label={whole ? 'Put the lesson beside the source' : 'Give the lesson the whole panel'} data-tip={whole ? 'Beside the source' : 'Whole panel'} onClick={() => setWhere(whole ? 'beside' : 'whole')}>{whole ? <ArrowsPointingInIcon /> : <ArrowsPointingOutIcon />}</button>
      <button type="button" className="p-icon-btn" aria-label="Put the lesson away. It keeps your place" data-tip="Put it away. It keeps your place" onClick={closeLesson}><MinusIcon /></button>
    </span>}
  </div>;
}

/** What shows while the lesson is not ready to read: being written, or could not be. */
function Waiting({view, err}: {view: LessonView; err: string}) {
  if (view.state === 'failed') return <div className="l-wait"><p className="l-p">{view.why ?? 'This lesson could not be written.'}</p>
    <div className="p-ask-foot l-foot"><button type="button" className="p-btn" onClick={() => void startLesson({...view.scope, boardId: view.boardId} as LessonScope, {navigate: false})}>Try again</button></div></div>;
  return <div className="l-wait"><p className="p-need-q l-writing" role="status">{err || `Writing your lesson on ${view.title} from this source`}</p>
    {!err && <p className="l-p l-quiet">The first point usually shows in 10 to 15 seconds. Every point quotes the line of the source it rests on.</p>}</div>;
}

type Lived = ReturnType<typeof useLesson>;
function Body({view, place, act, busy, err, pictures, back, skip, say}: {view: LessonView; place: Place | null; act: (a: Act | {t: 'pick'; i: number}) => void; busy: boolean; err: string; pictures: boolean} & Pick<Lived, 'back' | 'skip'> & {say: (text: string) => Promise<unknown>}) {
  if (!place || !view.points.length) return <Waiting view={view} err={err} />;
  if (place.done) return back === 'ask' ? <SayBack say={say} skip={skip} /> : <Finished view={view} place={place} act={act} saved={back === 'saved'} />;
  return <div className="l-step" key={`${place.at}:${place.stage}:${place.asked}`}>
    <Step view={view} place={place} act={act} busy={busy} pictures={pictures} />
    {err && <p className="p-check-err" role="alert">{err}</p>}
    <Foot view={view} place={place} act={act} busy={busy} />
  </div>;
}

/** Beside the source: the lesson as a card on the chat box. */
function LessonCard({id}: {id: string}) {
  const lived = useLesson(id), {draw} = useLessonState();
  return <LessonCardView lived={lived} pictures={draw} />;
}

/** The card itself, given a lesson's state from anywhere: the app's stored lesson, or a fixed one (the walk-through a
 *  new account clicks, src/proto/shell/walk/). demo: no lesson controls in the head, and `end` stands in for the
 *  close of the lesson, so nothing here reads or writes his lessons. */
export function LessonCardView({lived, pictures, demo}: {lived: Omit<Lived, 'say'> & {say: (text: string) => Promise<unknown>}; pictures: boolean; demo?: {end: ReactNode}}) {
  const {view, place, act, busy, err, back, skip, say} = lived, root = useRef<HTMLDivElement>(null);
  useKeys(!!view && !!place && !place.done, root);
  if (!view) return null;
  return <div className="p-need l-card" ref={root} role="group" aria-label={`Lesson: ${view.title}`} data-lesson={view.id}>
    <div className="p-need-in">
      <Head view={view} place={place} act={act} whole={false} draw={pictures} closed={back === 'ask'} controls={!demo} />
      {demo && place?.done ? demo.end : <Body view={view} place={place} act={act} busy={busy} err={err} pictures={pictures} back={back} skip={skip} say={say} />}
    </div>
  </div>;
}

/** Given the whole panel: the points in a rail and one step large; with drawings, a sketch board the steps are drawn down. */
function LessonWhole({id}: {id: string}) {
  const {view, place, act, busy, err, back, skip, say} = useLesson(id), {draw} = useLessonState(), root = useRef<HTMLDivElement>(null);
  useKeys(!!view && !!place && !place.done, root);
  if (!view) return null;
  // (a lesson with nothing drawn in it keeps its steps large instead of opening an empty board; the closed-book card hides it)
  const closed = back === 'ask', board = draw && !closed && !!place && view.points.some(p => p.draw?.intro || p.draw?.example);
  return <section className="l-whole" ref={root} aria-label={`Lesson: ${view.title}`} data-board={board || undefined} data-lesson={view.id}>
    <header className="l-whole-head"><Head view={view} place={place} act={act} whole draw={draw} closed={closed} /></header>
    <div className="l-whole-main">
      {board ? <LessonBoard view={view} place={place!} /> : closed ? null : <nav className="l-rail" aria-label="Lesson">
        <h2>{view.title}</h2>
        {place && <Points view={view} place={place} act={act} />}
      </nav>}
      <div className="l-stage"><div className="l-stage-col">
        {board && <h2 className="l-board-title">{view.title}</h2>}
        <Body view={view} place={place} act={act} busy={busy} err={err} pictures={false} back={back} skip={skip} say={say} />
      </div></div>
    </div>
  </section>;
}

/** How long each drawn step took to appear, from the press that asked for it: read by the proof script. */
const timings: {step: string; ms: number}[] = ((window as unknown as {__lessonDraw?: {step: string; ms: number}[]}).__lessonDraw ??= []);

/** The sketch board a lesson with drawings runs on. Each step is drawn as he reaches it, under the one before, from a
 *  drawing written with the lesson: no model call at Continue, only layout. The board is kept with the lesson. */
function LessonBoard({view, place}: {view: LessonView; place: Place}) {
  const setScene = useMutation(api.lessons.setScene);
  const [pane, setPane] = useState<SketchPane>(() => ({...(view.scene && {scene: view.scene}), draw: []}));
  const asked = useRef(new Set<number>()), started = useRef(new Map<number, {at: number; step: string}>());
  useEffect(() => {
    if (place.done) return;
    const k = place.at, p = view.points[k], want: {n: number; spec: Pic; step: string}[] = [];
    const intro = drawingFor(p, 'intro'), example = drawingFor(p, 'example');
    if (intro) want.push({n: (k + 1) * 10 + 1, spec: {...intro, title: cut(`${k + 1}. ${p.title}`)}, step: `${k + 1} intro`});
    if (example && place.stage !== 'intro') want.push({n: (k + 1) * 10 + 2, spec: {...example, title: 'Example'}, step: `${k + 1} example`});
    const fresh = want.filter(w => !asked.current.has(w.n));
    if (!fresh.length) return;
    fresh.forEach(w => { asked.current.add(w.n); started.current.set(w.n, {at: performance.now(), step: w.step}); });
    setPane(x => ({...x, draw: [...(x.draw ?? []), ...fresh.map(w => ({n: w.n, spec: w.spec, below: true}))]}));
  }, [place.at, place.stage, place.done]);
  return <div className="l-board"><Sketch pane={pane}
    set={patch => { setPane(x => ({...x, ...patch})); if (patch.scene) void setScene({id: view.id, scene: patch.scene}).catch(() => undefined); }}
    onDrawn={ns => { for (const n of ns) { const s = started.current.get(n); if (s) { timings.push({step: s.step, ms: Math.round(performance.now() - s.at)}); started.current.delete(n); } } setPane(x => ({...x, draw: (x.draw ?? []).filter(d => !ns.includes(d.n))})); }} /></div>;
}

/** What a source's whiteboard shows of lessons: the open one (as the card on the chat box, or over the whole panel),
 *  or, when none is open, a chip to pick up the last one left half way. */
export function useLessonHere(boardId: string | undefined): {card: ReactNode; chip: ReactNode; whole: ReactNode} {
  const {open, where} = useLessonState();
  const kept = useQuery(api.lessons.onBoard, boardId ? {boardId: boardId as Id<'whiteboards'>} : 'skip');
  if (!boardId) return {card: null, chip: null, whole: null};
  if (open && open.boardId === boardId) return where === 'whole' ? {card: null, chip: null, whole: <LessonWhole key={open.id} id={open.id} />} : {card: <LessonCard key={open.id} id={open.id} />, chip: null, whole: null};
  const last = kept?.find(l => l.state !== 'failed' && !l.done);
  if (!last) return {card: null, chip: null, whole: null};
  return {card: null, chip: <button type="button" className="l-chip" onClick={() => openLesson(last.id, boardId)}><BookOpenIcon aria-hidden="true" />
    <span className="p-trunc">Lesson: {last.title}</span><span className="p-meta">{last.through ? `${last.through} of ${last.points} points · Continue` : 'Continue'}</span></button>, whole: null};
}

/** The small quiet button that starts a lesson: on an idea (a lesson on that idea) or on a source (the whole of it).
 *  before: makes sure the source has its whiteboard (a map line not opened yet) and returns it. */
export function LessonButton({scope, label, before, onStarted}: {scope: {kind: 'idea'; idea: string; nodeId?: string; boardId?: string} | {kind: 'material'; boardId?: string}; label: string; before?: () => Promise<string | undefined>; onStarted?: () => void}) {
  const [busy, setBusy] = useState(false);
  return <button type="button" className="l-start" disabled={busy} aria-label={label} data-tip={label}
    onClick={e => { e.stopPropagation(); setBusy(true); void (async () => { const boardId = scope.boardId ?? await before?.(); if (!boardId) return; await startLesson({...scope, boardId} as LessonScope, {navigate: !onStarted}); onStarted?.(); })().catch(() => undefined).finally(() => setBusy(false)); }}>
    <BookOpenIcon aria-hidden="true" /><span>Lesson</span>
  </button>;
}
