import {lazy, memo, Suspense, useEffect, useLayoutEffect, useRef, useState, useMemo} from 'react';
import {Theme} from '@astryxdesign/core/theme';
import {themes, defaultThemeSlug} from '../../../astryx-themes';
import {Answer} from '../../desk/Answer';
import {PlusIcon, XMarkIcon, MinusIcon, DocumentTextIcon, ArrowUpIcon, PaperClipIcon, LinkIcon, TrashIcon, ArrowDownIcon, ArrowPathIcon, ClipboardDocumentIcon, CheckIcon, StopIcon, MicrophoneIcon, ChevronRightIcon, PencilSquareIcon, SpeakerWaveIcon, ChatBubbleBottomCenterTextIcon, ChatBubbleLeftRightIcon, ArrowLeftIcon, EyeSlashIcon, AcademicCapIcon} from '@heroicons/react/24/outline';
import {ago, type TestParts} from './data';
import {useAuthToken} from '@convex-dev/auth/react';
import {useLessonHere} from './lesson/Lesson';
import {useAction, useConvex, useMutation, useQuery} from 'convex/react';
import {drop as dropPane, heldRatio, hide, isSide, leaves, removeLeaf, replaceLeaf, show, split, stalest, MAX_HIDDEN, MAX_SHOWN, type Split, type Tree} from './dock';
import {useImageUpload, usePdfUpload} from '../../lib/upload';
import {imageType, MAX_IMAGES, pasteIsImage, sortFiles} from './images';
import {ArrowTopRightOnSquareIcon} from '@heroicons/react/24/outline';
import {api} from '../../../convex/_generated/api';
import type {Id} from '../../../convex/_generated/dataModel';
import {useAi, mightOpen, type OpenIntent} from '../../lib/ai';
import {useKeys, PROVIDERS} from '../../lib/keys';
import {track as trackEvent} from '../../lib/analytics';
import {Dictate} from '../../ui/Dictate';
import {keptNotes, type Note} from './notes';
import {ACCEPTS, alreadyOpen, learnerAsked, linkTimes, offerKey, pickVideo, saysYes, studyOn, timeInUrl, timeOfLink, tutorOffered, tutorOpens, unaskedOfferBlock} from './offer';
import {boardSource, holdsLine, MIN_STUDIED} from './boardSource';
import {useKeepPapers} from './paperKeep';
import {fmtTime, type Chapter} from '../../../convex/ai/videoAt';
import {LISTEN, pageInUrl, watched, YT_ORIGIN, ytInfo, type Watch} from './watch';
import {takeActions, type Action} from './actions';
import {publicHttps} from '../../../convex/ai/publicHost';
import {exactCommand, helpLines, mapRun, markedAt, menuFor, stepMark, turnOf, type Effort, type Item, type Place, type Scene, type Seat} from './commands';
import {placeOf} from './place';
import {captionsOf, quizNext, saidBetween, step, stopMessage, type Captions, type QuizStage, type Run, type Stop} from './videoTutor';
import {answerParts, isClip, isMade, withoutActions, type Row} from '../../../convex/ai/shownImages';
import {Made} from './Made';
import {Shots} from './Shots';
import {Clip} from './Clip';
import {Marks, jumpToQuote} from './Marks';
import {liveMarks, stampVideo, type Mark} from './markdata';
import {arxivIdOf, arxivPaper} from './arxiv';
import {ReadingPanel, TopicBox, TOPIC_ASK, type ReadingOpen} from './ReadingList';
import {BriefPanel, useBriefCommand} from './Brief';
import {MapButton, MapPanel, useMap} from './MapPanel';
import {mapPageRule, REFUSED, type Turned} from './mapPage';
import {find, firstStep, lineOfSource, noMapProject, stepsUnstarted, subMap, walk, type MapNode} from './map';
import {awaitsBrief, handedIn, linkOf, opensUnasked, severalLinks, unopenedHandIn, type Link} from './links';
import {PostPanel, readHandIn} from './PostPanel';
import {handInNote, handInPane, type HandIn, type Post} from '../../../convex/ai/handIn';
import type {ReadingList} from '../../../convex/ai/reading';
import {MAX_PASSAGE, sourceLine, type Passage} from '../../../convex/ai/passage';
import type {Picked} from './PaperPdf';
import {Boundary, PanelProblem, Trip} from './Boundary';
import {setHoldFallback} from '../../ui/Dictate';
import {Sketch} from './Sketch';
import {CODE_ON} from './codeOn';
import {Web, VSCode, onBrowserNeed, DESKTOP} from './Web';
import {ICONS, branchOf, chosen, forTutor, paperPane, paperSrc, tilesFor, topicOf, typedInto, ytId, type Open, type Option, type Outcome, type Picking, type Tile, type Topic} from './tiles';
import {ChatBox} from './ChatBox';
import {Gathered} from './Gathered';
import {SetupCard} from './SetupCard';
import {AskRecap, AskSet, ChoseLine} from './AskFlow';
import {DockedPrompt} from './Docked';
import {useDismiss} from './useDismiss';
import {Plus} from './Plus';
import {plusList, type PlusId} from './plusList';
import {CheckCard, CheckChip, CheckRows, useCheck, type CheckAsk, type From} from './CheckCard';
import {firstMiss, testArgs, type Plan, type RunItem} from './checks';
import {BANK_KEY, useBank} from './Bank';
import {names, reasked, wantsOnlyAnswer, type BankAct, type Moment, type Offer} from './autoSkills';
import {held, withdrawn, TRIGGERS} from './triggers';
import {askedAbout, sitting} from './sitting';
import {keyed} from './keyed';
import {PIECE_DONE, profile, setVideoPlaying, startLesson, startTest, videoPlaying, type Scope} from './stubs';
import {talkOnOpen, takeTalk} from './talk';
import {goToBoard} from './lesson/store';
import {useDeclines} from './declines';
import {useMakeTest} from './TestsTab';
import {asksForTest} from './madeTest';
import {threadSync} from './threadSync';
import {ownWords} from './ownWords';
import {answerTo, answersMessage, cardsFrom, DONT_KNOW, cardsKept, dockTutorOffer, firstOffer, leftOpen, heldLink, linkOffer, linksOffer, markOf, offerOf, joined, onTheBox, openAsk, partsFor, recap, reopened, skipRest, typedInstead, typedPast, withAnswer, type Ask, type AskAnswer, type AskOption, type Asked, type Chose, type Docked, type LeftOpen, type RecapPart, type TutorOffer} from './asks';
import {glide as glideIn} from './glide';
import {deleteQuestion, lostMessages, putBack, type Gone} from './panelDelete';
import type {BuildAsk} from './gather';
import type {Stored, View} from './inkspace';
import type {DrawRequest} from './sketchScene';

export type Kind = 'chat' | 'video' | 'sketch' | 'doc' | 'code' | 'web' | 'vscode' | 'reading' | 'brief' | 'post' | 'map';
/** A test being asked for on this whiteboard: the question (Make the test or Not now), then its progress. It belongs to the
 *  whiteboard, never to one chat. from: the paper panel it is about, when a paper's pages were asked for; with none it is
 *  on the whole whiteboard (boardSource.ts). first/last: the pages wanted; pages: how many the paper has. */
export type TestAsk = {from?: number; title: string; first: number; last: number; pages?: number; focus?: string; count?: number; mode?: 'easy' | 'normal';
  state: 'ask' | 'reading' | 'writing' | 'done' | 'failed'; note?: string; made?: {id: string; title: string};
  /** put away while it is read or written: it is still written (and no second one is started), and comes back only to say it failed */
  hidden?: boolean};
const NO_MARKS: Mark[] = [];
export type Pane = {id: number; kind: Kind | null; src?: string; title?: string; tabs?: {src: string; title?: string}[]; tab?: number; msgs?: Msg[]; asked?: string; under?: number; first?: string; pdf?: string; ink?: string; inkAt?: {x: number; y: number}; strokes?: Stored[]; view?: View; notes?: Note[]; marks?: Mark[]; scene?: string; typed?: {id: string; text: string}[]; draw?: DrawRequest[]; panelId?: string; at?: number; chapters?: Chapter[];
  /** a page whose site refuses a frame (convex/ai/handIn.ts pageOf): the panel says so and links out */
  noFrame?: boolean;
  /** a video: tutor mode is on (videoTutor.ts) */
  tutor?: boolean;
  /** a video or a paper: where the learner is in it (the second playing, the page in view) and the seconds they have spent with it (watch.ts) */
  now?: number; spent?: number; effort?: Effort; cleared?: number; file?: string; read?: boolean;
  /** a Code panel that is this channel's code step (CodeStep.tsx), not a folder on the Mac */
  step?: boolean;
  /** a chat: the cards his own acts raised and he has not answered (asks.ts cardsKept), so a reload finds them on the box */
  cards?: Docked[];
  /** a reading list panel: the topic and what it turned up (ReadingList.tsx) */
  reading?: ReadingList;
  /** a post on X handed in as a source (PostPanel.tsx): its author and words; src is its address */
  post?: Post};  // content lives on the pane, so leaving the whiteboard keeps it
type Rect = {x: number; y: number; w: number; h: number};  // fractions of the board
export type BoardState = {panes: Pane[]; tree: Tree};
type Zone = 'swap' | 'left' | 'right' | 'top' | 'bottom';

type Layout = {id: string; label: string; rects: [number, number, number, number][]; tree: (ids: number[]) => Tree};
const S = (dir: Split['dir'], ratio: number, a: Tree, b: Tree): Split => ({dir, ratio, a, b});
const LAYOUTS: Record<number, Layout[]> = {
  1: [{id: '1', label: 'One panel', rects: [[0, 0, 20, 16]], tree: ([a]) => a}],
  2: [{id: '2c', label: 'Side by side', rects: [[0, 0, 10, 16], [10, 0, 10, 16]], tree: ([a, b]) => S('row', .5, a, b)},
      {id: '2r', label: 'Stacked', rects: [[0, 0, 20, 8], [0, 8, 20, 8]], tree: ([a, b]) => S('col', .5, a, b)}],
  3: [{id: '3c', label: 'Three columns', rects: [[0, 0, 6.67, 16], [6.67, 0, 6.67, 16], [13.33, 0, 6.67, 16]], tree: ([a, b, c]) => S('row', 1 / 3, a, S('row', .5, b, c))},
      {id: '3l', label: 'One big, two stacked', rects: [[0, 0, 12, 16], [12, 0, 8, 8], [12, 8, 8, 8]], tree: ([a, b, c]) => S('row', .6, a, S('col', .5, b, c))},
      {id: '3t', label: 'One wide, two below', rects: [[0, 0, 20, 9], [0, 9, 10, 7], [10, 9, 10, 7]], tree: ([a, b, c]) => S('col', .56, a, S('row', .5, b, c))}],
  4: [{id: '4g', label: 'Two by two', rects: [[0, 0, 10, 8], [10, 0, 10, 8], [0, 8, 10, 8], [10, 8, 10, 8]], tree: ([a, b, c, d]) => S('col', .5, S('row', .5, a, b), S('row', .5, c, d))},
      {id: '4l', label: 'One big, three stacked', rects: [[0, 0, 12, 16], [12, 0, 8, 5.33], [12, 5.33, 8, 5.33], [12, 10.67, 8, 5.33]], tree: ([a, b, c, d]) => S('row', .6, a, S('col', 1 / 3, b, S('col', .5, c, d)))}],
};
const arrange = (panes: Pane[], l: Layout): BoardState => {
  return {panes, tree: l.tree(panes.map(p => p.id))};
};
/** A picture on its way to a chat's next message: detail {pane: the chat's id, files}. */
const ATTACH = 'pg:attach';
let nextId = Date.now();  // pane ids stay unique across reloads, now that whiteboards are saved
// a whiteboard whose chat makes a test, or one inside a test, starts as one chat (App.tsx BoardHost)
export const BLANK: BoardState = arrange([{id: nextId++, kind: 'chat'}], LAYOUTS[1][0]);

type Gutter = {path: string; dir: Split['dir']; box: Rect; at: number};
// px is the board's size, so a split can hold both its sides at their minimum (dock.ts); unknown (0) leaves ratios as stored
function layoutTree(t: Tree, box: Rect, px: {w: number; h: number}, path = '', rects: Record<number, Rect> = {}, gutters: Gutter[] = []) {
  if (typeof t === 'number') { rects[t] = box; return {rects, gutters}; }
  const {x, y, w, h} = box, r = heldRatio(t, t.dir === 'row' ? w * px.w : h * px.h);
  const [A, B] = t.dir === 'row' ? [{x, y, w: w * r, h}, {x: x + w * r, y, w: w * (1 - r), h}] : [{x, y, w, h: h * r}, {x, y: y + h * r, w, h: h * (1 - r)}];
  gutters.push({path, dir: t.dir, box, at: t.dir === 'row' ? x + w * r : y + h * r});
  layoutTree(t.a, A, px, path + 'a', rects, gutters); layoutTree(t.b, B, px, path + 'b', rects, gutters);
  return {rects, gutters};
}
const swapLeaves = (t: Tree, a: number, b: number): Tree => typeof t === 'number' ? (t === a ? b : t === b ? a : t) : {...t, a: swapLeaves(t.a, a, b), b: swapLeaves(t.b, a, b)};
const setRatio = (t: Tree, path: string, r: number): Tree => typeof t === 'number' ? t
  : path === '' ? {...t, ratio: r} : {...t, [path[0]]: setRatio(t[path[0] as 'a' | 'b'], path.slice(1), r)};
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// a panel opened from chat or from a reading list sizes the board by content: a reading list keeps a column on the left
// (what is opened from it goes to its right, so the next item is one click away), chats keep a readable column on the
// right, a video gets 16:9 by its column's width, a sketch or document takes the height left. w and h are the board's pixels.
const CHAT_MIN_W = 380, LIST_MIN_W = 320, PANE_HEAD_H = 40;
function fitTree(panes: Pane[], w: number, h: number): Tree {
  const stack = (ps: Pane[], colW: number, colH: number): Tree => {
    if (ps.length === 1) return ps[0].id;
    const [first, ...more] = ps;
    const share = first.kind === 'video' ? clamp((colW * 9 / 16 + PANE_HEAD_H) / colH, .35, .65) : 1 / ps.length;
    return S('col', share, first.id, stack(more, colW, colH * (1 - share)));
  };
  const beside = (ps: Pane[], colW: number): Tree => {
    const chats = ps.filter(p => p.kind === 'chat'), rest = ps.filter(p => p.kind !== 'chat').sort((a, b) => +(b.kind === 'video') - +(a.kind === 'video'));
    if (!chats.length || !rest.length) return stack(chats.length ? chats : rest, colW, h);
    const chatShare = clamp(Math.max(CHAT_MIN_W, colW * .32) / colW, .25, .5);
    return S('row', 1 - chatShare, stack(rest, colW * (1 - chatShare), h), stack(chats, colW * chatShare, h));
  };
  const lists = panes.filter(p => p.kind === 'reading'), others = panes.filter(p => p.kind !== 'reading');
  if (!lists.length || !others.length) return beside(panes, w);
  const listShare = clamp(Math.max(LIST_MIN_W, w * .28) / w, .2, .4);
  return S('row', listShare, stack(lists, w * listShare, h), beside(others, w * (1 - listShare)));
}

function track(onMove: (e: PointerEvent) => void, onUp?: (e: PointerEvent) => void) {
  const up = (e: PointerEvent) => { removeEventListener('pointermove', onMove); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); document.body.classList.remove('p-dragging'); onUp?.(e); };
  addEventListener('pointermove', onMove); addEventListener('pointerup', up); addEventListener('pointercancel', up); document.body.classList.add('p-dragging');
}

function Glyph({l}: {l: Layout}) {
  return (
    <svg viewBox="-1 -1 22 18" width="26" height="21" aria-hidden="true">
      {l.rects.map(([x, y, w, h], i) => <rect key={i} x={x + 0.75} y={y + 0.75} width={w - 1.5} height={h - 1.5} rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.4" />)}
    </svg>
  );
}

function AddPanel({n, onPick, onGrab, pulled, what = 'panel'}: {n: number; what?: 'panel' | 'chat'; onPick: (l: Layout) => void; onGrab: (e: React.PointerEvent, taken: () => void, hint?: boolean) => void; pulled: {current: boolean}}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  return (
    <div className="p-pop-anchor" ref={ref}>
      <button className="p-icon-btn" aria-label={`Add a ${what}`} data-tip={`Add a ${what} (or drag onto an edge)`} data-tour="panel-add" aria-expanded={open} onPointerDown={e => onGrab(e, () => setOpen(false), false)} onClick={() => { if (!pulled.current) setOpen(!open); }}><PlusIcon /></button>
      {open && (
        <div className="p-pop p-layouts" role="group" aria-label={`Layouts with ${n + 1} panels`} data-tour="panel-layouts">
          <span className="p-layout-n" aria-hidden="true">{n + 1}</span>
          {LAYOUTS[n + 1].map(l => <button key={l.id} className="p-glyph-btn" aria-label={l.label} data-tip={l.label} onClick={() => { setOpen(false); onPick(l); }}><Glyph l={l} /></button>)}
          <button className="p-glyph-btn p-glyph-drag" aria-label="Drag a new panel onto the whiteboard" data-tip="Drag onto any panel's edge to put a new panel there" onPointerDown={e => onGrab(e, () => setOpen(false))}><PlusIcon /></button>
        </div>
      )}
    </div>
  );
}

// Where a new chat should go, asked before it is made: every layout the board could take with one more panel, each drawn with
// its places as buttons. Pressing a place picks that layout with the new chat in that place; the other panels keep their order.
function PlacePicker({n, onPick, onCancel, onGrab}: {n: number; onPick: (l: Layout, at: number) => void; onCancel: () => void; onGrab: (e: React.PointerEvent) => void}) {
  const ref = useDismiss(true, onCancel);
  useEffect(() => { ref.current?.querySelector<HTMLElement>('button')?.focus(); }, []);
  return (
    <div className="p-pop p-place" ref={ref} role="dialog" aria-label="Where should the new chat go?">
      <p className="p-place-q">Where should the new chat go?</p>
      <div className="p-place-row">
        {LAYOUTS[n + 1].map(l => <div key={l.id} className="p-place-layout" role="group" aria-label={l.label}>
          <div className="p-place-map">
            {l.rects.map(([x, y, w, h], i) => <button key={i} type="button" className="p-place-slot" aria-label={`${l.label}: place ${i + 1} of ${l.rects.length}`} data-tip="Put the new chat here"
              style={{left: `${x * 5}%`, top: `${y * 6.25}%`, width: `${w * 5}%`, height: `${h * 6.25}%`}} onClick={() => onPick(l, i)} />)}
          </div>
          <span className="p-place-name">{l.label}</span>
        </div>)}
        <div className="p-place-layout">
          <button type="button" className="p-place-drag" aria-label="Drag the new chat onto the whiteboard" data-tip="Drag onto any panel's edge to put the new chat there" onPointerDown={onGrab}><PlusIcon /></button>
          <span className="p-place-name">Drag it in</span>
        </div>
      </div>
      <button type="button" className="p-btn p-btn-sm" onClick={onCancel}>Cancel</button>
    </div>
  );
}

const TILES = tilesFor({local: CODE_ON, desktop: DESKTOP});

// Every time the second step's motion takes, in milliseconds. proto.css reads them as variables off .p-empty.
const STEP_MS = {travel: 280, back: 200, fade: 140, wait: 110, stagger: 40, option: 220, leave: 120};
const STEP_VARS = Object.fromEntries(Object.entries(STEP_MS).map(([k, ms]) => [`--step-${k}`, `${ms}ms`]));
const TILE_H = 88, STEP_GAP = 12, STEP_PAD = 12;  // the tile's height, the space under it once it has travelled, and the least space around the step

type Pic = {key: string; url: string; id?: string; src?: string};
/** Images waiting on a chat box: shown at once from the file itself, sendable once stored (id). */
function usePics(onErr: (why: string) => void) {
  const image = useImageUpload();
  const [pics, setPics] = useState<Pic[]>([]);
  const picsRef = useRef(pics); picsRef.current = pics;
  const removed = useRef(new Set<string>());  // taken off while their upload was still finishing
  const gone = useRef(false);
  const releaseImage = useMutation(api.files.releaseImage);
  const release = (id: string) => void releaseImage({storageId: id as Id<'_storage'>}).catch(() => undefined);  // an unsent picture is not kept in storage
  const drop = (key: string) => {
    const p = picsRef.current.find(x => x.key === key);
    if (!p) return;
    URL.revokeObjectURL(p.url);
    if (p.id) release(p.id); else removed.current.add(key);
    setPics(ps => ps.filter(x => x.key !== key));
  };
  const add = (files: File[]) => {
    for (const f of files) {
      const key = newId();
      setPics(ps => [...ps, {key, url: URL.createObjectURL(f)}]);
      image(f).then(r => {
        // removed (or the box closed) before it finished: nothing is shown for it, and what did get stored is given back
        if (removed.current.delete(key) || gone.current) { if (!('error' in r)) release(r.id); return; }
        if ('error' in r) { drop(key); removed.current.delete(key); onErr(r.error); } else setPics(ps => ps.map(p => p.key === key ? {...p, ...r} : p));
      });
    }
  };
  // a box closed with pictures still waiting: their previews are freed and the stored ones given back
  useEffect(() => { gone.current = false; return () => { gone.current = true; for (const p of picsRef.current) { URL.revokeObjectURL(p.url); if (p.id) release(p.id); } }; }, []);
  /** They went out on a message, which keeps the stored ones: only the previews are freed. */
  const sent = () => { for (const p of picsRef.current) URL.revokeObjectURL(p.url); picsRef.current = []; setPics([]); };
  return {pics, add, drop, sent};
}
const storedPics = (pics: Pic[]) => pics.flatMap(p => (p.id && p.src ? [{id: p.id, src: p.src}] : []));

function Pics({pics, onDrop}: {pics: Pic[]; onDrop: (key: string) => void}) {
  if (!pics.length) return null;
  return <ul className="p-pics" aria-label="Images in this message">
    {pics.map(p => <li key={p.key} className="p-pic" data-busy={!p.id || undefined}>
      <img src={p.src ?? p.url} alt="Image to send" />
      <button type="button" className="p-pic-x" aria-label="Remove image" data-tip="Remove" onClick={() => onDrop(p.key)}><XMarkIcon /></button>
    </li>)}
  </ul>;
}

/** The plus in a chat box, and its menu. */
function Attach({onFiles, onTest}: {onFiles: (files: File[]) => void; onTest?: () => void}) {
  const [menu, setMenu] = useState(false);
  const ref = useDismiss(menu, () => setMenu(false));
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div className="p-pop-anchor p-attach" ref={ref}>
      <button type="button" className="p-icon-btn" aria-label="Attach a file" data-tip="Attach a paper or an image" aria-expanded={menu} onClick={() => setMenu(!menu)}><PlusIcon /></button>
      {menu && (
        <div className="p-pop p-menu" role="group" aria-label="Attach">
          <button type="button" className="p-menu-item" onClick={() => fileRef.current?.click()}><PaperClipIcon /><span>Upload from this Mac…</span></button>
          {onTest && <button type="button" className="p-menu-item" onClick={() => { setMenu(false); onTest(); }}><AcademicCapIcon /><span>Test me</span></button>}
        </div>
      )}
      <input ref={fileRef} type="file" accept="application/pdf,image/png,image/jpeg,image/webp,image/gif" multiple hidden onChange={e => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; setMenu(false); if (fs.length) onFiles(fs); }} />
    </div>
  );
}
const handing = new Set<string>();  // the messages whose hand-in is being read right now, in any chat on this page
const NOT_TAKEN = 'Only images (PNG, JPEG, WebP, GIF) and PDFs can be added here.';
const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

/** A new panel asks what it holds. A tile that branches travels up out of the row while the others fade, and its options
 *  come out under it in one row, with the chat box below: pick one, ask for it in words, or paste its address. */
export function Empty({onPick, onAsk, onTopic, topic, tiles = TILES, start}: {onPick: (o: Open) => void; onAsk: (a: First & {picking: Picking}) => void;
  /** the tile already pressed (under a new whiteboard's chat): the panel opens on that tile's options */
  start?: string;
  /** on a whiteboard with nothing on it yet: what is typed above the tiles opens the whiteboard's main chat on those words */
  onTopic?: (topic: string) => void;
  /** what this whiteboard is about, read when an option leaves the choosing to the tutor */
  topic?: () => Topic; tiles?: Tile[]}) {
  const [open, setOpen] = useState(true);  // outside click folds it to the + seed
  const [step, setStep] = useState<Tile | null>(() => tiles.find(t => t.id === start && branchOf(t)) ?? null);  // the tile whose options are mounted: it outlives `out` by the trip home
  const [out, setOut] = useState(false);
  const [fresh, setFresh] = useState(!step);  // the tiles arrive once; coming back from a step, they are already there
  const [text, setText] = useState('');
  const [graph, setGraph] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const {pics, add: addPics, drop: dropPic, sent: picsSent} = usePics(setErr);
  const [box, setBox] = useState({w: 0, h: 0}), [colH, setColH] = useState(0);
  const stage = useRef<HTMLDivElement>(null), tray = useRef<HTMLDivElement>(null), col = useRef<HTMLDivElement>(null), fileRef = useRef<HTMLInputElement>(null), inputRef = useRef<HTMLTextAreaElement>(null);
  const tileEls = useRef(new Map<string, HTMLButtonElement>());
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pdf = usePdfUpload();

  useLayoutEffect(() => {
    const s = stage.current!;
    const ro = new ResizeObserver(() => setBox({w: s.clientWidth, h: s.clientHeight}));
    ro.observe(s);
    return () => ro.disconnect();
  }, []);
  // the options mount closed and are measured, then open before the next paint, so every piece has a state to move from
  useLayoutEffect(() => {
    const c = col.current;
    if (!step || !c) return;
    const ro = new ResizeObserver(() => setColH(c.offsetHeight));
    ro.observe(c);
    setColH(c.offsetHeight);
    setOut(true);
    return () => ro.disconnect();
  }, [step]);
  useEffect(() => () => clearTimeout(leaving.current), []);
  // asking is one keystroke away as soon as the options are out
  useEffect(() => { if (out) inputRef.current?.focus({preventScroll: true}); }, [out]);

  const choose = (t: Tile) => { clearTimeout(leaving.current); setFresh(false); setErr(null); if (step?.id === t.id) setOut(true); else { setText(''); setStep(t); } };
  const back = () => {
    if (!out || !step) return;
    setOut(false);
    tileEls.current.get(step.id)?.focus();
    leaving.current = setTimeout(() => setStep(null), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : Math.max(STEP_MS.back, STEP_MS.leave) + 60);
  };
  const fold = () => { clearTimeout(leaving.current); setOpen(false); setOut(false); setStep(null); };
  const backRef = useRef(back), foldRef = useRef(fold); backRef.current = back; foldRef.current = fold;
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!stage.current?.contains(e.target as Node)) foldRef.current(); };
    // Escape pressed in this panel, or with nothing focused: out of the step first, then down to the seed. Pressed in another panel it is theirs
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || !(stage.current?.contains(e.target as Node) || e.target === document.body)) return;
      if (stage.current?.querySelector('.p-attach [aria-expanded=true]')) return;  // the plus menu is open: this Escape closes that, and only that
      if (stage.current?.querySelector('.p-step')?.hasAttribute('inert') === false) backRef.current(); else foldRef.current();
    };
    document.addEventListener('mousedown', onDown); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const branch = step && branchOf(step);
  const run = (o: Outcome | null) => {
    if (!o) return;
    if ('open' in o) return onPick(o.open);
    if (!('ask' in o)) return fileRef.current?.click();
    // what the chat box held goes with the question: its pictures, and Graph when it was on
    const images = storedPics(pics);
    picsSent();
    onAsk({...o.ask, ...(images.length && {images}), ...(graph && {graph: true as const})});
  };
  const waiting = pics.some(p => !p.id);  // a picture still uploading holds the question, as it does in a chat
  const pick = (o: Option) => { if (!waiting) run(chosen(step!, o, text, topic?.())); };
  const send = () => { if (!waiting) run(typedInto(step!, text, pics.length > 0)); };
  const openPdf = async (f: File) => {
    setErr(null);
    const r = await pdf(f);
    if ('error' in r) setErr(r.error); else onPick({kind: 'doc', ...r});
  };
  // the plus, a paste or a drop: images wait on the question, a PDF opens in the reader
  const take = (files: File[]) => {
    const {images, over, others} = sortFiles(files, pics.length);
    setErr(over ? `Up to ${MAX_IMAGES} images per message.` : null);
    if (images.length) { addPics(images); inputRef.current?.focus(); }
    const other = others[0];
    if (other && isPdf(other)) void openPdf(other);
    else if (other) setErr(NOT_TAKEN);
  };

  // where the tile comes to rest: over the options and the chat box, the three of them centred in the panel
  const scale = Math.min(1, Math.max(.8, (box.h - colH - STEP_GAP - 2 * STEP_PAD) / TILE_H));
  // a panel too short for the tile over its options: the tile steps aside (Back stays), and what still does not fit scrolls
  const tight = !!step && box.h > 0 && TILE_H * scale + STEP_GAP + colH + 2 * STEP_PAD > box.h;
  const heroH = tight ? 0 : TILE_H * scale + STEP_GAP, top = Math.max(STEP_PAD, (box.h - heroH - colH) / 2);
  const el = step && tileEls.current.get(step.id), tr = tray.current;
  const dx = el && tr ? box.w / 2 - (tr.offsetLeft + el.offsetLeft + el.offsetWidth / 2) : 0, dy = el && tr ? top - (tr.offsetTop + el.offsetTop) : 0;
  const vars = {...STEP_VARS, '--dx': `${dx}px`, '--dy': `${dy}px`, '--hs': scale} as React.CSSProperties;

  return (
    <div className="p-empty" ref={stage} data-out={out || undefined} data-tight={tight || undefined} style={vars}>
      <div className={onTopic ? 'p-start' : 'p-start-none'}>
      {onTopic && <div className="p-start-topic" inert={out}><TopicBox heading autoFocus tutor onTopic={onTopic} /></div>}
      {!open
        ? <div className="p-seed-wrap"><button className="p-seed" aria-label="Add something to this panel" onClick={() => setOpen(true)}><span><PlusIcon /></span></button><p className="p-muted">Add a chat, a video or paper, a document, code or a sketch</p></div>
        : <div className="p-tiles" ref={tray} role="group" aria-label="Add to this panel" data-fresh={fresh || undefined}>
            {tiles.map((t, i) => { const hero = step?.id === t.id, branches = !!branchOf(t); return (
              <button key={t.id} type="button" className="p-tile" ref={n => { if (n) tileEls.current.set(t.id, n); }} style={{'--i': i} as React.CSSProperties} autoFocus={i === 0 && !onTopic} data-tour={`panel-${t.id}`}
                data-hero={hero || undefined} data-tip={out ? (hero ? 'Back to all panels' : undefined) : t.hint} disabled={out && !hero} aria-expanded={branches ? hero && out : undefined}
                onClick={() => (hero && out ? back() : branches ? choose(t) : onPick(t.open as Open))}><t.Icon /><span>{t.label}</span></button>
            ); })}
          </div>}
      </div>
      {open && step && branch && <div className="p-step" inert={!out}>
        <button type="button" className="p-icon-btn p-step-back" aria-label="Back to all panels" data-tip="Back (Esc)" onClick={back}><ArrowLeftIcon /></button>
        <div className="p-step-col" ref={col} role="group" aria-label={step.label} style={{top: top + heroH, ...(tight && {maxHeight: box.h - 2 * STEP_PAD})}}>
          <div className="p-opts">
            {branch.options.map((o, n) => <button key={o.id} type="button" className="p-opt p-step-in" style={{'--i': n} as React.CSSProperties} aria-disabled={!!o.off || undefined} aria-description={o.off ?? o.hint} data-tip={o.off ?? o.hint} onClick={() => pick(o)}><o.Icon /><span>{o.label}</span></button>)}
          </div>
          <div className="p-step-in p-step-ask" style={{'--i': branch.options.length} as React.CSSProperties}>
            <ChatBox text={text} onText={setText} onSend={send} canSend={(!!text.trim() || pics.length > 0) && !waiting} inputRef={inputRef} placeholder={`Or just ask: ${branch.example}`}
              graph={{on: graph, set: setGraph}} attach={<Attach onFiles={take} />} within={<Pics pics={pics} onDrop={key => { dropPic(key); inputRef.current?.focus(); }} />}
              input={{'aria-label': `Ask for a ${step.label.toLowerCase()}, or paste a link`, onPaste: e => {
                const fs = [...e.clipboardData.files].filter(f => imageType(f));
                if (pasteIsImage(fs.length, [...e.clipboardData.types], e.clipboardData.getData('text/plain'))) { e.preventDefault(); return take(fs); }
                // an address pasted into the empty box opens as its panel at once, the way the tutor would have been asked to
                const got = text.trim() || pics.length ? null : typedInto(step, e.clipboardData.getData('text/plain'));
                if (got && 'open' in got) { e.preventDefault(); run(got); }
              }}} />
          </div>
          {err && <p className="p-err" role="alert">{err}</p>}
        </div>
        <input ref={fileRef} type="file" accept="application/pdf" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void openPdf(f); }} />
      </div>}
    </div>
  );
}

