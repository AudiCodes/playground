import {sessionLosses, type Losses} from './mapPage';
import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {Personalize as PersonalizePage} from './Personalize';
import {CODE_ON} from './codeOn';
import {useConvex, useMutation, useQuery} from 'convex/react';
import {bindLessons} from './lesson/store';
import {api} from '../../../convex/_generated/api';
import type {FunctionReturnType} from 'convex/server';
import type {Id} from '../../../convex/_generated/dataModel';
import {useDiscardDrafts, useSaveBoard, useUpdateBoard, useUpdateProfile} from '../../lib/convex';
import {ArrowLeftIcon, MapIcon, WrenchScrewdriverIcon, PlusIcon, ChevronRightIcon, RectangleStackIcon, DocumentTextIcon, ListBulletIcon, Squares2X2Icon, ArrowUpIcon, ArchiveBoxIcon, ArchiveBoxXMarkIcon, TrashIcon, XMarkIcon, MicrophoneIcon, StopIcon, ComputerDesktopIcon, ViewfinderCircleIcon, ArrowsPointingOutIcon, SunIcon, MoonIcon, PencilSquareIcon, EllipsisHorizontalIcon, BookmarkIcon, ShareIcon, LinkIcon, CheckCircleIcon, ArrowUturnLeftIcon, ArrowRightIcon} from '@heroicons/react/24/outline';
import {jumpToMessage, jumpToQuote} from './Marks';
import NotesPage from './NotesPage';
import {colorOf} from './markdata';
import {modesOf, resolveMode} from './modes';
import {ModeSwitch} from './ModeUI';
import {BUILD_FAILED, WRITING_COURSE, PILL, listStatus, firmCount, ago, blankOf, boardsForTest, groupMoves, hasTests, hiddenDrafts, hiddenLine, landing as landAt, newBoard as newBoardMove, latestOf, pinMoves, shelve, TEST_MOVE, toGroup, toSubject, toLoose, toTest, type Held, type PinMove, type Sel, type Subject, type TestMode, type Tier, type Loose} from './data';
import {planDone, progress, stepState, type StepPlan} from './steps';
import {ADDRESS_NAME, isRough, lineOpening, projectChannelOpening, roughOpening, sideLines, type MapNode, type Wayline} from './map';
import {Board, BLANK, firstAsk, type BoardState, type Opening, type Pane} from './Board';
import {testName, type Asked} from './asks';
import {PlanMemo} from './Intake';
import {NewTest} from './NewTest';
import type {TestStart} from './testSources';
import {Settings} from './Settings';
import {OutOfCredit, TrialPill} from './Trial';
import {buildModel, keyed, strongerModel} from './keyed';
import {track} from '../../lib/analytics';
import {getKeys, useKeys, PROVIDERS} from '../../lib/keys';
import {useAuthToken} from '@convex-dev/auth/react';
import {useTour, TourView, type SkipHow} from '../../ui/Coachmark';
import {boardTourSteps, storedEntry, PAGE_LOAD, tourStart, stepAfterOpened, type SavedTour} from '../../onboarding';
import {prefillChat, paperSrc, askOnOpen, seekVideo} from './Board';
import {TopicBox, TOPIC_ASK} from './ReadingList';
import {explainerSpec} from './explainer';
import {AcademicCapIcon, CheckIcon, ClipboardDocumentCheckIcon, Cog6ToothIcon} from '@heroicons/react/24/outline';
import {Mock} from './Mock';
import {OPEN_TEST, TestPage} from './TestPage';
import {showTestsTab} from './TestsTab';
import {mockMeta, NOT_MADE} from './mockview';
import {GRADING, gradingName} from './gather';
import {Drill} from '../../drill/Drill';
import {useBoardMemory, useDrillMemory, useFieldSort, useLineIdeas, useMemorySweep} from './memory';
import {GraphOutline} from './GraphOutline';
import {ideasFrom, ideasSaved, loosePlace, unsortedIn, type Hold, type Place} from './graphView';
import type {GraphAsk} from './graphActs';
import {Dictate} from '../../ui/Dictate';
import {BoardContext} from './BoardContext';
import {PLAN_KEY, type PlanLink} from './planLink';
import {useAi} from '../../lib/ai';
import {Connections} from './Connections';
import {schoolOf} from './connect';
import {Theme as AstryxTheme} from '@astryxdesign/core/theme';
import {Boundary, PageProblem, Trip} from './Boundary';
import {themes, defaultThemeSlug} from '../../../astryx-themes';
import {useVoice} from './voice';
import {useReturnFocus} from './focus';
import {setTheme, useTheme} from '../../lib/theme';

const same = (a: Sel, b: Sel) => JSON.stringify(a) === JSON.stringify(b);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// what a dragged whiteboard row carries: its id, for the group row it is dropped on
const DRAG = 'application/x-pg-board';

/** onRename: a double click on the row renames it in place (the first click of the two has already opened it).
 *  drag: the id of the whiteboard this row is, when it can be dragged onto a group. */
type RowProps = {to: Sel; sel: Sel; go: (s: Sel) => void; icon?: React.ReactNode; children: React.ReactNode; meta?: string; depth?: number; hint?: string; at?: number; current?: boolean; onRename?: () => void; drag?: string};
function NavRow({to, sel, go, icon, children, meta, depth = 0, hint, at, current, onRename, drag}: RowProps) {
  return (
    <a className="p-row" href={hrefFor(to)} data-depth={depth} data-tip={hint} data-peek={at} aria-current={current ?? same(sel, to) ? 'page' : undefined}
      onDoubleClick={onRename && (e => { e.preventDefault(); onRename(); })}
      {...(drag && {draggable: true, onDragStart: (e: React.DragEvent) => { e.dataTransfer.setData(DRAG, drag); e.dataTransfer.effectAllowed = 'move'; }})}
      onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); go(to); }}>
      {icon}<span className="p-trunc">{children}</span>{meta && <span className="p-meta">{meta}</span>}
    </a>
  );
}

// every place has its own URL (?at=board/wm/b3), so back, reload and Cmd-click work
const atOf = (s: Sel) => s.kind === 'board' ? `board/${s.subject}/${s.id}` : s.kind === 'loose' ? `loose/${s.id}` : s.kind === 'test' ? `test/${s.board}/${s.id}` : s.kind === 'plan' || s.kind === 'tasks' || s.kind === 'mock' ? `${s.kind}/${s.subject}` : s.kind === 'subjects' ? 'subjects' : s.kind === 'pins' ? 'pins' : s.kind === 'notes' ? ['notes', s.map, s.map && s.place].filter(Boolean).join('/') : s.kind === 'connections' ? 'connections' : s.kind === 'graph' ? `graph${s.only ? `/${s.only}` : ''}` : s.kind === 'personalize' ? 'personalize' : s.kind === 'new-subject' ? 'new-subject' : s.kind === 'kept' ? `kept/${s.id}` : '';
const selOf = (at: string | null): Sel | null => {
  const [k, x, y] = (at ?? '').split('/');
  return k === 'board' && x && y ? {kind: 'board', subject: x, id: y} : k === 'test' && x && y ? {kind: 'test', board: x, id: y} : k === 'loose' && x ? {kind: 'loose', id: x}
    : (k === 'plan' || k === 'tasks' || k === 'mock') && x ? {kind: k, subject: x} : k === 'subjects' ? {kind: 'subjects'} : k === 'pins' || k === 'projects' ? {kind: 'pins'} : k === 'notes' ? {kind: 'notes', ...(x && {map: x}), ...(x && y && {place: y})} : k === 'connections' ? {kind: 'connections'} : k === 'graph' ? {kind: 'graph', ...(/^[bsf]:./.test(x ?? '') && {only: x})} : k === 'personalize' && CODE_ON ? {kind: 'personalize'} : k === 'new-subject' ? {kind: 'new-subject'} : k === 'kept' && x ? {kind: 'kept', id: x} : k === 'new' ? {kind: 'new'} : null;
};
const hrefFor = (s: Sel) => { const q = new URLSearchParams(location.search); q.set('at', atOf(s) || 'new'); return `?${q}`; };

// fast tooltips for anything with data-tip: a short wait for the first, instant while moving between them
function useTips() {
  const [tip, setTip] = useState<{text: string; x: number; y: number; below: boolean} | null>(null);
  useEffect(() => {
    let timer = 0, cur: Element | null = null, open = false, closed = 0;
    const show = (el: Element) => {
      if (document.querySelector('.u-coach')) return;  // a coach mark is the one instruction on screen
      // (in a list of rows a tip above its control covers the row before it: there it opens under the control, on its own row)
      const r = el.getBoundingClientRect(), below = r.top < 48 || !!el.closest('[data-tips=below]');
      open = true;
      setTip({text: el.getAttribute('data-tip')!, x: Math.min(innerWidth - 90, Math.max(90, r.left + r.width / 2)), y: below ? r.bottom + 6 : r.top - 6, below});
    };
    const hide = () => { clearTimeout(timer); cur = null; if (open) closed = Date.now(); open = false; setTip(null); };
    const enter = (el: Element | null) => {
      if (el === cur) return;
      clearTimeout(timer);
      if (!el) return hide();
      cur = el;
      if (open || Date.now() - closed < 300) show(el); else timer = window.setTimeout(() => show(el), 300);
    };
    const over = (e: Event) => enter((e.target as Element).closest?.('[data-tip]') ?? null);
    const focus = (e: Event) => { const el = e.target as Element; if (el.matches?.(':focus-visible') && el.hasAttribute('data-tip')) enter(el); };
    document.addEventListener('pointerover', over); document.addEventListener('focusin', focus);
    document.addEventListener('focusout', hide); document.addEventListener('pointerdown', hide); document.addEventListener('scroll', hide, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerover', over); document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', hide); document.removeEventListener('pointerdown', hide); document.removeEventListener('scroll', hide, true);
    };
  }, []);
  return tip && <div className="p-tip" role="tooltip" data-below={tip.below || undefined} style={{left: tip.x, top: tip.y}}>{tip.text}</div>;
}

// rename in place: click the title, Enter keeps, Escape puts it back
function Title({title, onRename}: {title: string; onRename: (t: string) => void}) {
  const [edit, setEdit] = useState<string | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useReturnFocus(edit !== null, () => btn.current);
  const off = useRef(false);  // set on Escape, so the blur that follows the input's removal does not save
  const done = (keep: boolean) => {
    if (off.current) return;
    if (!keep) off.current = true;
    if (keep && edit?.trim() && edit.trim() !== title) onRename(edit.trim());
    setEdit(null);
  };
  return edit === null
    ? <button ref={btn} className="p-board-title" data-tip="Rename" onClick={() => { off.current = false; setEdit(title); }}><span className="p-trunc">{title}</span><PencilSquareIcon aria-hidden="true" /></button>
    : <input className="p-board-title-edit" aria-label="Whiteboard name" autoFocus value={edit} onFocus={e => e.target.select()} onChange={e => setEdit(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); }} onBlur={() => done(true)} />;
}

// the full name and age of a sidebar whiteboard beside its row: a short wait for the first, then instant between rows
function usePeek() {
  const [card, setCard] = useState<{title: string; at: number; top: number; left: number} | null>(null);
  const timer = useRef(0);
  const show = (el: Element | null) => {
    clearTimeout(timer.current);
    const row = el?.closest('[data-peek]');
    if (!row) return setCard(null);
    const r = row.getBoundingClientRect(), nav = row.closest('nav')!.getBoundingClientRect();
    const label = row.querySelector<HTMLElement>('.p-trunc');
    const c = {title: label?.textContent ?? '', at: Number(row.getAttribute('data-peek')), top: r.top, left: nav.right + 6};
    if (!(c.at > 0) && !(label && label.scrollWidth > label.clientWidth)) return setCard(null);  // nothing the row does not already say
    if (card) setCard(c); else timer.current = window.setTimeout(() => setCard(c), 450);
  };
  const hide = () => { clearTimeout(timer.current); setCard(null); };
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    hide,
    on: {onPointerOver: (e: React.PointerEvent) => show(e.target as Element), onPointerLeave: hide, onFocus: (e: React.FocusEvent) => { if ((e.target as Element).matches(':focus-visible')) show(e.target); }, onBlur: hide, onClick: hide},
    card: card && <div className="p-peek" role="tooltip" style={{top: card.top, left: card.left}}><span>{card.title}</span>{card.at > 0 && <span className="p-muted">{ago(card.at)}</span>}</div>,
  };
}

// a build that is still running; a failed one is not, so its coach mark and building copy go away
const building = (s: Subject) => !!s.building && s.building !== BUILD_FAILED;

const pill = {firm: 'Firm', current: 'Up next', locked: 'To do', building: 'Writing…', unbuilt: NOT_MADE} as const;

// The Tests page: tests built from a plan, and the chats where a test is being made or was made (each with its tests under it in the sidebar)
function SubjectsIndex({subjects, chats, go, onNew}: {subjects: Subject[]; chats: (Loose & {tests: number})[]; go: (s: Sel) => void; onNew: () => void}) {
  const live = (s: Subject) => s.boards.filter(b => !b.archived).length;
  const card = (s: Subject) => (
    <li key={s.id}>
      <button className="p-card" onClick={() => go({kind: 'tasks', subject: s.id})}>
        <span className="p-card-title">{s.title}</span>
        <span className="p-card-goal">{s.goal}</span>
        <span className="p-meta">{s.building ?? `${firmCount(s)} of ${s.tasks.length} lessons firm`} · {live(s)} whiteboard{live(s) === 1 ? '' : 's'}</span>
      </button>
    </li>
  );
  return (
    <div className="p-page">
      <div className="p-page-head"><h1>Tests</h1><button className="p-btn p-btn-primary" onClick={onNew}><PlusIcon />New test</button></div>
      {!subjects.length && !chats.length && <p className="p-muted">No tests yet. Make one from a class, an exam or a whiteboard.</p>}
      <ul className="p-cards">
        {chats.map(c => <li key={c.id}><button className="p-card" onClick={() => go({kind: 'loose', id: c.id})}>
          <span className="p-card-title">{c.title}</span>
          <span className="p-meta">{c.tests ? `${c.tests} test${c.tests === 1 ? '' : 's'}` : 'In progress'}{c.at ? ` · ${ago(c.at)}` : ''}</span>
        </button></li>)}
        {subjects.filter(s => !s.archived).map(card)}
      </ul>
      {subjects.some(s => s.archived) && <>
        <h2 className="p-section">Archived</h2>
        <ul className="p-cards">{subjects.filter(s => s.archived).map(card)}</ul>
      </>}
    </div>
  );
}

type NoteRow = FunctionReturnType<typeof api.notes.list>[number];
/** The pins: the whiteboards the learner starred, most recently used first, each with how many notes it holds. The ones
 *  marked complete sit under Past. */
