// What the map's lines, its Ideas tab and the Graph share: the mark a thing wears (ideas.ts markOf), the three marks
// explained behind a small "?", an idea with its things, and the quiet button that starts a lesson.
import {useEffect, useRef, useState} from 'react';
import {useMutation} from 'convex/react';
import {QuestionMarkCircleIcon, XMarkIcon} from '@heroicons/react/24/outline';
import {api} from '../../../convex/_generated/api';
import type {Id} from '../../../convex/_generated/dataModel';
import {openLessonForIdea, startLesson as startStored, startLessonOnLine} from './lesson/store';
import {shownOf, type IdeaRow, type Mark as MarkKind, type Standing} from './ideas';
import './ideas.css';

const WORD: Record<MarkKind, string> = {not: 'Not yet', once: 'Once', holding: 'Holding'};
const SAYS: Record<MarkKind, string> = {not: 'Not yet: nothing right on it yet', once: 'Once: right one time', holding: 'Holding: right again on a later day'};
const tipOf = (s: Standing) => `${SAYS[s.mark]}${s.due ? '. Due for a check' : ''}${s.back ? '. Back tomorrow' : ''}`;

export function Mark({s}: {s: Standing}) {
  return <span className="i-mark" data-mark={s.mark} data-due={s.due || undefined} role="img" aria-label={tipOf(s)} data-tip={tipOf(s)} />;
}
/** The three marks, behind a "?": there is no row of labels above the page. */
export function MarksHelp() {
  const [open, setOpen] = useState(false), box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', off); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <span className="i-help" ref={box}>
      <button type="button" className="p-icon-btn i-help-btn" aria-expanded={open} aria-label="What the marks mean" data-tip={open ? undefined : 'What the marks mean'} onClick={() => setOpen(!open)}><QuestionMarkCircleIcon aria-hidden="true" /></button>
      {open && <span className="p-pop i-help-pop" role="dialog" aria-label="What the marks mean">
        {(['not', 'once', 'holding'] as MarkKind[]).map(m => <span key={m} className="i-help-row"><Mark s={{mark: m}} /><span><b>{WORD[m]}</b> {SAYS[m].split(': ')[1]}</span></span>)}
        <span className="i-help-note">Only answers move a mark: a lesson&apos;s questions or a test. Finishing a line moves none.</span>
      </span>}
    </span>
  );
}

/** Where a lesson starts, as the map, its Ideas tab and the Graph name it: an idea (on the line it is taught on, or a
 *  saved idea by its node), or the whole of a line's material. */
export type LessonScope =
  | {kind: 'idea'; name: string; nodeId?: string; things: string[]; map?: string; line?: string; boardId?: string}
  | {kind: 'material'; map: string; line: string; text: string; url?: string};
/** The one way in to a lesson from a map or the Graph (lesson/store.ts owns the lesson): a saved idea opens on the
 *  source it came from; otherwise the line's channel is opened and the lesson starts there. */
export async function startLesson(scope: LessonScope): Promise<boolean> {
  if (scope.kind === 'material') { await startLessonOnLine(scope.map, scope.line, {kind: 'material'}); return true; }
  if (scope.nodeId && await openLessonForIdea(scope.nodeId)) return true;
  const idea = {kind: 'idea' as const, idea: scope.name, ...(scope.nodeId && {nodeId: scope.nodeId})};
  if (scope.boardId) { await startStored({...idea, boardId: scope.boardId}); return true; }
  if (scope.map && scope.line) { await startLessonOnLine(scope.map, scope.line, idea); return true; }
  return false;
}

/** Starts a lesson, and tells the map he took one (map.ts offer-by: taking a lesson raises how much it offers). lead: it
 *  is the way in this map leans on (it offers a lot), so it reads as one. */