function Composer({value, set, onSend, placeholder, label, icon, children}: {value: string; set: (s: string) => void; onSend: () => void; placeholder: string; label: string; icon?: React.ReactNode; children?: React.ReactNode}) {
  return (
    <form className="p-composer" onSubmit={e => { e.preventDefault(); if (value.trim()) onSend(); }}>
      {children}{icon && <span className="p-composer-ic" aria-hidden="true">{icon}</span>}
      <textarea rows={1} value={value} onChange={e => set(e.target.value)} placeholder={placeholder} aria-label={label}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (value.trim()) onSend(); } }} />
      <button type="submit" className="p-send" aria-label="Send" disabled={!value.trim()}><ArrowUpIcon /></button>
    </form>
  );
}

// the chat names a goal when the thread is turning into a subject; the whiteboard offers to start it
const IDEA = /^Subject idea:\s*(.+)$/im;
export const subjectIdea = (b: BoardState) => {
  for (const p of b.panes) for (const m of [...(p.msgs ?? [])].reverse()) { const x = m.who === 'ai' && m.text.match(IDEA); if (x) return m.idea === 'no' ? null : x[1].trim(); }
  return null;
};
export const firstAsk = (b: BoardState) => ownWords(b.panes.flatMap(p => p.msgs ?? []));  // the learner's own words (ownWords.ts)

export type Msg = {id?: string; who: 'me' | 'ai'; text: string; at?: number; file?: {title: string; src: string}; images?: {id: string; src: string}[]; quote?: Passage; picking?: Picking; error?: boolean; stopped?: boolean; idea?: 'no'; hidden?: boolean;
  /** on rows stored before offers moved to the chat box: the old "Open this file?" card. Never drawn, never sent */
  ask?: boolean;
  /** a set of questions and their answers (asks.ts): the open one sits on the chat box, the thread keeps the answers. Never sent as text */
  asked?: Asked;
  /** the tutor's offer (its offer_learner call), kept in the thread so a reload does not lose it. It is drawn on the chat
   *  box while it is the newest thing in the thread, and nowhere once he has written past it. Never sent */
  offered?: TutorOffer;
  /** an offer he took, as the one quiet line it leaves (asks.ts Chose). Never sent */
  chose?: Chose;
  /** a check (checks.ts): which ideas it asks and in which form. Its questions and answers are read from the server. Never sent */
  check?: Plan;
  /** written by the app for the tutor (the answers to a set of questions): sent, never drawn as a bubble */
  quiet?: boolean;
  /** the address the app sent to open a line of the map: quiet, and opened as that line's source (not handed in by the learner) */
  line?: boolean;
  /** typed while a question stood open: the tutor is told which (asks.ts typedInstead) */
  open?: LeftOpen;
  /** the link this message handed in as a source, and what was read of it: the tutor is told (convex/ai/handIn.ts handInNote) */
  handed?: HandIn};
/** A question a chat is opened on. picking: asked from a new panel's tile, which the tutor is told (tiles.ts forTutor).
 *  images and graph: what the tile's chat box held when it was sent. */
export type First = {text: string; picking?: Picking; images?: {id: string; src: string}[]; graph?: true;
  /** rows that go into the thread ahead of it: the questions a new test asked before its chat existed */
  before?: Msg[]; quiet?: true; open?: LeftOpen;
  /** his own choice on a card, sent as his message: a link in it is not looked up or asked about first */
  plain?: true;
  /** a line of the map's own source, sent by the app: opened like a handed-in link, and never shown as the learner's message */
  line?: true;
  /** sent into a chat that already holds a conversation (a rough line of the map pressed: it is worked out in the planning chat) */
  into?: true};
/** What a chat opens on. A new test's: the questions asked on the New test screen with their answers, and what the
 *  learner typed instead of answering, if they did. One opened from the Graph page (graphActs.ts): the line the learner
 *  is shown as having said, and what the tutor reads with it (the ideas themselves), which is sent and not drawn. */
/** send: a first message sent as the chat mounts, as if the learner had typed it. A channel opened from a line of the
 *  Map with a source hands its address in this way, so the source opens beside the chat and the tutor briefs it (the
 *  same path as a link the learner pastes); the home page's box sends what the learner typed there. */
/** tell alone: a first message only the tutor reads (a channel opened for a map line with no source, a new project), so
 *  the chat opens on the tutor's answer */
/** An answer still streaming, by the chat panel it is for: a chat left mid-answer and opened again shows it from here. */
type Flight = {text: string; tell: Set<() => void>; stop: () => void};
const inFlight = new Map<string, Flight>();
// what the tutor reads as the learner's words when a line of the map was pressed (its address is in the note above them)
const LINE_OPENED = 'I opened this line from my map.';
/** How long a chat opened again waits for an answer that was asked for before the page was reloaded. */
const ANSWER_WAIT_MS = 5 * 60_000;
/** The tutor in this chat panel started (or finished) rewriting the map: the whiteboard holding that chat shows it on its Map panel. */
const mapWriting = (panelId: string | undefined, on: boolean) => { if (panelId) dispatchEvent(new CustomEvent('pg:map-writing', {detail: {panelId, on}})); };

export type Opening = {asked: Asked; typed?: string} | {say: string; tell: string} | {send: string; into?: true; line?: true} | {tell: string; into?: true};

// the shell's own dark/light switch, so the markdown (an Astryx component) themes with it
function useShellTheme() {
  const read = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark') as 'light' | 'dark';
  const [t, setT] = useState(read);
  useEffect(() => { const o = new MutationObserver(() => setT(read())); o.observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']}); return () => o.disconnect(); }, []);
  return t;
}

const dash = (s: string) => s.replace(/[ \t]*—[ \t]*/g, ', ');

// the tutor opens each answer with <plan>one line on its approach, then "- " steps</plan>; the line shows while it works, then folds above the answer.
// A plan whose closing tag never came (a slip, or Stop) ends at its first line that is not a step, so the answer is never swallowed.
const planOf = (t: string) => {
  const s = t.trimStart();
  if ('<plan>'.startsWith(s)) return {line: '', steps: [] as string[], body: '', open: true};
  if (!s.startsWith('<plan>')) return {line: '', steps: [] as string[], body: t, open: false};
  const close = s.indexOf('</plan>');
  let inner = s.slice(6, close < 0 ? undefined : close);
  if (close < 0) { const k = inner.lastIndexOf('<'); if (k >= 0 && '</plan>'.startsWith(inner.slice(k))) inner = inner.slice(0, k); }
  const lines = inner.split('\n');
  let line = '', k = 0;
  const steps: string[] = [];
  for (; k < lines.length; k++) {
    const l = lines[k].trim();
    if (!l) continue;
    if (!line) line = l;
    else if (/^[-*](\s|$)/.test(l)) steps.push(l.replace(/^[-*]\s*/, ''));
    else break;
  }
  const ended = close >= 0 || k < lines.length;
  const body = close >= 0 ? s.slice(close + 7) : lines.slice(k).join('\n');
  return {line: dash(line), steps: steps.filter(Boolean).map(dash), body, open: !ended};
};

function PlanLine({text, open, flip}: {text: string; open: boolean; flip: () => void}) {
  const p = planOf(text);
  if (!p.line) return null;
  return <div className="p-plan-line">
    <button type="button" aria-expanded={open} disabled={!p.steps.length} onClick={flip}><span>{p.line}</span>{p.steps.length > 0 && <ChevronRightIcon aria-hidden="true" />}</button>
    {open && <ul>{p.steps.map((s, i) => <li key={i}>{s}</li>)}</ul>}
  </div>;
}

// your message: "> " lines from "Ask about this" show as a quote, not as raw markdown
// words quoted from an answer are a button: pressing it goes back to where they were said
const meText = (t: string, jump?: (quote: string) => void) => t.split(/((?:^> .*(?:\n|$))+)/m).filter(Boolean).map((p, i) => { const q = p.replace(/^> /gm, '').trim(); return p.startsWith('> ')
  ? jump ? <button key={i} type="button" className="p-me-quote" data-tip="Go to where this was said" onClick={() => jump(q)}>{q}</button> : <span key={i} className="p-me-quote">{q}</span> : p.replace(/^\n+/, ''); });

// the passage a message was about: quoted above the learner's words with where it is from; a long one folds to three lines
function Quoted({q}: {q: Passage}) {
  const [open, setOpen] = useState(false);
  const long = q.text.length > 260;
  return <blockquote className="p-me-passage">
    <cite>{sourceLine(q)}{q.trimmed ? ' (shortened)' : ''}</cite>
    <p data-fold={long && !open || undefined}>{q.text}</p>
    {long && <button type="button" className="p-me-passage-more" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? 'Show less' : 'Show all'}</button>}
  </blockquote>;
}

const MemoAnswer = memo(Answer);  // a finished answer re-renders only when its text changes, not on every streamed piece

// what the reader sees: no plan block, no subject-idea line (the card shows it), no em dashes, and mid-stream no half-written "Subject id…"
const curly = (t: string) => t.split(/(```[\s\S]*?(?:```|$)|`[^`]*`|\$\$[\s\S]*?\$\$|\$[^$\n]*\$)/).map((p, i) => i % 2 ? p
  : p.replace(/(^|[\s([{*_])"(?=\S)/g, '$1\u201c').replace(/"/g, '\u201d').replace(/([A-Za-z0-9])'([A-Za-z])/g, '$1\u2019$2').replace(/(^|[\s([{*_])'(?=\S)/g, '$1\u2018').replace(/'/g, '\u2019')).join('');
const shown = (t: string, streaming = false) => {
  let s = curly(dash(planOf(withoutActions(t)).body.replace(IDEA, '')));
  const last = s.slice(s.lastIndexOf('\n') + 1).trim();
  if (streaming && last.length >= 3 && 'Subject idea:'.startsWith(last.slice(0, 13))) s = s.slice(0, s.lastIndexOf('\n') + 1);
  return s.trim();
};

const madeCount = (t: string) => (t.match(/"do":"show_made"/g) ?? []).length;
// the answer as it is laid out: its text in stretches, with the image rows the tutor showed between them
const partsOf = (t: string, streaming = false): (string | Row)[] =>
  answerParts(planOf(t).body).flatMap((p): (string | Row)[] => { if (typeof p !== 'string') return [p]; const s = shown(p, streaming); return s ? [s] : []; });

const lastWhere = (ms: Msg[], f: (m: Msg) => boolean) => { for (let i = ms.length - 1; i >= 0; i--) if (f(ms[i])) return i; return -1; };

// the composer glides from the middle to the bottom on the first send; later sends change nothing that needs a transition
const glide = (f: () => void) => glideIn(f, document, matchMedia('(prefers-reduced-motion: reduce)').matches);

// seconds since the question went out, so a model that reasons before its first word does not look frozen
function Elapsed() {
  const [s, setS] = useState(0);
  useEffect(() => { const t0 = Date.now(); const t = setInterval(() => setS(Math.floor((Date.now() - t0) / 1000)), 1000); return () => clearInterval(t); }, []);
  return s ? <span className="p-think-s" aria-hidden="true">{s}s</span> : null;
}

/** The answer's words stopped arriving but the turn is not over: the tutor is writing a card or calling a tool that sends
 *  no status line. The same working line as before the first word, so a pause never reads as a stall. */
function StillWorking({text}: {text: string}) {
  const [on, setOn] = useState(false);
  useEffect(() => { setOn(false); const t = setTimeout(() => setOn(true), 700); return () => clearTimeout(t); }, [text]);
  return on ? <div className="p-think" role="status"><span className="p-shimmer">Working</span><span className="p-think-dots" aria-hidden="true"><i /><i /><i /></span></div> : null;
}

function Copy({text}: {text: string}) {
  const [state, setState] = useState<'' | 'ok' | 'fail'>('');
  useEffect(() => { if (!state) return; const t = setTimeout(() => setState(''), 1500); return () => clearTimeout(t); }, [state]);
  const label = state === 'ok' ? 'Copied' : state === 'fail' ? 'Couldn’t copy' : 'Copy';
  return <button type="button" className="p-icon-btn" aria-label={label} data-tip={label}
    onClick={() => navigator.clipboard.writeText(text).then(() => setState('ok'), () => setState('fail'))}>
    {state === 'ok' ? <CheckIcon /> : state === 'fail' ? <XMarkIcon /> : <ClipboardDocumentIcon />}<span className="p-sr" role="status">{state ? label : ''}</span></button>;
}

// read an answer aloud; one voice at a time across the app
function Speak({text}: {text: string}) {
  const [on, setOn] = useState(false);
  const onRef = useRef(on); onRef.current = on;
  useEffect(() => () => { if (onRef.current) speechSynthesis.cancel(); }, []);
  if (!('speechSynthesis' in window)) return null;
  const toggle = () => {
    speechSynthesis.cancel();
    if (on) return setOn(false);
    const u = new SpeechSynthesisUtterance(planOf(text).body.replace(IDEA, '').replace(/\$\$?([^$]+)\$\$?/g, (_, m: string) => m.replace(/\\[a-zA-Z]+/g, ' ').replace(/[{}^_\\]/g, ' ')).replace(/[*#_`>$]/g, ''));
    u.onend = u.onerror = () => setOn(false);
    speechSynthesis.speak(u); setOn(true);
  };
  return <button type="button" className="p-icon-btn" aria-label={on ? 'Stop reading' : 'Read aloud'} aria-pressed={on} data-tip={on ? 'Stop reading' : 'Read aloud'} onClick={toggle}>{on ? <StopIcon /> : <SpeakerWaveIcon />}</button>;
}

const newId = () => crypto.randomUUID();
const SITE = (import.meta.env.VITE_CONVEX_SITE_URL as string | undefined)
  ?? (import.meta.env.VITE_CONVEX_URL as string).replace(/\.cloud$/, '.site').replace(/:3210$/, ':3211');

async function ytSearch(token: string | null, q: string): Promise<{id: string; title: string}[]> {
  const r = await fetch(`${SITE}/yt/search`, {method: 'POST', headers: {'Content-Type': 'application/json', ...(token && {Authorization: `Bearer ${token}`})}, body: JSON.stringify({q})}).catch(() => null);
  return r?.ok ? ((await r.json()) as {results: {id: string; title: string}[]}).results : [];
}

// a video's chapters and, when one part of it was asked for, the second that part starts at (none when it could not be found)
async function ytAt(token: string | null, id: string, part: {speaker?: string; topic?: string} = {}): Promise<{at?: number; chapters?: Chapter[]}> {
  const r = await fetch(`${SITE}/yt/at`, {method: 'POST', headers: {'Content-Type': 'application/json', ...(token && {Authorization: `Bearer ${token}`})}, body: JSON.stringify({id, speaker: part.speaker, topic: part.topic})}).catch(() => null);
  if (!r?.ok) return {};  // a failed lookup is not "this video has no chapters": nothing is kept, so it is asked again
  const j = (await r.json()) as {chapters?: Chapter[]; start?: {t: number}; failed?: boolean};
  return j.failed ? {} : {at: j.start?.t || undefined, chapters: j.chapters ?? []};
}

/** Moves the video panels showing this video (any video when none is named) to a second. */
export const seekVideo = (t: number, src?: string) => dispatchEvent(new CustomEvent('pg:seek', {detail: {t, src}}));

// what an "open this" intent becomes: a panel beside the chat
async function paneFor(token: string | null, it: OpenIntent): Promise<Partial<Pane>> {
  if (it.kind === 'youtube') {
    const id = it.url && ytId(it.url);
    if (id) return {kind: 'video', src: id, title: it.title, ...await ytAt(token, id, it), ...(timeInUrl(it.url!) && {at: timeInUrl(it.url!)})};
    const hit = pickVideo(it, await ytSearch(token, it.query || it.title));
    return hit ? {kind: 'video', src: hit.id, title: hit.title, ...await ytAt(token, hit.id, it)} : {kind: 'video', asked: it.query || it.title};
  }
  return {kind: 'doc', src: it.url && paperSrc(it.url), title: it.title};
}

const PaperPdf = lazy(() => import('./PaperPdf'));
const Code = lazy(() => import('./Code').then(m => ({default: m.Code})));
const CodeStep = lazy(() => import('./CodeStepPanel').then(m => ({default: m.CodeStep})));
// a PDF the learner uploaded is served from this app's own file storage (files.claimPdf); only PDFs are ever claimed as documents
const STORAGE = `${(import.meta.env.VITE_CONVEX_URL as string | undefined)?.replace(/\/$/, '') ?? ''}/api/storage/`;
export const storedPdf = (src: string) => STORAGE.startsWith('http') && src.startsWith(STORAGE);  // pdf.js loads only when a paper is opened

// what a document panel's frame loads: an arXiv paper always as arXiv's own PDF, fitted to the panel's width (its HTML view,
// framed at panel width, has a hidden contents drawer over the right half of the text, so a selection stops halfway)
const docSrc = (src: string) => {
  if (!src.startsWith('http')) return src.includes('#') ? src : `${src}#view=FitH`;
  const id = arxivIdOf(src);
  return fitPdf(id ? `https://arxiv.org/pdf/${id}` : src);
};

// a framed arXiv PDF opens fitted to the panel's width with the thumbnail strip closed, not at 50% beside it
const fitPdf = (u: string) => /arxiv\.org\/pdf\//.test(u) && !u.includes('#') ? `${u}#view=FitH&navpanes=0` : u;

// an arXiv abs page refuses to be framed; its PDF opens in the panel
export {paperSrc};

// the tour types a prompt into the first chat's composer (graph mode on first for a graph prompt); resolves once it is all typed
// kept until a chat takes it, since the tour can start before the board's chat mounts
let pendingPrefill: {text: string; graph: boolean; done: () => void} | null = null;
export const prefillChat = (text: string, graph = false) => new Promise<void>(done => { pendingPrefill = {text, graph, done}; dispatchEvent(new CustomEvent('pg:prefill')); });
const TYPE_MS = 25;

// a board opened on a question (Work it through) answers it once its chat shows that question
let pendingAsk: string | null = null;
export const askOnOpen = (text: string) => { pendingAsk = text; };

// what a row of the thread can do, read off the chat's latest handlers (Chat makes one object per chat and keeps it)
type RowAct = {reopenAsk: (i: number) => void; source: (f: From) => void;
  hide: (i: number, on: boolean) => void; del: (i: number) => void; edit: (i: number, text: string) => void; saveEdit: () => void; endEdit: (i: number) => void;
  flipPlan: (i: number) => void; retry: () => void; openBeside: (p: Partial<Pane>) => void; quote: (q: string) => void};
type RowProps = {m: Msg; i: number; act: RowAct; busy: boolean; askLive: boolean; editText: string | null;
  retryHere: boolean; isLastAi: boolean; actions: boolean; planOn: boolean; video: boolean; when: string | null};
// One message of the thread. A memo with flat props, so typing in the box or a streamed piece re-renders only the rows it changes.
const ThreadRow = memo(function ThreadRow({m, i, act, busy, askLive, editText, retryHere, isLastAi, actions, planOn, video, when}: RowProps) {
  return m.quiet || m.ask || m.offered ? null : m.check ? (
    <div className="p-msg-ai p-msg-asked" data-mark={m.id}><CheckRows check={m.check} onSource={act.source} /></div>
  ) : m.asked ? (
    (m.asked.answers.length > 0 || m.asked.left) ? <div className="p-msg-ai p-msg-asked" data-mark={m.id}>
      <AskSet asked={m.asked} live={askLive} onReopen={askLive ? () => act.reopenAsk(i) : undefined} />
    </div> : null
  ) : m.chose ? (
    <ChoseLine chose={m.chose} />
  ) : m.file ? (
    <div className="p-msg-me p-file"><DocumentTextIcon /><span className="p-trunc">{m.file.title}</span></div>
  ) : m.hidden ? (
    <div className="p-msg-hidden" data-who={m.who} data-mark={m.id}>
      <button type="button" className="p-msg-show" data-tip="Show again (the tutor still sees it)" onClick={() => act.hide(i, false)}>
        <EyeSlashIcon aria-hidden="true" /><span className="p-trunc">{m.who === 'me' ? 'Your message' : 'Answer'} hidden: {(m.who === 'ai' ? shown(m.text) : m.text).replace(/\s+/g, ' ').slice(0, 80)}</span><span className="p-msg-show-go">Show</span></button>
      <button type="button" className="p-icon-btn" aria-label="Delete" data-tip={busy ? 'Wait for the answer' : 'Delete (the tutor forgets it too)'} disabled={busy} onClick={() => act.del(i)}><TrashIcon /></button>
    </div>
  ) : m.who === 'me' ? (
    editText !== null ? (
      <form className="p-me-edit" onSubmit={e => { e.preventDefault(); act.saveEdit(); }}>
        <textarea aria-label="Edit your message" autoFocus value={editText} onChange={e => act.edit(i, e.target.value)}
          onKeyDown={e => { if (e.key === 'Escape') act.endEdit(i); if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); act.saveEdit(); } }} />
        <div className="p-ask-row"><button type="button" className="p-btn" onClick={() => act.endEdit(i)}>Cancel</button><button type="submit" className="p-btn p-btn-primary" disabled={!editText.trim()}>Save and ask again</button></div>
      </form>
    ) : <div className="p-me" data-mark={m.id}>
      {!!m.images?.length && <div className="p-me-pics">{m.images.map(x => <a key={x.id} href={x.src} target="_blank" rel="noreferrer" aria-label="Open the image"><img src={x.src} alt="Attached image" loading="lazy" /></a>)}</div>}
      {m.quote && <Quoted q={m.quote} />}
      {m.text && <p className="p-msg-me">{meText(m.text, act.quote)}</p>}
      <div className="p-hover-actions">
        {when && <span className="p-when">{when}</span>}
        <Copy text={m.text} />
        <button type="button" className="p-icon-btn" aria-label="Edit" data-tip={busy ? 'Wait for the answer' : 'Edit'} data-edit={i} disabled={busy} onClick={() => act.edit(i, m.text)}><PencilSquareIcon /></button>
        <button type="button" className="p-icon-btn" aria-label="Hide" data-tip="Hide (the tutor still sees it)" onClick={() => act.hide(i, true)}><EyeSlashIcon /></button>
        <button type="button" className="p-icon-btn" aria-label="Delete" data-tip={busy ? 'Wait for the answer' : 'Delete (the tutor forgets it too)'} disabled={busy} onClick={() => act.del(i)}><TrashIcon /></button>
      </div>
    </div>
  ) : m.error ? <div className="p-msg-err"><p className="p-err" role="alert">{m.text}</p>
      {retryHere && <button type="button" className="p-btn" onClick={act.retry}><ArrowPathIcon />Retry</button>}</div>
  : <div className="p-msg-ai" data-mark={m.id}>
      <PlanLine text={m.text} open={planOn} flip={() => act.flipPlan(i)} />
      {partsOf(m.text).map((part, k) => typeof part === 'string' ? <MemoAnswer key={k}>{video ? linkTimes(part) : part}</MemoAnswer> : isMade(part) ? <Made key={k} row={part} /> : isClip(part) ? <Clip key={k} row={part} onPanel={act.openBeside} /> : <Shots key={k} row={part} />)}
      {m.stopped && <div className="p-msg-stopped"><p className="p-when">{shown(m.text).trim() ? 'Stopped' : 'Stopped before it answered'}</p>
        {isLastAi && !busy && <button type="button" className="p-btn" onClick={act.retry}><ArrowPathIcon />Retry</button>}</div>}
      {actions && <div className="p-msg-actions" data-last={isLastAi || undefined}>
        <Copy text={shown(m.text)} />
        <Speak text={shown(m.text)} />
        {isLastAi && <button type="button" className="p-icon-btn" aria-label="Retry" data-tip="Retry" onClick={act.retry}><ArrowPathIcon /></button>}
        <button type="button" className="p-icon-btn" aria-label="Hide" data-tip="Hide (the tutor still sees it)" onClick={() => act.hide(i, true)}><EyeSlashIcon /></button>
        <button type="button" className="p-icon-btn" aria-label="Delete" data-tip={busy ? 'Wait for the answer' : 'Delete (the tutor forgets it too)'} disabled={busy} onClick={() => act.del(i)}><TrashIcon /></button>
        {when && <span className="p-when">{when}</span>}
      </div>}
    </div>;
});