function PinsIndex({pins, past, groups, pastGroups, others, notes, go, onPin}: {pins: Loose[]; past: Loose[]; groups: Held[]; pastGroups: Held[]; others: Loose[]; notes: NoteRow[] | undefined; go: (s: Sel) => void; onPin: (id: string) => void}) {
  const count = (id: string) => (notes ?? []).filter(n => n.boardId === id).length;
  const byUse = (a: Loose, b: Loose) => (b.at ?? 0) - (a.at ?? 0);
  const plan = (p?: StepPlan) => p ? ` · Steps ${progress(p)}` : '';
  // a group's card opens the whiteboard of it that was used last
  const cards = (rows: Loose[], held: Held[]) => <ul className="p-cards">
    {held.map(({group: g, members}) => { const w = latestOf(members); return w && (
      <li key={g.id}>
        <button className="p-card" onClick={() => go({kind: 'loose', id: w.id})}>
          <span className="p-card-title">{g.name}</span>
          <span className="p-meta">{members.length} whiteboard{members.length === 1 ? '' : 's'}{w.at ? ` · last used ${ago(w.at)}` : ''}{plan(g.plan)}</span>
        </button>
      </li>); })}
    {[...rows].sort(byUse).map(w => (
    <li key={w.id}>
      <button className="p-card" onClick={() => go({kind: 'loose', id: w.id})}>
        <span className="p-card-title">{w.title}</span>
        <span className="p-meta">{w.at ? `Last used ${ago(w.at)}` : 'Not used yet'}{count(w.id) ? ` · ${count(w.id)} note${count(w.id) === 1 ? '' : 's'}` : ''}{plan(w.plan)}</span>
      </button>
    </li>
  ))}</ul>;
  return (
    <div className="p-page">
      <div className="p-page-head"><h1>Projects</h1></div>
      {!pins.length && !groups.length && <p className="p-muted">No projects yet. Start one from your map with Start a project.</p>}
      {cards(pins, groups)}
      {others.length > 0 && <>
        <h2 className="p-section">Make a whiteboard a project</h2>
        <ul className="p-make-list">{[...others].sort(byUse).slice(0, 12).map(w => (
          <li key={w.id}><span className="p-trunc">{w.title}</span><span className="p-meta">{w.at ? ago(w.at) : ''}</span><button className="p-btn" onClick={() => onPin(w.id)}><WrenchScrewdriverIcon />Make it a project</button></li>
        ))}</ul>
      </>}
      {past.length + pastGroups.length > 0 && <>
        <h2 className="p-section">Finished</h2>
        {cards(past, pastGroups)}
      </>}
    </div>
  );
}
// lint output names its checks by short codes (R11, t0, q1); those stay behind Details, never in the message
const LINT_CODE = /\b[A-Za-z]{1,2}\d{1,3}\b/;
function failMessage(s: Subject) {
  if (s.reason && !LINT_CODE.test(s.reason)) return s.reason;
  const n = Number(s.reason?.match(/\b(?:task|lesson) (\d+)/i)?.[1]) || s.tasks.findIndex(t => t.status === 'unbuilt') + 1;
  return `${n > 0 ? `Lesson ${n}` : 'The course'} couldn’t be written.`;
}

// a failed build says why and offers the same build on a stronger model
function Retry({s}: {s: Subject}) {
  const token = useAuthToken();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const k = getKeys(), p = k.provider;
  const stronger = p ? strongerModel(p, buildModel(p), PROVIDERS[p].models, PROVIDERS[p].chat) : null;
  const label = p && stronger ? PROVIDERS[p].models.find(m => m.id === stronger)?.label ?? stronger : null;
  const retry = async () => {
    setBusy(true); setErr('');
    const r = await keyed<{ok: boolean; error?: string}>(token, '/builds/start', {subjectId: s.id}, stronger ? {model: stronger} : undefined).catch(e => ({ok: false, error: (e as Error).message}));
    if (r.ok) track('build_started', {retry: true}); else setErr(r.error ?? 'Couldn’t start. Try again.');
    setBusy(false);
  };
  return <div className="p-failed" role="alert">
    <p className="p-err">{failMessage(s)}</p>
    {s.reason && LINT_CODE.test(s.reason) && <details className="p-fail-details"><summary>Technical details</summary><pre>{s.reason}</pre></details>}
    <button className="p-btn p-btn-primary" disabled={busy || !p} onClick={retry}>{busy ? 'Starting…' : stronger ? 'Try again with a better model' : 'Try again'}</button>
    {err && <p className="p-err">{err}</p>}
  </div>;
}

// test: this is a test made on a whiteboard (a task set of its own), so its lines speak of a test and there is no course build to retry
// onMock: opens the test's mock test, shown as the last thing on the page; mockNote: where it stands (its last score, or "writing")
function Tasks({s, openBoard, test, mode, onMode, onMock, mockNote}: {s: Subject; openBoard: (o: {title: string; guided?: boolean; panes?: Pane[]; tree?: unknown}) => void; test?: boolean; mode?: TestMode; onMode?: (m: TestMode) => void; onMock?: () => void; mockNote?: string}) {
  const ai = useAi();
  const redoTask = useMutation(api.tasks.redo);
  useDrillMemory(s.id);
  const answered = new Set((useQuery(api.drill.evidence, {subjectId: s.id as Id<'subjects'>}) ?? []).filter(r => !r.item.endsWith(':restart')).map(r => r.taskId));
  const [picked, setPicked] = useState<string | null>(null);
  const cur = s.tasks.find(t => t.id === picked) ?? s.tasks.find(t => t.status === 'current') ?? s.tasks[0];
  if (!cur) return (
    <div className="p-page">
      <div className="p-page-head"><h1>{s.title}</h1><span className="p-meta">{s.building}</span></div>
      {s.building === BUILD_FAILED && <Retry s={s} />}
      <p className="p-empty">No lessons yet. Answer a few questions about what you know and they will be written.</p>
    </div>
  );
  return (
    <div className="p-page">
      <div className="p-page-head"><h1>{s.title}</h1>
        {mode && onMode && <div className="p-test-mode" role="radiogroup" aria-label="Grading">
          {GRADING.map(([m, name, line]) => <button key={m} type="button" role="radio" aria-checked={mode === m} data-mode={m} data-tip={line} onClick={() => onMode(m)}>{name}</button>)}
        </div>}
        <span className="p-meta">{s.building ?? `${firmCount(s)} of ${s.tasks.length} firm`}</span></div>
      {!test && s.building === WRITING_COURSE && <p className="p-muted">Your course is being written. Lessons appear one at a time as they are ready.</p>}
      {test && s.building && s.building !== BUILD_FAILED && <p className="p-muted">Writing your test. Lessons appear as they are ready (a few minutes).</p>}
      {s.building === BUILD_FAILED && (test ? <p className="p-err" role="alert">{s.reason ?? 'Couldn’t write this test. Delete it and make it again.'}</p> : <Retry s={s} />)}
      <div className="p-tasks">
        <ol className="p-task-list">
          {s.tasks.map((t, i) => (
            <li key={t.id}>
              <button type="button" aria-current={t === cur ? 'step' : undefined} onClick={() => setPicked(t.id)}>
                <span className="p-num">{i + 1}</span>{(st => <span className="p-pill" data-status={st}>{PILL[st]}</span>)(listStatus(t.status, answered.has(t.id as Id<'tasks'>)))}<span className="p-trunc" data-tip={t.title}>{t.title}</span>
              </button>
            </li>
          ))}
        </ol>
        <article className="p-now">
          <span className="p-meta">Lesson {s.tasks.indexOf(cur) + 1} of {s.tasks.length}</span>
          {cur.status === 'building' ? <><h2>{cur.title}</h2><button className="p-btn p-btn-primary" disabled>Writing…</button></>
            : cur.status === 'unbuilt' ? <><h2>{cur.title}</h2><p className="p-muted">{test ? 'Couldn’t write this lesson. The other lessons still work. To get this one, delete the test and make it again.' : 'Couldn’t write this lesson. Try again.'}</p></>
            : <Drill key={cur.id} subjectId={s.id as Id<'subjects'>} taskId={cur.id as Id<'tasks'>} easy={mode === 'easy'} dictate={t => <Dictate target={t} />}
                onWorkItThrough={(taskId, it) => {
                  const text = `Walk me through this one.\n\n${it.question}\n\nMy answer: ${it.answer}`;
                  askOnOpen(text);
                  openBoard({title: `Going over: ${(s.tasks.find(t => t.id === taskId) ?? cur).title}`, guided: true,
                    panes: [{id: Date.now(), kind: 'chat', msgs: [{id: crypto.randomUUID(), who: 'me', text, at: Date.now()}]}]});
                }}
                onMakeBoard={async taskId => {
                  // a whiteboard already drawn for this lesson, shaped by what was missed: the drawing, a chat to answer its
                  // check in, and the paper the test was written from when there is one
                  try {
                    const {explainer: e, paper} = await ai.explain(taskId);
                    const now = Date.now();
                    const seed = `I drew this lesson on the left. Read it top to bottom, then answer the last question here in the chat.${e.where ? ` If a part does not make sense, reread ${e.where}.` : ''}`;
                    // the lesson waits on the sketch as a drawing to make: the panel lays it out and fits it when it opens (sketchScene.ts DrawRequest)
                    const sketch: Pane = {id: now, kind: 'sketch', title: e.title, draw: [{n: now, spec: explainerSpec(e), prose: true}]};
                    const chat: Pane = {id: now + 1, kind: 'chat', msgs: [{id: crypto.randomUUID(), who: 'ai', text: seed, at: now}]};
                    const doc: Pane | null = paper ? {id: now + 2, kind: 'doc', title: paper.title, src: paper.src} : null;
                    openBoard({title: (s.tasks.find(t => t.id === taskId) ?? cur).title, guided: true,
                      tree: doc ? {dir: 'row', ratio: .52, a: now, b: {dir: 'col', ratio: .55, a: now + 2, b: now + 1}} : {dir: 'row', ratio: .6, a: now, b: now + 1},
                      panes: doc ? [sketch, chat, doc] : [sketch, chat]});
                  } catch (e) { return (e as Error).message || 'The whiteboard could not be made. Try again.'; }
                }} />}
        </article>
      </div>
      {onMock && <section className="p-mock-last" aria-label="Mock test">
        <div><h2>Mock test</h2><p className="p-muted">Mixed questions from every lesson. No hints. Graded at the end.</p></div>
        <button type="button" className="p-btn" onClick={onMock}><ClipboardDocumentCheckIcon />Open mock test{mockNote && <span className="p-meta">{mockNote}</span>}</button>
      </section>}
    </div>
  );
}

function Plan({s}: {s: Subject}) {
  return (
    <div className="p-page p-plan">
      <article className="p-memo">
        <div className="p-page-head"><h1>{s.title}</h1>{s.building && <span className="p-meta">{building(s) ? 'Writing…' : s.building}</span>}</div>
        {s.plan ? <PlanMemo plan={s.plan} /> : <>
        <section className="p-plan-sec">
          <h3>Goal</h3><p>{s.goal}</p>
        </section>
        <section className="p-plan-sec">
          <h3>Lessons ({s.tasks.length})</h3>
          {!s.tasks.length && <p className="p-empty">No lessons yet. Answer a few questions about what you know and they will be written.</p>}
          <ol className="p-plan-tasks">{s.tasks.map((t, i) => (
            <li key={t.id}>
              <span className="p-num">{i + 1}</span>
              <div className="p-plan-task">
                <div className="p-plan-title"><span>{t.title}</span><span className="p-pill" data-status={t.status}>{pill[t.status]}</span></div>
              </div>
            </li>
          ))}</ol>
        </section>
        </>}
      </article>
    </div>
  );
}

// sidebar popovers are fixed to the viewport from their trigger, so the sidebar's scroll and slide clipping cannot cut them off
function useFixed(open: unknown, at: React.RefObject<HTMLElement | null>, side: 'left' | 'right') {
  const [pos, setPos] = useState<React.CSSProperties>();
  useLayoutEffect(() => {
    const r = at.current?.getBoundingClientRect();
    if (!open || !r) return setPos(undefined);
    const up = r.bottom + 240 > innerHeight;
    setPos({position: 'fixed', top: up ? 'auto' : r.bottom + 4, bottom: up ? innerHeight - r.top + 4 : 'auto',
      left: side === 'left' ? r.left : 'auto', right: side === 'right' ? innerWidth - r.right : 'auto'});
  }, [open]);
  return pos;
}

// one "..." menu per row: rename, what the row can move to, archive, delete (delete asks first)
/** A sidebar list that folds. Opening and closing, its height and opacity move together and its rows come in one after
 *  another (proto.css .p-fold); once closed it is out of the page, so nothing in it can take focus. */
function Fold({open, children}: {open: boolean; children: React.ReactNode}) {
  const [mounted, setMounted] = useState(open), [shown, setShown] = useState(open);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // (reading its height first makes the browser lay it out closed, so there is a closed state to open from)
    if (open) { setMounted(true); const f = requestAnimationFrame(() => { void box.current?.offsetHeight; setShown(true); }); return () => cancelAnimationFrame(f); }
    setShown(false);
    const t = setTimeout(() => setMounted(false), reduced() ? 0 : FOLD_MS);
    return () => clearTimeout(t);
  }, [open]);
  return mounted || open ? <div className="p-fold" ref={box} data-open={shown || undefined}><div>{children}</div></div> : null;
}
const FOLD_MS = 200;  // as long as .p-fold takes to close

