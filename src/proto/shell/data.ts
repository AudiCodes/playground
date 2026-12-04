import type {FunctionReturnType} from 'convex/server';
import type {api} from '../../../convex/_generated/api';
import type {StepPlan} from './steps';
import {NOT_MADE} from './mockview';

export type TaskStatus = 'firm' | 'current' | 'locked' | 'building' | 'unbuilt';
export type Task = {id: string; title: string; status: TaskStatus};
export type Board = {id: string; title: string; archived?: boolean; at?: number; named?: boolean};  // at: last message time; named: renamed by hand, so no auto title
export type Plan = {
  title: string; slug: string; goal: string; gate: string; terminal: string;
  where: {name: string; level: 'solid' | 'shaky' | 'missing'; why: string}[];
  tasks: {title: string; question: string}[];
  sources: {title: string; role: string; why: string}[];
};
export type Subject = {
  id: string; title: string; goal: string; category: string; archived?: boolean; building?: string; reason?: string;  // reason: why a build failed
  plan?: Plan; tasks: Task[]; boards: Board[];
  parts: TestParts;  // what it is made of: tasks then a mock test, a mock test alone, or tasks alone
  easy: boolean;  // how its written answers are graded: on the verdict alone, or on the why too
};
export type TestParts = 'both' | 'test' | 'tasks';
// a whiteboard outside any subject; category is the id of the mode it was made in (modes.ts)
// tier: 'project' is a pin, 'done' a pin marked complete, unset an ordinary whiteboard. 'chat' is no longer made:
// rows that carry it are listed as whiteboards.
export type Tier = 'chat' | 'project' | 'done';
// (purpose 'test': its chat makes a test; it is listed with the tests)
// groupId: the group it was merged into (groups.ts); plan: the big steps of its work, when the tutor recorded some (steps.ts)
export type Loose = {id: string; title: string; category?: string; at?: number; named?: boolean; tier?: Tier; purpose?: 'test'; groupId?: string; plan?: StepPlan;
  /** a project's goal line: a channel made to build something (convex/maps.ts channelOf, for a project's heading) */
  aim?: string;
  /** made and never used: nothing was sent on it and no panel on it holds anything (blank.ts) */
  fresh?: boolean;
  /** nothing was done on it yet (draft.ts used): it is listed nowhere, and leaving it removes it */
  draft?: boolean};

/** What a whiteboard's menu offers about pinning, by where it stands; `to` is the tier it moves to (null: unpinned). */
export type PinMove = {label: 'Make it a project' | 'Not a project' | 'Mark finished' | 'Reopen'; to: 'project' | 'done' | null};
const PIN_MOVES: Record<'none' | 'project' | 'done', PinMove[]> = {
  none: [{label: 'Make it a project', to: 'project'}],
  project: [{label: 'Mark finished', to: 'done'}, {label: 'Not a project', to: null}],
  done: [{label: 'Reopen', to: 'project'}, {label: 'Not a project', to: null}],
};
export const isPinned = (tier?: Tier): tier is 'project' | 'done' => tier === 'project' || tier === 'done';
export const pinMoves = (tier?: Tier): PinMove[] => PIN_MOVES[isPinned(tier) ? tier : 'none'];

/** Several whiteboards merged under one name. The group is the pin: 'project' is listed under Projects, 'done' in its Past list. */
/** head: the main session whose channels these are (convex/maps.ts openChannel); it is listed as the group's own row. */
export type Group = {id: string; name: string; category: string; tier: 'project' | 'done'; plan?: StepPlan; head?: string};
/** What a group's menu offers about its tier: a group is always a pin, so there is no Unpin. */
export const groupMoves = (tier: Group['tier']): PinMove[] => PIN_MOVES[tier].filter(m => m.to !== null);

/** The one sidebar list a whiteboard outside any subject sits in. A member of a group is listed under its group and
 *  nowhere else; otherwise a pin stays a pin whatever else it is. */
export type Shelf = 'group' | 'pins' | 'past' | 'tests' | 'boards';
export const shelfOf = (w: Pick<Loose, 'tier' | 'purpose' | 'groupId'>): Shelf => w.groupId ? 'group' : w.tier === 'project' ? 'pins' : w.tier === 'done' ? 'past' : w.purpose === 'test' ? 'tests' : 'boards';

/** What a whiteboard's menu calls making a test on it. */
export const TEST_MOVE = 'Test';

export type Held = {group: Group; members: Loose[]};
/** The sidebar's lists: every whiteboard outside a subject in exactly one of them, a member under its group. */
export function shelve(rows: Loose[], groups: Group[]) {
  // a member whose group is not in the list (still loading, or gone) is listed as the whiteboard it otherwise is
  const known = new Set(groups.map(g => g.id));
  const on = (shelf: Shelf) => rows.filter(w => shelfOf(w.groupId && !known.has(w.groupId) ? {...w, groupId: undefined} : w) === shelf);
  const held = (list: Group[]): Held[] => list.map(group => ({group, members: rows.filter(w => w.groupId === group.id)}));
  const plain = groups.filter(g => !g.head);
  // a main session with its channels sits with the whiteboards, whatever its group's tier
  return {pins: on('pins'), past: on('past'), tests: on('tests'), boards: on('boards'), groups: held(plain.filter(g => g.tier === 'project')), pastGroups: held(plain.filter(g => g.tier === 'done')),
    sessions: held(groups.filter(g => g.head))};
}
/** The member a group opens on: the one used most recently. */
export const latestOf = (rows: Loose[]): Loose | undefined => [...rows].sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0];