const ALONE: Place = {kind: 'chat'};
const NO_SEAT: Seat = {at: 'none'};
function Chat({pane, set, full, onOpenBeside, onIdea, video, watching, onBusy, passage, onPassage, onTestAsk, onTestFix, onDraw, onBuildAsk, extra, lesson, hint, boxAsk, onOffer, onSide, onNew, onQuoteElsewhere, first, firstTick, lent, onOwn, onLentUsed, onLentOff, ownClear, sentAway, onSource, linkOnMap, onLine, videoAt, mapUnknown, place = ALONE, seat = NO_SEAT, onGo, onShowMap, onStartProject, firstStep, onBrief, under, onAnswered, boardId, onChecked, bankOn}: {pane: Pane;
  /** the video open beside this chat: what its first card needs to ask how he wants to watch it (asks.ts watchOffer) */
  watching?: {src: string; chapters?: number; tutor: boolean};
  /** the whiteboard this chat is on, once it is saved: a check reads its ledger and writes to it */
  boardId?: string;
  /** a check here ended (finished or stopped) */
  onChecked?: (p: Plan, items: RunItem[]) => void;
  /** this chat may carry the skill bank's suggestions (autoSkills.ts): the whiteboard's first chat, never a test builder's */
  bankOn?: boolean;
  /** a set of tapped questions was just answered (skipped: every one of them). True back means the whiteboard has dealt with it and the tutor is not told */
  onAnswered?: (skipped: boolean) => boolean;
  /** under the box while the chat is empty: what else a new whiteboard can hold (Board's tile row) */
  under?: React.ReactNode;
  /** where this chat is, for the slash commands' skills (commands.ts); a side chat is on its own */
  place?: Place;
  /** where this chat sits on a map: what /map does here (commands.ts mapRun) */
  seat?: Seat;
  /** goes to another whiteboard (a channel's way back to its main session's map) */
  onGo?: (boardId: string) => void;
  /** brings the map beside this chat back on screen */
  onShowMap?: () => void;
  /** on a main session: a project is started in these words (it goes on the map and its channel opens) */
  onStartProject?: (aim: string) => void;
  /** in a project's channel, once its steps are drafted and none is started: the first step, which the box offers to open.
   *  key: what a no is remembered under, so it does not come back for this project */
  firstStep?: {id: string; text: string; key: string};
  /** /brief on a whiteboard: the brief is written if there is none and its panel shown. Resolves to the one line to say when it could not be */
  onBrief?: () => Promise<string | null>; set: (p: Partial<Pane>) => void; full: boolean; onOpenBeside: (p: Partial<Pane>) => void; onIdea?: (goal: string) => void; video?: boolean;
  onBusy?: (why: 'answering' | 'draft' | null) => void;
  /** the passage highlighted in a paper beside this chat, which the next message will be about; onPassage lets it go */
  passage?: Passage | null; onPassage?: () => void;
  /** a test asked for here (by the tutor's tool or a paper's button): the card above the box, and what its buttons do */
  onTestFix?: (a: {tasks: number[]; complaint: string; test?: string}) => void;
  /** the tutor drew something (its draw_sketch tool): the whiteboard puts it on a sketch beside this chat */
  onDraw?: (a: Extract<Action, {do: 'draw_sketch'}>) => void;
  /** a chat that makes a test: the tutor asked for the test to be made from what was gathered; extra is that chat's card above the box, hint its empty box's words */
  onBuildAsk?: (a: BuildAsk) => void; extra?: React.ReactNode; hint?: string;
  /** a lesson on this source: its card takes the box's card place while it is open; its chip sits above the rest when it is put away */
  lesson?: {card: React.ReactNode; chip: React.ReactNode};
  /** the Map asked for this box ("Add in the chat"): what it says while it waits */
  boxAsk?: string;
  /** given when this chat makes a test and its tutor has no tools to make it with: the app puts up the setup card once the tutor has answered */
  onOffer?: () => void;
  /** given on the Map page (mapPage.ts), where a source opens in a channel and not beside this chat: a message that hands
   *  in a link goes there whole, and what the tutor asks to open is always put as a question first */
  onSource?: (s: Turned & {say?: string; add?: boolean}) => void;
  /** on the Map page: the line of the map that already holds this address, by id (it then opens with no question) */
  linkOnMap?: (url: string) => string | undefined;
  /** in a channel: the learner asked its tutor for the next line of the map, which the app now opens (its id) */
  onLine?: (nodeId: string) => void;
  /** the video open beside this chat and the second it is at, once it has been started: a note made here keeps it */
  videoAt?: () => {src: string; t: number} | null;
  /** whether this whiteboard has a map is not known yet (just after a reload): a message that hands in a link waits for it */
  mapUnknown?: boolean;
  /** starts a side chat on highlighted words. Absent in a side chat itself. */
  /** a quote pressed in a side chat whose words are not in it: they were said in the main chat */
  onQuoteElsewhere?: (quote: string) => void;
  onSide?: (quote: string, question: string) => void;
  /** asks about highlighted words in a chat panel of its own: an empty chat already on screen, or a new one. False when no panel could be made */
  onNew?: (quote: string, question: string) => boolean | 'ask';
  /** changes when a question that was waiting on "where should the new chat go?" has been placed and asked: the box lets it go */
  sentAway?: number;
  /** words highlighted in another chat on this whiteboard, offered to this still-empty chat as well; used here, or let go here */
  lent?: string | null; onLentUsed?: () => void; onLentOff?: () => void;
  /** tells the whiteboard what is highlighted in this chat's thread; ownClear changing lets that highlight go (it was asked about elsewhere) */
  onOwn?: (words: string | null) => void; ownClear?: number;
  /** changes when a question was handed to a chat that is already on screen: it takes it from `first` and asks it */
  firstTick?: number;
  /** a side chat just started: hands over its opening question once, to be sent as the chat mounts */
  first?: () => First | undefined;
  /** the tutor's make_test: the whiteboard decides whether to ask and shows the card itself. lastSaid: the learner's newest message in this chat */
  onTestAsk?: (a: Extract<Action, {do: 'make_test'}>, lastSaid: string | undefined) => void}) {
  const ai = useAi();
  const token = useAuthToken();
  const removeMsgs = useMutation(api.messages.remove);
  const updateMsg = useMutation(api.messages.update);
  const stoppedText = useRef<string | null>(null);  // what had streamed when Stop was pressed
  const [msgs, setMsgs] = useState<Msg[]>(pane.msgs ?? []);
  const saidRef = useRef(msgs); saidRef.current = msgs;
  // (the thread is written up to the whiteboard on every change, and taken from it when something else changed it:
  // threadSync.ts is the rule that keeps the two from trading places. A thread just taken from there is not written back.)
  const sync = useRef(threadSync<Msg>()).current, taken = useRef<Msg[] | null>(null);
  useEffect(() => { if (msgs === taken.current) return; sync.wrote(msgs); set({msgs}); }, [msgs]);
  const [text, setText] = useState('');
  const [, tick] = useState(0);  // "7m ago" keeps counting on an idle board
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 60_000); return () => clearInterval(t); }, []);
  const [live, setLive] = useState<string | null>(null);  // the answer as it streams; '' until the first piece
  const [err, setErr] = useState<string | null>(null);  // shown under the thread, never stored
  const [graph, setGraph] = useState(false);
  const [model, setModel] = useState<string | null>(null);  // null: the default model from Settings
  // the server stores each answer; until the live query brings it, the streamed text stays on screen
  const awaiting = useRef<number | null>(null);
  const settle = () => { awaiting.current = null; setLive(null); };
  useEffect(() => {
    if (!pane.msgs) return;
    // Stop keeps what was on screen: a server that streamed on past the Stop stored more, so cut its row back
    const cut = stoppedText.current, last = pane.msgs.at(-1);
    if (cut && last?.who === 'ai' && last.id && last.text !== cut && last.text.startsWith(cut)) {
      stoppedText.current = null;
      updateMsg({id: last.id as Id<'messages'>, text: cut, meta: {stopped: true}});
      settle(); setMsgs([...pane.msgs.slice(0, -1), {...last, text: cut, stopped: true}]);
      return;
    }
    if (awaiting.current !== null) {
      if (pane.msgs.length > awaiting.current && pane.msgs.at(-1)?.who === 'ai') { settle(); setMsgs(pane.msgs); }
      return;
    }
    // the partial answer of a stream Undo threw away lands later as a new row: remove it instead of showing it
    const late = stray.current && pane.msgs.find(m => m.who === 'ai' && m.id && !stray.current!.has(m.id));
    if (late) { stray.current = null; drop([late]); setMsgs(m => m.filter(x => x.id !== late.id)); return; }
    if (live === null && sync.takes(pane.msgs, msgs)) { taken.current = pane.msgs; setMsgs(pane.msgs); }
  }, [pane.msgs]);
  const panelRef = useRef(pane.panelId); panelRef.current = pane.panelId;
  // a new board's chat has no stored panel until its first save lands
  const panel = async () => {
    for (let i = 0; i < 100 && !panelRef.current; i++) await new Promise(r => setTimeout(r, 50));
    if (!panelRef.current) throw new Error('This chat is not saved yet. Try again.');
    return panelRef.current;
  };
  const drop = (gone: Msg[]) => { const ids = gone.map(m => m.id).filter((x): x is string => !!x); if (ids.length && panelRef.current) removeMsgs({panelId: panelRef.current as Id<'panels'>, ids}); };
  const [drag, setDrag] = useState(false);
  const [pinned, setPinned] = useState(true);  // at the bottom, so the jump-to-latest button hides
  const [editing, setEditing] = useState<{i: number; text: string} | null>(null);
  const [quote, setQuote] = useState<{text: string; x: number; y: number} | null>(null);
  // words highlighted in this chat's own thread: held above the box like a paper's passage, and quoted in the next message
  const [own, setOwn] = useState<string | null>(null);
  // where a question on highlighted words is asked: a side chat (this chat stays as it was), a chat panel of its own, or here
  const [where, setWhere] = useState<'side' | 'new' | 'here'>(onSide ? 'side' : 'here');
  useEffect(() => { onOwn?.(own); }, [own]);
  useEffect(() => () => onOwn?.(null), []);
  useEffect(() => { if (ownClear) setOwn(null); }, [ownClear]);
  useEffect(() => { if (sentAway && own && where === 'new') { setText(''); setOwn(null); } }, [sentAway]);
  const [working, setWorking] = useState<string | null>(null);  // what the tutor's slow tool is doing right now
  const madeAt = useRef(0), liveRef = useRef<string | null>(null); liveRef.current = live;  // how many made videos the answer held when that began: one more means it landed
  const [said, setSaid] = useState('');
  const [undo, setUndo] = useState<Msg[] | null>(null);  // the thread before a Retry or an edit replaced its answer, kept 8s
  const [undoDel, setUndoDel] = useState(false);  // the Undo on offer is for a deleted message, not a replaced answer
  useEffect(() => { if (!undo) { setUndoDel(false); return; } const t = setTimeout(() => setUndo(null), 8000); return () => clearTimeout(t); }, [undo]);
  const dropped = useRef(false);  // Undo threw the running answer away: its stream must not write anything when it ends
  const stray = useRef<Set<string> | null>(null);  // the ids Undo kept, while the thrown-away stream may still store its partial
  // removed ids are tombstoned on the server, so the rows Undo brings back get fresh ids, and the answer that replaced them goes
  const restore = () => {
    if (!undo) return;
    if (abort.current) { dropped.current = true; abort.current.abort(); }
    settle();
    const now = new Set(msgs.map(m => m.id)), was = new Set(undo.map(m => m.id));
    drop(msgs.filter(m => !was.has(m.id)));
    const kept = undo.map(m => now.has(m.id) ? m : {...m, id: newId()});
    if (dropped.current) stray.current = new Set(kept.map(m => m.id!).filter(Boolean));
    setMsgs(kept);
    setUndo(null); requestAnimationFrame(() => inputRef.current?.focus());
  };
  const [planOpen, setPlanOpen] = useState<Set<number>>(new Set());  // by message index, so a plan opened mid-stream stays open after
  const flipPlan = (i: number) => setPlanOpen(s => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  const threadRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const turnRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const jump = useRef(false);  // set by a send: bring the new question to the top of the view
  const gone = useRef(false);
  const theme = useShellTheme();
  const empty = !msgs.length && live === null;
  const atEnd = () => { const t = threadRef.current; return !t || t.scrollHeight - t.scrollTop - t.clientHeight < 48; };
  const toEnd = (smooth = false) => threadRef.current?.scrollTo({top: threadRef.current.scrollHeight, behavior: smooth ? 'smooth' : 'auto'});
  useEffect(() => {
    const t = threadRef.current;
    if (!t) return;
    let h = t.clientHeight, wd = t.clientWidth, was = atEnd();
    const chat = t.closest<HTMLElement>('.p-chat');
    // A thread that was at its end stays there when it changes size (a card docks on the box and takes its height from the
    // thread: the end of the answer stays in view above it), and while it is still laying itself out after opening (the
    // answers' own rendering grows it after the first scroll, which left a reloaded chat short of its end).
    // The sizes are written first: the turn's least height follows the thread's, and the end is measured after it.
    // (--thread-h is set on the turn, its only reader: set on the thread, it restyled every message of a long thread.
    // --chat-h is the panel's height, which a docked card's own height is held against: proto.css .p-need)
    let settling = true;
    const settled = setTimeout(() => { settling = false; }, 2000);
    const ro = new ResizeObserver(() => {
      const resized = t.clientHeight !== h || t.clientWidth !== wd;
      h = t.clientHeight; wd = t.clientWidth; turnRef.current?.style.setProperty('--thread-h', `${h}px`); if (chat) chat.style.setProperty('--chat-h', `${chat.clientHeight}px`);
      if (was && (resized || settling)) toEnd();
      setPinned(was = atEnd());
    });
    const onScroll = () => { was = atEnd(); }; t.addEventListener('scroll', onScroll);
    ro.observe(t); if (t.firstElementChild) ro.observe(t.firstElementChild); toEnd();
    return () => { clearTimeout(settled); ro.disconnect(); t.removeEventListener('scroll', onScroll); };
  }, [empty]);
  useLayoutEffect(() => {
    const t = threadRef.current, turn = turnRef.current;
    if (jump.current && t && turn) { jump.current = false; t.scrollTop = turn.offsetTop - 8; }
    setPinned(atEnd());
  }, [msgs, live]);
  const mounted = useRef(false);
  useEffect(() => { if (empty || mounted.current) inputRef.current?.focus(); mounted.current = true; }, [empty]);
  const abort = useRef<AbortController | null>(null);
  // leaving mid-answer (another whiteboard, a panel closed): the answer keeps streaming and the server stores it whole.
  // Only Stop, or the page itself going (a reload, the tab closed), cuts it short. Nothing here saves the board again.
  useEffect(() => () => { gone.current = true; }, []);
  // back on a chat whose answer is still on its way from before: it shows as it streams, and settles once it is stored
  useEffect(() => {
    const f = pane.panelId ? inFlight.get(pane.panelId) : undefined;
    if (!f || abort.current) return;
    awaiting.current = pane.msgs?.length ?? 0;
    const show = () => { if (awaiting.current === null) return; if (inFlight.get(pane.panelId!) === f) setLive(f.text); else setTimeout(() => { if (awaiting.current !== null) settle(); }, 8000); };
    f.tell.add(show); show();
    return () => { f.tell.delete(show); };
  }, []);
  // Back on a chat whose answer was asked for by a page that is gone (a reload, the tab closed and opened again): the server
  // is still writing it (convex/ai/core.ts chatStream), so the chat waits for it as for any answer, and shows it once it is
  // stored. Stop still stops it. An answer older than ANSWER_WAIT_MS is taken as lost.
  const turnAt = useQuery(api.messages.answering, pane.panelId ? {panelId: pane.panelId as Id<'panels'>} : 'skip');
  const stopTurn = useMutation(api.messages.stop);
  const stopAnswer = useMutation(api.checks.stopAnswer);
  // askedHere: this page asked the tutor itself, so a turn on record is its own and never one to wait for from before
  const waitingOn = useRef<number | null>(null), openedAgain = useRef(false), askedHere = useRef(false);
  useEffect(() => {
    if (turnAt === undefined) return;
    const busy = !!abort.current || (!!pane.panelId && inFlight.has(pane.panelId));
    if (turnAt !== null && waitingOn.current === null && !askedHere.current && live === null && !busy && saidRef.current.at(-1)?.who === 'me' && Date.now() - turnAt < ANSWER_WAIT_MS) {
      waitingOn.current = turnAt; awaiting.current = saidRef.current.length; setLive('');
    } else if (turnAt === null && waitingOn.current === null && live === null && !busy && !openedAgain.current && saidRef.current.length === 1 && saidRef.current[0].who === 'me' && saidRef.current[0].quiet && !saidRef.current[0].line && !saidRef.current[0].stopped && !unopenedHandIn(saidRef.current[0]) && !full) {
      // a channel that holds only the app's quiet opening and no answer (the page went before the tutor was asked): asked now, once
      // (never a pressed line's own opening: that one rests unanswered until the learner asks, links.ts opensUnasked)
      openedAgain.current = true; setLive(''); void ask(saidRef.current);
    } else if (turnAt === null && waitingOn.current !== null) {
      // (it ended: its row lands with the thread a moment later, or it failed and there is none)
      waitingOn.current = null;
      setTimeout(() => { if (awaiting.current !== null && !abort.current) settle(); }, 1500);
    }
  }, [turnAt, msgs.length]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1 || e.key === ' ' || el?.closest('input, textarea, select, button, a, [contenteditable], [role=dialog], [role=alertdialog], [role=button], [role=radio], iframe')) return;
      if (document.querySelector('.p-chat textarea') !== inputRef.current) return;
      if (e.key === '/' && inputRef.current?.value) e.preventDefault();  // into an empty box the slash is typed, and opens the commands
      inputRef.current?.focus();
    };
    document.addEventListener('keydown', on);
    return () => document.removeEventListener('keydown', on);
  }, []);
  // the tour's prompt typing in; a send stops it, so the composer is not filled again behind the message that went out
  const typing = useRef<{timer: ReturnType<typeof setInterval>; done: () => void} | null>(null);
  const stopTyping = () => { const t = typing.current; if (!t) return; typing.current = null; clearInterval(t.timer); t.done(); };
  useEffect(() => {
    const on = () => {
      if (!pendingPrefill || document.querySelector('.p-chat .p-chat-composer textarea') !== inputRef.current) return;
      const {text: t, graph: g, done} = pendingPrefill;
      pendingPrefill = null;
      stopTyping();
      if (g) setGraph(true);
      requestAnimationFrame(() => inputRef.current?.focus());
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setText(t); done(); return; }
      let i = 0;
      setText('');
      const timer = setInterval(() => { i++; setText(t.slice(0, i)); if (i >= t.length) stopTyping(); }, TYPE_MS);
      typing.current = {timer, done};
    };
    on();
    addEventListener('pg:prefill', on);
    return () => { stopTyping(); removeEventListener('pg:prefill', on); };  // the tour's mark shows even if the chat goes mid-typing
  }, []);
  useEffect(() => {
    const last = msgs.at(-1);
    if (!pendingAsk || last?.who !== 'me' || last.text !== pendingAsk) return;
    pendingAsk = null;
    setLive(''); ask(msgs);
  }, [msgs]);
  useEffect(() => {
    const on = () => { if (document.getSelection()?.isCollapsed) setQuote(null); };
    document.addEventListener('selectionchange', on);
    return () => document.removeEventListener('selectionchange', on);
  }, []);
  // a highlight in an answer goes straight to the chat box (no button to press); a plain click in the thread lets it go
  const pick = (e: {target: EventTarget}) => {
    if ((e.target as HTMLElement).closest?.('.p-marks, button, a, textarea')) return;
    const s = document.getSelection(), t = s?.toString().trim();
    if (!s || !t || !s.rangeCount) return setOwn(null);
    if (!(s.anchorNode?.parentElement?.closest('.p-msg-ai'))) return;
    setOwn(t.replace(/\n{3,}/g, '\n\n').slice(0, MAX_PASSAGE));
  };
  const useQuote = () => {
    if (!quote) return;
    setText(x => `${x ? `${x.trimEnd()}\n` : ''}> ${quote.text.split('\n').join('\n> ')}\n\n`);
    document.getSelection()?.removeAllRanges(); setQuote(null);
    requestAnimationFrame(() => { const i = inputRef.current; if (i) { i.focus(); i.selectionStart = i.selectionEnd = i.value.length; } });
  };
  const onScroll = () => { setPinned(atEnd()); setQuote(null); };
  const pdf = usePdfUpload();
  const {pics, add: addPics, drop: dropPic, sent: picsSent} = usePics(setErr);
  // a drop, a paste or the file picker: images join the message being written, a PDF is offered as a panel
  const take = (files: File[]) => {
    const {images, over, others} = sortFiles(files, pics.length);
    setErr(over ? `Up to ${MAX_IMAGES} images per message.` : null);
    if (images.length) { addPics(images); inputRef.current?.focus(); }
    const other = others[0];
    if (other && isPdf(other)) attach(other);
    else if (other) setErr(NOT_TAKEN);
  };
  // a picture handed to this chat from another panel (a sketch's "Ask about this sketch") joins the message being written
  const takeRef = useRef(take); takeRef.current = take;
  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent<{pane: number; files: File[]}>).detail; if (d.pane === pane.id) takeRef.current(d.files); };
    addEventListener(ATTACH, on); return () => removeEventListener(ATTACH, on);
  }, [pane.id]);
  const attach = async (file: File) => {
    const f = await pdf(file);
    if ('error' in f) return setErr(f.error);
    setMsgs(m => [...m, {id: newId(), who: 'me', text: '', file: f, at: Date.now()}]);
    raise(offerOf({id: `file:${f.src}`, why: 'act', header: 'Open', prompt: `Open ${f.title} beside the chat?`, key: `open-file:${chatKey()}:${f.src}`, no: 'Keep it in the chat', options: [{label: 'Open it', ...(full && {off: 'Only 4 panels fit. Minimize one first.'}), act: {do: 'open-file', file: f}}]}));
  };
  // the tutor's own session asked the whiteboard to do something (local Claude session; see actions.ts)
  const bySession = (useKeys().provider as string | null) === 'claude';
  const acting = useRef<Promise<void>>(Promise.resolve());
  // ---- the docked prompt (asks.ts Docked). Everything this chat needs from the learner sits on its box, one at a time:
  // the tutor's questions (kept in the thread's `asked` rows), and offers, which wait here in the order they came.
  // thread: the message a no goes on to answer (an offer the app made in place of sending it); none when the tutor made the offer.
  type Raised = Docked & {thread?: Msg[]};
  const declines = useDeclines();
  const [offers, setOffers] = useState<Raised[]>(() => cardsFrom(pane.cards));
  // (what his own act raised is written to the chat's stored state as it changes: a reload, or leaving and coming back, keeps the card)
  useEffect(() => { const kept = cardsKept(offers); if (JSON.stringify(kept) !== JSON.stringify(pane.cards ?? [])) set({cards: kept.length ? kept : undefined}); }, [offers]);
  const raise = (o: Raised) => setOffers(x => joined(x, o) as Raised[]);
  // a no to an offer is remembered for this chat, not for every chat that could make the same offer
  const chatKey = () => panelRef.current ?? `pane-${pane.id}`;
  const openKey = (it: OpenIntent) => `open:${chatKey()}:${offerKey(it)}`;
  // The session never opens a panel itself: each request becomes the "Open … beside the chat?" offer. Moving an open video needs no question.
  const openOffer = (it: OpenIntent, at?: number, thread?: Msg[]): Raised => ({...offerOf({id: openKey(it), header: 'Open', prompt: `Open ${it.title} ${onSource ? 'in a channel of its own' : 'beside the chat'}?`, key: openKey(it), no: 'No thanks',
    options: [{label: 'Open it', tour: 'open-panel-yes', act: {do: 'open', intent: it, ...(at !== undefined && {at})}}]}), ...(thread && {thread})});
  const act = async (a: Action) => {
    // a chat left mid-answer keeps streaming, but it no longer acts on a whiteboard that is not on screen (its board
    // state is stale there, and saving it would undo what was done since): only the map-writing line goes out
    if (gone.current) return void (a.do === 'status' && mapWriting(panelRef.current, !!a.map && !!a.text));
    if (a.do === 'seek_video') return void seekVideo(a.seconds);
    if (a.do === 'open_line') return void onLine?.(a.id);
    if (a.do === 'status') { madeAt.current = madeCount(liveRef.current ?? ''); mapWriting(panelRef.current, !!a.map && !!a.text); return void setWorking(a.text || null); }  // a slow tool is at work (a video being made): said under the answer until it lands
    if (a.do === 'fix_test') return void onTestFix?.(a);
    if (a.do === 'draw_sketch') return void onDraw?.(a);
    if (a.do === 'build_test') { const {do: _, ...ask} = a; return void onBuildAsk?.(ask); }  // confirmed in the Gathered card, then written from the saved sources
    // the tutor's make_test: asked for, it makes a kept test here (madeTests.ts); unasked, nothing, since the docked card
    // at a finished line or as XP builds is the one place a test is offered unasked (autoSkills.ts, under its caps)
    if (a.do === 'make_test') { if (learnerAsked(a.asked, [...saidRef.current].reverse().find(m => m.who === 'me' && m.text && !m.quiet)?.text)) void makeKept(); else setCmdNote({text: 'Say "test me" when you want a test on this.'}); return; }
    if (a.do === 'ask' || a.do === 'offer') return;  // a row of the thread once the answer has ended, written by the server with the answer (convex/ai/store.ts storeReply)
    const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
    // (a paper's address may end in #page=N: the page the tutor wants it opened at)
    const paper = a.do === 'open_page' && !ytId(a.url) ? pageInUrl(a.url) : null;
    const it: OpenIntent = a.do === 'open_video'
      ? {kind: 'youtube', title: a.title, query: [a.title, a.speaker].filter(Boolean).join(' '), speaker: a.speaker, topic: a.part}
      : paper ? {kind: 'paper', title: a.title ?? host(paper.url), url: paper.url} : {kind: 'youtube', title: a.title ?? 'Video', url: a.url};
    // the same thing asked for twice (by its address or its search, not its title) is one offer, and one he said no to here is not made again
    const key = offerKey(it);
    // what the learner asked for themselves opens with no question: one an answer, so a tutor that got carried away still asks about the rest
    if (a.asked && openedOwn.current === key) return;  // (the same call made twice)
    // (on the Map page it opens as its channel, through the page's one rule for a new source: mapPage.ts. The tutor never
    // takes the learner there unasked: its own idea is still the question below.)
    if (a.asked && !openedOwn.current) { openedOwn.current = key; return void openNow(it, a.do === 'open_video' ? a.start_seconds : undefined, paper?.page); }
    // (a no is to the tutor's idea of opening it, never to his own later ask, which opened above)
    if (!declines.has(openKey(it))) raise(openOffer(it, a.do === 'open_video' ? a.start_seconds : undefined));
  };
  const openedOwn = useRef<string | null>(null);
  // (one that cannot be worked out, a video search that failed, becomes the ordinary question instead of nothing)
  // at: the second a video starts at. page: the page a paper opens on.
  const openNow = async (it: OpenIntent, at?: number, page?: number) => {
    try { const p = await paneFor(token, it); onOpenBeside({...p, ...(at !== undefined && {at}), ...(page && {now: page})}); dispatchEvent(new CustomEvent('pg:opened')); }
    catch { raise(openOffer(it, at)); }
  };
  const ask = async (thread: Msg[], declined = false, plots = graph) => {
    jump.current = true; openedOwn.current = null; askedHere.current = true;
    setErr(null);
    // a retry, an edit or a new question: what the last answer offered to open no longer stands (a No that goes on to answer keeps its queue)
    if (!declined) setOffers([]);
    stray.current = null; stoppedText.current = null;  // they belong to the previous stream
    const ctl = abort.current = new AbortController();
    let out = '', raw = '', acted = 0;  // raw still holds the session's action lines; out is what the learner reads
    let flight: Flight | undefined, key = '';
    try {
      const panelId = key = await panel();
      flight = {text: '', tell: new Set(), stop: () => ctl.abort()};
      inFlight.set(panelId, flight);
      await ai.chat({panelId, graph: plots, ...(bySession && pane.effort && {effort: pane.effort}), ...(bySession && pane.cleared && {cleared: pane.cleared}), msgs: thread.filter(m => (m.text || m.images?.length) && !m.ask && !m.file).map(({who, text, images, quote, picking, open, handed, line, quiet}) => ({who, text: handed ? `${handInNote(handed, line)}\n\n${line ? LINE_OPENED : text}` : forTutor(open ? typedInstead(text, open, quiet) : text, picking), ...(images?.length && {images: images.map(x => x.id)}), ...(quote && {quote})}))},
        s => { if (ctl.signal.aborted) return; raw += s; const got = takeActions(raw, bySession); out = got.text; setLive(out); if (flight) { flight.text = out; flight.tell.forEach(f => f()); }
          // only the local Claude session may drive the board, and its requests run one after another (a seek waits for its video to open)
          if (bySession) for (; acted < got.actions.length; acted++) { const a = got.actions[acted]; acting.current = acting.current.then(() => act(a)).catch(() => undefined); } },
        ctl.signal, model ? {model} : undefined);
      awaiting.current = thread.length;
      setSaid('Answer ready');
      // a tutor with no tools cannot ask for the test to be made: after its first answer, and after each set of answers, the app puts the setup card up itself
      if (!gone.current && onOffer && (thread.at(-1)?.quiet || thread.filter(m => m.who === 'me').length === 1)) onOffer();
      // the tutor said it can open something: the app asks now, so "the app will ask you" is true (not right after a No)
      if (!declined && !full && !bySession && (tutorOffered(out) || tutorOpens(out))) {  // (the session offers through its own tool, see act)
        const recent = [...thread.filter(m => m.text && !m.ask && !m.file).slice(-3).map(({who, text}) => ({who, text})), {who: 'ai' as const, text: out}];
        // (a tutor with no tools says "I am opening it beside this chat" for what the learner asked for: that opens with no question)
        ai.intent(ACCEPTS, recent, true).then(it => { if (!it || gone.current || ctl.signal.aborted || abort.current !== null) return; const key = offerKey(it), safe = it.kind === 'youtube' || (!!it.url && publicHttps(it.url));  // an address a model wrote: only a public https one opens unasked
          if (tutorOpens(out) && safe && !openedOwn.current && !declines.has(openKey(it)) && !onSource) { openedOwn.current = key; void openNow(it); } else if (!declines.has(openKey(it))) raise(openOffer(it)); }).catch(() => undefined);
      }
    } catch (e) {
      if (dropped.current) { dropped.current = false; abort.current = null; return; }
      if (!ctl.signal.aborted) { setErr((e as Error).message); setQueued(false); }  // a queued message waits for a clean answer
      // Stop keeps the question: the server stores whatever it streamed, even text that never reached us
      else if (out) { awaiting.current = thread.length; stoppedText.current = out; }
    }
    if (flight && inFlight.get(key) === flight) { inFlight.delete(key); flight.tell.forEach(f => f()); }
    mapWriting(key, false); void acting.current.then(() => mapWriting(key, false));  // (a status still queued behind a slow action)
    abort.current = null; setWorking(null);
    if (awaiting.current === null) setLive(null);
    else setTimeout(() => { if (awaiting.current !== null) settle(); }, 8000);
    requestAnimationFrame(() => { if (!gone.current && (!document.activeElement || document.activeElement === document.body)) inputRef.current?.focus(); });
  };
  // a side chat opens with its question already asked
  const sendRef = useRef<(given?: First) => void>(() => {});
  // (a side chat saved before its question went out keeps it in pane.first: that one waits in the box, unsent)
  useEffect(() => { const q = first?.(); if (q && !msgs.length) sendRef.current(q); else if (pane.first && !msgs.length) setText(pane.first); }, []);
  // a question handed to this chat while it was already on screen, empty (New chat, pressed in another chat)
  useEffect(() => { if (!firstTick) return; const q = first?.(); if (q && (q.into ? live === null : !(pane.msgs?.length || abort.current))) sendRef.current(q); }, [firstTick]);
  // Enter while an answer streams queues the message: it goes out the moment that answer ends, instead of being dropped
  const [queued, setQueued] = useState(false);
  // ---- questions in the thread (asks.ts): the tutor's ask_learner, or the ones a new test opened on
  // (the tutor's own questions and offers are rows the server stores as the answer ends, so a reload mid-answer keeps them)
  const sets = msgs.flatMap(m => (m.asked ? [m.asked] : []));
  // only the newest set can be waiting for an answer
  const lastSet = lastWhere(msgs, m => !!m.asked), openAt = lastSet >= 0 && openAsk(msgs[lastSet].asked!) ? lastSet : -1;
  const [editAsk, setEditAsk] = useState<{i: number; id: string} | null>(null);  // an answer being changed from the recap line
  // (two sets can use the same id, so a recap part names its set as well)
  const changeAsk = (p: RecapPart) => { const i = msgs.flatMap((m, j) => (m.asked ? [j] : []))[p.set]; if (i !== undefined && live === null) setEditAsk({i, id: p.id}); };
  // rest: the set's own no ("Just draft it") was pressed, which skips every question still open
  const answerAsk = (i: number, ans: AskAnswer, rest = false) => {
    const was = msgs[i]?.asked;
    if (!was || live !== null) return;
    const before = answerTo(was, ans.id), next = rest ? skipRest(was) : withAnswer(was, ans), thread = msgs.map((m, j) => (j === i ? {...m, asked: next} : m));
    // a question that carries its key (a Tutor mode stop): his first tap is graded by rule and written to the ledger (checks.ts stopAnswer)
    const q0 = was.asks.find(x => x.id === ans.id), rowId = msgs[i].id;
    if (!before && !rest && q0 && rowId && pane.panelId && markOf(q0, ans) && 'picked' in ans) void stopAnswer({panelId: pane.panelId as Id<'panels'>, messageId: rowId, askId: ans.id, picked: ans.picked[0]}).catch(() => undefined);
    setEditAsk(null);
    // the tutor gets the whole set once, when its last question is answered; after that, each changed answer as one line
    const tell = before ? (!openAsk(was) && JSON.stringify(before) !== JSON.stringify(ans) ? answersMessage(next, ans.id) : null) : openAsk(next) ? null : answersMessage(next);
    // (a question lifted from the end of an answer: that answer was whole without it, so a skip is told to no one)
    if (!tell || (was.closing && !before && 'skipped' in ans) || (!before && onAnswered?.(next.answers.every(a => 'skipped' in a)))) { setMsgs(thread); if (openAsk(next)) return; requestAnimationFrame(() => inputRef.current?.focus()); return; }
    const sent = [...thread, {id: newId(), who: 'me' as const, text: tell, at: Date.now(), quiet: true}];
    setUndo(null); setWiped(null); setOffers([]);
    setMsgs(sent); setLive(''); ask(sent); requestAnimationFrame(() => inputRef.current?.focus());
  };
  const reopenAsk = (i: number) => setMsgs(m => m.map((x, j) => (j === i && x.asked ? {...x, asked: reopened(x.asked)} : x)));
  // the question on the box: an answered one being changed from the recap line, or the newest set's open one
  const asksAt = editAsk && live === null ? msgs[editAsk.i]?.asked : undefined, editQ = asksAt?.asks.find(x => x.id === editAsk!.id);
  const q: {i: number; set: Asked; ask: Ask; was?: AskAnswer} | null = live !== null ? null : editQ ? {i: editAsk!.i, set: asksAt!, ask: editQ, was: answerTo(asksAt!, editQ.id)}
    : openAt >= 0 ? {i: openAt, set: msgs[openAt].asked!, ask: openAsk(msgs[openAt].asked!)!} : null;
  const question: Docked | null = q && {id: `q-${msgs[q.i].id ?? q.i}`, need: 'question', from: 'tutor', asked: q.set, no: q.was ? 'Keep it' : q.ask.quiz ? DONT_KNOW : q.set.no ?? 'Skip', ...(q.set.no && !q.was && !q.ask.quiz && {noEnds: true})};
  // the tutor's offer stands while it is the last row of the thread: anything after it (his message, an answer) means it was passed
  const offeredAt = live === null && msgs.at(-1)?.offered ? msgs.length - 1 : -1;
  const tutorOffer: Raised[] = offeredAt >= 0 ? [{...dockTutorOffer(msgs[offeredAt].offered!, chatKey()), id: `offered-${msgs[offeredAt].id ?? offeredAt}`}] : [];
  // a line he pressed: its source is open and the tutor has not been asked. The brief is an offer, never a turn he did not ask for
  // (a video line asks how he wants to watch it, Tutor mode first: asks.ts watchOffer. A video whose panel is closed has no switch to turn on, and keeps the brief card)
  // (its chapters: what the panel holds, or until it has read them what the hand-in found, which names none when there are none)
  const handedVideo = awaitsBrief(msgs) && msgs[0].handed?.link.kind === 'video' ? msgs[0].handed : null;
  const lineVideo = handedVideo && watching && watching.src === handedVideo.link.id ? {...watching, chapters: watching.chapters ?? handedVideo.chapters?.length ?? 0} : null;
  const lineCaptions = useCaptions(lineVideo?.src);
  const opener = live === null && !err && awaitsBrief(msgs) ? firstOffer(chatKey(), lineVideo && {...lineVideo, captions: lineCaptions}, profile().briefs) : null;
  const briefing: Raised[] = opener ? [opener] : [];
  // ---- a check (checks.ts): /test, a quick check, a say-back. The ledger is read first; with nothing to ask it is one line and no turn
  const ck = useCheck({msgs, setMsgs, boardId, token,
    onEnd: (p, items) => { onChecked?.(p, items); const miss = p.tag ? null : firstMiss(p, items); if (miss) fire({kind: 'missed', ideaId: miss.idea, ...(miss.confuses && {confuses: miss.confuses})}); }});
  // (one card, picked by asks.ts onTheBox: a check in progress has the box to itself, then a question, what his own act just raised, the tutor's offer, the app's own, a suggestion)
  const makeTest = useMakeTest(), convex = useConvex();
  // a lesson from a card or the plus (lesson/store.ts): it opens beside its source; with nothing to teach from, it says so
  const lessonFor = async (scope: Scope) => { const ok = await startLesson(scope, seat.at === 'main' ? boardId : seat.at === 'channel' ? seat.head.id : undefined).catch(() => false); if (!ok && !gone.current) setCmdNote({text: 'Nothing to teach that from yet. Open its source first.'}); };
  const makeKept = async (on = boardId) => { if (!on) return setCmdNote({text: 'A test needs a saved whiteboard. Open a map or a source first.'}); setCmdNote({text: 'Making your test…', stay: true}); const none = await makeTest(on); if (!gone.current) setCmdNote(none ? {text: none} : null); };
  const docked = onTheBox(question, [...offers, ...tutorOffer, ...briefing], declines.has, !!ck.live), offer = docked?.need === 'offer' ? docked as Raised : null;
  // "Something else" was pressed (or the question has no choices): the box is taking the answer. picked: what was ticked with it
  const [ownAsk, setOwnAsk] = useState<{id: string; picked: string[]} | null>(null);
  const answering = !!q && (q.ask.kind === 'text' || ownAsk?.id === q.ask.id);
  // an offer's "I'll try": the box says what to write, until something is sent
  const [boxHint, setBoxHint] = useState<string | null>(null);
  // what a screen reader hears when a prompt lands on the box: the card is never a dialog, so nothing else announces it
  useEffect(() => { const a = docked && (question && q ? q.ask : docked.asked.asks[0]); if (docked && a) setSaid(`${docked.need === 'question' ? 'Question' : 'Suggestion'}: ${a.prompt} ${(a.options ?? []).map((o, k) => `${k + 1}, ${o.label}.`).join(' ')} ${question && q?.ask.quiz ? `${docked.no}: the button. Escape: close it.` : `Escape: ${docked.no}.`}`); }, [docked?.id, q?.ask.id]);
  // (a tutor's offer is a row of the thread: closing it takes the row out, and taking it turns the row into the line that says what he chose)
  const closeOffer = (o: Raised, chose?: Chose) => {
    if (o.from === 'tutor') {
      // (only the row on the box: an older offer he typed past stays as it is. A row taken out is taken off the server too, or the next sync brings it back)
      const row = msgs[offeredAt];
      if (!row) return;
      if (!chose) drop([row]);
      return setMsgs(m => m.flatMap(x => (x !== row && x.id !== row.id ? [x] : chose ? [{id: x.id, who: 'ai' as const, text: '', chose}] : [])));
    }
    setOffers(x => x.filter(y => y.id !== o.id));
    if (chose) setMsgs(m => [...m, {id: newId(), who: 'ai', text: '', chose}]);
  };
  // One answer per offer: the card is gone at the first press, so a second finds nothing to take.
  const takeOffer = async (o: Raised, opt: AskOption) => {
    const a = opt.act;
    if (!a || opt.off || docked?.id !== o.id) return;
    // what he chose stays as one quiet line, unless his own message is about to say it
    const said = a.do === 'tell' || a.do === 'skill' || a.do === 'brief' || (a.do === 'bank' && (a.act.do === 'check' || a.act.do === 'guess'));
    closeOffer(o, said ? undefined : {prompt: o.asked.asks[0].prompt, label: opt.label});
    // (once he is briefed, a guess at what the source says is a guess at what he was just told: that suggestion goes)
    if (a.do === 'brief') { for (const g of offers.filter(y => y.key?.startsWith(`${BANK_KEY}guess:`))) bank.ended(g.key, 'stale'); setOffers(x => x.filter(y => !y.key?.startsWith(`${BANK_KEY}guess:`))); setLive(''); return void ask(msgs); }
    if (a.do === 'bank') { bank.ended(o.key, 'answered'); return void takeBank(a.act, opt.label); }
    // (a frame later: the line that says what he chose is stored first, so the board's redraw for the switch cannot bring the card back)
    // (he has said how he starts this video: a suggestion that waited behind the card for the line's opening is not put up after it)
    if ((a.do === 'tutor-mode' || a.do === 'watch') && wanted.current?.kind === 'line-opened') wanted.current = null;
    if (a.do === 'make-test') { if (o.key) declines.decline(o.key); return void makeKept(a.boardId); }
    if (a.do === 'tutor-mode') return void requestAnimationFrame(() => dispatchEvent(new CustomEvent(TUTOR_MODE, {detail: {src: a.src}})));
    if (a.do === 'watch') return;
    if (a.do === 'tell') return void requestAnimationFrame(() => sendRef.current({text: a.text, ...(a.plain && {plain: true as const})}));
    if (a.do === 'type') { setBoxHint(a.hint); return void inputRef.current?.focus(); }
    if (a.do === 'skill') { const it = exactCommand(`/${a.id}`, scene); if (it) runItem(it); return; }
    if (a.do === 'open') { const p = await paneFor(token, a.intent); onOpenBeside(a.at !== undefined ? {...p, at: a.at} : p); dispatchEvent(new CustomEvent('pg:opened')); }
    else if (a.do === 'open-file') onOpenBeside({kind: 'doc', ...a.file});
    else if (a.do === 'open-source') onSource?.({url: a.url, say: a.say, add: a.add});
    else if (a.do === 'open-line') onLine?.(a.nodeId);
    // (a project is a heading on the map. With no map yet, taking the offer drafts the map first: it never ends in nothing)
    else if (a.do === 'project') { if (scene.seat.at === 'main' && scene.seat.mapped) onStartProject?.(a.aim); else requestAnimationFrame(() => sendRef.current({text: noMapProject(a.aim), quiet: true})); }
    else if (a.do === 'go') onGo?.(a.boardId);
    else if (a.do === 'course') onIdea?.(a.goal);
  };
  // No is one press, is remembered under the offer's key, and never reads as a yes to anything else.
  const refuseOffer = (o: Raised) => {
    closeOffer(o);
    bank.ended(o.key, 'declined');
    if (o.key) declines.decline(o.key);
    const a = o.asked.asks[0].options?.[0]?.act;
    if (o.back && !text.trim()) setText(o.back);  // the link he pasted goes back in the box, unless he has started writing something else there
    if (a?.do === 'course') setMsgs(x => x.map(y => (y.who === 'ai' && y.text.match(IDEA)?.[1].trim() === a.goal ? {...y, idea: 'no' as const} : y)));
    if (o.thread) { setLive(''); void ask(o.thread, true); }
    requestAnimationFrame(() => inputRef.current?.focus());
  };
  const noToDocked = (esc = false) => {
    if (offer) return refuseOffer(offer);
    if (!q) return;
    if (q.was) { setEditAsk(null); return void inputRef.current?.focus(); }
    // (a quiz question has no skip: "I don't know" is his answer, and the tutor narrows the question or explains)
    // (Escape closes the card, a quiz one too: that is leaving it, not an answer)
    answerAsk(q.i, q.ask.quiz && !esc ? {id: q.ask.id, picked: [], other: DONT_KNOW} : {id: q.ask.id, skipped: true}, !!q.set.no && !(q.ask.quiz && !esc));
  };
  useEffect(() => { if (ownAsk && ownAsk.id !== q?.ask.id) setOwnAsk(null); }, [q?.ask.id]);
  const resting = useRef(false);  // a pressed line's source was just read: waiting for the stored thread to say so
  useEffect(() => { if (resting.current && pane.msgs && awaitsBrief(pane.msgs)) { resting.current = false; setMsgs(pane.msgs); setLive(null); } }, [pane.msgs]);
  const sending = useRef(false), sendGen = useRef(0);  // a first send whose glide is still running; and which send is the current one
  // A handed-in link is three steps: the message is stored, the source is read and opened beside the chat, the tutor is
  // asked. Only the first is kept if the chat goes in between (the tab closed, the whiteboard left in that second), which
  // left a channel holding a bare address: no source, no answer, and nothing to start it again. So the last two steps can
  // be picked up from the stored message alone (below), and `handing` keeps one chat from doing them twice.
  const handIn = async (thread: Msg[], link: Link, plots: boolean, mine: number) => {
    const sentId = thread[thread.length - 1].id;
    if (sentId) handing.add(sentId);
    try {
      const read = await readHandIn(token, link);
      // Stop was pressed while the source was being read: the message says so, and it is not picked up again
      if (sendGen.current !== mine) return void setMsgs(ms => ms.map(m => (m.id === sentId ? {...m, stopped: true} : m)));
      onOpenBeside(handInPane(read));
      dispatchEvent(new CustomEvent('pg:opened'));
      const told = thread.map((m, i) => (i === thread.length - 1 ? {...m, handed: read} : m));
      setMsgs(ms => ms.map(m => (m.id === sentId ? {...m, handed: read} : m)));  // (the thread as it is now: it may have changed while the source was read)
      // a pressed line: the source is open, and the tutor waits to be asked. The chat lets go only once the stored thread
      // shows the source as read (below): let go at once, its own copy and the stored one overwrote each other without end
      if (opensUnasked(thread)) { resting.current = true; return; }
      await ask(told, false, plots);
    } finally { if (sentId) handing.delete(sentId); }
  };
  // back on a chat whose handed-in link was stored and never opened: it opens now and the tutor is asked, once
  useEffect(() => {
    const last = msgs.at(-1), link = last && unopenedHandIn(last);
    if (!link || full || live !== null || (last.id && handing.has(last.id)) || (pane.panelId && inFlight.has(pane.panelId))) return;
    setLive(''); void handIn(msgs, link, graph, ++sendGen.current);
  }, []);
  const send = async (given?: First) => {
    if (given === undefined && own && text.trim() && !pics.length) {  // asked away from this thread, which stays as it was
      if (where === 'new' && onNew) { if (onNew(own, text.trim()) === true) { setText(''); setOwn(null); } return; }
      if (where === 'side' && onSide) { onSide(own, text.trim()); setText(''); setOwn(null); return; }
    }
    // a command is carried out here and never sent: the one marked in the open menu, or a whole one typed with the menu closed
    const cmd = given !== undefined ? null : menuAt ?? (parsedOff ? exactCommand(text, scene) : null);  // (a skill's own message is not read as a command again)
    if (cmd) return runItem(cmd);
    // "Test me" makes a kept test on where he is: it is never a message to the tutor
    if (given === undefined && !pics.length && asksForTest(text) && seat.at !== 'none') { setText(''); return void makeKept(); }
    if (given === undefined && items.length && text.trim() === '/') return;  // Enter on a bare slash: the list stays open and nothing runs
    // a check's typed question is open: what is sent is its answer, graded and recorded, and never a message to the tutor.
    // Anything typed while a tap question is open is a message like any other: the check stops there and keeps its answers.
    // (the check is not stopped by it: the card folds to a chip, and he can resume)
    // a link pasted while a check is on the box waits as a card behind it (asks.ts heldLink): the check goes on, and a typed
    // question never takes a bare link for its answer
    if (given === undefined && ck.live && !pics.length) {
      const held = heldLink(text, {main: scene.seat.at === 'main', mapped: !!onSource, line: linkOnMap?.(handedIn(text)?.link.url ?? '')});
      if (held) { setText(''); setOffers(x => [...x.filter(y => y.id !== held.id), held as Raised]); return setCmdNote({text: 'Your link waits until this check is over.'}); }
    }
    if (given === undefined && ck.live?.phase === 'asking' && ck.live.item.form === 'words' && text.trim() && !pics.length) { const said = text.trim(); return void ck.typed(said).then(ok => { if (ok) setText(t => (t.trim() === said ? '' : t)); }); }
    if (given === undefined && ck.live?.phase === 'feedback' && !text.trim()) return ck.next();
    if (given === undefined && ((!text.trim() && !pics.length) || pics.some(p => !p.id))) return;  // an image still uploading holds the message
    // a typed yes while an offer is up takes its first choice, even while the answer that made the offer is still settling
    if (given === undefined && offer && saysYes(text)) { const opt = offer.asked.asks[0].options?.find(o => !o.off); if (opt) { setText(''); setQueued(false); void takeOffer(offer, opt); return; } }
    // the box is taking a question's answer ("Something else", or a question with no choices): what is sent is that answer
    if (given === undefined && q && answering && text.trim() && !pics.length) { const own = ownAsk?.id === q.ask.id ? ownAsk.picked : []; setText(''); setOwnAsk(null); return answerAsk(q.i, {id: q.ask.id, picked: own, other: text.trim().slice(0, 400)}); }
    if (sending.current) return;
    if (live !== null || (mapUnknown && given === undefined && !!handedIn(text.trim()))) { setQueued(true); return; }
    setQueued(false);
    stopTyping();
    const plots = given?.graph ?? graph;
    if (given?.graph) setGraph(true);
    const quoted = given === undefined ? own ?? lent : null;  // the highlighted words this message is about: this chat's own, or another chat's offered here
    const typed = (given?.text ?? text).trim();
    // Several links and nothing else: one card asks what to do with them. Nothing opens and no map is touched before he says.
    // (on a whiteboard that holds or can hold a map: in a channel the map is not this chat's to change)
    const many = scene.seat.at === 'main' && given === undefined && !pics.length && !quoted ? severalLinks(typed) : null;
    if (many) { const card = linksOffer(many, typed, !!onSource); setText(''); return setOffers(x => [...x.filter(y => y.id !== card.id), card]); }
    // On the Map page a message that hands in a link is not said here: its channel opens and takes the message whole.
    const away = onSource && given === undefined && !pics.length && !quoted ? handedIn(typed) : null;
    // It never lands on the map by itself: he is asked, each time he pastes it. One already on the map just opens its line.
    if (away) {
      const url = away.link.url;
      setText('');
      // (a bare link that is already a line opens that line as a press on it would: its source, and the brief as an offer.
      // With words around it, it is a question about that source, and goes to its channel as one.)
      const line = linkOnMap?.(url);
      if (line && !away.words && onLine) return onLine(line);
      if (line) return onSource!({url, say: typed, add: false});
      return raise(linkOffer(url, typed));
    }
    const t = quoted && typed ? `> ${quoted.split('\n').join('\n> ')}\n\n${typed}` : typed;
    const lastAi = msgs[lastWhere(msgs, m => m.who === 'ai' && !!m.text)]?.text;
    const images = given?.images ?? storedPics(pics);
    // the passage highlighted in the paper rides on this message: the thread shows it, and the tutor is told what "this" is
    // typed while a question stood open: the question folds, and the tutor is told which one was left
    // (so is a message the app writes into a chat with a question open: a skill run, a tutor-mode stop)
    const left = (given === undefined || given.quiet) && openAt >= 0 ? leftOpen(msgs[openAt].asked!) : given?.open;
    const folded = left && openAt >= 0 ? msgs.map((m, j) => j === openAt ? {...m, asked: typedPast(m.asked!)} : m) : msgs;
    const base = given?.before ? [...folded, ...given.before.map(m => ({...m, id: m.id ?? newId()}))] : folded;
    const thread = [...base, {id: newId(), who: 'me' as const, text: t, at: Date.now(), ...(images.length && {images}), ...(passage && t && !quoted && {quote: passage}), ...(given?.picking && {picking: given.picking}), ...(given?.quiet && {quiet: true}), ...(given?.line && {line: true}), ...(left && {open: left})}];
    setEditAsk(null); setBoxHint(null);
    // an offer he typed past was seen and not taken: it is not made again (the ones still waiting behind it were never seen)
    // (a suggestion of the skill bank he typed past was ignored, which is not a no: it only never comes back for that same thing)
    if (given === undefined && offer?.key) { if (offer.key.startsWith(BANK_KEY)) bank.ended(offer.key, 'typed-past'); else declines.decline(offer.key); }
    if (given === undefined && text.trim() && !text.startsWith('/')) { lastQuick.current = wantsOnlyAnswer(text); void comeBack(text.trim().slice(0, 400)); }
    // (a card that was waiting behind a check was never seen: his message folds the check to a chip and the card comes up)
    setSaid(''); setUndo(null); setWiped(null); setOffers(x => (ck.live ? x.filter(o => o.why === 'act') : []));
    const go = () => { setMsgs(thread); if (given === undefined) setText('');  /* (a message the app sends leaves a draft in the box alone) */ setLive(''); picsSent(); if (own) setOwn(null); else if (quoted) onLentUsed?.(); else if (passage && t) onPassage?.(); };
    // the request starts only once the message is on screen: one that fails at once (no key) would otherwise be overwritten by the glide
    if (empty) { sending.current = true; await glide(go); sending.current = false; } else go();
    const mine = ++sendGen.current;
    dispatchEvent(new CustomEvent('pg:sent'));
    trackEvent('chat_sent', {graph: plots, model: model ?? 'default'});
    const yesToTutor = saysYes(t) && tutorOffered(lastAi);
    // A message with one link hands in the source for this sitting, whatever words come with it: it opens beside the chat at once, with no
    // question and no model call, and the tutor is told what was opened and what could be read of it, so its answer is the brief.
    const handed = !full && (!given?.quiet || given.line) && !images.length ? handedIn(typed) : null;
    if (handed) return handIn(thread, handed.link, plots, mine);
    // Only an address the learner pasted, or their yes to an offer, is settled here. Something named in words ("show me the
    // latest research on world models") goes to the tutor, which looks it up and opens what it chose: asking "Open …?" first
    // put a question between the learner and the answer, about a thing no one had found yet.
    if (((mightOpen(t) && /https?:\/\//i.test(t)) || yesToTutor) && !full && !given?.quiet && !given?.plain) {
      const found = await ai.intent(t, msgs.filter(m => m.text).slice(-4).map(({who, text}) => ({who, text})), yesToTutor).catch(() => null);
      if (sendGen.current !== mine) return;  // Stop was pressed while this was being worked out
      // a paper or page named without its address cannot be opened from here (the panel would come up empty): the tutor finds it and offers it
      const it = found && (found.kind === 'youtube' || (found.url && paperSrc(found.url))) ? found : null;
      // they already said yes to the tutor's offer, so it opens without asking a second time
      if (it && yesToTutor) { setLive(null); onOpenBeside(await paneFor(token, it)); dispatchEvent(new CustomEvent('pg:opened')); return; }
      if (it && !declines.has(openKey(it))) { setLive(null); raise({...openOffer(it, undefined, thread), why: 'act'}); return; }
    }
    ask(thread, false, plots);
  };
  useEffect(() => { if (queued && live === null && !mapUnknown) { if (text.trim() || pics.length) send(); else setQueued(false); } }, [queued, live, mapUnknown]);
  // Stop always ends the wait: with no request under way yet (or one that already ended), the thread just stops showing Thinking
  // (an answer that has ended and is waiting for its stored row is left alone: ending that wait would drop it from the thread)
  // (the server is told first: the request being let go of is also what a reload looks like, and that does not stop an answer)
  const stop = () => {
    const f = pane.panelId ? inFlight.get(pane.panelId) : undefined;
    if (pane.panelId && (abort.current || f || waitingOn.current !== null)) void stopTurn({panelId: pane.panelId as Id<'panels'>}).catch(() => undefined);
    if (abort.current) abort.current.abort(); else if (f) f.stop(); else if (waitingOn.current !== null) { waitingOn.current = null; settle(); } else if (awaiting.current === null) { sendGen.current++; settle(); }
  };
  // Send now: the answer under way is stopped (what it wrote so far is kept) and the waiting message goes out as soon as it settles
  const canSend = (!!text.trim() || pics.length > 0) && !pics.some(p => !p.id) && !text.trimStart().startsWith('/');  // a slash command is never worth stopping an answer for
  const sendNow = () => { if (live === null || !canSend) return; setQueued(true); stop(); };
  const endEdit = (i: number) => { setEditing(null); requestAnimationFrame(() => threadRef.current?.querySelector<HTMLElement>(`[data-edit="${i}"]`)?.focus()); };
  const retry = () => {
    const i = lastWhere(msgs, m => m.who === 'me' && (!!m.text || !!m.images?.length));
    if (i < 0 || live !== null) return;
    setUndo(msgs); drop(msgs.slice(i + 1)); setMsgs(msgs.slice(0, i + 1)); setLive(''); ask(msgs.slice(0, i + 1)); inputRef.current?.focus();
  };
  const saveEdit = () => {
    if (!editing || !editing.text.trim() || live !== null) return;
    const thread = [...msgs.slice(0, editing.i), {...msgs[editing.i], text: editing.text.trim(), at: Date.now()}];
    setUndo(msgs); drop(msgs.slice(editing.i + 1)); setEditing(null); setMsgs(thread); setLive(''); ask(thread); inputRef.current?.focus();
  };
  // Hide folds a message to one line: it stays in the chat and the tutor still has it. Delete takes it out of the chat and out of
  // what the tutor is given. A session-backed tutor remembers its own turns, so its count is raised (as /clear does): the next
  // message starts a new session from the thread as it now stands.
  const hideMsg = (i: number, on: boolean) => setMsgs(x => x.map((y, j) => { if (j !== i) return y; const {hidden: _, ...rest} = y; return on ? {...rest, hidden: true} : rest; }));
  const delMsg = (i: number) => {
    if (live !== null) return;
    setUndo(msgs); setUndoDel(true); drop([msgs[i]]); setMsgs(msgs.filter((_, j) => j !== i)); set({cleared: (pane.cleared ?? 0) + 1});
    if (editing) setEditing(null);
  };
  // ---- slash commands (commands.ts): "/" in the box opens a menu above it; what is picked happens here and is never sent
  const keys = useKeys();
  const prov = keys.provider && keys.keys[keys.provider] ? keys.provider : null;
  const defModel = prov ? keys.models[prov] ?? PROVIDERS[prov].chat : '';
  const models = !prov ? [] : PROVIDERS[prov].models.some(m => m.id === defModel) ? PROVIDERS[prov].models : [{id: defModel, label: defModel}, ...PROVIDERS[prov].models];
  // only the local Claude session takes a thinking effort here; the other providers each spell it their own way, so they are not offered one
  const effort = bySession ? pane.effort ?? null : null;
  const scene: Scene = {streaming: live !== null, hasThread: msgs.length > 0, hasAsked: msgs.some(m => m.who === 'me' && (!!m.text || !!m.images?.length)),
    models, model: model ?? defModel, defaultModel: defModel, canEffort: bySession, effort, place, seat};
  const [cmdOff, setCmdOff] = useState(false);  // Escape closed the menu; the text stays, and typing opens it again
  const [cmdAt, setCmdAt] = useState<number | null>(null);  // null: nothing chosen yet, so the first one that can run is marked
  // the "/" button pressed over a draft: the list shows without touching what is typed (its two commands that rewrite the box are left out)
  const [cmdPeek, setCmdPeek] = useState(false);
  const items = cmdOff ? [] : cmdPeek ? menuFor('/', scene).filter(i => i.run.do !== 'model' && i.run.do !== 'effort') : menuFor(text, scene);
  const at = markedAt(text, cmdAt, items, cmdPeek), menuAt: Item | null = items[at] ?? null, parsedOff = cmdOff;
  const cmdRef = useRef<HTMLUListElement>(null);
  useEffect(() => { cmdRef.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block: 'nearest'}); }, [at, items.length]);
  // one quiet line above the box: what a command just did, or the list /help shows. It goes on its own, or at the next keystroke.
  const [cmdNote, setCmdNote] = useState<{text: string; stay?: boolean} | {help: true} | null>(null);  // stay: something is under way (a brief being written), so no timer clears it
  useEffect(() => { if (!cmdNote || ('stay' in cmdNote && cmdNote.stay)) return; const t = setTimeout(() => setCmdNote(null), 'help' in cmdNote ? 20_000 : 6000); return () => clearTimeout(t); }, [cmdNote]);
  // the list opens above the box; while the chat is empty the box sits mid-panel, so it takes whichever side has more room, and never leaves the panel
  const cmdOpen = items.length > 0 || !!cmdNote;
  // a press anywhere outside the box and its list puts the list away (the typed text stays, and typing opens it again)
  useEffect(() => {
    if (!cmdOpen) return;
    // (the note that /help leaves goes at a press in the box too: it reads as stuck when only a keystroke or a timer clears it)
    const on = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest?.('.p-cmd-note')) setCmdNote(n => (n && 'stay' in n && n.stay ? n : null));
      if (!t.closest?.('.p-chat-shell')?.contains(inputRef.current)) { setCmdOff(true); setCmdPeek(false); }
    };
    document.addEventListener('pointerdown', on, true); return () => document.removeEventListener('pointerdown', on, true);
  }, [cmdOpen]);
  const [cmdFit, setCmdFit] = useState<{below: boolean; max: number}>({below: false, max: 296});
  useLayoutEffect(() => {
    const f = inputRef.current?.closest('.p-chat-shell')?.getBoundingClientRect(), c = inputRef.current?.closest('.p-chat')?.getBoundingClientRect();
    if (!cmdOpen || !f || !c) return;
    const above = f.top - c.top - 14, below = c.bottom - f.bottom - 14, down = empty && below > above;
    setCmdFit(x => { const next = {below: down, max: Math.max(120, Math.min(296, down ? below : above))}; return x.below === next.below && x.max === next.max ? x : next; });
  }, [cmdOpen, empty, items.length]);
  // /clear: the thread goes and the chat's session starts over (its count of clears rides to the bridge); kept 8s for Undo
  const [wiped, setWiped] = useState<{msgs: Msg[]; cleared: number | undefined} | null>(null);
  useEffect(() => { if (!wiped) return; const t = setTimeout(() => setWiped(null), 8000); return () => clearTimeout(t); }, [wiped]);
  const clear = () => {
    if (live !== null || !msgs.length) return;
    setWiped({msgs, cleared: pane.cleared});
    setUndo(null); setOffers([]); setErr(null); setEditing(null); setQueued(false); setQuote(null); setOwn(null);
    drop(msgs); setMsgs([]); set({cleared: (pane.cleared ?? 0) + 1});
    setSaid('Chat cleared');
  };
  // the rows come back under fresh ids (the removed ones are tombstoned on the server), and the old count brings the old session back
  const unclear = () => {
    if (!wiped || live !== null) return;
    setMsgs([...wiped.msgs.map(m => ({...m, id: newId()})), ...msgs]); set({cleared: wiped.cleared});
    setWiped(null); setSaid('Chat restored'); requestAnimationFrame(() => inputRef.current?.focus());
  };
  /** The place a question came from: the video's second, the message of this thread, or the line's own channel. */
  const openSource = (f: From) => {
    if (f.videoId !== undefined && f.t !== undefined && (!f.boardId || f.boardId === boardId)) return seekVideo(f.t, f.videoId);
    const row = f.messageId && threadRef.current?.querySelector(`[data-mark="${CSS.escape(f.messageId)}"]`);
    if (row) return row.scrollIntoView({block: 'start', behavior: 'smooth'});
    const line = f.boardId && f.boardId !== boardId && bank.lines?.find(l => l.boardId === f.boardId);
    if (line) return void onLine?.(line.id);
    setCmdNote({text: f.kind === 'chat' ? 'It came up earlier in this chat. Scroll up to find it.' : 'Open that source to see it.'});
  };
  // ---- the skill bank (autoSkills.ts): at a moment the app can see, at most one suggestion goes on the box. Never while
  // an answer streams, never on top of a question, an offer or a check, and never more than one for one tutor answer.
  const bank = useBank(boardId, !!bankOn), reask = useMutation(api.memory.evidence.append);
  const wanted = useRef<Moment | null>(null), calm = useRef(false), lastQuick = useRef(false), cameBack = useRef(new Set<string>());
  /** He asked about an idea he met a day or more ago: its next check comes within two days. Nothing is offered or said. */
  const comeBack = async (said: string) => {
    const l = await bank.ledger().catch(() => null), idea = l && reasked(said, l, Date.now());
    // (row 7: the same idea asked about three times this sitting, or at two sittings)
    const named = l?.ideas.find(i => names(said, i));
    if (named) { const n = askedAbout(named.id); if (n.times >= 3 || n.sittings >= 2) fire({kind: 'asked', ideaId: named.id, ...n}); }
    if (!idea || !boardId || cameBack.current.has(idea)) return;
    cameBack.current.add(idea);
    void reask({item: 'Asked about it again', source: 'reask', result: 'skip', nodeId: idea as Id<'nodes'>, boardId: boardId as Id<'whiteboards'>}).catch(() => undefined);
  };
  calm.current = live === null && !docked && !ck.live && !ck.paused && !text.trim();
  // A moment waits in `wanted` until the box is calm and the bank's record is read, then is offered once. fire holds
  // nothing of the render it was made in: a listener set once would offer through an old render's bank (its record not
  // yet read), and every such offer came to nothing.
  const [nudge, setNudge] = useState(0);
  const momentAt = useRef(0), mountedAt = useRef(Date.now());
  // (a moment already waiting keeps its place: the next one is asked about once that one is shown or let go)
  const waiting = useRef<{m: Moment; at: number}[]>([]);
  const fire = (m: Moment) => { if (wanted.current) { if (waiting.current.length < 3) waiting.current.push({m, at: Date.now()}); return; } wanted.current = m; momentAt.current = Date.now(); setNudge(n => n + 1); };
  const nextQueued = () => { const q = waiting.current.shift(); if (q) { wanted.current = q.m; momentAt.current = q.at; setNudge(n => n + 1); } };
  const raiseBank = (o: Pick<Offer, 'key' | 'header' | 'prompt' | 'yes' | 'act' | 'also'>) => raise(offerOf({id: `${BANK_KEY}${o.key}`, why: 'suggestion', header: o.header, prompt: o.prompt, key: `${BANK_KEY}${o.key}`, no: 'Not now',
    options: [{label: o.yes, act: {do: 'bank', act: o.act}}, ...(o.also ? [{label: o.also.label, act: {do: 'bank' as const, act: o.also.act}}] : [])]}));
  /** The card for a moment, once the box is free. Held while he types, scrolls, watches or has just opened the source
   *  (triggers.ts held), asked again every two seconds, and let go unseen once it is too old (withdrawn). */
  const suggest = async (m: Moment, at: number) => {
    const o = await bank.offerFor(m).catch(e => { if (import.meta.env.DEV) console.info('[offers] failed', String(e)); return null; });
    if (import.meta.env.DEV) console.info(`[offers] ${m.kind}${m.quick ? " (quick)" : ""}: ${o ? `${o.skill} "${o.prompt}"` : 'nothing'}`);
    if (!o || gone.current) return nextQueued();
    const t = TRIGGERS[o.skill], s = sitting();
    if (withdrawn(t, at, Date.now())) return nextQueued();
    if (!calm.current || held({trigger: t, now: Date.now(), lastTyped: s.typed, lastScrolled: s.scrolled, ...(place.kind === 'source' && {openedAt: mountedAt.current}), playing: videoPlaying()})) {
      if (!wanted.current) { wanted.current = m; momentAt.current = at; }
      return void setTimeout(() => setNudge(n => n + 1), 2000);
    }
    bank.shown(o);
    raiseBank(o);
    // a test offered on a finished line (the one finish-line card, under the offers' caps): its first question is
    // written while he reads the card, so taking it opens on a question (checkWrite.ts, one in the chamber)
    if (o.act.do === 'test' && o.act.scope.kind === 'line' && o.act.scope.boardId) void keyed(token, '/check/write', {boardId: o.act.scope.boardId, chamber: true, kept: true}).catch(() => undefined);
    waiting.current = [];  // (one card for a stretch of moments: the rest would be held back by the gap anyway)
  };
  // (what happened during an answer, or while a card or a check had the box, is offered once the answer has ended and the box is free)
  useEffect(() => {
    const m = wanted.current, at = momentAt.current;
    if (!m || live !== null || !bank.ready) return;
    const t = setTimeout(() => { if (wanted.current !== m || !calm.current || gone.current) return; wanted.current = null; void suggest(m, at); }, 600);
    return () => clearTimeout(t);
  }, [nudge, live, docked?.id, !!ck.live, bank.ready, !!text.trim()]);
  // a piece of material finished: the video beside this chat played to its end (once per video a page load)
  const watchingRef = useRef(watching); watchingRef.current = watching;
  const ended = useRef(new Set<string>());
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{src: string}>).detail;
      if (!boardId || !d?.src || watchingRef.current?.src !== d.src || ended.current.has(d.src)) return;
      ended.current.add(d.src);
      const line = bank.lines?.find(l => l.boardId === boardId);
      fire({kind: 'piece-done', nodeId: line?.id ?? boardId, boardId, text: line?.text ?? 'this video'});
    };
    addEventListener(PIECE_DONE, on); return () => removeEventListener(PIECE_DONE, on);
  }, [boardId, bank.lines]);
  // a line of the map going from open to done, by the tutor's finish_line or its circle
  const lineWas = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    if (!bank.lines) return;
    const was = lineWas.current; lineWas.current = new Map(bank.lines.map(l => [l.id, l.state]));
    const done = was && bank.lines.find(l => l.state === 'done' && was.get(l.id) === 'open' && l.boardId);
    if (done) fire({kind: 'line-done', nodeId: done.id, boardId: done.boardId!, text: done.text, ...(done.next && {next: done.next}), ...(lastQuick.current && {quick: true})});
  }, [bank.lines]);
  // opening a whiteboard: a line's channel he has not started yet, or else the start of a sitting
  const greeted = useRef(false);
  useEffect(() => {
    if (!bankOn || !boardId || greeted.current || !bank.lines || !bank.ready || live !== null) return;
    greeted.current = true;
    // a suggestion that was standing here when the page went away goes back up, in place of a new one
    // a talk through a missed question, asked for from another whiteboard, is this chat's first message
    const talk = takeTalk(boardId);
    if (talk) return void requestAnimationFrame(() => sendRef.current({text: talk}));
    const was = bank.standing();
    if (was) return raiseBank(was);
    const own = bank.lines.find(l => l.boardId === boardId), fresh = !msgs.some(m => (m.who === 'me' && !m.quiet && !m.line) || m.chose), briefed = msgs.some(m => m.who === 'ai' && !!m.text.trim());
    if (!wanted.current) fire(own && own.state === 'open' && fresh ? {kind: 'line-opened', nodeId: own.id, boardId, fresh, briefed, text: own.text, learn: own.learn, ...(own.source && {source: true}), ...(!!handedVideo && {video: true})} : {kind: 'sitting-start', boardId, awayDays: 0});
  }, [bank.lines, bank.ready, live]);
  const takeBank = (a: BankAct, label: string) => {
    if (a.do === 'check') return void runCheck(a.ask, label);
    if (a.do === 'test') return startTest(a.scope, on => void makeKept(on), boardId);
    if (a.do === 'lesson') return void lessonFor(a.scope);
    if (a.do === 'due-test') { setCmdNote({text: 'Making your test…', stay: true}); return void makeTest(a.mapId, {due: true}).then(none => { if (!gone.current) setCmdNote(none ? {text: none} : null); }); }
    if (a.do === 'talk') return void talkThrough(a.ideaId);
    if (a.do === 'later') return void bank.ledger().then(l => { if (l) bank.later(l.map, a.scope); setCmdNote({text: 'I will ask at your next sitting tomorrow.'}); }).catch(() => undefined);
    // the guess is his message to the tutor; the ledger gets one row that weighs nothing, so it is on record that he guessed
    if (boardId) void reask({item: `Guess before the source: ${a.about}`.slice(0, 300), source: 'guess', result: 'skip', boardId: boardId as Id<'whiteboards'>}).catch(() => undefined);
    requestAnimationFrame(() => sendRef.current({text: a.text, before: [{who: 'me', text: label, at: Date.now()}], quiet: true}));
  };
  // the missed question, his answer and the passage, said in its source's chat (here, or that whiteboard once it opens)
  const talkThrough = async (ideaId: string) => {
    const t = await convex.query(api.practice.talkFor, {nodeId: ideaId as Id<'nodes'>}).catch(() => null);
    if (!t) return void setCmdNote({text: 'That question is not on record any more. Ask about it here.'});
    if (t.boardId === boardId) return void requestAnimationFrame(() => sendRef.current({text: t.text}));
    talkOnOpen(t.boardId, t.text); goToBoard(t.boardId);
  };
  const runCheck = async (a: CheckAsk, shown: string) => {
    if (live !== null) return;
    // (no tutor turn: the app writes and checks the questions itself, and says in one line when there is nothing to ask)
    const none = await ck.start(a, shown).catch(() => 'The check could not start. Try again.');
    if (!gone.current && none) setCmdNote({text: none});
  };
  const runItem = (it: Item) => {
    const r = it.run;
    if (it.disabled) { if (!items.length) setCmdNote({text: it.disabled}); return; }  // in the open menu the row itself says why
    if (r.do === 'model' || r.do === 'effort') { setText(`/${r.do} `); setCmdAt(null); setCmdOff(false); setQueued(false); return; }  // their choices are the next list
    if (!cmdPeek) setText('');
    setCmdPeek(false); setCmdAt(null); setCmdOff(false); setQueued(false);
    if (r.do === 'skill') {
      // a skill is a turn the tutor runs: the thread shows the command as said, the tutor reads the skill's own message
      const turn = turnOf(r.id, scene);
      if (!turn) return;
      if ('say' in turn) setCmdNote({text: turn.say});
      else if ('tell' in turn) void send({text: turn.tell, before: [{who: 'me', text: `/${r.id}`, at: Date.now()}], quiet: true});
      else if (turn.app === 'check') void makeKept();
      else if (!onBrief) setCmdNote({text: 'A brief is written from a saved whiteboard. Open or ask something here first.'});
      else { setCmdNote({text: 'Writing a brief from what is on this whiteboard. This takes about a minute.', stay: true}); void onBrief().then(line => { if (!gone.current) setCmdNote(line ? {text: line} : null); }); }
      return void inputRef.current?.focus();
    }
    if (r.do === 'map') {
      // where this chat sits decides it: a turn the tutor runs, a card on the box, or one line (commands.ts mapRun)
      const run = mapRun(scene);
      if (run.show) onShowMap?.();
      if ('say' in run) setCmdNote({text: run.say});
      else if ('tell' in run) void send({text: run.tell, before: [{who: 'me', text: '/map', at: Date.now()}], quiet: true});
      else { setOffers(x => [...x.filter(y => y.id !== run.dock.id), run.dock]); }
      return void inputRef.current?.focus();
    }
    if (r.do === 'clear') clear();
    else if (r.do === 'retry') retry();
    else if (r.do === 'context') dispatchEvent(new CustomEvent('pg:context'));
    else if (r.do === 'help') setCmdNote({help: true});
    else if (r.do === 'set-model') { setModel(r.id === defModel ? null : r.id); setCmdNote({text: `This chat now uses ${models.find(m => m.id === r.id)?.label ?? r.id}.`}); }
    else if (r.do === 'set-effort') { set({effort: r.effort ?? undefined}); setCmdNote({text: r.effort ? `Thinking effort for this chat: ${r.effort}.` : 'Thinking effort for this chat: the model decides.'}); }
    if (r.do !== 'context') inputRef.current?.focus();
  };
  // the board keeps a chat on screen while it answers or holds something unsent (see swapIn)
  const busyWhy = live !== null ? 'answering' as const : text.trim() || pics.length || offer ? 'draft' as const : null;
  useEffect(() => { onBusy?.(busyWhy); }, [busyWhy]);
  useEffect(() => () => onBusy?.(null), []);
  const lastAi = lastWhere(msgs, m => m.who === 'ai' && !m.ask && !m.file && !m.error && !m.asked && !m.chose && !m.offered && !m.check);
  // the chat named a goal the thread is turning into: the offer to make a course of it, on the box
  const ideaGoal = onIdea && live === null && msgs[lastAi]?.idea !== 'no' ? msgs[lastAi]?.text.match(IDEA)?.[1].trim() : undefined;
  // a project's steps are drafted and none is started: the box offers to open the first one, in its own channel as every
  // line opens (mapPage.ts). It waits for the answer to end, follows the steps as they change, and goes once one is started.
  const stepKey = firstStep && live === null ? `${firstStep.key}/${firstStep.id}/${firstStep.text}` : null;
  useEffect(() => {
    setOffers(x => x.filter(y => !y.id.startsWith('first-step:')));
    if (!firstStep || live !== null) return;
    const name = firstStep.text.length > 70 ? `${firstStep.text.slice(0, 69).trimEnd()}…` : firstStep.text;
    raise(offerOf({id: `first-step:${firstStep.id}`, header: 'Project', prompt: `The steps are set. Open the first one, "${name}"?`, key: firstStep.key, no: 'Not now',
      options: [{label: 'Open it', hint: 'In a channel of its own', act: {do: 'open-line', nodeId: firstStep.id}}]}));
  }, [stepKey]);
  useEffect(() => { if (ideaGoal) raise(offerOf({id: `course:${ideaGoal}`, header: 'Course', prompt: `Make a course from this? ${ideaGoal}`, key: `course:${ideaGoal.toLowerCase()}`, options: [{label: 'Start the course', act: {do: 'course', goal: ideaGoal}}]})); }, [ideaGoal]);
  sendRef.current = send;
  const turn = Math.max(0, lastWhere(msgs, m => m.who === 'me'));
  const livePlan = live === null ? null : planOf(live), liveText = live === null ? '' : shown(live, true);
  // the plus (plusList.ts): what he picked from it
  const pickPlus = (id: Exclude<PlusId, 'file'>) => {
    const scope: Scope = place.kind === 'map' && boardId ? {kind: 'map', mapId: boardId} : {kind: 'piece', boardId: boardId ?? '', text: place.kind === 'source' ? place.title : 'this chat'};
    const typeIn = (t: string) => { setText(t); requestAnimationFrame(() => { const el = inputRef.current; el?.focus(); el?.setSelectionRange(t.length, t.length); }); };
    const run = (cmd: string) => { const it = exactCommand(cmd, scene); if (it) runItem(it); };
    if (id === 'link') return typeIn('https://');
    if (id === 'draft-map') return typeIn('I want to learn ');
    if (id === 'tutor-mode') return void (watching && dispatchEvent(new CustomEvent(TUTOR_MODE, {detail: {src: watching.src}})));
    if (id === 'test') return startTest(scope, on => void makeKept(on), boardId);
    if (id === 'lesson') return void lessonFor(scope);
    if (id === 'change-map') return run('/map');
  };
  const composer = (
    <ChatBox text={text} onText={t => { setText(t); setCmdAt(null); setCmdOff(false); setCmdPeek(false); setCmdNote(n => (n && 'stay' in n && n.stay ? n : null)); if (!t.trim()) setQueued(false); }} onSend={send} canSend={(!!text.trim() || pics.length > 0) && !pics.some(p => !p.id)}
      inputRef={inputRef} style={{viewTransitionName: `composer-${pane.id}`, viewTransitionClass: 'composer'} as React.CSSProperties}
      placeholder={ck.live?.phase === 'asking' && ck.live.item.form === 'words' ? 'Type your answer' : boxAsk ?? (lent && !own ? 'Ask about the highlighted words' : passage ? 'Ask about the highlighted passage' : answering ? q!.ask.otherHint ?? 'Type your answer' : boxHint ? boxHint : q ? 'Or just tell me' : offer ? 'Or tell me what you want instead' : empty ? hint ?? 'Ask anything, or drop in a paper or an image' : 'Reply')}
      graph={{on: graph, set: setGraph}} onStop={live !== null ? stop : undefined} sendTour="send"
      input={{
        ...(items.length > 0 && {role: 'combobox', 'aria-expanded': true, 'aria-haspopup': 'listbox' as const, 'aria-autocomplete': 'list' as const, 'aria-controls': `cmd-${pane.id}`, 'aria-activedescendant': `cmd-${pane.id}-${at}`}),
        onPaste: e => { const fs = [...e.clipboardData.files].filter(f => imageType(f)); if (pasteIsImage(fs.length, [...e.clipboardData.types], e.clipboardData.getData('text/plain'))) { e.preventDefault(); take(fs); } },
        onKeyDown: e => {
          if (items.length) {  // the command menu takes the arrows, Enter, Tab and Escape while it is open
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setCmdAt(stepMark(at, e.key === 'ArrowDown' ? 1 : -1, items.length)); return; }
            if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); if (menuAt) runItem(menuAt); else setCmdAt(stepMark(at, 1, items.length)); return; }
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setCmdOff(true); setCmdPeek(false); return; }
          } else if (e.key === 'Escape' && cmdNote) { e.preventDefault(); e.stopPropagation(); setCmdNote(null); return; }
          if (e.key === 'Escape' && live !== null) { e.preventDefault(); stop(); return; }
          // with nothing typed, Escape is the prompt's no and the arrows step into its choices (with words in the box the keys are the box's own)
          if (ck.live?.phase === 'asking' && !text && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return ck.skip(); }
          if (docked && !text && e.key === 'Escape' && !(question && q?.ask.must)) { e.preventDefault(); e.stopPropagation(); return noToDocked(); }
          if (docked && !text && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { const rows = e.currentTarget.form?.querySelectorAll<HTMLElement>('.p-need [data-ask-row]:not(:disabled)'); const row = rows?.[e.key === 'ArrowUp' ? rows.length - 1 : 0]; if (row) { e.preventDefault(); row.focus(); } }
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && live !== null && !e.nativeEvent.isComposing) { e.preventDefault(); sendNow(); return; }
        },
      }}
      above={<>
        {extra && <div className="p-test-card p-asks">{extra}</div>}
        {lesson?.chip}
        {lesson?.card ? lesson.card : <>
        {ck.paused && <CheckChip n={ck.paused.n} of={ck.paused.of} onResume={ck.resume} onStop={ck.stop} />}
        {ck.live && ck.plan && live === null ? <CheckCard plan={ck.plan} live={ck.live} grading={ck.grading} err={ck.err} onTap={ck.tap} onDunno={ck.dunno} onNext={() => { ck.next(); inputRef.current?.focus(); }} onSource={openSource} onRetry={ck.retry}
          onStop={() => { ck.stop(); inputRef.current?.focus(); }} toBox={() => inputRef.current?.focus()} />
        : docked && <DockedPrompt key={docked.id} docked={docked} ask={question && q ? q.ask : docked.asked.asks[0]} was={question ? q?.was : undefined} at={question && q ? q.set.asks.indexOf(q.ask) + 1 : 1}
          own={answering} grab={docked.need === 'question' && !text && matchMedia('(pointer: fine)').matches}
          onAnswer={a => q && answerAsk(q.i, a)} onAct={o => offer && void takeOffer(offer, o)} onNo={noToDocked}
          onOwn={picked => { if (q) setOwnAsk({id: q.ask.id, picked}); inputRef.current?.focus(); }} toBox={() => inputRef.current?.focus()} />}
        </>}
      </>}
      within={<>
        <Pics pics={pics} onDrop={key => { dropPic(key); inputRef.current?.focus(); }} />
        {own ? <div className="p-passage" role="group" aria-label="The words from this chat your message will be about">
          <span className="p-passage-src">From this chat</span>
          <span className="p-passage-text">{own}</span>
          <span className="p-passage-side" role="group" aria-label="Where your question is asked">
            {onSide && <button type="button" className="p-toggle" aria-pressed={where === 'side'} data-tip={where === 'side' ? 'Asking on the side. Click to ask here.' : 'Ask on the side'} onClick={() => { setWhere(where === 'side' ? 'here' : 'side'); inputRef.current?.focus(); }}><span>Side chat</span></button>}
            {onNew && <button type="button" className="p-toggle" aria-pressed={where === 'new'} data-tip={where === 'new' ? 'Asking in a new panel. Click to ask here.' : 'Ask in a new panel'} onClick={() => { setWhere(where === 'new' ? 'here' : 'new'); inputRef.current?.focus(); }}><span>New chat</span></button>}
          </span>
          <button type="button" className="p-passage-x" aria-label="Remove the highlighted words" data-tip="Remove" onClick={() => { setOwn(null); inputRef.current?.focus(); }}><XMarkIcon /></button>
        </div> : lent ? <div className="p-passage" role="group" aria-label="The words highlighted in another chat your message will be about">
          <span className="p-passage-src">From the other chat</span>
          <span className="p-passage-text">{lent}</span>
          <button type="button" className="p-passage-x" aria-label="Remove the highlighted words" data-tip="Remove" onClick={() => { onLentOff?.(); inputRef.current?.focus(); }}><XMarkIcon /></button>
        </div> : passage && <div className="p-passage" role="group" aria-label="The highlighted passage your message will be about">
          <span className="p-passage-src">{sourceLine(passage)}</span>
          <span className="p-passage-text">{passage.text}</span>
          {passage.trimmed && <span className="p-passage-cut" data-tip="Only the first part is sent">shortened</span>}
          <button type="button" className="p-passage-x" aria-label="Remove the highlighted passage" data-tip="Remove" onClick={() => { onPassage?.(); inputRef.current?.focus(); }}><XMarkIcon /></button>
        </div>}
      </>}
      menu={<>
        {items.length > 0 && <ul ref={cmdRef} className="p-cmd" id={`cmd-${pane.id}`} role="listbox" aria-label={text.includes(' ') ? 'Choices' : 'Commands'} data-below={cmdFit.below || undefined} style={{maxHeight: cmdFit.max}}>
          {items.map((it, i) => <li key={it.key} id={`cmd-${pane.id}-${i}`} role="option" aria-selected={i === at} aria-disabled={!!it.disabled || undefined} className="p-cmd-item"
            onMouseDown={e => e.preventDefault()} onMouseMove={() => { if (i !== at) setCmdAt(i); }} onClick={() => runItem(it)}>
            <span className="p-cmd-name">{it.label}</span><span className="p-cmd-hint">{it.disabled ?? it.hint}</span>{it.current && <CheckIcon className="p-cmd-on" aria-label="In use" />}
          </li>)}
        </ul>}
        {!items.length && cmdNote && <div className="p-cmd-note" role="status" data-below={cmdFit.below || undefined} style={{maxHeight: cmdFit.max}}>
          {'help' in cmdNote ? <dl className="p-cmd-help">{helpLines(scene).map(l => <div key={l.name}><dt>{l.name}</dt><dd>{l.hint}</dd></div>)}</dl> : cmdNote.text}
        </div>}
      </>}
      attach={<Plus groups={plusList({place, seat, hasThread: msgs.length > 0, tutorOff: !!watching && !watching.tutor})} onFiles={take} onPick={pickPlus} />}
      status={<>
        {queued && <span className="p-queued" role="status">Queued</span>}
        {live !== null && canSend && <button type="button" className="p-send-now" data-queued={queued || undefined} data-tip="Stop the answer and send now" onClick={sendNow}>Send now</button>}
      </>} />
  );
  // (no starters under an empty chat: the plus holds what can be done here, and typed slash commands work unnamed)
  const starters = null;
  const handlers: RowAct = {reopenAsk, source: openSource, hide: hideMsg, del: delMsg, edit: (i, text) => setEditing({i, text}), saveEdit, endEdit, flipPlan, retry, openBeside: p => onOpenBeside(p),
    quote: q => { if (!jumpToQuote(threadRef.current, q)) onQuoteElsewhere?.(q); }};
  const latest = useRef(handlers);
  useLayoutEffect(() => { latest.current = handlers; });
  const rowAct = useMemo(() => Object.fromEntries(Object.keys(latest.current).map(k => [k, (...a: unknown[]) => (latest.current[k as keyof RowAct] as (...x: unknown[]) => void)(...a)])) as RowAct, []);
  const row = (m: Msg, i: number) => <ThreadRow key={i} m={m} i={i} act={rowAct} busy={live !== null} askLive={live === null && i === lastSet && !msgs.slice(i + 1).some(x => x.who === 'ai' && !!x.text)}
    editText={editing?.i === i ? editing.text : null} retryHere={i === msgs.length - 1 && live === null} isLastAi={i === lastAi}
    actions={i !== lastAi || (live === null && !err)} planOn={planOpen.has(i)} video={!!video} when={m.at ? ago(m.at) : null} />;
  return (
    <div className={`p-chat${drag ? ' p-drag' : ''}${empty ? ' p-chat-empty' : ''}`}
      onKeyDown={e => { if (e.key === 'Escape' && live !== null) stop(); }}
      onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true); } }} onDragLeave={() => setDrag(false)}
      onDrop={e => { const fs = [...e.dataTransfer.files]; if (!fs.length) return; e.preventDefault(); setDrag(false); take(fs); }}>
      <p className="p-sr" role="status">{said}</p>
      {empty ? <div className="p-chat-start"><p className="p-chat-hello" style={{viewTransitionName: `hello-${pane.id}`, viewTransitionClass: 'hello'} as React.CSSProperties}>{TOPIC_ASK}</p>{composer}{starters}{under}{wiped && <div className="p-undo" role="status"><span>Chat cleared.</span><button type="button" className="p-btn p-btn-sm" onClick={unclear}>Undo</button></div>}{err && <p className="p-err" role="alert">{err}</p>}</div> : <>
        {/* the answers a test is built from, on its builder's chat only. In a tutor's chat the thread keeps each question with
            its answer, and this line read as a stray grey note above it ("understand the ideas", for a question he skipped) */}
        {onBuildAsk && <AskRecap parts={recap(sets)} onPick={changeAsk} disabled={live !== null} />}
        <div className="p-thread-wrap" ref={wrapRef} data-more={!pinned || undefined}>
          <div className="p-thread" ref={threadRef} onScroll={onScroll} onMouseUp={pick} onKeyUp={pick}
            onClick={e => { const t = timeOfLink((e.target as HTMLElement).closest('a')?.getAttribute('href')); if (t !== null) { e.preventDefault(); seekVideo(t); } }}>
            <Theme theme={themes[defaultThemeSlug as keyof typeof themes]} mode={theme}>
              <div className="p-thread-col">
                {msgs.slice(0, turn).map(row)}
                <div className="p-turn" ref={turnRef} data-tour="chat-turn">
                  {msgs.slice(turn).map((m, j) => row(m, turn + j))}
                  {live !== null && (liveText
                    ? <div className="p-msg-ai"><PlanLine text={live} open={planOpen.has(msgs.length)} flip={() => flipPlan(msgs.length)} />{partsOf(live, true).map((part, k) => typeof part === 'string' ? <Answer key={k} isStreaming>{part}</Answer> : isMade(part) ? <Made key={k} row={part} /> : isClip(part) ? <Clip key={k} row={part} onPanel={onOpenBeside} /> : <Shots key={k} row={part} />)}{working && madeCount(live) <= madeAt.current && <p className="p-making" role="status">{working}…</p>}{!working && <StillWorking text={live} />}</div>
                    : <div className="p-think" role="status"><span className="p-shimmer">{working || (livePlan!.steps.length || !livePlan!.open) && livePlan!.line || 'Thinking'}</span><span className="p-think-dots" aria-hidden="true"><i /><i /><i /></span><Elapsed /></div>)}
                  {err && live === null && <div className="p-msg-err"><p className="p-err" role="alert">{err}</p><button type="button" className="p-btn" onClick={() => { setErr(null); setLive(''); ask(msgs); }}><ArrowPathIcon />Retry</button></div>}
                </div>
              </div>
            </Theme>
            <Marks attr="data-mark" marks={pane.marks ?? NO_MARKS} onChange={marks => { const live = stampVideo(pane.marks ?? NO_MARKS, liveMarks(marks, on => msgs.some(m => m.id === on)), videoAt?.() ?? null); set({marks: live.length ? live : undefined}); }} />
          </div>
          <button type="button" className="p-to-end" data-show={!pinned || undefined} aria-label="Scroll to the latest message" tabIndex={pinned ? -1 : 0} aria-hidden={pinned} onClick={() => { toEnd(true); inputRef.current?.focus(); }}><ArrowDownIcon /></button>
        </div>
        {undo && <div className="p-undo" role="status"><span>{undoDel ? 'Message deleted.' : 'Answer replaced.'}</span><button type="button" className="p-btn p-btn-sm" onClick={restore}>Undo</button></div>}
        {wiped && !undo && <div className="p-undo" role="status"><span>Chat cleared.</span><button type="button" className="p-btn p-btn-sm" onClick={unclear}>Undo</button></div>}
        {composer}
      </>}
    </div>
  );
}