type Move = {label: string; icon: React.ReactNode; go: () => void};
/** session: the whiteboard this row is, when it is a main session: deleting it asks first with what goes with it. */
function RowActions({label, archived, mode, onMode, onRename, onArchive, onDelete, moves, session}: {label: string; moves?: Move[]; archived?: boolean; mode?: TestMode; onMode?: (m: TestMode) => void; onRename?: () => void; onArchive?: () => void; onDelete?: () => void; session?: string}) {
  const [open, setOpen] = useState<'' | 'menu' | 'delete'>('');
  // what deleting a main session takes with it (null: nothing but itself, so the short question is enough)
  const lost = useQuery(api.whiteboards.losing, session && open === 'delete' ? {id: session as Id<'whiteboards'>} : 'skip');
  const ref = useRef<HTMLDivElement>(null);
  useReturnFocus(!!open, () => ref.current?.querySelector('button'));
  const pos = useFixed(open, ref, 'right');
  const remove = () => {  // the row leaves, so focus moves to its neighbour
    const li = ref.current?.closest('li');
    const next = (li?.nextElementSibling ?? li?.previousElementSibling)?.querySelector<HTMLElement>('.p-row');
    setOpen(''); onDelete?.();
    setTimeout(() => next?.focus(), 220);
  };
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent | KeyboardEvent) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(''); };
    const gone = (e: Event) => { if ((e.target as Element).closest?.('.p-scroll')) setOpen(''); };  // the sidebar scrolled the row away from its menu
    const late = requestAnimationFrame(() => document.addEventListener('scroll', gone, true));  // after the autofocus scroll of opening
    document.addEventListener('mousedown', off); document.addEventListener('keydown', off);
    return () => { cancelAnimationFrame(late); document.removeEventListener('mousedown', off); document.removeEventListener('keydown', off); document.removeEventListener('scroll', gone, true); };
  }, [open]);
  const pick = (f?: () => void) => { setOpen(''); f?.(); };
  const rove = (e: React.KeyboardEvent) => {  // arrows, Home and End move between the items
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=menuitem]')], i = items.indexOf(document.activeElement as HTMLElement);
    const to = {ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1}[e.key];
    if (to === undefined) return;
    e.preventDefault(); items[(to + items.length) % items.length]?.focus();
  };
  return (
    <div className="p-row-actions" data-open={open || undefined} ref={ref}>
      <button className="p-icon-btn" aria-label={`Options for ${label}`} data-tip="Options" aria-haspopup="menu" aria-expanded={open === 'menu'} onClick={() => setOpen(open ? '' : 'menu')}><EllipsisHorizontalIcon /></button>
      {open === 'menu' && (
        <div className="p-pop p-menu p-row-menu" style={pos} role="menu" aria-label={`Options for ${label}`} onKeyDown={rove}>
          {onRename && <button role="menuitem" className="p-menu-item" autoFocus onClick={() => pick(onRename)}><PencilSquareIcon /><span>Rename</span></button>}
          {moves?.map(m => <button key={m.label} role="menuitem" className="p-menu-item" onClick={() => pick(m.go)}>{m.icon}<span>{m.label}</span></button>)}
          {onArchive && <button role="menuitem" className="p-menu-item" autoFocus={!onRename} onClick={() => pick(onArchive)}>{archived ? <ArchiveBoxXMarkIcon /> : <ArchiveBoxIcon />}<span>{archived ? 'Unarchive' : 'Archive'}</span></button>}
          {onMode && mode && <button role="menuitem" className="p-menu-item" autoFocus onClick={() => pick(() => onMode(mode === 'easy' ? 'normal' : 'easy'))}><AcademicCapIcon className={`p-test-${mode === 'easy' ? 'normal' : 'easy'}`} /><span>{mode === 'easy' ? 'Grade the reason too' : 'Grade the answer only'}</span></button>}
          {onDelete && <button role="menuitem" className="p-menu-item p-menu-danger" autoFocus={!onRename && !onArchive && !onMode} onClick={() => setOpen('delete')}><TrashIcon /><span>Delete</span></button>}
        </div>
      )}
      {open === 'delete' && session && lost && <DeleteSession label={label} lost={lost} onKeep={() => setOpen('')} onDelete={remove} />}
      {open === 'delete' && (session ? lost === null : true) && (
        <div className="p-pop p-del" style={pos} role="alertdialog" aria-label={`Delete ${label}`}>
          <p>Delete <strong>{label}</strong>? This can’t be undone.</p>
          <div className="p-ask-row p-ask-split"><button className="p-btn" onClick={() => setOpen('')} autoFocus>Cancel</button><button className="p-btn p-btn-danger" onClick={remove}>Delete</button></div>
        </div>
      )}
    </div>
  );
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The question asked before a main session is deleted: what will be lost, in plain words, with keeping it as the
 *  first and nearer choice and deleting at the far end. A native dialog: it holds the keyboard, and Escape keeps. */
function DeleteSession({label, lost, onKeep, onDelete}: {label: string; lost: Losses; onKeep: () => void; onDelete: () => void}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); return () => d?.close(); }, []);
  return (
    <dialog ref={ref} className="p-gone" aria-labelledby="p-gone-title" onCancel={e => { e.preventDefault(); onKeep(); }} onMouseDown={e => { const r = e.currentTarget.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onKeep(); }}>
      <h2 id="p-gone-title">Delete this main session?</h2>
      <p><strong>{label}</strong> will be deleted with everything in it:</p>
      <ul>{sessionLosses(lost).map(l => <li key={l}>{l}</li>)}</ul>
      <p>This can’t be undone.</p>
      <div className="p-gone-acts">
        <button type="button" className="p-btn" autoFocus onClick={onKeep}>Keep it</button>
        <button type="button" className="p-btn p-btn-danger" onClick={onDelete}>{lost.channels > 0 ? `Delete it and ${count(lost.channels, 'channel')}` : 'Delete it'}</button>
      </div>
    </dialog>
  );
}

// the in-place name field: a row being renamed, and the name Merge asks for (label says which)
function RowRename({title, done, depth = 0, label = 'New name'}: {title: string; done: (t: string | null) => void; depth?: number; label?: string}) {
  const [t, setT] = useState(title);
  const off = useRef(false);
  const end = (keep: boolean) => { if (off.current) return; off.current = true; done(keep && t.trim() && t.trim() !== title ? t.trim() : null); };
  return <input className="p-row p-row-edit" data-depth={depth} aria-label={label} placeholder={label} autoFocus value={t} onFocus={e => e.target.select()} onChange={e => setT(e.target.value)}
    onKeyDown={e => { if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); }} onBlur={() => end(true)} />;
}

function Wand() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m4 20 11-11M13.5 7.5l3 3" /><path d="M18 3v3M16.5 4.5h3M20.5 9v2M19.5 10h2M10 3v2M9 4h2" />
    </svg>
  );
}

type Prefs = {group: boolean; chatsFirst: boolean; hideCounts: boolean};
const RULES: {key: keyof Prefs; label: string; test: RegExp}[] = [
  {key: 'group', label: 'Tests listed under the mode’s name', test: /mode|categor|group|organi[sz]e|folder|sort/i},
  {key: 'chatsFirst', label: 'Whiteboards shown above tests', test: /(chats?|whiteboards?|boards?)\b.*\b(first|top|above)/i},
  {key: 'hideCounts', label: 'Lesson counts hidden', test: /(hide|no|without|remove).*(count|number|progress)/i},
];
const IDEAS = ['Group my tests under the mode’s name', 'Put whiteboards above tests', 'Hide the lesson counts'];

function Personalize({prefs, setPrefs}: {prefs: Prefs; setPrefs: (p: Prefs) => void}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useReturnFocus(open, () => trigger.current);
  const pos = useFixed(open, trigger, 'left');
  const [text, setText] = useState('');
  const [reply, setReply] = useState('');
  const [shot, setShot] = useState<{stream: MediaStream; t0: number} | null>(null);
  const [now, setNow] = useState(0);
  const voice = useVoice(setText);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || shot) return;
    const off = (e: MouseEvent | KeyboardEvent) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', off); document.addEventListener('keydown', off);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', off); };
  }, [open, shot]);
  useEffect(() => () => shot?.stream.getTracks().forEach(t => t.stop()), [shot]);
  useEffect(() => { if (!open) voice.stop(); }, [open]);  // closing the panel stops the mic
  useEffect(() => { if (!shot) return; const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, [shot]);
  const ask = (t: string) => {
    setText('');
    const hit = RULES.filter(r => r.test.test(t));
    if (!hit.length) return setReply('Can’t do that yet. Try: group my tests, put whiteboards first, hide the counts.');
    setPrefs({...prefs, ...Object.fromEntries(hit.map(r => [r.key, true]))});
    setReply(`Done. ${hit.map(r => r.label).join('. ')}.`);
  };
  const showMe = async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({video: true});
      stream.getVideoTracks()[0].onended = () => stopShow();
      setShot({stream, t0: Date.now()}); setNow(Date.now()); setText(''); setReply(''); voice.start();
    } catch { setReply('Screen sharing was cancelled.'); }
  };
  const stopShow = () => {
    setShot(s => { s?.stream.getTracks().forEach(t => t.stop()); return null; });
    voice.stop();
  };
  const secs = shot ? Math.floor((now - shot.t0) / 1000) : 0;
  const on = RULES.filter(r => prefs[r.key]);
  return (
    <div className="p-pop-anchor p-personal-anchor" ref={ref}>
      <button ref={trigger} className="p-row p-personal" aria-expanded={open} onClick={() => { if (shot) return; setOpen(!open); setReply(''); }}><Wand /><span>Personalize</span></button>
      {open && (
        <div className="p-pop p-personal-pop" style={pos} role="dialog" aria-label="Personalize">
          <p className="p-personal-head">Change anything about how this works for you</p>
          <p className="p-muted p-personal-sub">Type it, say it, or show me on screen and talk it through.</p>
          {shot ? (
            <div className="p-showme" role="status">
              <span className="p-rec-dot" aria-hidden="true" /><span>Recording your screen · {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>
              <p className="p-showme-text">{text || 'Talk me through what you want changed…'}</p>
              <button className="p-btn p-btn-primary" onClick={() => { const t = text.trim(); stopShow(); if (t) ask(t); }}><StopIcon />Stop and apply</button>
            </div>
          ) : (
            <form className="p-composer p-composer-page" onSubmit={e => { e.preventDefault(); if (text.trim()) { voice.stop(); ask(text.trim()); } }}>
              <label className="p-sr" htmlFor="personal">Personalize request</label>
              <textarea id="personal" rows={3} value={text} onChange={e => setText(e.target.value)} placeholder="Organize my tests by school categories" autoFocus
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
              <div className="p-composer-tools">
                <button type="button" className="p-icon-btn" aria-label={voice.on ? 'Stop voice' : 'Talk instead'} data-tip={voice.supported ? (voice.on ? 'Stop' : 'Talk instead') : 'Voice needs Chrome'} aria-pressed={voice.on} disabled={!voice.supported}
                  onClick={() => voice.on ? voice.stop() : voice.start()}>{voice.on ? <StopIcon /> : <MicrophoneIcon />}</button>
                <button type="button" className="p-icon-btn" aria-label="Show me on screen" data-tip="Show me: record your screen while you talk" onClick={showMe}><ComputerDesktopIcon /></button>
                <button type="submit" className="p-send" aria-label="Send" disabled={!text.trim()}><ArrowUpIcon /></button>
              </div>
            </form>
          )}
          {voice.on && !shot && <p className="p-personal-reply"><span className="p-rec-dot" aria-hidden="true" /> Listening…</p>}
          {reply ? <p className="p-personal-reply">{reply}</p>
            : !shot && <div className="p-chips">{IDEAS.map(i => <button key={i} className="p-chip" onClick={() => ask(i)}>{i}</button>)}</div>}
          {on.length > 0 && <>
            <span className="p-menu-label">Applied</span>
            <ul className="p-applied">{on.map(r => <li key={r.key}><span>{r.label}</span><button className="p-icon-btn" aria-label={`Undo: ${r.label}`} onClick={() => setPrefs({...prefs, [r.key]: false})}><XMarkIcon /></button></li>)}</ul>
          </>}
        </div>
      )}
    </div>
  );
}

function SidebarIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M9.5 4.5v15" /></svg>;
}