export type Sel =
  | {kind: 'new'}
  | {kind: 'subjects'}
  | {kind: 'pins'}  // the whiteboards the learner starred, and under Past the ones marked complete
  | {kind: 'notes'; map?: string; place?: string}  // every note written on a highlight (NotesPage.tsx); map: one map's (or 'other'), place: one whiteboard's
  | {kind: 'connections'}  // what the learner connected, for every mode: browser sign-ins and a school site (Connections.tsx)
  | {kind: 'graph'; only?: string}  // everything the memory saved, drawn; only: one whiteboard ('b:<id>'), one test ('s:<id>') or subjects shown together ('f:<id>,<id>'), see graphView.ts
  | {kind: 'personalize'}  // local app only: the Claude Code session that changes Playground itself (Personalize.tsx)
  | {kind: 'new-subject'}  // New test: the picker of where a test starts from (NewTest.tsx)
  | {kind: 'loose'; id: string}
  | {kind: 'plan'; subject: string}
  | {kind: 'board'; subject: string; id: string}
  | {kind: 'tasks'; subject: string}
  | {kind: 'mock'; subject: string}  // a test's mock test: the last thing in it, after its tasks (Mock.tsx)
  | {kind: 'test'; board: string; id: string}  // a test made on a whiteboard: a task set of its own, shown under that board
  | {kind: 'kept'; id: string};  // a kept test, on its own page with the sources closed (TestPage.tsx)

type SubjectRow = FunctionReturnType<typeof api.subjects.list>[number];
type LooseRow = FunctionReturnType<typeof api.whiteboards.listLoose>[number];

const STATUS: Record<string, TaskStatus> = {now: 'current', split: 'current', firm: 'firm', locked: 'locked', building: 'building'};
// a task still waiting on a build that is no longer running (failed, or a task-level failure) was never built
const taskStatus = (state: string, build: SubjectRow['build']['state']): TaskStatus =>
  state === 'building' && build !== 'building' ? 'unbuilt' : STATUS[state] ?? 'unbuilt';
/** What a course or test says while it is written, and when the app could not write it. */
export const BUILD_FAILED = 'Couldn\'t write this', WRITING_COURSE = 'Writing your course';
const buildLine = ({state, done, total}: SubjectRow['build']) =>
  state === 'failed' ? BUILD_FAILED : state !== 'building' ? undefined : done ? `Writing, ${done} of ${total} lessons ready` : WRITING_COURSE;

// the stored rows in the shape the shell renders
export const toSubject = (s: SubjectRow): Subject => ({
  id: s._id, title: s.title, goal: s.goal, category: s.category, archived: s.archived,
  building: buildLine(s.build), reason: s.build.reason, plan: Array.isArray((s.plan as Plan | undefined)?.tasks) ? s.plan as Plan : undefined,  // imported subjects carry only {source}: no memo to show
  tasks: [...s.tasks].sort((a, b) => a.order - b.order).map(t => ({id: t._id, title: t.title, status: taskStatus(t.state, s.build.state)})),
  boards: [...s.boards].sort((a, b) => a.createdAt - b.createdAt).map(b => ({id: b._id, title: b.title, archived: b.archived, at: b.updatedAt, named: b.named})),
  // (a test made on a whiteboard reads as easy when unset; a subject built from a plan is graded in full: convex/mocks.ts forGrade)
  parts: s.parts ?? 'both', easy: (s.mode ?? (s.forBoard ? 'easy' : 'normal')) === 'easy',
});
export const toLoose = (b: LooseRow): Loose => ({id: b._id, title: b.title, category: b.category, at: b.updatedAt, named: b.named, tier: b.tier, ...(b.purpose && {purpose: b.purpose}), ...(b.groupId && {groupId: b.groupId}), ...(b.aim && {aim: b.aim}), ...(b.plan && {plan: b.plan}), ...(b.blank && {fresh: true}), ...(b.draft && {draft: true})});
type GroupRow = FunctionReturnType<typeof api.groups.list>[number];
export const toGroup = (g: GroupRow): Group => ({id: g._id, name: g.name, category: g.category, tier: g.tier, ...(g.plan && {plan: g.plan}), ...(g.head && {head: g.head})});

/** The whiteboard a New whiteboard or New test press opens when one of that kind was already made and never used:
 *  pressing the button again goes back to it, so empty "Test 3, Test 4, Test 5" rows do not pile up in the sidebar. */