const KEEP_MS = 10_000;  // how often a playing video's place is saved
// tutor mode's three signals between a video panel and its whiteboard: a stop was crossed, do this to the player, played on by hand
const TUTOR_STOP = 'pg:tutor-stop', VIDEO_DO = 'pg:video-do', TUTOR_PLAYING = 'pg:tutor-playing', TUTOR_MODE = 'pg:tutor-mode';

// (one lookup per video at a time: the panel and the chat beside it both ask)
const captionLookups = new Map<string, Promise<unknown>>();
/** Whether Tutor mode can run on this video (videoTutor.ts captionsOf). A video opened before captions were kept, or
 *  whose lookup failed, is asked for once more, which keeps them. */
function useCaptions(src: string | undefined): Captions {
  const token = useAuthToken();
  const have = useQuery(api.captions.have, src ? {videoId: src} : 'skip');
  const [looked, setLooked] = useState<string | null>(null);
  useEffect(() => {
    if (!src || have !== 'unknown' || looked === src) return;
    let on = true;
    const going = captionLookups.get(src) ?? ytAt(token, src).finally(() => captionLookups.delete(src));
    captionLookups.set(src, going);
    void going.then(() => { if (on) setLooked(src); }, () => { if (on) setLooked(src); });
    return () => { on = false; };
  }, [src, have]);
  return captionsOf(have, looked === src);
}