type View = 'full' | 'focus' | 'hidden';
const canon = (x: unknown) => JSON.stringify(x ?? null, (_, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v);
const paneFields = ({msgs: _, panelId: __, ...p}: Pane & {panelId?: string}) => canon(p);
const msgCount = (b: BoardState) => b.panes.reduce((k, p) => k + (p.msgs?.length ?? 0), 0);

const LEFT_DRAFT = 'pg.leftDraft';  // the draft the app was closed on
const DISCARD_AT_ONCE = 50;  // what one whiteboards.discard takes (convex/whiteboards.ts DISCARD_MAX)

// one whiteboard from the live query: edits save through one mutation, other tabs see them as they land
// the board tour runs only in the page load that started it; leaving the board and coming back in that load resumes the part it was on
const TOUR_KEY = 'pg.tour';
const savedTour = (): SavedTour | null => JSON.parse(localStorage.getItem(TOUR_KEY) ?? 'null');
const logSkip = (step: string, how: SkipHow | 'stale') => { track('tour_skipped', {step, how}); console.info(`tour skipped at ${step} (${how})`); };

// The course tour: coach marks inside a course's first whiteboard. Nothing starts it since a new account stopped
// beginning with a course (onboarding/entry.ts); every step of it is about a course, so it waits here for its owner.
function BoardTour({at, board, topic, thing, onEnd, onLast}: {at: string; board: string; topic: string; thing: string; onEnd: () => void; onLast: (step: number, total: number) => void}) {
  const steps = useMemo(() => boardTourSteps(topic, thing), [topic, thing]);
  const [start] = useState(() => tourStart(steps, savedTour(), board, PAGE_LOAD) ?? 0);
  const [typed, setTyped] = useState<string | null>(null);  // the step whose prompt is in the composer: its coach mark waits for the typing
  const tour = useTour(steps, {start,
    onStep: (st, i) => {
      localStorage.setItem(TOUR_KEY, JSON.stringify({at, board, part: st.part, load: PAGE_LOAD} satisfies SavedTour));
      if (st.prefill) prefillChat(st.prefill, st.id === 'graph').then(() => setTyped(st.id));
      // the last mark only informs: onboarding ends the moment it shows, and the app shows it as a note that closes itself
      if (i === steps.length - 1) { const parts = [...new Set(steps.map(x => x.part ?? x.id))]; onLast(parts.indexOf(st.part ?? st.id), parts.length); }
    },
    onFinish: onEnd,
    onSkip: (st, _i, how) => { logSkip(st.id, how); onEnd(); },
  });
  const hidden = !!tour.step?.prefill && typed !== tour.step.id;
  // a send while the prompt is still being typed (its mark not up yet) still counts as the step's send
  useEffect(() => {
    if (!hidden) return;
    const on = () => tour.advance();
    addEventListener('pg:sent', on, {once: true});
    return () => removeEventListener('pg:sent', on);
  }, [hidden, tour.index, tour.status]);
  // a panel opened from the chat's offer finishes the video part wherever the tour is in it, so it never asks for that video again;
  // so does another message sent while the Yes is up, which takes the offer away
  useEffect(() => {
    const on = (e: Event) => {
      if (e.type === 'pg:sent' && tour.step?.id !== 'video-yes') return;
      const to = stepAfterOpened(steps, tour.index); if (to != null) tour.jump(to);
    };
    addEventListener('pg:opened', on); addEventListener('pg:sent', on);
    return () => { removeEventListener('pg:opened', on); removeEventListener('pg:sent', on); };
  }, [steps, tour.index, tour.status]);
  return hidden || tour.index === steps.length - 1 ? null : <TourView tour={tour} />;
}

/** Past this many lines, a map's finished lines fold behind one "Done" row in the sidebar. */
const WAY_FOLD = 6;

/** Why a press on a line opened nothing, in the app's words when it has them (convex/maps.ts openChannel). */
const pressFailed = (e: unknown) => {
  const said = e instanceof Error ? e.message.match(/(This whiteboard is in a group with others[^\n]*|That line is no longer on the map\.)/)?.[1] : undefined;
  return said ?? 'That line could not be opened. Try again.';
};

/** A line of a map as it is pressed, on the Map panel or in the sidebar. rough: still to be worked out (map.ts isRough). */
type Line = {id: string; text: string; rough?: boolean; project?: boolean};

/** A project channel's one line under its title bar: what it builds on, by name. With nothing finished there is no
 *  line: the title bar already says it is a project and whose, and the tutor's first lines say the rest. */
function ProjectStrip({boardId}: {boardId: string}) {
  const where = useQuery(api.maps.whereOf, {boardId: boardId as Id<'whiteboards'>});
  if (!where?.aim) return null;
  const on = where.basis ?? [];
  const built = on.length ? on.map(b => (b.verdict ? `${b.text} ("${b.verdict}")` : b.text)).join('; ') : '';
  return built ? <p className="p-project-strip" title={built}><strong>Builds on</strong> {built}</p> : null;
}

/** Where a channel sits: the way back to its main session, and the headings of the map above the line it was opened for. */
function Where({boardId, go}: {boardId: string; go: (id: string) => void}) {
  const where = useQuery(api.maps.whereOf, {boardId: boardId as Id<'whiteboards'>});
  const adopt = useMutation(api.maps.adopt), unadopt = useMutation(api.maps.unadopt), change = useMutation(api.maps.change);
  if (!where) return null;
  const line = where.node;
  return (
    <nav className="p-seat" aria-label="Where this channel sits">
      <a className="p-seat-back" href={hrefFor({kind: 'loose', id: where.head.id})} data-tip={`Back to the map of "${where.head.title}"`}
        onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); go(where.head.id); }}><ArrowLeftIcon aria-hidden="true" /><MapIcon aria-hidden="true" /><span className="p-seat-map">Map</span><span className="p-trunc p-seat-of">{where.head.title}</span></a>
      {where.aim && <span className="p-seat-step p-seat-project"><WrenchScrewdriverIcon aria-hidden="true" />Project</span>}
      {where.node?.path.map((p, i) => <span key={i} className="p-seat-step p-trunc">{p}</span>)}
      {line?.done && !line.cut && <span className="p-seat-step p-seat-done" data-tip="This line is done on your map"><CheckIcon aria-hidden="true" />Done</span>}
      {line?.cut && <><span className="p-seat-step p-seat-cut">Cut from the map</span>
        <button type="button" className="p-btn p-btn-quiet p-seat-add" data-tip="Put this line back on your map" onClick={() => void change({boardId: where.head.id, edit: {op: 'restore', id: line.id}})}><ArrowUturnLeftIcon aria-hidden="true" />Put it back</button></>}
      {line?.own && !line.cut && <button type="button" className="p-btn p-btn-quiet p-seat-add" data-tip="Your own find, on your map as a line. Press to take it off the map: this channel stays" onClick={() => void unadopt({boardId: boardId as Id<'whiteboards'>})}><XMarkIcon aria-hidden="true" />Take it off the map</button>}
      {where.unlisted && <button type="button" className="p-btn p-btn-quiet p-seat-add" data-tip="This channel is not on your map. Add it as a line" onClick={() => void adopt({boardId: boardId as Id<'whiteboards'>})}><PlusIcon aria-hidden="true" />Add to map</button>}
    </nav>
  );
}

function BoardHost({board, loose, ideas, onGraph, askContext, onAskedContext, askTest, onAskedTest, planOpen, opening, onOpened, go, onChannel, onLine, onProject, onStartProject, onSource}: {board: {id: string; title: string; named?: boolean; tier?: Tier; groupId?: string}; loose: boolean; ideas: {hold?: Hold}[]; onGraph: () => void; askTest?: boolean; onAskedTest?: () => void; planOpen?: boolean;
  /** opens another whiteboard (a channel's way back to its main session) */
  go: (id: string) => void;
  /** this whiteboard is a channel, and its tutor was asked to open the next line of the map (the line's id) */
  onLine: (channelId: string, nodeId: string) => void;
  /** a line of this whiteboard's Map was pressed */
  onChannel: (boardId: string, line: Line) => void;
  /** a project was started from this whiteboard's Map: it is a heading there (its id), and its own channel opens */
  onProject: (nodeId: string, aim: string) => void;
  /** a project is started in these words from this whiteboard's chat: it goes on the map and its channel opens */
  onStartProject: (boardId: string, aim: string) => void;
  /** a source was handed in or asked for on this whiteboard's Map page: its channel opens */
  onSource: (boardId: string, s: {url: string; title?: string; say?: string; add?: boolean}) => void;
  /** what a new test's chat opens on (the questions answered on the New test screen): its chat sends it once */
  opening?: Opening; onOpened?: () => void; askContext?: boolean | {md: string; session?: string}; onAskedContext?: () => void}) {
  const id = board.id as Id<'whiteboards'>;
  const data = useQuery(api.whiteboards.get, {id});
  // a channel's place: its main session and its line of the map. A project's channel draws that project's steps, and a
  // step pressed there opens from the main session's map, as every line does
  const where = useQuery(api.maps.whereOf, board.groupId ? {boardId: id} : 'skip');
  const channel = where ? {head: where.head, ...(where.node && {line: where.node.text, under: where.node.path, ...(where.node.cut && {cut: true}), ...(where.node.project && where.aim && {project: where.node.id})})} : undefined;
  const save = useSaveBoard();
  const update = useUpdateBoard();
  // (a line's source opened here for the first time: its ideas are read from it, when the map has none for it yet)
  useLineIdeas(where?.node ? board.id : undefined, where?.node ? 'line' : '');
  useBoardMemory(board.id, data ? data.panes.reduce((k, p) => k + ((p as Pane).msgs?.length ?? 0), 0) : undefined);
  // A channel opened on a pasted link is named by its address until its source gives a title (setBoard, below). A page
  // that gives none (a paywall, a site that turns readers away) leaves the channel and its line called by a raw address:
  // then the tutor's first answer, which says what the source is, is what it is named from, once.
  const ai = useAi(), nameLine = useMutation(api.maps.nameLine), namedFrom = useRef(false);
  const stillAddress = !board.named && !!board.groupId && ADDRESS_NAME.test(board.title);
  const firstAnswer = stillAddress ? (data?.panes as Pane[] | undefined)?.flatMap(p => p.msgs ?? []).find(m => m.who === 'ai' && m.text && !m.stopped)?.text : undefined;
  const sourceTitled = (data?.panes as Pane[] | undefined)?.some(p => (p.kind === 'video' || p.kind === 'doc' || p.kind === 'post') && p.src && p.title && !ADDRESS_NAME.test(p.title));
  useEffect(() => {
    if (!firstAnswer || sourceTitled || namedFrom.current) return;
    namedFrom.current = true;
    void ai.title(firstAnswer.replace(/<plan>[\s\S]*?<\/plan>/g, '').slice(0, 1500)).then(t => {
      const title = t.replace(/\s+/g, ' ').trim().slice(0, 120);
      if (!title) return;
      update({id, title, named: true}); void nameLine({boardId: id, title});
    }).catch(() => undefined);
  }, [firstAnswer, sourceTitled]);
  if (!data) return null;
  // every whiteboard starts as one chat (a new one shows what else it can hold under that chat's box, Board.tsx tileRow)
  const stored = data.tree !== null && data.panes.length > 0;
  const state: BoardState = stored ? {tree: data.tree, panes: data.panes as Pane[]} : BLANK;
  const setBoard = (b: BoardState) => {
    const old = new Map(state.panes.map(p => [p.id, p]));
    const panes = b.panes.map(p => {
      const {msgs, ...rest} = JSON.parse(JSON.stringify(p)) as Pane;
      return canon(msgs) === canon(old.get(p.id)?.msgs) ? rest : {...rest, msgs: msgs ?? []};
    });
    const same = canon(b.tree) === canon(state.tree) && b.panes.length === state.panes.length && stored
      && b.panes.every(p => old.has(p.id) && paneFields(p) === paneFields(old.get(p.id)!)) && panes.every(p => !('msgs' in p));
    if (!same) save({id, tree: b.tree, panes: panes as Parameters<typeof save>[0]['panes']});
    // a whiteboard is named by its first question, so the sidebar reads like chats do
    // (and one that starts from a reading list, by its topic)
    const ask = !board.named && /^(Whiteboard|Chat|Project|Test) \d+$/.test(board.title) && (firstAsk(b) ?? b.panes.find(p => p.kind === 'reading')?.reading?.topic);
    // a channel opened on a pasted link is named by its source once that is read
    // (only a title that is still an address, as maps.openSource leaves it: host and path, no spaces)
    const source = !board.named && board.groupId && !ask && ADDRESS_NAME.test(board.title) ? b.panes.find(p => (p.kind === 'video' || p.kind === 'doc' || p.kind === 'post') && p.src && p.title && !ADDRESS_NAME.test(p.title))?.title : undefined;
    if (source) update({id, title: source.slice(0, 120), named: true});
    const grew = msgCount(b) > msgCount(state);
    // (a board that only had panels opened on it is kept from being reopened as a blank one by what is stored on it: blank.ts)
    if (grew || ask) update({id, ...(grew && {updatedAt: Date.now()}), ...(ask && {title: ask.length > 60 ? `${ask.slice(0, 57).trimEnd()}…` : ask})});
  };
  return <Board boardId={board.id} title={board.title} state={state} setState={setBoard} askTest={askTest} onAskedTest={onAskedTest} planOpen={planOpen} builder={data.board.purpose === 'test'} opening={opening} onOpened={onOpened}
    onChannel={node => onChannel(channel?.project ? channel.head.id : board.id, {id: node.id, text: node.text, rough: isRough(node), ...(node.project && {project: true})})} onLine={nodeId => onLine(board.id, nodeId)} onProject={onProject} onSource={loose ? s => onSource(board.id, s) : undefined}
    channel={channel} onGo={go} onStartProject={aim => onStartProject(board.id, aim)}
    strip={board.groupId ? <ProjectStrip boardId={board.id} /> : undefined}
    head={<>
      {board.groupId && <Where boardId={board.id} go={go} />}
      <Title key={board.id} title={board.title} onRename={t => update({id, title: t, named: true})} />
      {ideas.length > 0 && <a className="p-btn p-btn-quiet p-ideas" href={hrefFor({kind: 'graph', only: `b:${board.id}`})} data-tip="Ideas the tutor saved from this whiteboard, on your Graph. Yours: the ones you explained, highlighted or got right"
        onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); onGraph(); }}><ShareIcon aria-hidden="true" /><span>{ideasSaved(ideas)}</span></a>}
      <BoardContext value={data.board.contextMd ?? ''} session={data.board.claudeSession} onSave={patch => update({id, ...patch})} ask={!!askContext}
        seed={typeof askContext === 'object' ? askContext.md : undefined} seedSession={typeof askContext === 'object' ? askContext.session : undefined} onAsked={onAskedContext} />
    </>} />;
}