export function blankOf(rows: Loose[], kind: 'board' | 'test', busy: ReadonlySet<string> = new Set()): Loose | undefined {
  const shelf: Shelf = kind === 'test' ? 'tests' : 'boards';
  // (an old one-off chat row opens as a chat, so it is never the blank whiteboard)
  return rows.find(w => w.fresh && !w.named && !busy.has(w.id) && shelfOf(w) === shelf && w.tier !== 'chat');
}

/** What a New whiteboard press does. On a draft already, it stays there. Otherwise it goes back to a draft that was left
 *  with nothing on it, renamed to the next number, and only then makes one. The number counts the whiteboards that are
 *  listed, so a draft that was discarded or is hidden never makes it skip. */
export type NewBoard = {do: 'stay'} | {do: 'reuse'; id: string; title: string} | {do: 'make'; title: string};
export function newBoard(rows: Loose[], on: Loose | undefined): NewBoard {
  if (on?.draft && rows.includes(on)) return {do: 'stay'};
  const title = `Whiteboard ${rows.filter(w => !w.draft).length + 1}`, blank = blankOf(rows.filter(w => w.draft), 'board');
  return blank ? {do: 'reuse', id: blank.id, title} : {do: 'make', title};
}

/** Where the app opens when the address names no place: the whiteboard used last, or for a channel its main session
 *  (the head of its group), so a return lands on the map and not on an empty home page. Drafts, never-used rows, tests,
 *  archived rows and rows outside the current mode are passed over. None for an account with nothing to go back to: it lands on home. */
export function landing(rows: (Loose & {archived?: boolean})[], groups: Pick<Group, 'id' | 'head'>[], fits: (category?: string) => boolean = () => true): string | undefined {
  const live = rows.filter(w => !w.draft && !w.fresh && !w.archived && w.purpose !== 'test' && fits(w.category));
  const last = live.reduce<(typeof live)[number] | undefined>((a, w) => (!a || (w.at ?? 0) > (a.at ?? 0) ? w : a), undefined);
  const head = last?.groupId && groups.find(g => g.id === last.groupId)?.head;
  return head && live.some(w => w.id === head) ? head : last?.id;
}

/** The drafts nobody is on: what the sidebar counts as hidden and its Remove takes away. */
export const hiddenDrafts = (rows: Loose[], on: string | undefined): Loose[] => rows.filter(w => w.draft && w.id !== on);
/** That line's words. */
export const hiddenLine = (n: number) => `${n} empty whiteboard${n === 1 ? '' : 's'} hidden`;

/** The whiteboards a test can be made from: the ones with work on them (never a draft). The pinned ones come first (a pin, or a member of
 *  a pinned group, as the sidebar's Pins list has them), then the rest; each part most recently used first. */
export function boardsForTest(rows: Loose[], groups: Pick<Group, 'id' | 'tier'>[] = []): (Loose & {pinned: boolean})[] {
  const pinned = (w: Loose) => w.tier === 'project' || groups.some(g => g.id === w.groupId && g.tier === 'project');
  return rows.filter(w => w.purpose !== 'test' && !w.fresh && !w.draft).map(w => ({...w, pinned: pinned(w)}))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (b.at ?? 0) - (a.at ?? 0));
}

type TestRow = FunctionReturnType<typeof api.tests.list>[number];
/** A whiteboard's test in the shape a subject's tasks page takes, with the whiteboard it sits under. */
export type TestMode = 'easy' | 'normal';
export const toTest = (t: TestRow): {board: string; mode: TestMode; s: Subject} => ({board: t.forBoard, mode: t.mode ?? 'easy', s: toSubject(t as unknown as SubjectRow)});

/** Whether the account has any test, in any mode: a course, a test made on a whiteboard, or a whiteboard whose chat makes
 *  one. Until it has, tests are reached from a whiteboard's menu and nothing about them is on the sidebar or the home page. */
export const hasTests = (courses: readonly unknown[], onBoards: readonly unknown[], loose: readonly Pick<Loose, 'purpose'>[]): boolean =>
  courses.length > 0 || onBoards.length > 0 || loose.some(w => w.purpose === 'test');

export const firmCount = (s: Subject) => s.tasks.filter(t => t.status === 'firm').length;

// "2m ago": the age of a whiteboard or a message
export const ago = (t: number) => {
  const m = Math.floor((Date.now() - t) / 60000);  // (also the age of a note)
  return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`;
};

// The task list's stages. Tasks can be done in any order, so an untouched one is "To do", never "Locked";
// one with answers that is not firm yet is "Started". Every label fits the list's 76px pill column: 9 characters or fewer.
export type ListStatus = 'firm' | 'current' | 'started' | 'todo' | 'building' | 'unbuilt';
export const PILL: Record<ListStatus, string> = {firm: 'Firm', current: 'Up next', started: 'Started', todo: 'To do', building: 'Writing…', unbuilt: NOT_MADE};
export const listStatus = (status: TaskStatus, answered: boolean): ListStatus =>
  status === 'locked' ? (answered ? 'started' : 'todo') : status;