const watchingOf = (shown: Pane[]) => { const v = shown.find(x => x.kind === 'video' && x.src); return v?.src ? {src: v.src, ...(v.chapters && {chapters: v.chapters.length}), tutor: !!v.tutor} : undefined; };

function Video({pane, set}: {pane: Pane; set: (p: Partial<Pane>) => void}) {
  const token = useAuthToken();
  const live = useRef({pane, set}); live.current = {pane, set};
  const watch = useRef<Watch>({now: 0, spent: 0, playing: false});  // (a ref: a click on a chapter moves the place too)
  const [q, setQ] = useState('');
  const [asked, setAsked] = useState(pane.asked ?? '');
  const [hits, setHits] = useState<{id: string; title: string}[] | null>(null);
  useEffect(() => set({asked}), [asked]);
  useEffect(() => { if (!asked || pane.src) return; setHits(null); let on = true; ytSearch(token, asked).then(r => { if (on) setHits(r); }); return () => { on = false; }; }, [asked]);
  // a pasted or picked video has no chapters yet: fetch them once, so the tutor is told them ([] when it has none)
  useEffect(() => { if (!pane.src || pane.chapters) return; let on = true; ytAt(token, pane.src).then(r => { if (on && r.chapters) set({chapters: r.chapters}); }); return () => { on = false; }; }, [pane.src]);
  // a timestamp clicked in the chat, a chapter here, or the tutor's seek_video: the player moves to that second through its
  // own API, as it is (playing or paused, muted or not). Reloading it at the second started it playing, sound and all.
  const [jump, setJump] = useState<{t: number; n: number} | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  // heard: the player has spoken since it loaded, so it takes commands. pending: a seek asked for before that
  const player = useRef<{heard: boolean; pending?: number}>({heard: false});
  const send = (func: string, args: unknown[] = []) => frame.current?.contentWindow?.postMessage(JSON.stringify({event: 'command', func, args, id: 1, channel: 'widget'}), YT_ORIGIN);
  const seekTo = (t: number) => {
    const win = frame.current?.contentWindow;
    if (!win || !player.current.heard) { player.current.pending = t; return; }
    send('seekTo', [t, true]);
    // (a player not yet started begins playing on seekTo; one that was not playing stays that way)
    if (!watch.current.playing) send('pauseVideo', []);
  };
  // ---- tutor mode (videoTutor.ts): off unless switched on, and only for a video whose captions are kept. The video stops
  // at the end of each chapter played straight through (every few minutes without chapters) and the whiteboard has the
  // tutor ask one question about that stretch in the chat; it carries on when the question is answered or skipped.
  const captions = useCaptions(pane.src);
  const tutorOn = !!pane.tutor && captions === 'yes';
  // (a video's first card in the chat, asks.ts watchOffer: its "Tutor mode" switches the mode on here)
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent<{src: string}>).detail.src === pane.src) live.current.set({tutor: true}); };
    addEventListener(TUTOR_MODE, on); return () => removeEventListener(TUTOR_MODE, on);
  }, [pane.src]);
  const run = useRef<Run | null>(null);
  // (switched off, another video, or the panel closed: a question the whiteboard is holding the video for is let go)
  // (only when the mode was on: its coming on as the captions load after a reload must not let go of a question kept from before)
  useEffect(() => { run.current = null; const src = pane.src, was = tutorOn; return () => { if (src && was) dispatchEvent(new CustomEvent(TUTOR_PLAYING, {detail: {src}})); }; }, [pane.src, tutorOn]);
  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent<{src: string; do: 'pause' | 'play'}>).detail; if (d.src === pane.src) send(d.do === 'pause' ? 'pauseVideo' : 'playVideo'); };
    addEventListener(VIDEO_DO, on); return () => removeEventListener(VIDEO_DO, on);
  }, [pane.src]);
  useEffect(() => { setJump(null); player.current = {heard: false}; }, [pane.src]);
  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent<{t: number; src?: string}>).detail; if (pane.src && (!d.src || d.src === pane.src)) { setJump(j => ({t: d.t, n: (j?.n ?? 0) + 1})); seekTo(d.t); watch.current = {...watch.current, now: d.t}; live.current.set({now: Math.floor(d.t)}); } };
    addEventListener('pg:seek', on); return () => removeEventListener('pg:seek', on);
  }, [pane.src]);
  const chaptersRef = useRef<HTMLElement>(null);
  // The player says where it is and whether it is playing. Both are kept on the pane, a few times a minute and at every
  // pause, so the tutor knows where "here" is and whether the video was watched.
  useEffect(() => {
    if (!pane.src) return;
    watch.current = {now: live.current.pane.now ?? live.current.pane.at ?? 0, spent: live.current.pane.spent ?? 0, playing: false};
    let kept = 0;
    const keep = () => {
      kept = Date.now();
      const w = watch.current, now = Math.floor(w.now), spent = Math.floor(w.spent), p = live.current.pane;
      if (now !== p.now || spent !== (p.spent ?? 0)) live.current.set({now, spent});
    };
    const on = (e: MessageEvent) => {
      if (e.origin !== YT_ORIGIN || e.source !== frame.current?.contentWindow) return;
      const m = ytInfo(e.data);
      if (!m) return;
      if (!player.current.heard) { player.current.heard = true; const t = player.current.pending; player.current.pending = undefined; if (t !== undefined) seekTo(t); }
      const was = watch.current.playing, w = watch.current = watched(watch.current, m, Date.now());
      if ((was && !w.playing) || Date.now() - kept > KEEP_MS) keep();
      const p = live.current.pane;
      // (the offers never interrupt a playing video, and a video played to its end is a piece finished: stubs.ts)
      setVideoPlaying(w.playing);
      if (m.ended && p.src) dispatchEvent(new CustomEvent(PIECE_DONE, {detail: {src: p.src}}));
      if (!tutorRef.current || !p.src) return;
      if (!was && w.playing) dispatchEvent(new CustomEvent(TUTOR_PLAYING, {detail: {src: p.src}}));  // played on by hand: a question left open no longer holds the video
      const r = step(run.current, w.now, w.playing, p.chapters ?? []);
      run.current = r.run;
      if (r.stop) dispatchEvent(new CustomEvent(TUTOR_STOP, {detail: {src: p.src, title: p.title ?? 'this video', stop: r.stop}}));
    };
    addEventListener('message', on); return () => { removeEventListener('message', on); setVideoPlaying(false); };
  }, [pane.src]);
  const tutorRef = useRef(tutorOn); tutorRef.current = tutorOn;
  const here = pane.now ?? jump?.t ?? pane.at ?? 0;
  // a video opens where the learner left it, else where the tutor pointed (read once for each video: the place moves as it plays)
  const resume = useMemo(() => pane.now ?? pane.at ?? 0, [pane.src]);
  const current = (pane.chapters ?? []).reduce((i, c, k) => c.t <= here ? k : i, -1);
  useEffect(() => { chaptersRef.current?.querySelector('[aria-current]')?.scrollIntoView({block: 'nearest', inline: 'nearest'}); }, [jump, pane.at, pane.chapters, current]);
  if (pane.src) {
    const at = resume, chapters = pane.chapters ?? [];
    const now = current;
    return <>
      <iframe key={pane.src} ref={frame} onLoad={e => e.currentTarget.contentWindow?.postMessage(LISTEN, YT_ORIGIN)} className="p-frame p-frame-video" src={`${YT_ORIGIN}/embed/${pane.src}?enablejsapi=1&origin=${encodeURIComponent(location.origin)}${at ? `&start=${at}` : ''}`} title={pane.title ?? 'Video'} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen />
      <div className="p-vtutor" data-on={tutorOn || undefined}>
        <label className="p-vtutor-switch" data-off={captions !== 'yes' || undefined}>
          <input type="checkbox" role="switch" checked={tutorOn} disabled={captions !== 'yes'} onChange={e => set({tutor: e.target.checked})} />
          <span className="p-vtutor-knob" aria-hidden="true" /><span>Tutor mode</span>
        </label>
        <span className="p-vtutor-say" role="status">{captions === 'none' ? 'This video has no captions, so tutor mode stays off.'
          : captions === 'unread' ? 'This video\u2019s captions could not be read, so tutor mode stays off.'
          : captions !== 'yes' ? 'Looking for this video\u2019s captions\u2026'
          : tutorOn ? `Pauses ${chapters.length ? 'at the end of each chapter' : 'every few minutes'} to ask one question in the chat.` : 'One question in the chat as you watch.'}</span>
      </div>
      {(chapters.length > 0 || at > 0) && <nav className="p-chapters" aria-label="Chapters" ref={chaptersRef}>
        {!chapters.length && <span className="p-chapter-at">Starts at {fmtTime(jump?.t ?? at)}</span>}
        {chapters.map((c, i) => <button key={c.t} type="button" className="p-chapter" aria-current={i === now || undefined} onClick={() => seekVideo(c.t, pane.src)}><span className="p-chapter-t">{fmtTime(c.t)}</span>{c.title}</button>)}
      </nav>}
    </>;
  }
  const go = () => { const t = q.trim(), id = ytId(t); if (id) set({src: id}); else { setAsked(t); setQ(''); } };
  return (
    <div className={`p-chat${asked ? '' : ' p-chat-empty'}`}>
      {!asked ? <div className="p-chat-start"><p className="p-chat-hello">Paste a link, or describe the video</p>
        <Composer value={q} set={setQ} onSend={go} icon={<LinkIcon />} label="YouTube link or description" placeholder="Paste a link or describe a video" /></div> : <>
      <div className="p-thread">
          <p className="p-msg-me">{asked}</p>
          {hits === null ? <p className="p-muted p-wait" role="status">Searching YouTube…</p>
            : hits.length ? <ul className="p-results" aria-label="Videos found">
            {hits.map((r, i) => <li key={r.id} style={{'--i': i} as React.CSSProperties}><button className="p-result" onClick={() => set({src: r.id, title: r.title, now: undefined, spent: undefined})}>
              <img src={`https://i.ytimg.com/vi/${r.id}/mqdefault.jpg`} alt="" width="128" height="72" />
              <span className="p-result-text"><span className="p-clamp2">{r.title}</span></span>
            </button></li>)}
          </ul> : <p className="p-msg-ai">No videos found. Paste a YouTube link to open it here.</p>}
      </div>
      <Composer value={q} set={setQ} onSend={go} icon={<LinkIcon />} label="YouTube link or description" placeholder="Paste a link or describe a video" />
      </>}
    </div>
  );
}