export function App({firstBoard}: {
  /** a new account's first arrival, straight from the onboarding pages: a whiteboard is opened for it */
  firstBoard: boolean}) {
  const subjectRows = useQuery(api.subjects.list);
  const looseRows = useQuery(api.whiteboards.listLoose);
  const testRows = useQuery(api.tests.list);
  const tests = useMemo(() => (testRows ?? []).map(toTest).sort((a, b) => a.s.id.localeCompare(b.s.id)), [testRows]);
  const removeTest = useMutation(api.tests.remove);
  const mockRows = useQuery(api.mocks.list);
  const mockNote = (subject: string) => mockMeta(mockRows ?? [], subject);
  const setTestMode = useMutation(api.tests.setMode);
  const me = useQuery(api.profiles.get);
  const subjects = useMemo(() => (subjectRows ?? []).map(toSubject), [subjectRows]);
  // every whiteboard outside a test, then the ones that are listed: a draft (draft.ts) is in no list until it is used
  const everyLoose = useMemo(() => (looseRows ?? []).map(toLoose), [looseRows]);
  const loose = useMemo(() => everyLoose.filter(w => !w.draft), [everyLoose]);
  const groupRows = useQuery(api.groups.list);
  const groups = useMemo(() => (groupRows ?? []).map(toGroup), [groupRows]);
  const createGroup = useMutation(api.groups.create);
  const addToGroup = useMutation(api.groups.add);
  const leaveGroup = useMutation(api.groups.removeMember);
  const updateGroup = useMutation(api.groups.update);
  const removeGroup = useMutation(api.groups.remove);
  const [dropOn, setDropOn] = useState<string | null>(null);  // the group a dragged whiteboard is over
  const ensureProfile = useMutation(api.profiles.ensure);
  useEffect(() => { ensureProfile(); }, []);
  const updateProfile = useUpdateProfile();
  const createSubject = useMutation(api.subjects.create);
  const updateSubject = useMutation(api.subjects.update);
  const removeSubject = useMutation(api.subjects.remove);
  const createBoard = useMutation(api.whiteboards.create);
  const updateBoard = useUpdateBoard();
  const removeBoard = useMutation(api.whiteboards.remove);
  const discardDrafts = useDiscardDrafts();
  const theme = useTheme();
  const [sel, setSel] = useState<Sel>(() => selOf(new URLSearchParams(location.search).get('at')) ?? {kind: 'new'});
  // with no place in the address, a returning learner lands where they left off (data.ts landing), decided once the lists load
  const [landing, setLanding] = useState(() => !firstBoard && !selOf(new URLSearchParams(location.search).get('at')));
  const [renaming, setRenaming] = useState<string | null>(null);  // the sidebar row being renamed in place
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [showArchived, setShowArchived] = useState(false);
  const [showPast, setShowPast] = useState(false);  // the pins marked complete, under Pins
  const [shut, setShut] = useState<Record<string, boolean>>({});  // the sidebar's Pins, Tests and Whiteboards lists, folded
  // (asked for only where it is shown: on every page it was read again on each save of a note, PERF-SERVER.md proposal 8)
  const noteRows = useQuery(api.notes.list, sel.kind === 'notes' || sel.kind === 'pins' ? {} : 'skip');
  const graph = useQuery(api.memory.graphView.all);
  useMemorySweep();
  const [boardArchive, setBoardArchive] = useState<Record<string, boolean>>({});
  const [prefs, setPrefs] = useState<Prefs>({group: false, chatsFirst: false, hideCounts: false});
  const narrow = () => matchMedia('(max-width: 760px)').matches;
  const [view, setView] = useState<View>(() => narrow() ? 'hidden' : 'full');
  const [instant, setInstant] = useState(false);
  const shownView = useRef<View>('full');  // what the sidebar returns to: full or focus
  const toggle = (byKey = false) => {
    setInstant(byKey);
    setView(v => { if (v !== 'hidden') { shownView.current = v; return 'hidden'; } return shownView.current; });
  };
  const toggleRef = useRef(toggle); toggleRef.current = toggle;
  const [isNarrow, setNarrow] = useState(narrow);
  useEffect(() => { if (narrow()) setView('hidden'); }, [sel]);  // on a narrow window the sidebar overlays, so picking a place closes it
  useEffect(() => {  // Escape closes the overlay sidebar when nothing inside it is open
    if (!isNarrow || view === 'hidden') return;
    const on = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.p-pop, .p-row-edit')) toggleRef.current(); };
    addEventListener('keydown', on, true); return () => removeEventListener('keydown', on, true);  // capture: runs before a popover's own Escape removes it
  }, [isNarrow, view]);
  useEffect(() => { const q = matchMedia('(max-width: 760px)'); const on = () => setNarrow(q.matches); q.addEventListener('change', on); return () => q.removeEventListener('change', on); }, []);
  const viewSeen = useRef(false);
  useEffect(() => {  // the toggle that was pressed is gone after the swap; focus the one that replaced it
    if (!viewSeen.current) { viewSeen.current = true; return; }
    requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      document.querySelector<HTMLElement>(view === 'hidden' ? '.p-rail [aria-label="Show sidebar"]' : '.p-side [aria-label="Hide sidebar"]')?.focus();
    });
  }, [view]);
  // modes: the learner's own list of separate places (modes.ts). A row is in the mode its category names.
  const modes = useMemo(() => modesOf(me?.profile?.modes), [me?.profile?.modes]);
  const mode = resolveMode(modes, me?.profile?.mode);
  const setModeRaw = (m: string) => updateProfile({mode: m});
  const inMode = (cat?: string) => resolveMode(modes, cat) === mode;
  const [leaving, setLeaving] = useState<Set<string>>(new Set());
  const going = useRef(new Set<string>());
  // a removed or archived row slides out first, then the list changes
  const exit = (key: string, commit: () => void) => {
    if (going.current.has(key)) return;
    going.current.add(key);
    setLeaving(s => new Set(s).add(key));
    setTimeout(() => { commit(); going.current.delete(key); setLeaving(s => { const n = new Set(s); n.delete(key); return n; }); }, reduced() ? 0 : 160);
  };
  const out = (key: string) => leaving.has(key) || undefined;
  // one create at a time: a double click or a held shortcut makes one board
  const creating = useRef(false);
  const once = async <T,>(f: () => Promise<T>) => { if (creating.current) return; creating.current = true; try { return await f(); } finally { creating.current = false; } };
  const newBoard = (s: Subject) => once(async () => {
    const id = await createBoard({subjectId: s.id as Id<'subjects'>, title: `Whiteboard ${s.boards.length + 1}`});
    track('board_created', {subject: true});
    setSel({kind: 'board', subject: s.id, id});
  });
  const leave = (gone: (x: Sel) => boolean) => setSel(s => gone(s) ? {kind: 'new'} : s);
  const archive = (s: Subject) => exit(`s:${s.id}`, () => updateSubject({id: s.id as Id<'subjects'>, archived: !s.archived}));
  const delSubject = (s: Subject) => exit(`s:${s.id}`, () => { leave(x => 'subject' in x && x.subject === s.id); removeSubject({id: s.id as Id<'subjects'>}); });
  // a board made from a task (Work it through, Make me a board): created, filled, then opened
  const saveBoard = useSaveBoard();
  // (from a whiteboard's test there is no subject to put it in: it opens as a whiteboard of its own)
  const openBoard = (s: Subject | null, o: {title: string; guided?: boolean; panes?: Pane[]; tree?: unknown}) => once(async () => {
    const id = s ? await createBoard({subjectId: s.id as Id<'subjects'>, title: o.title, named: true}) : await createBoard({title: o.title, category: mode, named: true});
    if (o.guided) await updateBoard({id, kind: 'guided'});
    if (o.panes) await saveBoard({id, tree: o.tree ?? o.panes[0].id, panes: o.panes as Parameters<typeof saveBoard>[0]['panes']});
    track('board_created', {subject: true, from: 'task'});
    setSel(s ? {kind: 'board', subject: s.id, id} : {kind: 'loose', id});
  });
  // a new whiteboard is a draft: pressed again on it nothing happens, and one left with nothing on it is opened again (data.ts newBoard)
  const newLoose = () => once(async () => {
    const move = newBoardMove(everyLoose.filter(w => inMode(w.category)), looseBoard);
    if (move.do === 'stay') return true;
    if (move.do === 'reuse') { updateBoard({id: move.id as Id<'whiteboards'>, title: move.title}); setSel({kind: 'loose', id: move.id}); return true; }
    const id = await createBoard({title: move.title, category: mode});
    track('board_created', {subject: false});
    setSel({kind: 'loose', id});
    return true;
  });
  // New test: a whiteboard whose chat makes the test (prompts/chat-builder.md). It opens on the questions the learner
  // answered on the New test screen (testSources.ts), and is named from those answers: the exam, the class or the topic.
  // With none of those answered it is "Test N" until the learner's own first message names it.
  // It opens as one chat: the Browser panel opens beside it by itself the first time the chat uses the browser
  // (Board.tsx, pgDesktop.onBrowserNeed). A test chat that was made and never used is opened again instead of a new one.
  const [opening, setOpening] = useState<{id: string; open: Opening} | null>(null);
  const newTest = (asked: Asked, typed?: string) => once(async () => {
    const blank = blankOf(looseHere, 'test', new Set(tests.map(t => t.board))), name = testName(asked);
    const id = blank?.id ?? await createBoard({title: name || `Test ${loose.filter(w => w.purpose === 'test').length + 1}`, category: mode, purpose: 'test'});
    if (blank && name) updateBoard({id: id as Id<'whiteboards'>, title: name});
    if (!blank) track('board_created', {subject: false, test: true});
    setOpening({id, open: {asked, ...(typed && {typed})}});
    setSel({kind: 'loose', id});
  });
  // The home page's box: a new main session whose first message is what the learner typed there
  const startFrom = (text: string) => once(async () => {
    const move = newBoardMove(everyLoose.filter(w => inMode(w.category)), undefined);
    const id = move.do === 'reuse' ? move.id : move.do === 'make' ? await createBoard({title: move.title, category: mode}) : null;
    if (!id) return;
    if (move.do === 'reuse') updateBoard({id: id as Id<'whiteboards'>, title: move.title});
    else track('board_created', {subject: false, from: 'home'});
    setOpening({id, open: {send: text}});
    setSel({kind: 'loose', id});
  });
  // A chat opened from the Graph page on a set of ideas (graphActs.ts): "Test me on this" opens the chat that makes tests,
  // "Explain how these connect" an ordinary whiteboard. Either way the ideas ride in on the first message.
  const askFromGraph = (kind: 'test' | 'chat', a: GraphAsk) => once(async () => {
    const id = await createBoard({title: a.title, category: mode, named: true, ...(kind === 'test' && {purpose: 'test' as const})});
    track('board_created', {subject: false, from: 'graph', ...(kind === 'test' && {test: true})});
    setOpening({id, open: {say: a.say, tell: a.tell}});
    setSel({kind: 'loose', id});
  });
  const [testFor, setTestFor] = useState<string | null>(null);  // the whiteboard a test was asked for (its Options menu, or New test): it opens and asks which kind
  const startTest = (s: TestStart) => { if (s.to === 'builder') return void newTest(s.asked, s.typed); setTestFor(s.id); setSel({kind: 'loose', id: s.id}); };
  const testMove = (to: Sel, id: string) => ({label: TEST_MOVE, icon: <AcademicCapIcon />, go: () => { setTestFor(id); setSel(to); }});
  const canAsk = !!useKeys().provider;  // (the keys arrive after sign-in; nothing can be asked before)
  const setTier = (id: string, tier: PinMove['to']) => updateBoard({id: id as Id<'whiteboards'>, tier});
  // a note opens its whiteboard, then the words it is on are scrolled to once the chat has drawn (a paper's are not searched)
  const openNote = (n: NoteRow) => {
    setSel(n.subjectId ? {kind: 'board', subject: n.subjectId, id: n.boardId} : {kind: 'loose', id: n.boardId});
    // (a note made beside a video opens the video at that moment, once its panel is there)
    const v = n.video;
    if (v) { let waits = 0; const s = setInterval(() => { if (document.querySelector('.p-main iframe') || ++waits > 24) { clearInterval(s); if (waits <= 24) setTimeout(() => seekVideo(v.t, v.src), 600); } }, 250); }
    if (!n.quote) return;
    let tries = 0;
    const t = setInterval(() => { if (jumpToQuote(document.querySelector('.p-main'), n.quote) || ++tries > 20) clearInterval(t); }, 250);
  };
  // a plan handed over in a link: a new whiteboard named for it, with the plan offered as its Context note
  useEffect(() => {
    const raw = sessionStorage.getItem(PLAN_KEY);
    if (!raw) return;
    sessionStorage.removeItem(PLAN_KEY);
    let plan: PlanLink; try { plan = JSON.parse(raw); } catch { return; }
    once(async () => {
      const id = await createBoard({title: plan.title, category: mode, named: true});
      track('board_created', {subject: false, from: 'plan-link'});
      setCtxSeed({md: plan.md, session: plan.session}); setCtxFor(id); setSel({kind: 'loose', id});
    });
  }, []);
  // a line of a main session's Map: its channel opens (made the first time), and a new one is handed the line's source
  // (the press asks the tutor nothing: the source opens, and the brief waits for a question or Brief me, links.ts opensUnasked)
  const openChannel = useMutation(api.maps.openChannel), changeMap = useMutation(api.maps.change);
  // A line still in the learner's own words has no channel yet: pressing it starts a turn about it in the main session's
  // planning chat, where the tutor works it into a source or a piece of work. After that it opens like any other line.
  // A project is not worked out there: it opens its own channel, whose first screen is its small map beside its chat,
  // and the tutor drafts its steps with him in that chat.
  // `at`: the channel the line is known to have (its row in the sidebar). The backend is still asked: a channel left before
  // its source was read is opened again whole, as a press on the Map panel always did. (Not while the learner is in it:
  // its opening may be under way.)
  // A press made while another channel is still being made is kept and done next (the last one wins), never dropped; and
  // a press that could not open anything says why, in one line at the foot of the page.
  const [appNote, setAppNote] = useState<string | null>(null);
  useEffect(() => { if (!appNote) return; const t = setTimeout(() => setAppNote(null), 7000); return () => clearTimeout(t); }, [appNote]);
  const nextPress = useRef<(() => void) | null>(null);
  const toChannel = (boardId: string, node: Line, at?: string) => {
    if (at && sel.kind === 'loose' && sel.id === at) return;
    if (creating.current) { nextPress.current = () => toChannel(boardId, node, at); return; }
    void once(async () => {
      if (node.rough && !node.project) {
        void changeMap({boardId: boardId as Id<'whiteboards'>, edit: {op: 'seen'}});  // (a press: the map is no longer an untouched draft)
        setOpening({id: boardId, open: {tell: roughOpening(node), into: true}});
        return setSel({kind: 'loose', id: boardId});
      }
      const r = await openChannel({boardId: boardId as Id<'whiteboards'>, nodeId: node.id});
      if (r.made) track('board_created', {subject: false, from: 'map'});
      if (r.fresh) setOpening({id: r.id, open: r.url ? {send: r.url, line: true} : {tell: r.steps !== undefined ? projectChannelOpening(node.text, r.steps) : lineOpening(node.text)}});
      setSel({kind: 'loose', id: r.id});
    }).catch(e => setAppNote(pressFailed(e))).finally(() => { const next = nextPress.current; nextPress.current = null; next?.(); });
  };
  // A project he committed to, on the Map ("Start a project": its heading is already there) or in the planning chat (the
  // tutor's offer, taken): its channel opens, by the same path as a press on its heading.
  const addProject = useMutation(api.maps.addProject);
  const startProject = (boardId: string, aim: string) => void addProject({boardId: boardId as Id<'whiteboards'>, aim})
    .then(id => { if (id) toChannel(boardId, {id, text: aim.replace(/\s+/g, ' ').trim(), project: true}); else setAppNote('The map is full, so the project was not added.'); })
    .catch(e => setAppNote(e instanceof Error && /starts from a map/.test(e.message) ? 'A project goes on a map, and this whiteboard has none yet. Run /map first.' : 'The project was not added. Try again.'));
  // "open the next one", said in a channel: the line the backend named opens, by the same path as a press on the map
  const toLine = (channelId: string, nodeId: string) => {
    const head = groups.find(g => g.id === everyLoose.find(w => w.id === channelId)?.groupId)?.head;
    const line = head && waysOf?.find(x => x.boardId === head)?.lines.find(l => l.id === nodeId);
    if (head && line) toChannel(head, line, line.boardId);
  };
  // a source handed in or asked for on a Map page: its channel opens (the line's own, when the map holds that source)
  const openSource = useMutation(api.maps.openSource);
  // add: whether it becomes a line of the map. A link he pasted is his to place (the docked prompt asked him); what the tutor opened goes on the map.
  const toSource = (boardId: string, s: {url: string; title?: string; say?: string; add?: boolean}) => void once(async () => {
    const r = await openSource({boardId: boardId as Id<'whiteboards'>, url: s.url, ...(s.title && {title: s.title}), ...(s.say && {mine: true}), ...(s.add !== undefined && {add: s.add})});
    if (r.made) track('board_created', {subject: false, from: 'map-source'});
    // (a channel that already holds a conversation still gets what was typed with the link, so no words are lost)
    // (with no words of his it was the tutor's or the app's doing, not a link he pasted: it opens as the map's source)
    if (r.fresh) setOpening({id: r.id, open: s.say ? {send: s.say} : {send: s.url, line: true}});
    else if (s.say && s.say.trim() !== s.url) setOpening({id: r.id, open: {send: s.say, into: true}});
    setSel({kind: 'loose', id: r.id});
  });
  // (with: the channels that go with a main session, so a learner inside one of them is moved away too)
  const delLoose = (id: string, withIds: string[] = []) => exit(`w:${id}`, () => { leave(x => x.kind === 'loose' && (x.id === id || withIds.includes(x.id))); removeBoard({id: id as Id<'whiteboards'>}); });
  const archiveBoard = (s: Subject, b: Subject['boards'][number]) => exit(`b:${s.id}/${b.id}`, () => updateBoard({id: b.id as Id<'whiteboards'>, archived: !b.archived}));
  const delBoard = (s: Subject, id: string) => exit(`b:${s.id}/${id}`, () => { leave(x => x.kind === 'board' && x.subject === s.id && x.id === id); removeBoard({id: id as Id<'whiteboards'>}); });
  const [ctxFor, setCtxFor] = useState<string | null>(null);  // the board whose Context note opens by itself: one made from a plan link
  const [ctxSeed, setCtxSeed] = useState<{md: string; session?: string} | null>(null);  // a plan that arrived in a link, offered as that note
  const rename = (id: string, t: string | null) => { setRenaming(null); if (t) updateBoard({id: id as Id<'whiteboards'>, title: t, named: true}); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') { e.preventDefault(); toggleRef.current(true); }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); newRef.current(); }
    };
    document.addEventListener('keydown', onKey); return () => document.removeEventListener('keydown', onKey);
  }, []);
  // the tests made on a whiteboard, as rows under it (like Tasks under a subject)
  const testRows_ = (board: string, depth: number) => tests.filter(t => t.board === board).map(t => (
    <li key={`t:${t.s.id}`} className="p-row-wrap" data-leaving={out(`t:${t.s.id}`)}>
      <NavRow sel={sel} go={setSel} to={{kind: 'test', board: t.board, id: t.s.id}} depth={depth} icon={<AcademicCapIcon className={`p-test-icon p-test-${t.mode}`} />} hint={`${t.s.title}. Grading: ${gradingName(t.mode)}`}
        meta={t.s.parts === 'test' ? mockNote(t.s.id) : t.s.building === BUILD_FAILED ? NOT_MADE : t.s.building ? 'Writing…' : `${firmCount(t.s)}/${t.s.tasks.length}`}>{t.s.title}</NavRow>
      <RowActions label={t.s.title} mode={t.mode} onMode={m => setTestMode({id: t.s.id as Id<'subjects'>, mode: m})} onDelete={() => exit(`t:${t.s.id}`, () => { leave(x => (x.kind === 'test' && x.id === t.s.id) || ('subject' in x && x.subject === t.s.id)); removeTest({id: t.s.id as Id<'subjects'>}); })} />
    </li>)).flatMap((row, i) => { const t = tests.filter(x => x.board === board)[i]; return [row, ...(t.s.parts === 'both' ? [mockRow(t.s, depth + 1)] : []), ...t.s.boards.filter(b => !b.archived).map(b => boardRow(t.s, b, depth + 1))]; });
  // a test's mock test: the last thing in it, after its tasks (a test that is only a mock test opens it from its own row)
  const mockRow = (s: Subject, depth: number) => <li key={`m:${s.id}`}><NavRow sel={sel} go={setSel} depth={depth} to={{kind: 'mock', subject: s.id}} icon={<ClipboardDocumentCheckIcon />} meta={prefs.hideCounts ? undefined : mockNote(s.id)}>Mock test</NavRow></li>;
  const boardRow = (s: Subject, b: Subject['boards'][number], depth = 1) => (
    <li key={`${s.id}/${b.id}`} className="p-row-wrap" data-leaving={out(`b:${s.id}/${b.id}`)}>
      {renaming === `b:${s.id}/${b.id}`
        ? <RowRename depth={depth} title={b.title} done={t => rename(b.id, t)} />
        : <><NavRow sel={sel} go={setSel} depth={depth} to={{kind: 'board', subject: s.id, id: b.id}} icon={<Squares2X2Icon />} at={b.at ?? 0} onRename={() => setRenaming(`b:${s.id}/${b.id}`)}>{b.title}</NavRow>
          <RowActions label={b.title} archived={b.archived} onRename={() => setRenaming(`b:${s.id}/${b.id}`)} moves={[testMove({kind: 'board', subject: s.id, id: b.id}, b.id)]} onArchive={() => archiveBoard(s, b)} onDelete={() => delBoard(s, b.id)} /></>}
    </li>
  );
  // a subject's own items; archived whiteboards stay inside their subject, folded under one row
  const children = (s: Subject) => {
    const old = s.boards.filter(b => b.archived);
    return (
      <ul>
        <li data-tour={s.id === tourSubject?.id ? 'tasks' : undefined}><NavRow sel={sel} go={setSel} depth={1} to={{kind: 'tasks', subject: s.id}} icon={<ListBulletIcon />} meta={prefs.hideCounts ? undefined : s.building === BUILD_FAILED ? NOT_MADE : s.building ? 'Writing…' : `${firmCount(s)}/${s.tasks.length}`} hint={s.building ? undefined : `${firmCount(s)} of ${s.tasks.length} lessons firm`}>Lessons</NavRow></li>
        {s.parts !== 'tasks' && mockRow(s, 1)}
        <li><NavRow sel={sel} go={setSel} depth={1} to={{kind: 'plan', subject: s.id}} icon={<DocumentTextIcon />}>Outline</NavRow></li>
        {s.boards.filter(b => !b.archived).flatMap(b => [boardRow(s, b), ...testRows_(b.id, 2)])}
        {/* a test can have a whiteboard for extra work: one is offered when it has none */}
        {!s.archived && !s.boards.some(b => !b.archived) && <li><button className="p-row p-quiet" data-depth={1} data-tour={s.id === tourSubject?.id ? 'new-whiteboard' : undefined} onClick={() => newBoard(s)}><PlusIcon /><span>Add a whiteboard</span></button></li>}
        {old.length > 0 && <>
          <li><button className="p-row p-quiet p-sub-archive" data-depth={1} aria-expanded={!!boardArchive[s.id]} onClick={() => setBoardArchive(m => ({...m, [s.id]: !m[s.id]}))}>
            <ArchiveBoxIcon /><span>Archived whiteboards</span><span className="p-meta">{old.length}</span></button></li>
          <li><Fold open={!!boardArchive[s.id]}><ul>{old.map(b => boardRow(s, b, 2))}</ul></Fold></li>
        </>}
      </ul>
    );
  };
  const tourSubject = subjects.find(building) ?? subjects[0];
  const tree = (list: Subject[]) => list.map(s => (
    <li key={s.id} data-leaving={out(`s:${s.id}`)}>
      <div className="p-row-wrap">
        <button className="p-row p-subject" aria-expanded={!!open[s.id]} onClick={() => setOpen({...open, [s.id]: !open[s.id]})}>
          <ChevronRightIcon className="p-chev" /><span className="p-trunc">{s.title}</span>
        </button>
        <RowActions label={s.title} archived={s.archived} onArchive={() => archive(s)} onDelete={() => delSubject(s)} />
      </div>
      <Fold open={!!open[s.id]}>{children(s)}</Fold>
    </li>
  ));
  const lastSel = useRef<Record<string, Sel>>({});  // each mode reopens where you left it
  // the category of the place a selection is in; null for a page that belongs to no one mode
  const placeOf = (s: Sel): {category?: string} | null => {
    const board = (id: string) => everyLoose.find(w => w.id === id) ?? subjects.find(x => x.boards.some(b => b.id === id)) ?? null;
    if (s.kind === 'loose') return board(s.id);
    if (s.kind === 'test') return board(s.board) ?? tests.find(t => t.s.id === s.id)?.s ?? null;
    if (!('subject' in s)) return null;
    const t = tests.find(x => x.s.id === s.subject);  // a board made from a test is where that test's whiteboard is
    return subjects.find(x => x.id === s.subject) ?? (t ? board(t.board) ?? t.s : null);
  };
  const setMode = (m: string) => {
    if (m === mode) return;
    lastSel.current[mode] = sel;
    setModeRaw(m);
    const fits = (s: Sel) => { const at = placeOf(s); return at ? resolveMode(modes, at.category) === m : !('subject' in s || s.kind === 'loose' || s.kind === 'test'); };
    const back = lastSel.current[m] ?? {kind: 'new'};
    setSel(s => fits(back) && back.kind !== 'new' ? back : fits(s) ? s : {kind: 'new'});
  };
  // a link, reload or Back to a whiteboard in another mode opens that mode: the place decides the mode
  useEffect(() => {
    const at = me?.profile ? placeOf(sel) : null;
    if (at && !inMode(at.category)) setModeRaw(resolveMode(modes, at.category));
    if ('subject' in sel) setOpen(o => o[sel.subject] ? o : {...o, [sel.subject]: true});  // and its subject opens, so the current row shows
  }, [sel, subjectRows, looseRows, testRows, me?.profile]);  // on a reload the rows arrive after sel
  const active = subjects.filter(s => !s.archived && inMode(s.category));
  const looseHere = loose.filter(w => inMode(w.category));
  // each whiteboard outside a test sits in one list (data.ts shelfOf); the chats that make tests are listed with the tests,
  // each test made there under its chat
  const groupsHere = groups.filter(g => inMode(g.category));
  const shelves = shelve(looseHere, groupsHere);
  const builders = shelves.tests;
  const notesHere = noteRows?.filter(n => inMode(n.category));
  const PIN_ICON: Record<PinMove['label'], React.ReactNode> = {'Make it a project': <WrenchScrewdriverIcon />, 'Not a project': <Squares2X2Icon />, 'Mark finished': <CheckCircleIcon />, Reopen: <ArrowUturnLeftIcon />};
  const keepPlan = (key: string) => setOpen(o => ({...o, [`plan:${key}`]: !o[`plan:${key}`]}));
  // (for touch and keys, where there is no pointer to rest on the row)
  const planMove = (key: string, plan?: StepPlan): Move[] => plan ? [{label: open[`plan:${key}`] ? 'Hide steps' : 'Show steps', icon: <ListBulletIcon />, go: () => keepPlan(key)}] : [];
  // a whiteboard's menu, after Rename: Merge it into a new group, test, pin, and the groups it could move to. A member of a
  // group is pinned with its group, so it moves between groups or out of its own instead.
  const movesOf = (w: Loose, to: Sel, of?: Held['group']): Move[] => [
    ...(of || w.purpose === 'test' ? [] : [{label: 'Group with…', icon: <RectangleStackIcon />, go: () => setRenaming(`merge:${w.id}`)}]),
    testMove(to, w.id),
    ...(of ? [] : pinMoves(w.tier).map(m => ({label: m.label, icon: PIN_ICON[m.label], go: () => setTier(w.id, m.to)}))),
    ...(of ? [] : planMove(`w:${w.id}`, w.plan)),
    ...(w.purpose === 'test' ? [] : groupsHere.filter(g => g.id !== of?.id).map(g => ({label: `Move to ${g.name}`, icon: <ArrowRightIcon />, go: () => { addToGroup({id: g.id as Id<'groups'>, boardId: w.id as Id<'whiteboards'>}); }}))),
    ...(of ? [{label: `Remove from ${of.name}`, icon: <ArrowUturnLeftIcon />, go: () => { leaveGroup({boardId: w.id as Id<'whiteboards'>}); }}] : []),
  ];
  // The plan under a pin shows in two stages, so a glance at a pin says which step it is on without the whole list
  // opening. Resting the pointer on the pin's row (or the keyboard on it) shows only the Steps row with its count; resting
  // on that row, or the keyboard on it, unfolds the steps, the one being worked on now marked. Pressing the Steps row
  // keeps both open. It goes straight after the pin's .p-row-wrap, which is what the stylesheet hangs both stages on.
  const planUnder = (key: string, plan: StepPlan | undefined, depth: number) => plan && (
    <div className="p-plan-reveal" data-open={open[`plan:${key}`] || undefined}><div>
      <button className="p-row p-plan-row" data-depth={depth} aria-pressed={!!open[`plan:${key}`]} data-tip={open[`plan:${key}`] ? 'Fold the steps away' : 'Keep the steps open'}
        onClick={() => keepPlan(key)}><DocumentTextIcon /><span className="p-trunc">Steps</span><span className="p-meta">{progress(plan)}</span></button>
      <div className="p-steps-reveal"><div>
        <ol className="p-steps" data-depth={depth} aria-label={planDone(plan) ? 'Steps, every one done' : `Steps, now on: ${plan.steps[plan.at]}`}>{plan.steps.map((step, i) => { const st = stepState(plan, i); return (
          <li key={i} data-state={st} style={{'--i': Math.min(i, 8)} as React.CSSProperties} aria-current={st === 'current' ? 'step' : undefined}><span className="p-step-mark" aria-hidden="true" /><span>{step}</span><span className="p-sr">{st === 'done' ? ', done' : st === 'current' ? ', now' : ', to do'}</span></li>); })}</ol>
      </div></div>
    </div></div>);
  // of: the group these rows are members of. A member shows no plan of its own: the group's is drawn once, under the group.
  const looseRows_ = (rows: Loose[], icon: React.ReactNode, depth = 0, of?: Held['group']) => rows.flatMap(w => {
    const to: Sel = {kind: 'loose', id: w.id}, movable = w.purpose !== 'test';
    return [
      <li key={w.id} data-leaving={out(`w:${w.id}`)}><div className="p-row-wrap">{renaming === `w:${w.id}`
        ? <RowRename depth={depth} title={w.title} done={t => rename(w.id, t)} />
        : renaming === `merge:${w.id}`
        ? <RowRename depth={depth} title="" label="Name the group" done={t => { setRenaming(null); if (t) createGroup({boardId: w.id as Id<'whiteboards'>, name: t}); }} />
        : <><NavRow sel={sel} go={setSel} depth={depth} to={to} icon={w.aim ? <WrenchScrewdriverIcon /> : icon} hint={w.aim && `Project: ${w.aim}`} at={w.at ?? 0} onRename={() => setRenaming(`w:${w.id}`)} drag={movable ? w.id : undefined}>{w.title}</NavRow>
          <RowActions label={w.title} onRename={() => setRenaming(`w:${w.id}`)} moves={movesOf(w, to, of)} onDelete={() => delLoose(w.id)} /></>}</div>
        {!of && planUnder(`w:${w.id}`, w.plan, depth + 1)}</li>,
      ...testRows_(w.id, depth + 1),
    ];
  });
  // a group: a row that folds, its plan, then its whiteboards. A whiteboard row dropped anywhere on it joins it.
  const drop = (id: string) => ({
    onDragOver: (e: React.DragEvent) => { if (!e.dataTransfer.types.includes(DRAG)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDropOn(id); },
    onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropOn(null); },
    onDrop: (e: React.DragEvent) => { const boardId = e.dataTransfer.getData(DRAG); setDropOn(null); if (!boardId) return; e.preventDefault(); addToGroup({id: id as Id<'groups'>, boardId: boardId as Id<'whiteboards'>}); },
  });
  const groupRows_ = (list: Held[], depth = 0) => list.map(({group: g, members}) => {
    const key = `g:${g.id}`;
    return (
      <li key={key} className="p-merged" data-drop={dropOn === g.id || undefined} {...drop(g.id)}>
        <div className="p-row-wrap">{renaming === key
          ? <RowRename depth={depth} title={g.name} done={t => { setRenaming(null); if (t) updateGroup({id: g.id as Id<'groups'>, name: t}); }} />
          : <><button className="p-row p-subject" data-depth={depth} aria-expanded={!shut[key]} onClick={() => setShut(m => ({...m, [key]: !m[key]}))} onDoubleClick={() => setRenaming(key)}>
              <ChevronRightIcon className="p-chev" /><span className="p-trunc">{g.name}</span><span className="p-meta">{members.length}</span></button>
            <RowActions label={g.name} onRename={() => setRenaming(key)} moves={[
              ...groupMoves(g.tier).map(m => ({label: m.label, icon: PIN_ICON[m.label], go: () => { updateGroup({id: g.id as Id<'groups'>, tier: m.to!}); }})),
              ...planMove(key, g.plan),
              {label: 'Ungroup', icon: <Squares2X2Icon />, go: () => { removeGroup({id: g.id as Id<'groups'>}); }},
            ]} /></>}</div>
        {planUnder(key, g.plan, depth + 1)}
        <Fold open={!shut[key]}><ul>{looseRows_(members, <Squares2X2Icon />, depth + 1, g)}</ul></Fold>
      </li>
    );
  });
  // A main session: its own row with how far its map is ("2 of 7"), then the map's lines in map order as rows, each
  // marked done, now or not started. This is wayfinding, not a stepper: a row is a place to go, any row can be pressed in
  // any order, and nothing moves the learner along. A line with a channel is that channel's row; one without opens its
  // channel when pressed, by the same path as the Map panel (toChannel). Lines that are done fold behind a count once the
  // map is long. Projects and channels that are no line of the map follow, as they always were.
  const waysOf = useQuery(api.maps.ways);
  const wayRow = (head: Loose, l: Wayline, member: Loose | undefined) => {
    // (a project's row carries the project icon, as every project does in this sidebar)
    const mark = l.project ? <WrenchScrewdriverIcon aria-hidden="true" /> : <span className="p-step-mark" data-state={l.state} aria-hidden="true" />;
    const said = <span className="p-sr">{l.project ? ', project' : ''}{l.state === 'done' ? ', done' : l.state === 'now' ? ', next on your map' : ', not started'}</span>;
    const hint = l.project ? (member ? 'Project. Go to its channel and its steps' : 'Project. Open its channel to draft its steps') : l.state === 'done' ? 'Done. Press to go back to it' : l.rough ? 'No source yet. Press to work it out with the tutor' : member ? 'Go to its channel' : 'Open it in a channel of its own';
    return (
      <li key={`l:${head.id}/${l.id}`} className="p-way" data-state={l.state}><div className="p-row-wrap">{member
        ? <NavRow sel={sel} go={() => toChannel(head.id, l, member.id)} depth={1} to={{kind: 'loose', id: member.id}} icon={mark} hint={hint} at={member.at ?? 0}>{l.text}{said}</NavRow>
        : <button type="button" className="p-row" data-depth={1} data-tip={hint} onClick={() => toChannel(head.id, l)}>{mark}<span className="p-trunc">{l.text}{said}</span>{l.state === 'now' && <span className="p-meta" aria-hidden="true">Next</span>}</button>}
      </div></li>);
  };
  const sessionRow = (head: Loose, others: Loose[], g?: Held['group']) => {
    const to: Sel = {kind: 'loose', id: head.id}, way = waysOf?.find(x => x.boardId === head.id);
    const byId = new Map(others.map(w => [w.id, w])), lined = new Set([...(way?.lines ?? []).flatMap(l => (l.boardId && byId.has(l.boardId) ? [l.boardId] : [])), ...(way?.folded ?? [])]);
    // (only where he has been, and the one line that is next: the rest of the map is not owed here)
    const lines = sideLines(way?.lines ?? [], id => byId.has(id)), done = lines.filter(l => l.state === 'done'), fold = lines.length > WAY_FOLD && done.length > 1, doneKey = `waydone:${head.id}`;
    const row = (l: Wayline) => wayRow(head, l, l.boardId ? byId.get(l.boardId) : undefined);
    return [
      <li key={`m:${head.id}`} className="p-merged" data-leaving={out(`w:${head.id}`)}>
        <div className="p-row-wrap">{renaming === `w:${head.id}`
          ? <RowRename depth={0} title={head.title} done={t => rename(head.id, t)} />
          : <><NavRow sel={sel} go={setSel} to={to} icon={<MapIcon />} at={head.at ?? 0} hint={way ? `Main session: the map and the planning chat. ${way.done} of ${way.total} lines done` : 'Main session: the map and the planning chat'}
              meta={way && way.total ? `${way.done} of ${way.total}` : undefined} onRename={() => setRenaming(`w:${head.id}`)}>{head.title}</NavRow>
            <RowActions label={head.title} onRename={() => setRenaming(`w:${head.id}`)} moves={g ? [testMove(to, head.id)] : movesOf(head, to)} session={head.id} onDelete={() => delLoose(head.id, others.map(w => w.id))} /></>}</div>
        <ul aria-label={`Lines of the map of ${head.title}`}>
          {fold && <li><button type="button" className="p-row p-quiet p-way-done" data-depth={1} aria-expanded={!!open[doneKey]} onClick={() => setOpen(o => ({...o, [doneKey]: !o[doneKey]}))}>
            <span className="p-step-mark" data-state="done" aria-hidden="true" /><span>Done</span><span className="p-meta">{done.length}</span></button>
            <Fold open={!!open[doneKey]}><ul>{done.map(row)}</ul></Fold></li>}
          {lines.filter(l => !fold || l.state !== 'done').map(row)}
          {looseRows_(others.filter(w => !lined.has(w.id)), <Squares2X2Icon />, 1, g)}
        </ul>
      </li>,
      ...testRows_(head.id, 1),
    ];
  };
  const sessionRows_ = (list: Held[]) => list.flatMap(({group: g, members}) => {
    const head = members.find(w => w.id === g.head);
    return head ? sessionRow(head, members.filter(w => w.id !== head.id), g) : [];
  });
  // (a main session whose map has no channel yet is not in a group: it is listed the same way, lines and all)
  const mapped = (w: Loose) => !!waysOf?.some(x => x.boardId === w.id);
  // The sidebar's lists. Each has a small heading that folds it; a list with a page of its own (Pins, Tests) names that
  // page in the heading, and a list you can add to carries its + there, beside the things it makes. So the rows above
  // the lists are only the places that are not lists (Notes, Graph, Connections).
  const groupHead = (key: string, label: string, o: {page?: Sel; add?: {label: string; tip: string; go: () => void}} = {}) => (
    <div className="p-group-head">
      {o.page
        ? <><a className="p-group-link" href={hrefFor(o.page)} aria-current={same(sel, o.page) ? 'page' : undefined} data-tip={`All ${label.toLowerCase()}`}
            onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); setSel(o.page!); }}>{label}</a>
          <button className="p-icon-btn p-group-fold" aria-label={`${label} list`} aria-expanded={!shut[key]} onClick={() => setShut(m => ({...m, [key]: !m[key]}))}><ChevronRightIcon className="p-chev" /></button></>
        : <button className="p-row p-group-btn" aria-expanded={!shut[key]} onClick={() => setShut(m => ({...m, [key]: !m[key]}))}><span>{label}</span><ChevronRightIcon className="p-chev" /></button>}
      {o.add && <button className="p-icon-btn p-group-add" aria-label={o.add.label} data-tip={o.add.tip} onClick={o.add.go}><PlusIcon /></button>}
    </div>
  );
  // Pins: the groups and the starred whiteboards, then the ones marked complete folded under Past (no Past row when there are none)
  const {pins: pinned, past, boards} = shelves, pastCount = past.length + shelves.pastGroups.length;
  // no Pins heading until something is pinned: the star on a whiteboard is how the first one gets there
  const pinsGroup = (pinned.length > 0 || shelves.groups.length > 0 || pastCount > 0) && <>
    {groupHead('pins', 'Projects', {page: {kind: 'pins'}})}
    <Fold open={!shut.pins && (pinned.length > 0 || shelves.groups.length > 0 || pastCount > 0)}><ul>
      {groupRows_(shelves.groups)}
      {looseRows_(pinned, <WrenchScrewdriverIcon />)}
      {pastCount > 0 && <li><button className="p-row p-quiet p-sub-archive p-past" aria-expanded={showPast} onClick={() => setShowPast(!showPast)}><ArchiveBoxIcon /><span>Finished</span><span className="p-meta">{pastCount}</span></button>
        <Fold open={showPast}><ul>{groupRows_(shelves.pastGroups, 1)}{looseRows_(past, <CheckCircleIcon />, 1)}</ul></Fold></li>}
    </ul></Fold>
  </>;
  // (every mode counts: the tests of another mode are still this account's)
  const testsOn = hasTests(subjects, tests, loose);
  const subjectsGroup = testsOn && <>
    {groupHead('tests', prefs.group ? modes.find(m => m.id === mode)?.name ?? 'Tests' : 'Tests', {page: {kind: 'subjects'}})}
    <Fold open={!shut.tests && (active.length > 0 || builders.length > 0)}><ul>{tree(active)}{looseRows_(builders, <AcademicCapIcon />)}</ul></Fold>
  </>;
  // the drafts left behind (made before drafts were discarded, or the app closed on one): counted, and removed only when asked
  const hidden = hiddenDrafts(everyLoose.filter(w => inMode(w.category)), sel.kind === 'loose' ? sel.id : undefined);
  const removeHidden = async () => { for (let i = 0; i < hidden.length; i += DISCARD_AT_ONCE) await discardDrafts({ids: hidden.slice(i, i + DISCARD_AT_ONCE).map(w => w.id as Id<'whiteboards'>)}); };
  const looseGroup = (boards.length > 0 || shelves.sessions.length > 0 || hidden.length > 0) && <>
    {groupHead('boards', 'Whiteboards')}
    <Fold open={!shut.boards}><ul>{sessionRows_(shelves.sessions)}{boards.filter(mapped).flatMap(w => sessionRow(w, []))}{looseRows_(boards.filter(w => !mapped(w)), <Squares2X2Icon />)}</ul>
      {hidden.length > 0 && <p className="p-hidden-line"><span>{hiddenLine(hidden.length)}</span><span aria-hidden="true"> · </span><button type="button" onClick={removeHidden}>Remove</button></p>}</Fold>
  </>;
  const archivedHere = subjects.filter(s => s.archived && inMode(s.category));
  // every whiteboard the shell lists, for the Graph page: a node knows the ids of the whiteboards it came from, these name them
  const places = useMemo<Place[]>(() => [
    ...loose.filter(w => inMode(w.category)).map(w => loosePlace(w, groups.find(g => g.id === w.groupId))),
    ...[...subjects, ...tests.map(t => t.s)].filter(s => inMode(s.category)).flatMap(s => s.boards.map(b => ({id: b.id, title: b.title, kind: 'whiteboard' as const, test: {id: s.id, title: s.title}}))),
  ], [loose, groups, subjects, tests, mode, modes]);
  // the graph is per mode like everything else: an idea shows when one of the whiteboards it came from is in this mode
  const graphHere = useMemo(() => {
    if (!graph) return graph;
    const here = new Set(places.map(p => p.id)), nodes = graph.nodes.filter(n => n.boards.some(b => here.has(b))), kept = new Set(nodes.map(n => n.id));
    return {nodes, edges: graph.edges.filter(e => kept.has(e.from) && kept.has(e.to)), fields: graph.fields};
  }, [graph, places]);
  // every map's lines, for the Graph's outline: only maps whose main session is in this mode
  const allMaps = useQuery(api.maps.all);
  const mapsHere = useMemo(() => { const here = new Set(places.map(p => p.id)); return allMaps?.filter(m => here.has(m.boardId)); }, [allMaps, places]);
  const placeSel = (p: Place): Sel => p.test ? {kind: 'board', subject: p.test.id, id: p.id} : {kind: 'loose', id: p.id};
  // an idea's source: its whiteboard opens, then the message it came from is scrolled to once the chat has drawn it
  // (a message in a chat that is not on screen is not looked for: the whiteboard is as far as it goes)
  const openIdea = (p: Place, ideaId?: string) => {
    setSel(placeSel(p));
    if (!ideaId) return;
    convex.query(api.memory.graphView.source, {nodeId: ideaId, boardId: p.id}).then(ids => {
      if (!ids.length) return;
      let tries = 0;
      const t = setInterval(() => { if (jumpToMessage(document.querySelector('.p-main'), ids) || ++tries > 20) clearInterval(t); }, 250);
    }).catch(() => {});
  };
  const convex = useConvex();
  // lessons start from the map, an idea or a missed test question, and open on their source's whiteboard
  useEffect(() => { bindLessons(convex, id => setSel({kind: 'loose', id})); }, [convex]);
  const sort = useFieldSort(unsortedIn(graph), graph?.nodes.length ?? 0);
  useEffect(() => { if (sel.kind === 'graph') sort.startOnce(); }, [sel.kind, sort.left > 0]);
  const renameField = useMutation(api.memory.sorter.rename), mergeFields = useMutation(api.memory.sorter.merge);
  const subj = 'subject' in sel ? subjects.find(s => s.id === sel.subject) ?? tests.find(t => t.s.id === sel.subject)?.s ?? null : null;  // (a board made from a test belongs to that test)
  const looseBoard = sel.kind === 'loose' ? everyLoose.find(w => w.id === sel.id) : undefined;
  // Leaving a draft removes it. The server asks the rule again (whiteboards.discard), so one that was used meanwhile stays.
  // Closing the app cannot wait for the server, so the draft on screen is written down and removed on the next load,
  // unless that load is back on it (a reload).
  const draftOn = looseBoard?.draft ? looseBoard.id : null, lastDraft = useRef<string | null>(null);
  useEffect(() => {
    const was = lastDraft.current;
    lastDraft.current = draftOn;
    if (was && was !== draftOn && !(sel.kind === 'loose' && sel.id === was)) discardDrafts({ids: [was as Id<'whiteboards'>]}).catch(() => {});  // (offline: it stays hidden, and counted)
  }, [draftOn, sel]);
  useEffect(() => {
    const left = localStorage.getItem(LEFT_DRAFT);
    localStorage.removeItem(LEFT_DRAFT);
    if (left && !(sel.kind === 'loose' && sel.id === left)) discardDrafts({ids: [left as Id<'whiteboards'>]}).catch(() => {});  // (an id from another account, or one already gone)
    const on = () => { if (lastDraft.current) localStorage.setItem(LEFT_DRAFT, lastDraft.current); };
    const back = (e: PageTransitionEvent) => { if (e.persisted) localStorage.removeItem(LEFT_DRAFT); };  // the page was kept and shown again: nothing was left
    addEventListener('pagehide', on); addEventListener('pageshow', back);
    return () => { removeEventListener('pagehide', on); removeEventListener('pageshow', back); };
  }, []);
  // the steps recorded for a whiteboard's work (its own, or its group's) are not all done: the learner is mid-way through it
  const planOpenOn = (w?: Loose) => { const p = w && (groups.find(g => g.id === w.groupId)?.plan ?? w.plan); return !!p && !planDone(p); };
  const focusOn = view === 'focus' && subj;
  const thisBoard = looseBoard ?? (sel.kind === 'board' ? subj?.boards.find(b => b.id === sel.id) : undefined);
  // a URL to something not in this account's lists: another user's board, or one deleted since
  const thisTest = sel.kind === 'test' ? tests.find(t => t.s.id === sel.id) : undefined;
  // the chat's card for a finished test opens it by event, like the other things a chat tells the shell
  const testsRef = useRef(tests); testsRef.current = tests;
  useEffect(() => {
    const on = (e: Event) => { const id = (e as CustomEvent<string>).detail, t = testsRef.current.find(x => x.s.id === id); if (t) setSel({kind: 'test', board: t.board, id}); };
    addEventListener('pg:open-test', on); return () => removeEventListener('pg:open-test', on);
  }, []);
  // a kept test opens on its own page (TestPage.tsx), from the Tests tab, the docked card, "Test me" or /test
  useEffect(() => { const on = (e: Event) => setSel({kind: 'kept', id: (e as CustomEvent<string>).detail}); addEventListener(OPEN_TEST, on); return () => removeEventListener(OPEN_TEST, on); }, []);
  useEffect(() => { const on = () => setSettings(true); addEventListener('pg:settings', on); return () => removeEventListener('pg:settings', on); }, []);  // the topic box, with the tutor off
  const missing = !!subjectRows && !!looseRows && (sel.kind === 'board' || sel.kind === 'loose' ? !thisBoard : sel.kind === 'test' ? !!testRows && !thisTest : sel.kind === 'mock' ? !!testRows && !subj : (sel.kind === 'plan' || sel.kind === 'tasks') && !subj);
  const userName = me?.profile?.name || me?.email || '';
  const peek = usePeek();
  const [settings, setSettings] = useState<boolean | 'modes'>(false);  // 'modes': opened on its Modes section
  const settingsBtn = useRef<HTMLButtonElement>(null);
  // A new account lands on a whiteboard, once: only then is it marked as in. A reload before that opens the same unused
  // whiteboard again (data.ts newBoard), so arriving twice never makes two.
  const arrived = useRef(false);
  useEffect(() => {
    if (!firstBoard || arrived.current || !looseRows || !me?.profile) return;
    arrived.current = true;
    // (not opened because another whiteboard was being made just then: tried again when the list next changes)
    newLoose().then(opened => { if (opened) updateProfile({onboarding: storedEntry('done')}); else arrived.current = false; }, () => { arrived.current = false; });
  }, [firstBoard, looseRows, me?.profile]);
  useEffect(() => {
    if (!landing) return;
    if (sel.kind !== 'new') { setLanding(false); return; }  // they went somewhere before the lists came
    if (!looseRows || !groupRows || !me) return;
    setLanding(false);
    const id = landAt(looseRows.map(r => ({...toLoose(r), archived: r.archived})), groups, inMode);
    if (id) setSel({kind: 'loose', id});
  }, [landing, sel, looseRows, groupRows, me]);
  const tip = useTips();
  useEffect(() => peek.hide(), [view]);  // the nav it belonged to is gone
  const newRef = useRef(newLoose); newRef.current = newLoose;
  // the URL and the tab title follow what is open
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if ((q.get('at') ?? '') !== (atOf(sel) || 'new')) { const real = selOf(q.get('at')); q.set('at', atOf(sel) || 'new'); history[real ? 'pushState' : 'replaceState'](null, '', `?${q}`); }
    const label = thisBoard?.title ?? (sel.kind === 'plan' && subj ? `${subj.title} outline` : sel.kind === 'tasks' && subj ? `${subj.title} lessons` : sel.kind === 'mock' && subj ? `${subj.title} mock test` : sel.kind === 'subjects' ? 'Tests' : sel.kind === 'pins' ? 'Pins' : sel.kind === 'notes' ? 'Notes' : sel.kind === 'connections' ? 'Connections' : sel.kind === 'graph' ? 'Graph' : sel.kind === 'new-subject' ? 'New test' : sel.kind === 'personalize' ? 'Personalize' : sel.kind === 'kept' ? 'Test' : 'New');
    document.title = `${label} · Playground`;
  }, [sel, thisBoard?.title, subj?.title]);
  useEffect(() => {
    const on = () => { const s = selOf(new URLSearchParams(location.search).get('at')); if (s) setSel(s); };
    addEventListener('popstate', on); return () => removeEventListener('popstate', on);
  }, []);
  const themeBtn = (
    <button className="p-icon-btn" aria-label={theme !== 'light' ? 'Light mode' : 'Dark mode'} data-tip={theme !== 'light' ? 'Light mode' : 'Dark mode'}
      onClick={() => setTheme(theme !== 'light' ? 'light' : 'dark')}>{theme !== 'light' ? <SunIcon /> : <MoonIcon />}</button>
  );
  // (the light and dark switch lives with the account, at the foot of the sidebar; `top`: the focus view has no account row)
  const tools = (top: boolean) => (
    <div className="p-side-tools">
      {subj && <button className="p-icon-btn" aria-label={focusOn ? 'Show everything' : `Show only ${subj.title}`} data-tip={focusOn ? 'Show everything' : `Show only ${subj.title}`} aria-pressed={!!focusOn}
        onClick={() => setView(focusOn ? 'full' : 'focus')}>{focusOn ? <ArrowsPointingOutIcon /> : <ViewfinderCircleIcon />}</button>}
      {top && themeBtn}
      <button className="p-icon-btn" aria-label="Hide sidebar" data-tip="Hide sidebar (⌘\)" onClick={() => toggle()}><SidebarIcon /></button>
    </div>
  );
  return (
    <AstryxTheme theme={themes[defaultThemeSlug as keyof typeof themes]} mode={theme === 'light' ? 'light' : 'dark'}><div className="p-app">
      <Trip at="app" />
      {tip}
      <div className="p-side-shell" data-rail={view === 'hidden' || undefined} data-instant={instant || undefined}>
      {view === 'hidden' ? (
        <nav className="p-rail" aria-label="Navigation">
          <button className="p-icon-btn" aria-label="Show sidebar" data-tip="Show sidebar (⌘\)" onClick={() => toggle()}><SidebarIcon /></button>
          <button className="p-icon-btn" aria-label="New whiteboard" data-tip="New whiteboard" onClick={newLoose}><PlusIcon /></button>
          <span className="p-rail-foot">{themeBtn}</span>
        </nav>
      ) : focusOn ? (
        <nav className="p-side p-side-focus" aria-label={`${subj.title} only`} {...peek.on}>
          <div className="p-side-top"><span className="p-focus-title p-trunc">{subj.title}</span>{tools(true)}</div>
          <div className="p-scroll">{children(subj)}</div>
          <button className="p-row p-quiet p-focus-exit" onClick={() => setView('full')}><ArrowsPointingOutIcon /><span>Show everything</span></button>
        </nav>
      ) : (
        <nav className="p-side" aria-label="Navigation" {...peek.on}>
          <div className="p-side-top p-side-first"><button className="p-new" onClick={newLoose}><PlusIcon /><span>New whiteboard</span><kbd className="p-kbd">⇧⌘O</kbd></button>{tools(false)}</div>
          <NavRow sel={sel} go={setSel} to={{kind: 'notes'}} current={sel.kind === 'notes'} icon={<BookmarkIcon />}>Notes</NavRow>
          <NavRow sel={sel} go={setSel} to={{kind: 'graph'}} current={sel.kind === 'graph'} icon={<ShareIcon />} hint="Everything you worked on, saved as ideas and how they connect">Graph</NavRow>
          <div className="p-scroll">
            {pinsGroup}
            {prefs.chatsFirst && looseGroup}
            {subjectsGroup}
            {archivedHere.length > 0 && <>
              <button className="p-row p-group-btn" aria-expanded={showArchived} onClick={() => setShowArchived(!showArchived)}><span>Archived tests</span><ChevronRightIcon className="p-chev" /></button>
              {showArchived && <ul>{tree(archivedHere)}</ul>}
            </>}
            {!prefs.chatsFirst && looseGroup}
          </div>
          <TrialPill onAddKey={() => setSettings(true)} />
          <div className="p-user"><button ref={settingsBtn} className="p-user-btn" aria-label="Settings" data-tip="Settings" onClick={() => setSettings(true)}><span className="p-avatar" aria-hidden="true">{(userName[0] ?? '').toUpperCase()}</span><span className="p-trunc">{userName}</span><Cog6ToothIcon className="p-user-cog" aria-hidden="true" /></button>{themeBtn}</div>
        </nav>
      )}
      </div>
      {peek.card}
      {isNarrow && view !== 'hidden' && <div className="p-scrim" aria-hidden="true" onClick={() => toggle()} />}
      <main className="p-main" inert={isNarrow && view !== 'hidden'}>
        <Boundary what={`page ${sel.kind}`} at={atOf(sel)} fallback={() => <PageProblem />}><Trip at={sel.kind} />
        {sel.kind === 'new' && !landing && <div className="p-hero"><h1>{TOPIC_ASK}</h1>
          <TopicBox tutor autoFocus={matchMedia('(hover: hover) and (pointer: fine)').matches} hint="A field, a question, or a link you found" onTopic={t => void startFrom(t)} />
          <p className="p-muted">It opens as a whiteboard with the tutor beside you.</p>
</div>}
        {sel.kind === 'kept' && <TestPage key={sel.id} id={sel.id} onBack={session => { showTestsTab(session); setSel({kind: 'loose', id: session}); }} />}
        {sel.kind === 'personalize' && <PersonalizePage />}
        {sel.kind === 'new-subject' && <NewTest school={schoolOf(me?.profile)} boards={boardsForTest(looseHere, groupsHere)} onStart={startTest} />}
        {sel.kind === 'pins' && <PinsIndex pins={pinned} past={past} groups={shelves.groups} pastGroups={shelves.pastGroups} others={boards} notes={noteRows} go={setSel} onPin={id => setTier(id, 'project')} />}
        {sel.kind === 'notes' && <NotesPage notes={notesHere} boards={loose} groups={groups} ways={waysOf} at={sel} open={openNote} toBoard={id => setSel({kind: 'loose', id})}
          nav={to => { const s: Sel = {kind: 'notes', ...to}; return {href: hrefFor(s), onClick: e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); setSel(s); }}; }} />}
        {sel.kind === 'connections' && <Connections profile={me?.profile} />}
        {/* the Graph as an outline and a picture (GraphOutline.tsx); the earlier page (Graph.tsx GraphPage) is kept for its harness */}
        {sel.kind === 'graph' && <GraphOutline maps={mapsHere} data={graph} places={places} onLine={(map, line) => toChannel(map, line)} onPlace={p => openIdea(p)} />}
        {sel.kind === 'subjects' && <SubjectsIndex subjects={subjects.filter(s => inMode(s.category))} chats={builders.map(w => ({...w, tests: tests.filter(t => t.board === w.id).length}))} go={setSel} onNew={() => setSel({kind: 'new-subject'})} />}
        {sel.kind === 'plan' && subj && <Plan key={subj.id} s={subj} />}
        {sel.kind === 'tasks' && subj && <Tasks key={subj.id} s={subj} openBoard={o => openBoard(subj, o)} {...(subj.parts !== 'tasks' && {onMock: () => setSel({kind: 'mock', subject: subj.id}), mockNote: mockNote(subj.id)})} />}
        {thisTest && (thisTest.s.parts === 'test' ? <Mock key={thisTest.s.id} s={thisTest.s} />
          : <Tasks key={thisTest.s.id} s={thisTest.s} test mode={thisTest.mode} onMode={m => setTestMode({id: thisTest.s.id as Id<'subjects'>, mode: m})} openBoard={o => openBoard(thisTest.s, o)}
              {...(thisTest.s.parts !== 'tasks' && {onMock: () => setSel({kind: 'mock', subject: thisTest.s.id}), mockNote: mockNote(thisTest.s.id)})} />)}
        {sel.kind === 'mock' && subj && <Mock key={subj.id} s={subj} toTasks={() => { const t = tests.find(x => x.s.id === subj.id); setSel(t ? {kind: 'test', board: t.board, id: subj.id} : {kind: 'tasks', subject: subj.id}); }} />}
        {thisBoard && <BoardHost key={thisBoard.id} board={thisBoard} loose={!!looseBoard} ideas={ideasFrom(graph, thisBoard.id)} onGraph={() => setSel({kind: 'graph', only: `b:${thisBoard.id}`})} askTest={testFor === thisBoard.id} onAskedTest={() => setTestFor(null)} planOpen={planOpenOn(looseBoard)} opening={opening?.id === thisBoard.id ? opening.open : undefined} go={id => setSel({kind: 'loose', id})} onChannel={toChannel} onLine={toLine} onSource={toSource} onProject={(nodeId, aim) => toChannel(thisBoard.id, {id: nodeId, text: aim.replace(/\s+/g, ' ').trim(), project: true})} onStartProject={startProject} onOpened={() => setOpening(null)} askContext={ctxFor === thisBoard.id && (ctxSeed ?? true)} onAskedContext={() => { setCtxFor(null); setCtxSeed(null); }} />}
        {missing && <div className="p-hero"><h1>This {sel.kind === 'board' || sel.kind === 'loose' ? 'whiteboard' : 'test'} doesn’t exist or isn’t yours</h1>
          <p className="p-muted">It may have been deleted, or the link belongs to another account.</p>
          <button className="p-btn" style={{alignSelf: 'center'}} onClick={() => setSel({kind: 'new'})}>Go home</button></div>}
        </Boundary>
      </main>
      <Settings open={!!settings} at={settings === 'modes' ? 'modes' : undefined} onClose={() => setSettings(false)} trigger={settingsBtn.current} />
      <p className="p-app-note" role="status" data-on={appNote ? '' : undefined}>{appNote}</p>
      <OutOfCredit onAddKey={() => setSettings(true)} />
    </div></AstryxTheme>
  );
}