export function LessonButton({scope, lead, label, big}: {scope: LessonScope; lead?: boolean; label?: string; /** a button among buttons (the Graph's card) */ big?: boolean}) {
  const change = useMutation(api.maps.change), [state, setState] = useState<'idle' | 'busy' | 'none'>('idle');
  const name = scope.kind === 'idea' ? scope.name : scope.text;
  return <button type="button" className={big ? 'p-btn p-btn-primary p-btn-sm' : 'i-lesson'} data-lead={lead || undefined} aria-label={`A lesson on ${name}`} disabled={state === 'busy'}
    data-tip={state === 'none' ? 'Nothing to teach this from yet: open its source first' : scope.kind === 'idea' ? 'A short lesson on just this idea' : 'A lesson that covers all of it, instead of or before the source'}
    onClick={e => {
      e.stopPropagation(); setState('busy');
      void startLesson(scope).then(ok => {
        setState(ok ? 'idle' : 'none');
        if (ok && scope.map) void change({boardId: scope.map as Id<'whiteboards'>, edit: {op: 'offer-by', by: 1}}).catch(() => undefined);
      }, () => setState('none'));
    }}>{state === 'busy' ? 'Opening…' : label ?? 'Lesson'}</button>;
}

/** The stand-in for a lesson from before the lessons build was merged: it says what would start. Unmounted (dead weight,
 *  kept for the owner to decide on); startLesson above opens the real lesson. */
export const LESSON = 'pg:lesson';
export function LessonPlaceholder() {
  const [at, setAt] = useState<LessonScope | null>(null), btn = useRef<HTMLButtonElement>(null);
  useEffect(() => { const on = (e: Event) => setAt((e as CustomEvent<LessonScope>).detail); addEventListener(LESSON, on); return () => removeEventListener(LESSON, on); }, []);
  useEffect(() => { if (at) btn.current?.focus(); }, [at]);
  if (!at) return null;
  return (
    <div className="i-stub" role="status" onKeyDown={e => { if (e.key === 'Escape') setAt(null); }}>
      <span className="i-stub-kind">Lesson</span>
      <span>{at.kind === 'idea' ? `A lesson on ${at.name}${at.things.length ? `: ${at.things.length} things to be able to do` : ''}.` : `A lesson covering ${at.text}.`} It opens here once lessons are built in.</span>
      <button ref={btn} type="button" className="p-icon-btn" aria-label="Close" onClick={() => setAt(null)}><XMarkIcon /></button>
    </div>
  );
}

/** An idea as a quiet heading with its things under it, each with its mark. count: say how many have a right answer.
 *  An idea with no things (one the memory saved from a conversation) wears its own mark. */
export function IdeaBlock({row, count, lesson}: {row: IdeaRow; count?: boolean; lesson?: LessonScope}) {
  const shown = shownOf(row);
  return (
    <div className="i-idea">
      <p className="i-idea-name">{row.own && !row.things.length && <Mark s={row.own} />}<span>{row.name}</span>
        {count && row.things.length > 0 && <span className="i-idea-count">{shown} of {row.things.length}</span>}
        {lesson && <LessonButton scope={lesson} />}</p>
      <Things row={row} />
    </div>
  );
}

/** An idea's things, each with its mark. gist: for an idea with none, what it says (only in the idea's card: on the map
 *  and the Graph's outline an idea shows its name and its short things, never a paragraph). */
export function Things({row, gist}: {row: IdeaRow; gist?: boolean}) {
  return row.things.length > 0 ? <ul className="i-things">{row.things.map(t => <li key={t.text} className="i-thing" data-mark={t.s.mark}><Mark s={t.s} /><span className="i-thing-text">{t.text}</span>
<Side s={t.s} /></li>)}</ul>
    : gist && row.gist ? <p className="i-idea-gist">{row.gist}</p> : null;
}

/** What rides on a mark, in words at the row's end: a miss comes back tomorrow, a Holding one is due for a check. */
export const Side = ({s}: {s: Standing}) => (s.back ? <span className="i-thing-side">back tomorrow</span> : s.due ? <span className="i-thing-side">due</span> : null);