const NO_COPY = new Set<string>(), COPYING = new Map<string, Promise<string | null>>();
// the PDF the reader draws for a document panel: arXiv's own, an uploaded file, or the stored copy of a web document
const pdfUrlOf = (p?: Pick<Pane, 'src' | 'pdf'>) => {
  const src = p?.src; if (!src) return null;
  const paper = src.startsWith('http') ? arxivPaper(src) : null;
  return paper ? `https://arxiv.org/pdf/${paper}` : storedPdf(src) ? src.split('#')[0] : p.pdf && storedPdf(p.pdf) ? p.pdf : null;
};
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
function Doc({pane, set, onPick, onAsk, onTest, onBrowser}: {pane: Pane; set: (p: Partial<Pane>) => void; onBrowser: (src: string) => void; onPick?: (p: Picked | null) => void; onAsk?: () => void; onTest?: (pages: number, page: number) => void}) {
  const [url, setUrl] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pdf = usePdfUpload();
  // any other web document: the server keeps its own copy as a PDF (convex/docs.ts) and the reader draws that. Asked once per
  // address in a visit; one that cannot be copied stays framed as it is.
  const pull = useAction(api.docs.pull);
  const want = pane.src && !pdfUrlOf(pane) && /^https?:/.test(pane.src) && !NO_COPY.has(pane.src) ? pane.src : null;
  const [pulling, setPulling] = useState(Boolean(want));
  const setRef = useRef(set); setRef.current = set;
  useEffect(() => {
    if (!want) return setPulling(false);
    let on = true; setPulling(true);
    // one copy per address however often the panel mounts; the copy is kept even when the panel was hidden meanwhile
    let flight = COPYING.get(want);
    if (!flight) {
      flight = pull({url: want}).then(r => { if (!r) NO_COPY.add(want); return r; }, () => null).finally(() => COPYING.delete(want));
      COPYING.set(want, flight);
    }
    flight.then(r => { if (r) setRef.current({pdf: r}); if (on) setPulling(false); });
    return () => { on = false; };
  }, [want]);
  if (pane.src) {
    // an arXiv paper is its PDF, and an uploaded PDF is itself: both drawn in the app (PaperPdf.tsx), where a highlight can be
    // read and asked about. Any other document is framed as it is, and what is selected inside a frame cannot be seen from here.
    const paper = pane.src.startsWith('http') ? arxivPaper(pane.src) : null;
    const pdfUrl = pdfUrlOf(pane);
    // A framed page cannot be seen into, so a site that refuses to be framed (it draws nothing) cannot be told from one that
    // loaded: the way out is always there under the frame. The app's Browser panel is a real browser tab; on the web it is a frame too.
    // (one the app knows refuses a frame is never framed: the panel says what it is and where it opens)
    const out = DESKTOP ? <button type="button" className="p-btn p-doc-out" onClick={() => onBrowser(pane.src!)}>Open in the Browser panel</button>
      : <a className="p-btn p-doc-out" href={pane.src} target="_blank" rel="noreferrer">Open in a new tab<ArrowTopRightOnSquareIcon aria-hidden="true" /></a>;
    const shut = <div className="p-frame p-frame-doc p-doc-shut"><div className="p-doc-shut-in">
      <h3 className="p-doc-shut-title">{pane.title}</h3>
      <p className="p-doc-shut-host">{hostOf(pane.src)}</p>
      <p className="p-muted">This site does not let itself be shown inside another page.</p>
      {out}</div></div>;
    const frame = pane.noFrame && !pane.pdf ? shut : <>
      <iframe className="p-frame p-frame-doc" src={docSrc(pane.src)} title={pane.title} />
      <p className="p-muted p-frame-note">If this page is blank, the site does not allow itself to be shown inside another page.{' '}
        {DESKTOP ? <button type="button" className="p-frame-out" onClick={() => onBrowser(pane.src!)}>Open in the Browser panel</button>
          : <a className="p-frame-out" href={pane.src} target="_blank" rel="noreferrer">Open in your browser</a>}</p>
    </>;
    const wait = <div className="p-frame p-frame-doc p-doc-wait" aria-busy="true"><span>Opening…</span></div>;
    return pdfUrl ? <Suspense fallback={<div className="p-frame p-frame-doc" aria-busy="true" />}>
      <PaperPdf url={pdfUrl} link={paper ? `https://arxiv.org/abs/${paper}` : pane.pdf ? pane.src : undefined} title={pane.title} onPick={onPick} onAsk={onAsk} marks={pane.marks ?? NO_MARKS} onMarks={marks => set({marks: marks.length ? marks : undefined})}
        at={pane.now} onWhere={(page, read) => set({now: page, spent: (pane.spent ?? 0) + read})} />
    </Suspense> : pulling ? wait : frame;
  }
  const found = paperPane(url), ok = !!found;
  const open = () => set(found!);
  return (
    <div className="p-source-form">
      <form className="p-composer" onSubmit={e => { e.preventDefault(); if (ok) open(); }}>
        <span className="p-composer-ic" aria-hidden="true"><LinkIcon /></span>
        <input ref={inputRef} value={url} onChange={e => setUrl(e.target.value)} aria-label="Link to a paper or page" placeholder="Paste an arXiv, PDF or web link" />
        <Dictate target={inputRef} />
        <button type="submit" className="p-send" aria-label="Open link" disabled={!ok}><ArrowUpIcon /></button>
      </form>
      <button className="p-menu-item" onClick={() => fileRef.current?.click()}><PaperClipIcon /><span>Upload a PDF from this Mac…</span></button>
      <input ref={fileRef} type="file" accept="application/pdf" hidden onChange={async e => {
        const f = e.target.files?.[0]; e.target.value = '';
        if (!f) return;
        setErr(null);
        const r = await pdf(f);
        if ('error' in r) setErr(r.error); else set(r);
      }} />
      {err && <p className="p-err" role="alert">{err}</p>}
    </div>
  );
}

const NAMES: Record<Kind, string> = {chat: 'Chat', video: 'Video', sketch: 'Sketch', doc: 'Reader', code: 'Code', web: 'Browser', vscode: 'VS Code', reading: 'Reading list', brief: 'Field brief', post: 'Post', map: 'Map'};

const ZONE_LABEL: Record<Zone, string> = {swap: 'Swap places', left: 'Put it left', right: 'Put it right', top: 'Put it above', bottom: 'Put it below'};

// Panes render as one flat keyed list, so swapping or moving a panel never remounts it (chat history, video position survive).
// The whiteboard's card for a test (SetupCard.tsx): the question (with the pages, for a paper), then what is happening, then the way in.
// parts: what it starts on, from the date the learner gave (asks.ts partsFor). covers: for a test on the whole whiteboard, what that is.
function TestCard({id, test, go, end, hide, parts, covers, where = 'under this whiteboard in the sidebar'}: {id: string; test: TestAsk; go: (first: number, last: number, mode: 'easy' | 'normal', make: TestParts) => void; end: () => void; hide: () => void; parts: TestParts; covers?: string; where?: string}) {
  const [mode, setMode] = useState<'easy' | 'normal'>(test.mode ?? 'easy');
  const [make, setMake] = useState<TestParts>(parts);
  const [first, setFirst] = useState(String(test.first)), [last, setLast] = useState(String(test.last));
  const a = Math.floor(Number(first)), b = Math.floor(Number(last)), max = test.pages ?? 5000;
  const ok = test.from === undefined || (a >= 1 && b >= a && b <= max);
  return <SetupCard id={`test-${id}`} state={test.state} on={test.title} note={[covers, test.focus && `On: ${test.focus}`].filter(Boolean).join(' ') || undefined}
    {...(test.from !== undefined && {pages: {first, last, of: test.pages, setFirst, setLast}})}
    parts={make} mode={mode} onParts={setMake} onMode={setMode} can={ok} where={where} onGo={() => go(a, b, mode, make)} onEnd={end} onHide={hide} made={test.made}
    status={test.state === 'reading' ? (test.from === undefined ? 'Reading the whiteboard…' : 'Reading the pages…') : test.state === 'writing' ? 'Writing your test. Keep working; it will show up in the sidebar.'
      : test.state === 'done' ? <>Your test is ready: <strong>{test.made?.title}</strong>.</> : test.note ?? 'Couldn\'t make the test. Try again.'} />;
}

// a paper panel's PDF address, when the app draws it itself (an arXiv paper, an uploaded PDF)
const TEST_CHARS = 120_000;  // what one test is written from (convex/ai/quiz.ts MAX_SOURCE)
const CODE_CHARS = 20_000;  // of one code file

// For a test on the whole whiteboard: the text the app can read out of its panels, by panel id. A paper's pages (each
// paper an even part of the room, so one long paper leaves room for the chats) and the file open in a code panel.
// A panel that cannot be read is left out here and only named in the source (boardSource.ts).
async function readPanels(panes: Pane[]): Promise<Map<number, string>> {
  const out = new Map<number, string>(), papers = panes.filter(p => p.kind === 'doc' && pdfUrlOf(p)), each = Math.floor(TEST_CHARS / (papers.length + 1));
  await Promise.all([
    ...papers.map(async p => { try { const r = await (await import('./PaperPdf')).pagesText(pdfUrlOf(p)!, 1, 5000, each); if (r.text.trim()) out.set(p.id, r.text); } catch { /* named only */ } }),
    ...(CODE_ON ? panes.filter(p => p.kind === 'code' && p.file) : []).map(async p => { const t = await (await import('./Code')).codeText(p); if (t?.trim()) out.set(p.id, t.slice(0, CODE_CHARS)); }),
  ]);
  return out;
}

// when the learner last said "Not now" to a test on a whiteboard (or was last offered one unasked): kept with every other no (declines.ts)
const testKey = (boardId: string) => `test:${boardId}`;

export function Board({state, setState: setBoard, onIdea, head, headEnd, strip, boardId, title, askTest, onAskedTest, planOpen, builder, opening, onOpened, onChannel, onLine, onProject, onSource, channel, onGo, onStartProject}: {state: BoardState; setState: (b: BoardState) => void; onIdea?: (goal: string) => void; askTest?: boolean; onAskedTest?: () => void; head?: React.ReactNode; headEnd?: React.ReactNode;
  /** the stored whiteboard's id: with it, tests can be made here */
  boardId?: string;
  /** the whiteboard's name, which the tutor is told when it is left to choose what a new panel holds */
  title?: string;
  /** the steps recorded for this whiteboard's work are not all done: the learner is mid-way, so no test is offered unasked */
  planOpen?: boolean;
  /** this whiteboard's chat makes a test: its first chat carries the Gathered card (Gathered.tsx) */
  builder?: boolean;
  /** what the learner typed to start this whiteboard: sent once as the first message of its empty chat */
  opening?: Opening; onOpened?: () => void;
  /** a line of this main session's Map was pressed: its channel opens (App.tsx) */
  onChannel?: (node: MapNode) => void;
  /** in a channel: its tutor was asked for the next line of the map, and the backend named it (its id): the app opens it */
  onLine?: (nodeId: string) => void;
  /** a project was started from the Map: the heading it made there, by id (App.tsx starts the turn that drafts its steps) */
  onProject?: (id: string, aim: string) => void;
  /** this whiteboard is a channel: its main session, and the line of the map it was opened for. project: that line is a
   *  project's heading (its id), so this is the project's own channel and its first screen is the project's small map */
  channel?: {head: {id: string; title: string}; line?: string; under?: string[]; cut?: boolean; project?: string};
  /** goes to another whiteboard */
  onGo?: (boardId: string) => void;
  /** a project is started in these words from this main session's chat (the tutor's offer, taken) */
  onStartProject?: (aim: string) => void;
  /** one line under the title bar: what a project channel is and builds on (App.tsx) */
  strip?: React.ReactNode;
  /** a source was turned away from this Map page (mapPage.ts): its channel opens (App.tsx) */
  onSource?: (s: Turned & {say?: string; add?: boolean}) => void}) {  // a lesson on this source (lesson/Lesson.tsx): its card on the first chat's box, or over the whole panel
  const here = useLessonHere(builder ? undefined : boardId);

  const [confirm, setConfirm] = useState<number | null>(null);  // a pane id, so an insert can't shift it onto another pane
  const [drag, setDrag] = useState<{id: number; over: number | null; zone: Zone} | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const live = useRef(state); live.current = state;
  useKeepPapers(builder ? undefined : boardId, state.panes, pdfUrlOf);
  // The Map shows beside the chat once it exists (below). A whiteboard with a map of its own is a Map page: every change
  // to its panels goes through the one rule for it (mapPage.ts), so a source opens in a channel whatever asked for it.
  const map = useMap(boardId && !builder ? boardId : undefined);
  // A project's channel shows the project's steps as a small map beside its chat. They are lines of the main session's
  // map (map.ts subMap), read from it and changed on it: there is no second list.
  const project = channel?.project ? {head: channel.head.id, root: channel.project} : undefined;
  const headMap = useMap(project?.head), mini = project ? (headMap ? subMap(headMap, project.root) : headMap) : undefined;
  const declines = useDeclines();
  // a line the tutor offered to open: on the main session its channel opens as a press on the map would; in a channel the app finds it
  const openLine = (nodeId: string) => { const from = project ? headMap : onSource ? map : undefined, at = from ? find(from, nodeId) : undefined; if (at && onChannel) onChannel(at.node); else onLine?.(nodeId); };
  const mapPage = useRef(false); mapPage.current = !!map && !!onSource;
  const turned = useRef<(sources: Turned[], refused: number) => void>(() => {});
  const setState = (b: BoardState) => {
    if (!mapPage.current) { live.current = b; return setBoard(b); }
    const was = live.current, r = mapPageRule(was, b);
    live.current = r.state;
    if (r.state !== was) setBoard(r.state);
    if (r.sources.length || r.refused) turned.current(r.sources, r.refused);
  };
  // two changes in one tick both land: the second starts from the first's result, not from the last render
  const put = (f: (b: BoardState) => BoardState) => setState(f(live.current));
  const {shown, hidden} = split(state);  // a panel on the board and not in the layout is hidden: it waits as a chip in the title bar (dock.ts)
  const n = shown.length;
  const [px, setPx] = useState({w: 0, h: 0});  // the board's size: panels keep a minimum size within it
  useLayoutEffect(() => {
    const el = boardRef.current!, read = () => { const r = el.getBoundingClientRect(); setPx(p => p.w === r.width && p.h === r.height ? p : {w: r.width, h: r.height}); };
    read(); const ro = new ResizeObserver(read); ro.observe(el); return () => ro.disconnect();
  }, []);
  const {rects, gutters} = layoutTree(state.tree, {x: 0, y: 0, w: 1, h: 1}, px);
  // a splitter moved to r: held where both sides still have their minimum
  const splitAt = (b: BoardState, g: Gutter, r: (was: number) => number): BoardState => {
    let t: Tree = b.tree; for (const c of g.path) t = (t as Split)[c as 'a' | 'b'];
    const node = t as Split, size = g.dir === 'row' ? g.box.w * px.w : g.box.h * px.h;
    return {...b, tree: setRatio(b.tree, g.path, heldRatio({...node, ratio: clamp(r(node.ratio), .05, .95)}, size))};
  };
  const used = useRef(new Map<number, number>());  // when each panel was last touched: the one used longest ago makes room
  const touch = (id: number) => used.current.set(id, Date.now());
  useEffect(() => {  // a click inside a video or document frame never reaches this page; the window losing focus to that frame does
    const on = () => { const id = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-pane]')?.dataset.pane; if (id) touch(+id); };
    addEventListener('blur', on); return () => removeEventListener('blur', on);
  }, []);
  // the tutor in one of this whiteboard's chats is rewriting its map (its set_map call is under way)
  const [mapBusy, setMapBusy] = useState(false);
  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent<{panelId: string; on: boolean}>).detail; if (live.current.panes.some(p => p.panelId === d.panelId)) setMapBusy(d.on); };
    addEventListener('pg:map-writing', on); return () => removeEventListener('pg:map-writing', on);
  }, []);
  const busy = useRef(new Map<number, 'answering' | 'draft'>());  // chats that are answering, or hold an unsent message, pictures or an open question: each reports itself
  // A passage highlighted in a paper panel (PaperPdf), held for a chat to ask about. It outlives the highlight on screen, which
  // a click into the chat box clears; it goes when it is sent or dismissed, or when the paper is clicked with nothing highlighted.
  // It waits on the chat used most recently, and moves to another chat when that one's box takes focus.
  const [held, setHeld] = useState<(Passage & {from: number}) | null>(null);
  const [heldFor, setHeldFor] = useState<number | null>(null);
  const chats = shown.filter(p => p.kind === 'chat');
  const askChat = !held || !chats.length ? null : chats.some(c => c.id === heldFor) ? heldFor
    : chats.reduce((a, b) => ((used.current.get(b.id) ?? 0) > (used.current.get(a.id) ?? 0) ? b : a)).id;
  const askChatRef = useRef(askChat); askChatRef.current = askChat;
  // "Add in the chat", pressed on the Map: that chat's box says what it is waiting for until it is left or sent
  const [mapAsk, setMapAsk] = useState<number | null>(null);
  const passage = useMemo<Passage | null>(() => held && {text: held.text, title: held.title, page: held.page, ...(held.pageEnd && {pageEnd: held.pageEnd}), ...(held.trimmed && {trimmed: true})}, [held]);
  const composerOf = (id: number) => boardRef.current?.querySelector<HTMLTextAreaElement>(`[data-pane="${id}"] .p-chat-composer textarea`) ?? null;
  // ---- a test on what was studied here (ai.test). It is on the whole whiteboard: every chat and what the other panels
  // hold (boardSource.ts). Only a paper's own button, or the tutor naming a paper, narrows it to that paper's pages.
  // No test is on one chat. The card belongs to the whiteboard and is drawn over the board (below), not inside a chat.
  const ai = useAi();
  const [test, setTest] = useState<TestAsk | null>(null);
  const testRef = useRef(test); testRef.current = test;
  const paperPanes = () => split(live.current).shown.filter(p => p.kind === 'doc' && pdfUrlOf(p));
  const beingWritten = () => { const on = !!testRef.current && ['reading', 'writing'].includes(testRef.current.state); if (on) setNote('A test is already being written. Wait for it to finish.'); return on; };
  const focusTestCard = () => requestAnimationFrame(() => boardRef.current?.querySelector<HTMLElement>('.p-board-card input')?.focus());
  type TestWish = {first?: number; last?: number; focus?: string; count?: number; mode?: 'easy' | 'normal'};
  const wish = (a: TestWish) => ({...(a.focus && {focus: a.focus}), ...(a.count && {count: a.count}), ...(a.mode && {mode: a.mode})});
  // from a paper panel's button: that paper's pages
  const askTestOnPaper = (from: number, pages: number) => {
    if (beingWritten()) return;
    setTest({from, title: live.current.panes.find(x => x.id === from)?.title ?? 'this paper', first: 1, last: pages, pages, state: 'ask'});
    focusTestCard();
  };
  // the whole whiteboard: from its row's menu, from New test, and from the tutor
  const askTestOnBoard = (a: TestWish = {}) => { if (!beingWritten()) setTest({title: 'this whiteboard', first: 1, last: 1, ...wish(a), state: 'ask'}); };
  // The tutor's make_test. Asked for by the learner, the card goes up at once. The tutor's own idea is held to what was
  // really studied here (offer.ts unaskedOfferBlock) and dropped without a word when it comes too soon.
  const openedAt = useRef(Date.now());
  const planOpenRef = useRef(planOpen); planOpenRef.current = planOpen;  // read when the offer arrives: the same answer may have just recorded the last step as done
  const askTestFromTutor = (from: number, a: Extract<Action, {do: 'make_test'}>, lastSaid: string | undefined) => {
    if (!boardId) return;
    if (!learnerAsked(a.asked, lastSaid)) {
      const others = [...busy.current].filter(([id]) => id !== from);  // the chat that offers is itself mid-answer
      if (testRef.current || unaskedOfferBlock({study: studyOn(live.current.panes), openedAt: openedAt.current, now: Date.now(), midTask: others.length > 0, planOpen: !!planOpenRef.current, declinedAt: declines.at(testKey(boardId))})) return;  // (a card already up, or a test being written, drops it without a word too)
      declines.decline(testKey(boardId));  // offered once: whatever they answer, it is not offered again for a good while
    }
    if (beingWritten()) return;
    const doc = a.source === 'paper' ? paperPanes()[0] : undefined;
    if (!doc) return askTestOnBoard(a);  // (a paper was named and none is open: the whole whiteboard)
    // how many pages the paper has, read off its own page counter ("3 / 22")
    const pages = Number(boardRef.current?.querySelector(`[data-pane="${doc.id}"] .p-paper-count`)?.textContent?.split('/')[1]) || undefined;
    const first = Math.min(a.first ?? 1, pages ?? Infinity), last = Math.min(a.last ?? pages ?? first, pages ?? Infinity);
    setTest({from: doc.id, ...(pages && {pages}), title: doc.title ?? 'the paper', first, last: Math.max(first, last), ...wish(a), state: 'ask'});
  };
  // asked for from the sidebar's Options menu, or from New test's "From a whiteboard": always the whole whiteboard
  useEffect(() => {
    if (!askTest || !boardId) return;
    onAskedTest?.();
    askTestOnBoard();
    focusTestCard();
  }, [askTest]);
  const endTest = () => { if (boardId && testRef.current?.state === 'ask') declines.decline(testKey(boardId)); setTest(null); };  // "Not now"
  // the tutor's fix_test: lessons of a test under this whiteboard are written again, steered by what the learner said was wrong
  const myTests = useQuery(api.tests.list, boardId ? {} : 'skip');
  const testsRef = useRef(myTests); testsRef.current = myTests;
  const fixTest = async (a: {tasks: number[]; complaint: string; test?: string}) => {
    const here = (testsRef.current ?? []).filter(t => t.forBoard === boardId).sort((x, y) => y.createdAt - x.createdAt);
    const t = (a.test && here.find(x => x.title.toLowerCase().includes(a.test!.toLowerCase()))) || here[0];
    if (!t) return setNote('This whiteboard has no test to rewrite.');
    const said = (n: number[]) => `lesson${n.length > 1 ? 's' : ''} ${n.join(n.length === 2 ? ' and ' : ', ')}`;
    setNote(`Rewriting ${said(a.tasks)} of "${t.title}". This takes about a minute.`);
    try {
      const r = await ai.fixTest({subjectId: t._id, tasks: a.tasks, complaint: a.complaint});
      setNote([r.done.length && `Rewritten: ${said(r.done)}.`, ...r.failed.map(f => `Lesson ${f.task} was kept as it was: ${f.why}`)].filter(Boolean).join(' '));
    } catch (e) { setNote(e instanceof Error && e.message ? e.message : 'The lessons could not be rewritten. Try again.'); }
  };
  const runTest = async (first: number, last: number, mode: 'easy' | 'normal' = 'easy', make: TestParts = 'both') => {
    const t = testRef.current;
    if (!t || t.state !== 'ask' || !boardId) return;
    const fail = (note: string) => setTest(x => x && {...x, hidden: false, state: 'failed', note});
    try {
      let source = '', about = '';
      if (t.from !== undefined) {
        setTest({...t, first, last, state: 'reading'});
        const url = pdfUrlOf(live.current.panes.find(p => p.id === t.from));
        if (!url) return fail('That paper is no longer open on this whiteboard.');
        const read = await (await import('./PaperPdf')).pagesText(url, first, last, TEST_CHARS);
        const end = read.last;  // the last page that fit: a very long range is cut at a page, and the test says which
        source = read.text; about = `"${t.title.slice(0, 150)}", ${end > first ? `pages ${first} to ${end}` : `page ${first}`}`;
        if (source.length < 400) return fail('Those pages are scanned images, so there is no text to test you on. Pick other pages.');
      } else {
        setTest({...t, state: 'reading'});
        const panes = live.current.panes, whole = boardSource((builder && ownTitle) || title, panes, await readPanels(panes), TEST_CHARS);
        if (whole.studied < MIN_STUDIED) return fail('Too little on this whiteboard to test yet. Study a bit more first.');
        source = whole.source; about = whole.about;
      }
      setTest(x => x && {...x, first, last, state: 'writing'});
      const made = await ai.test({boardId, source, about, mode, ...(make !== 'both' && {make}), ...(t.focus && {focus: t.focus}), ...(t.count && {count: t.count})});
      setTest(x => x && (x.hidden ? null : {...x, state: 'done', made: {id: made.id, title: made.title}}));  // put away: the sidebar shows it
    } catch (e) { fail(e instanceof Error && e.message ? e.message : 'Couldn\'t make the test. Try again.'); }
  };
  const pickPassage = (from: number, title: string | undefined, p: Picked | null) => {
    if (!p) return setHeld(h => (h?.from === from ? null : h));
    setHeld(h => (h && h.from === from && h.text === p.text && h.page === p.page ? h : {...p, title: title ?? 'Paper', from}));
    setHeldFor(null);
  };
  const dropPassage = () => {
    setHeld(null);
    const s = document.getSelection(), at = s?.anchorNode;  // the highlight on the page goes too, so it is not picked up again
    if (at && (at instanceof Element ? at : at.parentElement)?.closest('.p-paper')) s!.removeAllRanges();
  };
  useEffect(() => { if (held && !state.panes.some(p => p.id === held.from)) setHeld(null); }, [state.panes, held]);
  // with a passage held and no text box in use, holding Option dictates into that chat's box (Dictate.tsx)
  useEffect(() => { setHoldFallback(askChat === null ? null : () => composerOf(askChat)); return () => setHoldFallback(null); }, [askChat]);
  // one plain line beside the chips: what was hidden to make room, or why not. stay: a refusal the learner has to act on,
  // kept until they close it or another line takes its place
  const [shownNote, setShownNote] = useState<{text: string; stay: boolean} | null>(null);
  const note = shownNote?.text ?? null;
  const setNote = (text: string | null, stay = false) => setShownNote(text ? {text, stay} : null);
  // (one channel opens at a time: a second source asked for in the same change is named, never dropped without a word)
  turned.current = (sources, refused) => {
    if (sources[0]) { onSource?.(sources[0]); if (sources[1]) setNote(`Opened the first one. Not opened: ${sources.slice(1).map(s => s.title ?? s.url).join(', ').slice(0, 200)}. Ask for it again, or paste its link.`, true); }
    else if (refused) setNote(REFUSED, true);
  };
  useEffect(() => { if (!shownNote || shownNote.stay) return; const t = setTimeout(() => setShownNote(null), 6000); return () => clearTimeout(t); }, [shownNote]);
  const [entered, setEntered] = useState<number | null>(null);  // the panel that just came back, for its short enter
  // /brief in a chat here: the whiteboard's brief is shown, written first when there is none. The one line that came
  // back in place of a brief (what is missing here) is the chat's to say.
  const brief = useBriefCommand(boardId && !builder ? boardId : undefined);
  const showBrief = () => { const mine = live.current.panes.find(p => p.kind === 'brief'); if (!mine) openFitted({id: nextId++, kind: 'brief'}); else if (split(live.current).hidden.some(p => p.id === mine.id)) showPane(mine.id); else focusPane(mine.id); };
  const onBrief = brief ? async () => { const said = await brief(); if (said === null) showBrief(); return said; } : undefined;
  // where the video on screen is, for a note made in a chat beside it (markdata.ts stampVideo). `now` is kept a few times a minute and at every pause.
  const videoNow = () => { const v = split(live.current).shown.find(x => x.kind === 'video' && x.src); return v?.src && typeof v.now === 'number' && v.now > 0 ? {src: v.src, t: v.now} : null; };
  // ---- tutor mode on a video here (videoTutor.ts). The video panel says a stop was crossed; the whiteboard pauses it and
  // has the tutor ask one question about that stretch in the chat used last. The video carries on when the tutor's one
  // line of feedback has ended, at once when the question is skipped, and it is let go if the learner plays on by hand.
  // asking: the question is being written. waiting: it is up. feedback: the answer is being answered.
  const convex = useConvex();
  const quizzing = useRef<{chat: number; src: string; stage: QuizStage} | null>(null);
  const videoDo = (src: string, what: 'pause' | 'play') => dispatchEvent(new CustomEvent(VIDEO_DO, {detail: {src, do: what}}));
  // A question that is up and holding the video outlives a reload (in this tab): which chat, which video. Answering it
  // after the reload then starts the video again, as it would have. Only the waiting stage is kept: one still being
  // written, or already answered, settles by itself.
  const holdKey = `pg.tutorHold:${boardId ?? ''}`;
  const keepHold = () => { try { const q = quizzing.current; if (q?.stage === 'waiting') sessionStorage.setItem(holdKey, JSON.stringify(q)); else sessionStorage.removeItem(holdKey); } catch { /* private mode: the hold is this page's only */ } };
  useEffect(() => {
    try {
      const q = JSON.parse(sessionStorage.getItem(holdKey) ?? 'null') as {chat: number; src: string} | null;
      if (q && live.current.panes.some(p => p.kind === 'video' && p.src === q.src) && live.current.panes.some(p => p.id === q.chat && p.kind === 'chat')) quizzing.current = {chat: q.chat, src: q.src, stage: 'waiting'};
      else sessionStorage.removeItem(holdKey);
    } catch { /* nothing kept */ }
  }, []);
  useEffect(() => {
    const onStop = async (e: Event) => {
      const d = (e as CustomEvent<{src: string; title: string; stop: Stop}>).detail, on = split(live.current).shown;
      if (quizzing.current || !on.some(p => p.kind === 'video' && p.src === d.src)) return;
      // (a chat with a side chat showing in front of it is not where the learner is looking)
      const chat = on.filter(p => p.kind === 'chat' && sideOpenRef.current[p.id] === undefined).sort((a, b) => (used.current.get(b.id) ?? 0) - (used.current.get(a.id) ?? 0))[0];
      if (!chat || busy.current.has(chat.id)) return;  // no chat to ask in, or it is answering or holds a draft: the video plays on
      quizzing.current = {chat: chat.id, src: d.src, stage: 'asking'};
      videoDo(d.src, 'pause');
      const got = await convex.query(api.captions.between, {videoId: d.src, from: d.stop.from, to: d.stop.to}).catch(() => null);
      const said = got && saidBetween(got.cues, d.stop.from, d.stop.to);
      if (quizzing.current?.src !== d.src) return;
      // nothing was said in that stretch, or the chat got busy while it was read: no question, and the video plays on
      if (!got || !said?.text || busy.current.has(chat.id)) { quizzing.current = null; return videoDo(d.src, 'play'); }
      sideFirst.current.set(chat.id, {text: stopMessage(d.title, d.stop, {...said, auto: got.auto}), quiet: true, into: true});
      setFirstTick(t => t + 1);
    };
    const onPlaying = (e: Event) => { if (quizzing.current?.src === (e as CustomEvent<{src: string}>).detail.src) { quizzing.current = null; keepHold(); } };
    addEventListener(TUTOR_STOP, onStop); addEventListener(TUTOR_PLAYING, onPlaying);
    return () => { removeEventListener(TUTOR_STOP, onStop); removeEventListener(TUTOR_PLAYING, onPlaying); };
  }, []);
  const quizStep = (chat: number, was: boolean, now: boolean) => {
    const q = quizzing.current;
    if (!q || q.chat !== chat) return;
    const next = quizNext(q.stage, was, now, live.current.panes.find(p => p.id === chat)?.msgs?.at(-1)?.who === 'ai');
    if (next === 'done') { quizzing.current = null; videoDo(q.src, 'play'); } else q.stage = next;
    keepHold();
  };
  const quizSkipped = (chat: number, skipped: boolean) => {
    const q = quizzing.current;
    if (!q || q.chat !== chat || !skipped) return false;
    quizzing.current = null; keepHold(); videoDo(q.src, 'play');
    return true;
  };
  // A new whiteboard is one chat. While that chat is empty and alone, the other things a whiteboard can hold sit under
  // its box; pressing one opens it beside the chat (one that branches opens on its options).
  const startTile = useRef(new Map<number, string>());
  const addTile = (from: number, t: Tile) => {
    const id = nextId++;
    if (branchOf(t)) { startTile.current.set(id, t.id); openFitted({id, kind: null}, from); }
    else openFitted({id, ...(t.open as Open)}, from);
    setEntered(id); focusPane(id);
  };
  const tileRow = (from: number) => <div className="p-tiles p-tiles-under" role="group" aria-label="Add beside this chat">
    {TILES.filter(t => t.id !== 'chat').map((t, i) => <button key={t.id} type="button" className="p-tile" style={{'--i': i} as React.CSSProperties} data-tour={`panel-${t.id}`} data-tip={t.hint} onClick={() => addTile(from, t)}><t.Icon /><span>{t.label}</span></button>)}
  </div>;
  const chatPlace = placeOf(mapPage.current ? map : null, state.panes.filter(p => p.under === undefined));
  const seat: Seat = builder || !onSource ? {at: 'none'}
    : project ? {at: 'project', head: channel!.head, title: mini?.goal ?? title ?? '', steps: mini ? walk(mini.nodes).filter(x => x.node.state !== 'cut').length : 0}
    : channel ? {at: 'channel', head: channel.head, ...(channel.line && {line: channel.line}), ...(channel.under?.length && {under: channel.under}), ...(channel.cut && {cut: true})}
    : {at: 'main', mapped: !!map};
  // the steps are drafted, none is started, and the tutor is not writing them now: the first one is offered
  const first = project && headMap && !mapBusy && stepsUnstarted(headMap, project.root) ? firstStep(headMap, project.root) : undefined;
  const stepOffer = first && boardId ? {id: first.id, text: first.text, key: `project-first:${boardId}`} : undefined;
  // a chat with no name of its own goes by its first question, so two chats never both read "Chat"
  const askName = (p: Pane) => ownWords(p.msgs ?? [])?.replace(/^> .*$/gm, '').replace(/\s+/g, ' ').trim().slice(0, 60) || undefined;
  const paneName = (p: Pane) => p.title ?? (p.kind === 'chat' ? askName(p) : undefined) ?? (p.kind ? NAMES[p.kind] : 'New panel');
  // what the whiteboard is about, as far as it shows: its name, and each main panel by what it is and what it is called
  const topic = () => topicOf(title, live.current.panes.filter(p => p.kind && p.under === undefined).map(p => { const name = p.title ?? (p.kind === 'chat' ? askName(p) : undefined); return name ? `${NAMES[p.kind!]} "${name}"` : NAMES[p.kind!]; }));
  const [renaming, setRenaming] = useState<number | null>(null);  // the chat panel whose name is being typed
  const rename = (id: number, name: string | null) => { setRenaming(null); if (name !== null) setPane(id, {title: name.replace(/\s+/g, ' ').trim().slice(0, 80) || undefined}); requestAnimationFrame(() => boardRef.current?.querySelector<HTMLElement>(`[data-pane="${id}"] .p-pane-title`)?.focus()); };
  const DOCK_FULL = `${MAX_HIDDEN} panels are minimized already. Delete one of them first.`;
  // side chats: questions asked beside a chat, each a chat of its own shown in that chat's panel (dock.ts isSide)
  const [sideOpen, setSideOpen] = useState<Record<number, number | undefined>>({});  // per chat panel, the side chat showing in it
  const sideOpenRef = useRef(sideOpen); sideOpenRef.current = sideOpen;
  const [sideMounted, setSideMounted] = useState<Set<number>>(new Set());  // opened since the board loaded: kept mounted so an answer keeps streaming behind
  const sideFirst = useRef(new Map<number, First>());
  // the list of a chat's side chats: a drawer over the chat's right edge, opened from the chat's own header
  const [railOpen, setRailOpen] = useState<Record<number, boolean>>({});
  const [railDel, setRailDel] = useState<number | null>(null), [railGone, setRailGone] = useState<number | null>(null);
  const setRail = (parent: number, on: boolean) => { setRailOpen(o => ({...o, [parent]: on})); setRailDel(null); };
  // in a narrow panel the drawer covers the chat, so picking one closes it; in a wide one it stays to pick the next
  const railPicked = (parent: number) => { const w = boardRef.current?.querySelector(`[data-pane="${parent}"] .p-chat-stack`)?.clientWidth ?? 0; if (w < 620) setRail(parent, false); };
  const sidesOf = (parent: number) => state.panes.filter(x => x.under === parent).map(x => ({id: x.id, title: x.title ?? 'Side chat', at: x.msgs?.at(-1)?.at ?? x.id, n: x.msgs?.length ?? 0})).sort((a, b) => b.at - a.at);
  const openSideChat = (parent: number, id: number) => { setSideMounted(m => new Set(m).add(id)); setSideOpen(o => ({...o, [parent]: id})); requestAnimationFrame(() => boardRef.current?.querySelector<HTMLTextAreaElement>(`[data-side="${id}"] .p-chat-composer textarea`)?.focus()); };
  const closeSide = (parent: number) => { setSideOpen(o => ({...o, [parent]: undefined})); requestAnimationFrame(() => composerOf(parent)?.focus()); };
  const startSide = (parent: number, quote: string, question: string) => {
    const id = nextId++, first = `> ${quote.split('\n').join('\n> ')}\n\n${question}`;
    sideFirst.current.set(id, {text: first});  // kept here, not in the saved panel: a saved copy could come back from the server and be asked twice
    put(b => ({...b, panes: [...b.panes, {id, kind: 'chat', under: parent, title: question.slice(0, 80)}]}));
    openSideChat(parent, id);
  };
  // New chat: a question on highlighted words gets a chat panel of its own. An empty chat already on screen takes it; otherwise one is opened.
  const [firstTick, setFirstTick] = useState(0);
  const takeFirst = (id: number) => { const q = sideFirst.current.get(id); sideFirst.current.delete(id); return q; };
  useEffect(() => {
    if (!opening) return;
    onOpened?.();
    // an empty chat takes it; with none, the chat that holds the work so far; a whiteboard with no chat on screen gets
    // one, in its empty panel when it has one
    const on = split(live.current).shown;
    const into = 'into' in opening && opening.into;
    // (a rough line goes to the planning chat: the oldest chat that holds a conversation, brought back when it is minimized,
    // never an empty chat beside it)
    const planning = into ? live.current.panes.filter(p => p.kind === 'chat' && p.under === undefined && p.msgs?.length).sort((a, b) => a.id - b.id)[0] : undefined;
    if (planning && !on.some(p => p.id === planning.id)) showPane(planning.id);
    const chat = planning ?? on.find(p => p.kind === 'chat' && !p.msgs?.length) ?? on.find(p => p.kind === 'chat'), blank = on.find(p => !p.kind);
    if (into && chat && answering(chat.id)) return setNote('The tutor is still answering. Try again when it has finished.');
    const pane: Pane = chat ?? {id: blank?.id ?? nextId++, kind: 'chat'};
    // the questions and their answers go into the thread; the tutor gets the answers as one message, or what was typed instead
    if ('say' in opening) sideFirst.current.set(pane.id, {text: opening.tell, before: [{who: 'me', text: opening.say, at: Date.now()}], quiet: true});
    else if ('send' in opening) sideFirst.current.set(pane.id, {text: opening.send, ...(into && {into: true}), ...(opening.line && {line: true as const, quiet: true as const})});
    else if ('tell' in opening) sideFirst.current.set(pane.id, {text: opening.tell, quiet: true, ...(into && {into: true})});
    else {
      const before: Msg[] = [{who: 'ai', text: '', asked: opening.typed ? typedPast(opening.asked) : opening.asked}];
      sideFirst.current.set(pane.id, opening.typed ? {text: opening.typed, before, open: leftOpen(opening.asked)} : {text: answersMessage(opening.asked), before, quiet: true});
    }
    setFirstTick(t => t + 1);
    if (chat) return;
    if (blank) put(b => ({...b, panes: b.panes.map(p => p.id === blank.id ? pane : p)}));
    else if (on.length < MAX_SHOWN) put(b => { const {shown, hidden} = split(b), panes = [...shown, pane]; return {panes: [...panes, ...hidden, ...b.panes.filter(isSide)], tree: arrange(panes, LAYOUTS[panes.length][0]).tree}; });
    else if (!swapIn(pane, [])) sideFirst.current.delete(pane.id);
  }, [opening]);
  const [buildAsk, setBuildAsk] = useState<BuildAsk | null>(null);  // the tutor's request to make the test, on its way to the Gathered card
  // a tutor that works through its own session has tools and asks for the test itself; any other cannot, so the app puts the setup card up for it (Chat onOffer)
  const bySession = (useKeys().provider as string | null) === 'claude';
  const [offer, setOffer] = useState(0);
  const ownTitle = title && !/^Test \d+$/.test(title) ? title : undefined;  // a name, not the placeholder a new test starts with
  const freeChat = (p: Pane, from: number) => p.kind === 'chat' && p.id !== from && !p.msgs?.length;
  const [placing, setPlacing] = useState<{from: number; first: string} | null>(null);  // a New chat question waiting to be told where its chat goes
  const [sentAway, setSentAway] = useState<{id: number; n: number}>({id: -1, n: 0});
  const placeNew = (l: Layout, at: number) => {
    if (!placing) return;
    const pane: Pane = {id: nextId++, kind: 'chat'};
    sideFirst.current.set(pane.id, {text: placing.first});
    put(b => { const {shown: on, hidden: off} = split(b), panes = [...on]; panes.splice(at, 0, pane); return {panes: [...panes, ...off, ...b.panes.filter(isSide)], tree: arrange(panes, l).tree}; });
    touch(pane.id); setEntered(pane.id); setSentAway(x => ({id: placing.from, n: x.n + 1})); setPlacing(null);
  };
  const startNew = (from: number, quote: string, question: string): boolean | 'ask' => {
    const first = `> ${quote.split('\n').join('\n> ')}\n\n${question}`, on = split(live.current).shown;
    const free = on.find(p => freeChat(p, from) && !busy.current.has(p.id) && sideOpen[p.id] === undefined);
    if (free) { sideFirst.current.set(free.id, {text: first}); setFirstTick(t => t + 1); touch(free.id); return true; }
    if (on.length < MAX_SHOWN) { setPlacing({from, first}); return 'ask'; }  // room for one more: ask where it goes before making it
    const pane: Pane = {id: nextId++, kind: 'chat'};
    sideFirst.current.set(pane.id, {text: first});
    if (!swapIn(pane, [from])) { sideFirst.current.delete(pane.id); return false; }
    return true;
  };
  // words highlighted in one chat are offered to every empty chat on screen too, so the question can be asked there
  const [lent, setLent] = useState<{from: number; text: string; off: number[]} | null>(null);
  const [ownClear, setOwnClear] = useState<{id: number; n: number}>({id: -1, n: 0});
  const lend = (from: number, text: string | null) => setLent(l => text ? (l?.from === from && l.text === text ? l : {from, text, off: []}) : l?.from === from ? null : l);
  const lentTo = (p: Pane) => (lent && freeChat(p, lent.from) && !lent.off.includes(p.id) ? lent.text : null);
  const removeSide = (parent: number, id: number) => { if (sideOpen[parent] === id) closeSide(parent); busy.current.delete(id); sideFirst.current.delete(id); setSideMounted(m => { const n = new Set(m); n.delete(id); return n; }); put(b => ({...b, panes: b.panes.filter(x => x.id !== id)})); };
  const setPane = (id: number, p: Partial<Pane>) => put(b => ({...b, panes: b.panes.map(x => x.id === id ? {...x, ...p} : x)}));
  const insertAfter = (id: number, l: Layout, pane: Pane = {id: nextId++, kind: null}) => {
    put(b => {
      const {shown: on, hidden: off} = split(b), panes = [...on]; panes.splice(panes.findIndex(p => p.id === id) + 1, 0, pane);
      return {panes: [...panes, ...off, ...b.panes.filter(isSide)], tree: arrange(panes, l).tree};
    });
    requestAnimationFrame(() => boardRef.current?.querySelector<HTMLElement>(`[data-pane="${pane.id}"] :is(.p-seed, textarea, input)`)?.focus());
  };
  // puts a panel on screen in place of the one used longest ago (never `keep`), which is hidden; an empty one is just dropped
  // a chat is busy when it, or a side chat under it, is answering or holds something unsent
  const busyIds = () => [...busy.current.keys()].map(k => live.current.panes.find(p => p.id === k)?.under ?? k);
  const answering = (id: number) => [...busy.current].some(([k, why]) => why === 'answering' && (k === id || live.current.panes.find(p => p.id === k)?.under === id));
  const swapIn = (pane: Pane, keep: number[]) => {
    const {width, height} = boardRef.current!.getBoundingClientRect();
    const b = live.current, {shown: on, hidden: off} = split(b);
    // a chat that is answering or holds something unsent never makes room: hidden, it would lose the answer or the draft
    const out = on.find(p => p.id === stalest(on.map(p => p.id), used.current, [...keep, ...busyIds()]));
    if (!out) { if (stalest(on.map(p => p.id), used.current, keep) !== undefined) setNote('Every other panel is busy: a chat is answering or holds an unsent message. Minimize one yourself to make room.'); return false; }
    if (out.kind && !off.some(p => p.id === pane.id) && off.length >= MAX_HIDDEN) { setNote(DOCK_FULL); return false; }
    const next = show(b, pane, width, height, out.id);
    setState(out.kind ? next : {...next, panes: next.panes.filter(p => p.id !== out.id)});
    setNote(out.kind ? `${paneName(out)} was minimized to make room. It is in the title bar.` : null);
    used.current.delete(out.id); touch(pane.id); setEntered(pane.id);
    return true;
  };
  const openFitted = (pane: Pane, from?: number) => {
    if (split(live.current).shown.length >= MAX_SHOWN) return void swapIn(pane, from === undefined ? [] : [from]);
    const {width, height} = boardRef.current!.getBoundingClientRect();
    put(b => { const {shown: on, hidden: off} = split(b), panes = [...on, pane]; return {panes: [...panes, ...off, ...b.panes.filter(isSide)], tree: fitTree(panes, width, height)}; });
    touch(pane.id);
  };
  // a paper or a video picked from a reading list opens beside it; one already on the whiteboard is kept (a hidden one comes back)
  const openFromList = (from: number | undefined, o: ReadingOpen) => {
    if (!alreadyOpen(live.current.panes, o)) return openFitted({id: nextId++, ...o}, from);
    const mine = split(live.current).hidden.find(x => alreadyOpen([x], o));
    if (mine) showPane(mine.id, from === undefined ? [] : [from]);
  };
  // The Map shows beside the chat once it exists, and comes back by itself each time it changes while it is not on screen,
  // so the tutor's one line about it always has something to point at. The learner brings it back from the title bar too.
  const showMap = () => {
    const mine = live.current.panes.find(p => p.kind === 'map');
    if (!mine) openFitted({id: nextId++, kind: 'map'}, askChatRef.current ?? undefined);
    else if (split(live.current).hidden.some(p => p.id === mine.id)) showPane(mine.id, askChatRef.current === null ? [] : [askChatRef.current]);
  };
  // (a project's small map: it is there from the first screen, and comes back when its own steps change, not when any line of the main map does)
  const miniKey = mini ? JSON.stringify(mini.nodes) : mini === null ? '' : undefined;
  const miniSeen = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!project || miniKey === undefined) return;
    const was = miniSeen.current; miniSeen.current = miniKey;
    const on = live.current.panes.some(p => p.kind === 'map');
    if ((was === undefined && !on) || (was !== undefined && was !== miniKey && !split(live.current).shown.some(p => p.kind === 'map'))) showMap();
  }, [miniKey, project?.root]);
  // a code step: its Code panel is there once the tutor has written the step, and comes back when the step is rewritten
  const codeStep = useQuery(api.code.step, boardId && channel ? {boardId: boardId as Id<'whiteboards'>} : 'skip');
  const codeKey = codeStep ? codeStep.def.task : undefined;
  useEffect(() => {
    if (!codeKey) return;
    const mine = live.current.panes.find(p => p.kind === 'code' && p.step);
    if (!mine) openFitted({id: nextId++, kind: 'code', step: true}, askChatRef.current ?? undefined);
    else if (split(live.current).hidden.some(p => p.id === mine.id)) showPane(mine.id);
  }, [codeKey]);
  const mapSeen = useRef<{boardId?: string; at: number | null} | null>(null);
  useEffect(() => {
    if (map === undefined) return;
    const at = map?.at ?? null, was = mapSeen.current;
    mapSeen.current = {boardId, at};
    // (first sight of this whiteboard: a map drafted while he was away, the page closed mid-answer, has no panel yet, and
    // the tutor's "your map is beside the chat" pointed at nothing. A panel he minimized stays minimized.)
    if (!was || was.boardId !== boardId) { if (at !== null && !project && !live.current.panes.some(p => p.kind === 'map')) showMap(); return; }
    if (at === null || at === was.at) return;
    if (!split(live.current).shown.some(p => p.kind === 'map')) showMap();
  }, [map, boardId]);
  // The tutor's drawing goes on the sketch the learner used last (a minimized one comes back); with none, a new Sketch
  // panel opens beside the chat that asked. The request waits on the pane (sketchScene.ts DrawRequest) until it is drawn.
  const drawOnSketch = (from: number, a: {spec: DrawRequest['spec']; replace: boolean}) => {
    const req: DrawRequest = {n: nextId++, spec: a.spec, ...(a.replace && {replace: true})};
    const {shown: on, hidden: off} = split(live.current), newest = (ps: Pane[]) => ps.filter(p => p.kind === 'sketch').sort((x, y) => (used.current.get(y.id) ?? 0) - (used.current.get(x.id) ?? 0))[0];
    const target = newest(on) ?? newest(off);
    if (!target) return openFitted({id: nextId++, kind: 'sketch', draw: [req]}, from);
    put(b => ({...b, panes: b.panes.map(p => p.id === target.id ? {...p, draw: [...(p.draw ?? []), req]} : p)}));
    if (!on.includes(target)) showPane(target.id);
  };
  const drewOn = (id: number, ns: number[]) => put(b => ({...b, panes: b.panes.map(p => { if (p.id !== id || !p.draw) return p; const left = p.draw.filter(d => !ns.includes(d.n)); return {...p, draw: left.length ? left : undefined}; })}));
  // "Ask about this sketch": its picture goes on the next message of the chat used last
  const askAboutSketch = (png: File): string | null => {
    const to = chats.length ? chats.reduce((a, b) => ((used.current.get(b.id) ?? 0) > (used.current.get(a.id) ?? 0) ? b : a)) : null;
    if (!to) return 'Open a chat on this whiteboard first, then ask again.';
    dispatchEvent(new CustomEvent(ATTACH, {detail: {pane: to.id, files: [png]}}));
    return null;
  };
  const focusPane = (id: number) => requestAnimationFrame(() => boardRef.current?.querySelector<HTMLElement>(`[data-pane="${id}"] :is(.p-seed, textarea, input:not([type=file]), .p-pane-title[tabindex], button)`)?.focus());
  const addWhenFull = (from: number) => { const pane: Pane = {id: nextId++, kind: null}; if (swapIn(pane, [from])) focusPane(pane.id); };
  const hidePane = (id: number) => {
    // a chat that is still answering stays: hiding it would cut the answer off
    if (answering(id)) return setNote('This chat is still answering. Stop it or wait, then minimize it.');
    const next = hide(live.current, id);
    if (!next) return setNote(DOCK_FULL);
    setState(next); used.current.delete(id); setNote(null);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-chip="${id}"]`)?.focus());
  };
  const showPane = (id: number, keep: number[] = []) => {
    const b = live.current, pane = b.panes.find(p => p.id === id);
    if (!pane) return;
    if (split(b).shown.length >= MAX_SHOWN) { if (!swapIn(pane, keep)) return; }
    else { const {width, height} = boardRef.current!.getBoundingClientRect(); setState(show(b, pane, width, height)); touch(id); setEntered(id); setNote(null); }
    focusPane(id);
  };
  // a chat here used the browser and no Browser panel is open: one opens beside it, or the hidden one comes back
  // (the shell waits for its tab, desktop/main.js browserTabOrOpen). The learner is never asked to open it.
  useEffect(() => onBrowserNeed(() => {
    const {shown, hidden} = split(live.current);
    if (shown.some(p => p.kind === 'web')) return;
    const waiting = hidden.find(p => p.kind === 'web');
    if (waiting) showPane(waiting.id); else openFitted({id: nextId++, kind: 'web'});
  }));
  // asked from a new panel's tile (Empty): the panel becomes a chat that opens on those words, told what was being chosen.
  // Steer a browser also puts a Browser panel beside it (a hidden one comes back), for the tutor's browser tools to drive.
  const askFromTile = (id: number, a: First & {picking: Picking}) => {
    sideFirst.current.set(id, a);
    setPane(id, {kind: 'chat'});
    if (!a.picking.steer) return;
    const {shown: on, hidden: off} = split(live.current), waiting = off.find(p => p.kind === 'web');
    if (on.some(p => p.kind === 'web')) return;
    if (waiting) showPane(waiting.id, [id]); else openFitted({id: nextId++, kind: 'web'}, id);
  };
  const cancel = (id: number) => {  // back to the panel's own Delete button, or the title bar's when it is the only panel
    setConfirm(null);
    requestAnimationFrame(() => (boardRef.current?.querySelector<HTMLElement>(`[data-pane="${id}"] [aria-label="Delete panel"]`) ?? document.querySelector<HTMLElement>(`[data-chip="${id}"]`) ?? document.querySelector<HTMLElement>('.p-board-tools [aria-label="Delete panel"]'))?.focus());
  };
  const remove = (id: number) => {
    requestAnimationFrame(() => (boardRef.current?.querySelector<HTMLElement>('.p-pane :is(textarea, .p-seed, button)') ?? document.querySelector<HTMLElement>('.p-board-title'))?.focus());
    const before = live.current, pane = before.panes.find(x => x.id === id), sides = before.panes.filter(x => x.under === id);
    setConfirm(null); setNote(null); used.current.delete(id); put(b => dropPane({...b, panes: b.panes.filter(x => x.under !== id)}, id, {id: nextId++, kind: null}));
    if (pane && lostMessages(pane)) setGone({before, after: live.current, pane, sides}); };
  // a chat deleted with its conversation can be brought back for a few seconds; a panel with nothing in it just goes
  const [gone, setGone] = useState<Gone<Pane> | null>(null);
  useEffect(() => { if (!gone) return; const t = setTimeout(() => setGone(null), 8000); return () => clearTimeout(t); }, [gone]);
  const undoDelete = () => {
    if (!gone) return;
    const id = gone.pane.id;
    put(b => putBack(b, gone)); setGone(null); touch(id);
    requestAnimationFrame(() => (composerOf(id) ?? document.querySelector<HTMLElement>(`[data-chip="${id}"]`))?.focus());
  };
  const frac = (e: PointerEvent | React.PointerEvent) => { const r = boardRef.current!.getBoundingClientRect(); return {x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height}; };

  // drop on a panel's middle to swap; on an edge to move beside it, keeping the moved panel's size
  const drop = (b: BoardState, id: number, target: number, zone: Zone): BoardState => {
    if (zone === 'swap') return {...b, tree: swapLeaves(b.tree, id, target)};
    const old = layoutTree(b.tree, {x: 0, y: 0, w: 1, h: 1}, px).rects[id];
    const rest = removeLeaf(b.tree, id)!;
    const t = layoutTree(rest, {x: 0, y: 0, w: 1, h: 1}, px).rects[target];
    const row = zone === 'left' || zone === 'right';
    const share = clamp(row ? old.w / t.w : old.h / t.h, .25, .75);
    const first = zone === 'left' || zone === 'top';
    return {...b, tree: replaceLeaf(rest, target, S(row ? 'row' : 'col', first ? share : 1 - share, first ? id : target, first ? target : id))};
  };
  // the keyboard way to move a panel: Alt+Arrow puts it beside the nearest panel that way
  const nudge = (e: React.KeyboardEvent, id: number) => {
    const dir = ({ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'top', ArrowDown: 'bottom'} as Record<string, Zone>)[e.key];
    if (!e.altKey || !dir || leaves(live.current.tree).length < 2) return;
    e.preventDefault();
    const r = layoutTree(live.current.tree, {x: 0, y: 0, w: 1, h: 1}, px).rects, me = r[id];
    const mid = (q: Rect) => [q.x + q.w / 2, q.y + q.h / 2];
    const [mx, my] = mid(me);
    const ahead = Object.keys(r).map(Number).filter(k => k !== id).map(k => { const [x, y] = mid(r[k]); return {k, dx: x - mx, dy: y - my}; })
      .filter(o => dir === 'left' ? o.dx < -.01 : dir === 'right' ? o.dx > .01 : dir === 'top' ? o.dy < -.01 : o.dy > .01)
      .sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy))[0];
    if (!ahead) return;
    put(b => drop(b, id, ahead.k, dir));
    requestAnimationFrame(() => boardRef.current?.querySelector<HTMLElement>(`[data-pane="${id}"] .p-pane-title`)?.focus());
  };
  const grab = (e: React.PointerEvent, id: number) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button') || leaves(live.current.tree).length < 2) return;
    e.preventDefault();
    const p0 = frac(e);
    let cur: {over: number | null; zone: Zone} = {over: null, zone: 'swap'}, moved = false;
    track(ev => {
      const p = frac(ev); moved ||= Math.hypot(p.x - p0.x, p.y - p0.y) > .01;
      if (!moved) return;
      const r = layoutTree(live.current.tree, {x: 0, y: 0, w: 1, h: 1}, px).rects;
      const hit = Object.keys(r).map(Number).find(k => k !== id && p.x >= r[k].x && p.x < r[k].x + r[k].w && p.y >= r[k].y && p.y < r[k].y + r[k].h);
      if (hit === undefined) cur = {over: null, zone: 'swap'};
      else {
        const q = r[hit], u = (p.x - q.x) / q.w, v = (p.y - q.y) / q.h;
        const edges: [Zone, number][] = [['left', u], ['right', 1 - u], ['top', v], ['bottom', 1 - v]];
        const [side, dist] = edges.sort((a, b) => a[1] - b[1])[0];
        cur = {over: hit, zone: dist < .28 ? side : 'swap'};
      }
      setDrag({id, ...cur});
    }, () => {
      setDrag(null);
      if (cur.over !== null) { const {over, zone} = cur; put(b => drop(b, id, over, zone)); }
    });
  };
  // a side chat dragged out of its chat's list onto a panel's edge becomes a chat panel of its own there
  const sideDragged = useRef(false);  // the press that ends a drag is not also a click on the row
  const grabSide = (e: React.PointerEvent, parent: number, id: number) => {
    if (e.button !== 0) return;
    const p0 = frac(e), rail = (e.currentTarget as HTMLElement).closest('.p-sl')?.getBoundingClientRect();
    let cur: {over: number | null; zone: Zone} = {over: null, zone: 'right'}, moved = false;
    track(ev => {
      const p = frac(ev); moved ||= Math.hypot(p.x - p0.x, p.y - p0.y) > .015;
      if (!moved) return;
      sideDragged.current = true;
      const r = layoutTree(live.current.tree, {x: 0, y: 0, w: 1, h: 1}, px).rects;
      const inRail = rail && ev.clientX >= rail.left && ev.clientX <= rail.right && ev.clientY >= rail.top && ev.clientY <= rail.bottom;  // back on the list: nothing happens
      const hit = inRail ? undefined : Object.keys(r).map(Number).find(k => p.x >= r[k].x && p.x < r[k].x + r[k].w && p.y >= r[k].y && p.y < r[k].y + r[k].h);
      if (hit === undefined) cur = {over: null, zone: 'right'};
      else {
        const q = r[hit], u = (p.x - q.x) / q.w, v = (p.y - q.y) / q.h;
        const edges: [Zone, number][] = [['left', u], ['right', 1 - u], ['top', v], ['bottom', 1 - v]];
        cur = {over: hit, zone: edges.sort((a, b) => a[1] - b[1])[0][0]};
      }
      setDrag({id, ...cur});
    }, () => {
      setDrag(null); setTimeout(() => { sideDragged.current = false; }, 0);
      if (cur.over === null) return;
      if (busy.current.has(id)) return setNote('That side chat is answering or holds an unsent message. Let it finish, then drag it out.');
      if (split(live.current).shown.length >= MAX_SHOWN) return setNote(`Only ${MAX_SHOWN} panels fit. Minimize one first.`);
      const {over, zone} = cur, row = zone === 'left' || zone === 'right', first = zone === 'left' || zone === 'top';
      if (sideOpen[parent] === id) setSideOpen(o => ({...o, [parent]: undefined}));
      setSideMounted(m => { const n = new Set(m); n.delete(id); return n; });
      put(b => {
        const pane = b.panes.find(x => x.id === id && x.under === parent);
        if (!pane) return b;
        const {under: _u, first: _f, ...own} = pane, {shown: on, hidden: off} = split(b);
        return {panes: [...on, own, ...off, ...b.panes.filter(x => isSide(x) && x.id !== id)], tree: replaceLeaf(b.tree, over, S(row ? 'row' : 'col', .5, first ? id : over, first ? over : id))};
      });
      touch(id); setEntered(id); setNote(null);
    });
  };
  // Something outside the layout dragged onto a panel's edge: the "Put it left / right / above / below" overlay follows the
  // pointer and `done` gets the panel and the edge it was let go on. A press that never moves is a click (`click`), and a
  // drag let go over no panel is `missed`. `taken` runs once, when the press turns into a drag.
  const pulled = useRef(false);  // the press that ended a drag is not also a click on what was dragged
  const dragOnto = (e: React.PointerEvent, done: (over: number, zone: Zone) => void, o: {taken?: () => void; click?: () => void; missed?: () => void} = {}) => {
    if (e.button !== 0) return;
    const p0 = frac(e);
    let cur: {over: number | null; zone: Zone} = {over: null, zone: 'right'}, moved = false;
    track(ev => {
      const p = frac(ev);
      if (!moved && Math.hypot(p.x - p0.x, p.y - p0.y) <= .015) return;
      if (!moved) { moved = true; pulled.current = true; o.taken?.(); }
      const r = layoutTree(live.current.tree, {x: 0, y: 0, w: 1, h: 1}, px).rects;
      const hit = Object.keys(r).map(Number).find(k => p.x >= r[k].x && p.x < r[k].x + r[k].w && p.y >= r[k].y && p.y < r[k].y + r[k].h);
      if (hit === undefined) cur = {over: null, zone: 'right'};
      else {
        const q = r[hit], u = (p.x - q.x) / q.w, v = (p.y - q.y) / q.h;
        const edges: [Zone, number][] = [['left', u], ['right', 1 - u], ['top', v], ['bottom', 1 - v]];
        cur = {over: hit, zone: edges.sort((a, b) => a[1] - b[1])[0][0]};
      }
      setDrag({id: -1, ...cur});
    }, () => {
      setDrag(null); setTimeout(() => { pulled.current = false; }, 0);
      if (!moved) return o.click?.();
      if (cur.over === null) return o.missed?.();
      done(cur.over, cur.zone);
    });
  };
  // puts a panel that is not in the layout beside `over`, on that edge, splitting it in half
  const putBeside = (pane: Pane, over: number, zone: Zone) => {
    const row = zone === 'left' || zone === 'right', first = zone === 'left' || zone === 'top';
    put(b => {
      const {shown: on, hidden: off} = split(b);
      if (on.some(x => x.id === pane.id) || !on.some(x => x.id === over)) return b;
      return {panes: [...on, pane, ...off.filter(x => x.id !== pane.id), ...b.panes.filter(isSide)], tree: replaceLeaf(b.tree, over, S(row ? 'row' : 'col', .5, first ? pane.id : over, first ? over : pane.id))};
    });
    touch(pane.id); setEntered(pane.id); setNote(null);
    requestAnimationFrame(() => boardRef.current?.querySelector<HTMLElement>(`[data-pane="${pane.id}"] :is(.p-seed, textarea, input)`)?.focus());
  };
  const full = () => split(live.current).shown.length >= MAX_SHOWN;
  // a plus is a new panel to drag: from the Add a panel menu (`hint`: a plain click there explains itself) or a panel's own plus
  const grabNew = (e: React.PointerEvent, taken: () => void, hint = true) => {
    if (hint) e.preventDefault();
    dragOnto(e, (over, zone) => full() ? setNote(`Only ${MAX_SHOWN} panels fit. Minimize one first.`) : putBeside({id: nextId++, kind: null}, over, zone),
      {taken, click: hint ? () => setNote('Drag the plus onto a panel: it opens a new panel on the edge you drop it on.') : undefined});
  };
  // the plus in "Where should the new chat go?": the new chat goes on the edge it is dropped on. Let go over no panel, the question comes back
  const grabPlace = (e: React.PointerEvent) => {
    const held = placing;
    if (!held) return;
    e.preventDefault();
    dragOnto(e, (over, zone) => {
      if (full()) return setNote(`Only ${MAX_SHOWN} panels fit. Minimize one first.`);
      const pane: Pane = {id: nextId++, kind: 'chat'};
      sideFirst.current.set(pane.id, {text: held.first});
      putBeside(pane, over, zone);
      setSentAway(x => ({id: held.from, n: x.n + 1}));
    }, {taken: () => setPlacing(null), missed: () => setPlacing(held), click: () => setNote('Drag the plus onto a panel: the new chat opens on the edge you drop it on.')});
  };
  // a hidden panel's chip dragged onto a panel's edge shows it there; a plain click still shows it where the board chooses
  const grabChip = (e: React.PointerEvent, id: number) => dragOnto(e, (over, zone) => {
    const pane = live.current.panes.find(x => x.id === id);
    if (!pane) return;
    if (full()) return setNote(`Only ${MAX_SHOWN} panels fit. Minimize one first.`);
    putBeside(pane, over, zone);
  });
  const resize = (e: React.PointerEvent, g: Gutter) => {
    e.preventDefault();
    track(ev => { const p = frac(ev); const r = g.dir === 'row' ? (p.x - g.box.x) / g.box.w : (p.y - g.box.y) / g.box.h; put(b => splitAt(b, g, () => r)); });
  };

  const place = (r: Rect): React.CSSProperties =>
    ({left: `calc(${r.x * 100}% + ${r.x ? 1 : 0}px)`, top: `calc(${r.y * 100}% + ${r.y ? 1 : 0}px)`, width: `calc(${r.w * 100}% - ${r.x ? 1 : 0}px)`, height: `calc(${r.h * 100}% - ${r.y ? 1 : 0}px)`});

  const only = n === 1 && (confirm === null || hidden.some(p => p.id === confirm)) ? shown[0] : null;  // one panel: its controls join the whiteboard's title bar, so there is one header, not two
  return (<>
    <header className="p-board-head">
      {head}
      {hidden.length > 0 && <div className="p-dock" role="group" aria-label="Minimized panels">
        {hidden.map(p => { const Icon = p.kind ? ICONS[p.kind] : PlusIcon, name = paneName(p); return confirm === p.id
          ? <div key={p.id} className="p-confirm p-dock-confirm" role="alertdialog" aria-label="Delete hidden panel" onKeyDown={e => { if (e.key === 'Escape') cancel(p.id); }}><span className="p-trunc">{lostMessages(p) ? deleteQuestion(p, state.panes.filter(x => x.under === p.id), null) : `Delete ${name}?`}</span>
              <button className="p-btn" onClick={() => cancel(p.id)} autoFocus>Cancel</button><button className="p-btn p-btn-danger" onClick={() => remove(p.id)}>Delete</button></div>
          : <span key={p.id} className="p-chip">
              <button type="button" className="p-chip-show" data-chip={p.id} aria-label={`Show minimized panel: ${name}`} data-tip={n >= MAX_SHOWN ? 'Show. Your least recent panel gets minimized' : 'Show (or drag onto an edge)'} onPointerDown={e => grabChip(e, p.id)} onClick={() => { if (!pulled.current) showPane(p.id); }}><Icon aria-hidden="true" /><span className="p-trunc">{name}</span></button>
              <button type="button" className="p-chip-x" aria-label={`Delete hidden panel: ${name}`} data-tip="Delete this panel" onClick={() => setConfirm(p.id)}><XMarkIcon aria-hidden="true" /></button>
            </span>; })}
      </div>}
      <span className="p-dock-note" role="status" data-stay={shownNote?.stay || undefined}>{note}</span>
      {shownNote?.stay && <button type="button" className="p-icon-btn p-dock-note-x" aria-label="Close this note" data-tip="Close" onClick={() => setNote(null)}><XMarkIcon aria-hidden="true" /></button>}
      {gone && <span className="p-board-undo" role="status"><span>Chat deleted.</span><button type="button" className="p-btn p-btn-sm" onClick={undoDelete}>Undo</button></span>}
      {headEnd}
      {(mini ?? map) && <MapButton map={(mini ?? map)!} onShow={() => { showMap(); const mine = live.current.panes.find(p => p.kind === 'map'); if (mine) focusPane(mine.id); }} />}
      {only && <div className="p-board-tools">
        {<AddPanel n={n} onPick={l => insertAfter(only.id, l)} onGrab={grabNew} pulled={pulled} what={mapPage.current ? 'chat' : 'panel'} />}
        <button className="p-icon-btn" aria-label="Delete panel" data-tip="Delete this panel" onClick={() => setConfirm(only.id)}><XMarkIcon /></button>
      </div>}
    </header>
    {strip}
    <div className="p-board" ref={boardRef} data-n={n} data-map-page={mapPage.current || undefined}>
      {here.whole}
      {shown.map(p => (
        <section key={p.id} data-pane={p.id} className="p-pane" aria-label={p.kind ? NAMES[p.kind] : 'Empty panel'} style={place(rects[p.id])}
          data-enter={entered === p.id || undefined} onAnimationEnd={e => { if (e.target === e.currentTarget) setEntered(null); }} onPointerDownCapture={() => touch(p.id)} onBlurCapture={e => { if (mapAsk === p.id && (e.target as HTMLElement).matches('.p-chat-composer textarea')) setMapAsk(null); }} onFocusCapture={e => { touch(p.id); if (held && p.kind === 'chat' && (e.target as HTMLElement).matches('.p-chat-composer textarea')) setHeldFor(p.id); }}
          data-lifted={drag?.id === p.id && drag.over !== null || undefined}>
          {!only && !(p.kind === 'map' && mapPage.current) && <header onPointerDown={e => grab(e, p.id)} data-grab={n > 1 || undefined} data-tour={p.id === shown[0].id ? 'panel-header' : undefined} data-tip={n > 1 ? 'Drag to move. Drop in the middle to swap.' : undefined}>
            {confirm === p.id
              ? <div className="p-confirm" role="alertdialog" aria-label="Delete panel" onKeyDown={e => { if (e.key === 'Escape') cancel(p.id); }}><span>{deleteQuestion(p, state.panes.filter(x => x.under === p.id), p.kind ? NAMES[p.kind] : null)}</span>
                  <button className="p-btn" onClick={() => cancel(p.id)} autoFocus>Cancel</button><button className="p-btn p-btn-danger" onClick={() => remove(p.id)}>Delete</button></div>
              : <>
                  {renaming === p.id
                    ? <input className="p-pane-rename" aria-label="Name this chat" autoFocus defaultValue={paneName(p) === NAMES.chat ? '' : paneName(p)} placeholder="Name this chat" maxLength={80} onFocus={e => e.currentTarget.select()}
                        onPointerDown={e => e.stopPropagation()} onBlur={e => rename(p.id, e.currentTarget.value)}
                        onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur(); if (e.key === 'Escape') { e.stopPropagation(); rename(p.id, null); } }} />
                    : <span className="p-pane-title p-trunc" tabIndex={n > 1 || p.kind === 'chat' ? 0 : undefined} role={n > 1 || p.kind === 'chat' ? 'button' : undefined} data-tip={p.kind === 'chat' ? 'Double-click to name this chat' : undefined}
                    aria-label={n > 1 ? `${paneName(p)}: Alt+Arrow moves this panel${p.kind === 'chat' ? ', Enter renames it' : ''}` : p.kind === 'chat' ? `${paneName(p)}: Enter renames this chat` : undefined}
                    onDoubleClick={p.kind === 'chat' ? () => setRenaming(p.id) : undefined}
                    onKeyDown={e => { if (p.kind === 'chat' && !e.altKey && (e.key === 'Enter' || e.key === 'F2')) { e.preventDefault(); setRenaming(p.id); } else nudge(e, p.id); }}>{p.kind === 'chat' && paneName(p) === NAMES.chat ? '' : paneName(p)}</span>}
                  {n < MAX_SHOWN ? <AddPanel n={n} onPick={l => insertAfter(p.id, l)} onGrab={grabNew} pulled={pulled} what={mapPage.current ? 'chat' : 'panel'} />
                    : <button className="p-icon-btn" aria-label={mapPage.current ? 'Add a chat' : 'Add a panel'} data-tip={`Add a ${mapPage.current ? 'chat' : 'panel'}. Your least recent one gets minimized`} onClick={() => addWhenFull(p.id)}><PlusIcon /></button>}
                  {p.kind && <button className="p-icon-btn" aria-label="Minimize panel" data-tip="Minimize" onClick={() => hidePane(p.id)}><MinusIcon /></button>}
                  <button className="p-icon-btn" aria-label="Delete panel" data-tip="Delete this panel" onClick={() => setConfirm(p.id)}><XMarkIcon /></button>
                </>}
          </header>}
          <div className="p-pane-body">
            <Boundary what={`panel ${p.kind ?? 'empty'}`} at={p.kind ?? ''} fallback={again => <PanelProblem name={paneName(p)} again={again} close={() => setConfirm(p.id)} />}><Trip at={p.kind ?? 'empty'} />
            {!p.kind && <Empty topic={topic} start={startTile.current.get(p.id)} onAsk={a => askFromTile(p.id, a)} {...(state.panes.length === 1 && {onTopic: (t: string) => { sideFirst.current.set(p.id, {text: t}); setPane(p.id, {kind: 'chat'}); }})} onPick={o => { setPane(p.id, o); requestAnimationFrame(() => boardRef.current?.querySelector<HTMLElement>(`[data-pane="${p.id}"] :is(textarea, input:not([type=file]))`)?.focus()); }} />}
            {p.kind === 'chat' && (() => { const at = sideOpen[p.id], sub = at !== undefined ? state.panes.find(x => x.id === at && x.under === p.id) : undefined, sides = sidesOf(p.id), rail = !!railOpen[p.id] && sides.length > 0; return <div className="p-chat-stack" onKeyDown={e => { if (e.key === 'Escape' && rail) { e.stopPropagation(); setRail(p.id, false); } }}>
              {sides.length > 0 && <header className="p-side-head">
                {sub ? <button type="button" className="p-icon-btn" aria-label="Back to the main chat" data-tip="Back to the main chat" onClick={() => closeSide(p.id)}><ArrowLeftIcon /></button> : null}
                <span className="p-side-where p-trunc" key={sub?.id ?? 'main'}>{sub ? sub.title ?? 'Side chat' : 'Main chat'}</span>
                <button type="button" className="p-toggle p-sl-toggle" aria-expanded={rail} aria-controls={`rail-${p.id}`} data-tip={rail ? 'Hide the side chats' : 'Ask on the side without adding to this chat'} onClick={() => setRail(p.id, !rail)}><ChatBubbleLeftRightIcon /><span>Side chats</span><span className="p-sides-n">{sides.length}</span></button>
              </header>}
              <div className="p-chat-host" hidden={!!sub}>
              <Chat pane={p} set={x => setPane(p.id, x)} full={false} onSide={(quote, q) => startSide(p.id, quote, q)} onNew={(quote, q) => startNew(p.id, quote, q)} first={() => takeFirst(p.id)} firstTick={firstTick} sentAway={sentAway.id === p.id ? sentAway.n : 0}
              onOwn={t => lend(p.id, t)} ownClear={ownClear.id === p.id ? ownClear.n : 0} lent={lentTo(p)} onLentUsed={() => lent && setOwnClear(c => ({id: lent.from, n: c.n + 1}))} onLentOff={() => setLent(l => l && {...l, off: [...l.off, p.id]})}
              onIdea={onIdea} video={shown.some(x => x.kind === 'video' && x.src)} watching={watchingOf(shown)}
              passage={askChat === p.id ? passage : null} onPassage={dropPassage} boxAsk={mapAsk === p.id ? 'Say or paste what to add' : undefined}
              onTestAsk={boardId ? (a, lastSaid) => askTestFromTutor(p.id, a, lastSaid) : undefined} onTestFix={boardId ? fixTest : undefined} onDraw={a => drawOnSketch(p.id, a)}
              {...(builder && boardId && {onBuildAsk: setBuildAsk, hint: 'What is the test on, and where is the material?', ...(p.id === chats[0]?.id && {
                extra: <Gathered boardId={boardId} ask={buildAsk} onAsked={() => setBuildAsk(null)} start={{title: ownTitle ?? '', parts: partsFor((p.msgs ?? []).flatMap(m => (m.asked ? [m.asked] : [])))}} offer={offer} onNoSources={() => askTestOnBoard()} />,
                ...(!bySession && {onOffer: () => setOffer(t => t + 1)})})})}
              onBusy={why => { const was = busy.current.get(p.id) === 'answering'; if (why) busy.current.set(p.id, why); else busy.current.delete(p.id); quizStep(p.id, was, why === 'answering'); }}
              onAnswered={skipped => quizSkipped(p.id, skipped)} boardId={boardId} bankOn={!builder && p.id === chats[0]?.id} {...(!builder && p.id === chats[0]?.id && {lesson: here})}
              onSource={mapPage.current ? onSource : undefined} linkOnMap={map ? url => { const l = lineOfSource(map, url); return l && l.state !== 'cut' ? l.id : undefined; } : undefined} onLine={openLine} videoAt={videoNow} mapUnknown={map === undefined && !!onSource && !builder} place={chatPlace} seat={seat} onGo={onGo} onShowMap={showMap} onStartProject={onSource && !channel ? onStartProject : undefined}
              firstStep={p.id === chats[0]?.id ? stepOffer : undefined} onBrief={onBrief} under={state.panes.length === 1 && !builder && !mapPage.current ? tileRow(p.id) : undefined}
              onOpenBeside={f => { const q = {kind: 'doc' as const, ...f};
                if (alreadyOpen(live.current.panes, q)) {  // the board keeps the one it has: a hidden one comes back, a video asked for at another part moves there
                  const mine = split(live.current).hidden.find(x => alreadyOpen([x], q));
                  if (mine) showPane(mine.id);
                  if (q.kind === 'video' && q.at) requestAnimationFrame(() => seekVideo(q.at!, q.src));
                  return;
                }
                openFitted({id: nextId++, ...q}, p.id); }} />
              </div>
              {state.panes.filter(x => x.under === p.id && sideMounted.has(x.id)).map(x => <div key={x.id} className="p-chat-host p-sidechat" data-side={x.id} hidden={sub?.id !== x.id}>
                <Chat pane={x} set={y => setPane(x.id, y)} full={n >= MAX_SHOWN} first={() => takeFirst(x.id)} onNew={(quote, q) => startNew(p.id, quote, q)} sentAway={sentAway.id === p.id ? sentAway.n : 0}
                  onQuoteElsewhere={q => { closeSide(p.id); setTimeout(() => jumpToQuote(boardRef.current?.querySelector(`[data-pane="${p.id}"] .p-chat-host:not(.p-sidechat)`), q), 80); }} video={shown.some(v => v.kind === 'video' && v.src)}
                  onBusy={why => { if (why) busy.current.set(x.id, why); else busy.current.delete(x.id); }}
                  onOpenBeside={f => openFitted({id: nextId++, kind: 'doc' as const, ...f}, p.id)} />
              </div>)}
              {sides.length > 0 && <aside id={`rail-${p.id}`} className="p-sl" data-open={rail || undefined} inert={!rail} aria-label="Side chats">
                <div className="p-sl-head"><span>Side chats</span><button type="button" className="p-icon-btn" aria-label="Hide the side chats" onClick={() => setRail(p.id, false)}><XMarkIcon /></button></div>
                <ul className="p-sl-list">
                  <li><button type="button" className="p-sl-row" aria-current={!sub || undefined} onClick={() => { closeSide(p.id); railPicked(p.id); }}><span className="p-sl-title">Main chat</span><span className="p-sl-meta">{p.msgs?.length ?? 0} messages</span></button></li>
                  {sides.map(x => <li key={x.id} data-leaving={railGone === x.id || undefined}>
                    {railDel === x.id
                      ? <div className="p-sl-confirm" role="alertdialog" aria-label={`Delete side chat: ${x.title}`} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setRailDel(null); } }}>
                          <span className="p-trunc">Delete this side chat?</span>
                          <button type="button" className="p-btn p-btn-sm" autoFocus onClick={() => setRailDel(null)}>Cancel</button>
                          <button type="button" className="p-btn p-btn-sm p-btn-danger" onClick={() => { setRailDel(null); setRailGone(x.id); setTimeout(() => { setRailGone(null); removeSide(p.id, x.id); }, 160); }}>Delete</button>
                        </div>
                      : <>
                          <button type="button" className="p-sl-row" aria-current={sub?.id === x.id || undefined} data-tip="Drag out to make it its own panel" onPointerDown={e => grabSide(e, p.id, x.id)} onClick={() => { if (sideDragged.current) return; openSideChat(p.id, x.id); railPicked(p.id); }}>
                            <span className="p-sl-title">{x.title}</span>
                            <span className="p-sl-meta">{busy.current.get(x.id) === 'answering' ? 'Answering…' : `${ago(x.at)} · ${x.n} message${x.n === 1 ? '' : 's'}`}</span>
                          </button>
                          <button type="button" className="p-icon-btn p-sl-del" aria-label={`Delete side chat: ${x.title}`} data-tip="Delete" onClick={() => setRailDel(x.id)}><TrashIcon /></button>
                        </>}
                  </li>)}
                </ul>
              </aside>}
            </div>; })()}
            {p.kind === 'reading' && (p.reading
              ? <ReadingPanel list={p.reading} set={x => setPane(p.id, {reading: x, title: x.topic})} onOpen={o => openFromList(p.id, o)} isOpen={o => alreadyOpen(state.panes, o)} />
              : <div className="p-reading"><TopicBox heading autoFocus onTopic={t => setPane(p.id, {title: t, reading: {topic: t}})} /></div>)}
            {p.kind === 'map' && boardId && (project ? <MapPanel boardId={project.head} root={project.root} busy={mapBusy} onOpen={onChannel} />
              : <MapPanel boardId={boardId} busy={mapBusy} onOpen={onChannel} onProject={onProject}
                onAsk={chats.length ? () => { const id = askChatRef.current ?? chats[0].id; setMapAsk(id); requestAnimationFrame(() => composerOf(id)?.focus()); } : undefined} />)}
            {p.kind === 'brief' && boardId && <BriefPanel boardId={boardId} onOpen={o => openFromList(p.id, o)} />}
            {p.kind === 'post' && <PostPanel src={p.src} post={p.post} set={x => setPane(p.id, x)} />}
            {p.kind === 'video' && <Video pane={p} set={x => setPane(p.id, x)} />}
            {p.kind === 'doc' && <Doc pane={p} set={x => setPane(p.id, x)} onBrowser={src => setPane(p.id, {kind: 'web', src, title: undefined, pdf: undefined, marks: undefined})} onPick={x => pickPassage(p.id, p.title, x)} onTest={boardId ? pages => askTestOnPaper(p.id, pages) : undefined}
              onAsk={chats.length ? () => { const id = askChatRef.current; if (id !== null) composerOf(id)?.focus(); } : undefined} />}
            {p.kind === 'sketch' && <Sketch pane={p} set={x => setPane(p.id, x)} onDrawn={ns => drewOn(p.id, ns)} onAsk={askAboutSketch} />}
            {p.kind === 'web' && <Web pane={p} set={x => setPane(p.id, x)} />}
            {p.kind === 'vscode' && (CODE_ON ? <VSCode pane={p} /> : <p className="p-muted" style={{padding: 16}}>Mac app only.</p>)}
            {p.kind === 'code' && p.step && boardId && <Suspense fallback={null}><CodeStep boardId={boardId} onOpenLine={openLine} /></Suspense>}
            {p.kind === 'code' && !p.step && (CODE_ON ? <Suspense fallback={null}><Code pane={p} set={x => setPane(p.id, x)} /></Suspense> : <p className="p-muted" style={{padding: 16}}>Mac app only.</p>)}
            </Boundary>
          </div>
          {placing?.from === p.id && n < MAX_SHOWN && <PlacePicker n={n} onPick={placeNew} onGrab={grabPlace} onCancel={() => { setPlacing(null); requestAnimationFrame(() => composerOf(p.id)?.focus()); }} />}
          {drag?.over === p.id && <div className="p-drop" data-zone={drag.zone} aria-hidden="true"><span>{ZONE_LABEL[drag.zone]}</span></div>}
        </section>
      ))}
      {gutters.map(g => (
        <div key={g.path} className="p-gutter" data-dir={g.dir} role="separator" tabIndex={0} aria-label="Resize panels" aria-orientation={g.dir === 'row' ? 'vertical' : 'horizontal'}
          style={g.dir === 'row' ? {left: `${g.at * 100}%`, top: `${g.box.y * 100}%`, height: `${g.box.h * 100}%`} : {top: `${g.at * 100}%`, left: `${g.box.x * 100}%`, width: `${g.box.w * 100}%`}}
          onPointerDown={e => resize(e, g)}
          onKeyDown={e => {
            const d = ({ArrowLeft: -.05, ArrowUp: -.05, ArrowRight: .05, ArrowDown: .05} as Record<string, number>)[e.key];
            if (!d) return; e.preventDefault();
            put(b => splitAt(b, g, was => was + d));
          }} />
      ))}
      {/* the test card is the whiteboard's own: over the board, as wide as it needs up to 640px, whatever panels are open */}
      {test && !test.hidden && boardId && <div className="p-board-card">
        <TestCard key={`${test.from ?? 'board'}-${test.title}-${test.mode}-${test.focus}`} id={boardId} test={test} go={runTest} end={endTest} hide={() => setTest(x => x && {...x, hidden: true})} parts={partsFor(state.panes.flatMap(p => (p.msgs ?? []).flatMap(m => (m.asked ? [m.asked] : []))))}
          {...(test.from === undefined && {covers: `Everything on ${title && !builder ? `"${title}"` : 'it'}: ${holdsLine(state.panes) || 'nothing yet'}.`})}
          {...(builder && {where: 'under this chat in the sidebar'})} />
      </div>}
    </div>
  </>);
}
