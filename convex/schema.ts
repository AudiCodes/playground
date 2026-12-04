import {defineSchema, defineTable} from 'convex/server';
import {v} from 'convex/values';
import {authTables} from '@convex-dev/auth/server';
import {briefShape} from './ai/brief';
import {mapShape} from './maps';

const userId = v.id('users');
const stepPlan = v.object({steps: v.array(v.string()), at: v.number()});

// the evidence ledger's sources and results (memory/mastery.ts Source, Result), shared with the mutations that write it
export const evidenceSource = v.union(v.literal('drill'), v.literal('guided'), v.literal('onboarding'), v.literal('check'), v.literal('sayback'), v.literal('chapter'), v.literal('lesson'), v.literal('reask'), v.literal('guess'), v.literal('used'), v.literal('implicit'));
export const evidenceResult = v.union(v.literal('right'), v.literal('partial'), v.literal('wrong'), v.literal('dontknow'), v.literal('skip'));

export default defineSchema({
  ...authTables,
  authVerifiers: authTables.authVerifiers.index('sessionId', ['sessionId']),

  profiles: defineTable({
    userId,
    name: v.string(),
    learnerMd: v.string(),
    onboarding: v.object({step: v.number(), done: v.boolean()}),
    // the mode the learner is in: a mode id. 'work' and 'school' are the ids of the two default modes, from when there were only those two.
    mode: v.string(),
    // the learner's modes in display order (src/proto/shell/modes.ts); unset means the two defaults, never renamed
    modes: v.optional(v.array(v.object({id: v.string(), name: v.string()}))),
    createdAt: v.number(),
    timezone: v.optional(v.string()),
    // unapproved new-subject drafts by intake key (goal, chips, plan), so a reload or another device resumes them
    drafts: v.optional(v.record(v.string(), v.any())),
    // what the learner connected, for the whole account (the Connections page): a school site's address and which
    // service it is (src/proto/shell/connect.ts). The sign-in itself is never here: it lives in the desktop app's own
    // browser on the learner's Mac. Present and empty means they disconnected.
    connected: v.optional(v.object({school: v.optional(v.string()), service: v.optional(v.string())})),
    // the same from when connections were kept by mode id. Read only while `connected` was never written, never written now.
    connections: v.optional(v.record(v.string(), v.object({school: v.optional(v.string())}))),
    // what the curator last read, as a hash, taken after its edits were applied (memory/curator.ts): the same input again
    // asks the model nothing
    curatedKey: v.optional(v.string()),
  }).index('by_user', ['userId']),

  subjects: defineTable({
    userId,
    title: v.string(),
    goal: v.string(),
    // the id of the mode it is in
    category: v.string(),
    archived: v.boolean(),
    planMd: v.string(),
    plan: v.optional(v.any()),
    build: v.object({
      state: v.union(v.literal('none'), v.literal('building'), v.literal('ready'), v.literal('failed')),
      done: v.number(),
      total: v.number(),
      reason: v.optional(v.string()),
      // the raw check lines behind reason, for debugging; never shown to the learner
      lint: v.optional(v.string()),
    }),
    createdAt: v.number(),
    // set on a test made on a whiteboard (convex/tests.ts): a task set that belongs to that board, shown under it in the
    // sidebar and left out of the subject lists. Its tasks, drill, grading and memory are a subject's, unchanged.
    forBoard: v.optional(v.id('whiteboards')),
    // a test's mode: easy grades a written answer on its verdict alone, normal needs the why too. Unset reads as easy.
    mode: v.optional(v.union(v.literal('easy'), v.literal('normal'))),
    // what a test is made of: its tasks then a mock test (unset, or 'both'), a mock test alone with no lessons, or tasks alone
    parts: v.optional(v.union(v.literal('both'), v.literal('test'), v.literal('tasks'))),
  }).index('by_user', ['userId']).index('by_board', ['forBoard']),

  tasks: defineTable({
    userId,
    subjectId: v.id('subjects'),
    order: v.number(),
    title: v.string(),
    question: v.string(),
    atom: v.any(),
    state: v.union(v.literal('building'), v.literal('locked'), v.literal('now'), v.literal('firm'), v.literal('split'), v.literal('failed')),
    // a 'failed' task is a lesson the build could not write: reason says why in plain words, lint holds the raw check lines
    reason: v.optional(v.string()),
    lint: v.optional(v.string()),
  }).index('by_user', ['userId']).index('by_subject', ['subjectId', 'order']),

  whiteboards: defineTable({
    userId,
    subjectId: v.optional(v.id('subjects')),
    title: v.string(),
    kind: v.union(v.literal('wander'), v.literal('guided')),
    archived: v.boolean(),
    layout: v.any(),
    digestMd: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    // UI fields the shell needs: a hand-renamed board keeps its title; a loose board lives in the mode it was made in
    named: v.optional(v.boolean()),
    // a project: a channel of a main session made to build something, with its own goal line in the learner's words (maps.ts)
    aim: v.optional(v.string()),
    category: v.optional(v.string()),
    // the learner's own note on what this board is for; the tutor reads it with every answer
    contextMd: v.optional(v.string()),
    // local only: the Claude Code session this board's chat continues (local/claude-sessions.mjs)
    claudeSession: v.optional(v.object({id: v.string(), title: v.string()})),
    // where a loose board is listed: a quick one-off chat, an ordinary whiteboard (unset), or a project the learner keeps working on
    tier: v.optional(v.union(v.literal('chat'), v.literal('project'), v.literal('done'))),
    // memory extractor cursor: messages after this were not yet read into nodes and the digest
    extractedAt: v.optional(v.number()),
    // and its cursor for what panels hold (highlights, sketch notes, what is open): the keys already read (memory/activity.ts)
    extractedKeys: v.optional(v.array(v.string())),
    // what the whiteboard is for, when it is not an ordinary one. 'test': its chat makes a test (prompts/chat-builder.md),
    // gathering sources first (the gathered table); it is listed with the tests.
    purpose: v.optional(v.literal('test')),
    // the big steps of the work on a loose board and where the learner is in them (src/proto/shell/steps.ts), written by
    // the tutor's set_plan tool. Read and written through plans.ts planHome only: a board in a group uses its group's.
    plan: v.optional(stepPlan),
    // the old Direction list, replaced by the main session's Map (maps.ts). Kept only so rows written before can still be
    // read by the schema; nothing reads or writes it.
    direction: v.optional(v.any()),
    // left on rows from when pinning asked for a plan by itself; nothing reads or writes it now
    planAsked: v.optional(v.number()),
    // the group a loose board was merged into (groups.ts). The group is the pin, so a member carries no tier of its own.
    groupId: v.optional(v.id('groups')),
  }).index('by_user', ['userId']).index('by_subject', ['subjectId']).index('by_group', ['groupId']),

  // several loose whiteboards about one thing, merged under one name (src/proto/shell/groups.ts). Listed under Pins
  // ('project') or in its Past list ('done') with its whiteboards beneath; a group with no whiteboards is removed.
  groups: defineTable({
    userId,
    // the id of the mode it is in, as on whiteboards
    category: v.string(),
    name: v.string(),
    tier: v.union(v.literal('project'), v.literal('done')),
    plan: v.optional(stepPlan),
    planAsked: v.optional(v.number()),
    createdAt: v.number(),
    // a main session's channels (maps.ts): the main session itself, which the group is made for and cannot lose
    head: v.optional(v.id('whiteboards')),
  }).index('by_user', ['userId']),

  panels: defineTable({
    userId,
    boardId: v.id('whiteboards'),
    type: v.union(v.literal('chat'), v.literal('youtube'), v.literal('doc'), v.literal('sketch'), v.literal('code'), v.literal('web'), v.literal('vscode'), v.literal('reading'), v.literal('brief'), v.literal('post'), v.literal('map'), v.literal('empty')),
    state: v.any(),
    order: v.number(),
    // chat row ids messages.remove deleted: whiteboards.save skips them so a stale tab cannot restore them
    deletedCids: v.optional(v.array(v.string())),
    // whether state.marks holds a highlight with a note (notes.ts hasNotes), kept by whiteboards.save so the Notes list reads
    // only those panels and a video's 10 s save does not re-run it. Unset on a row not saved since: the list reads those too.
    noted: v.optional(v.boolean()),
  }).index('by_user', ['userId']).index('by_board', ['boardId', 'order']).index('by_user_noted', ['userId', 'noted']),

  // a main session's Map (maps.ts): one row per main session, made when the tutor writes the first one
  maps: defineTable({userId, boardId: v.id('whiteboards'), map: mapShape,
    // source lines whose ideas were asked for from the map once (lineIdeas.ts): "<line id>|<address>"
    ideasTried: v.optional(v.array(v.string()))}).index('by_user', ['userId']).index('by_board', ['boardId']),

  // a YouTube video's captions (captions.ts), kept once per video the first time a panel shows it, so the tutor can be
  // told what was said around the second the learner is at. none: the video has no English captions. auto: YouTube's
  // automatic captions, which misspell names.
  captions: defineTable({videoId: v.string(), cues: v.array(v.object({t: v.number(), text: v.string()})), auto: v.boolean(), none: v.optional(v.boolean()), at: v.number()}).index('by_video', ['videoId']),

  // the words of a paper open on a whiteboard (paperText.ts), kept by the app from the pages it read when the paper was opened,
  // so a test question or a lesson on an idea from the paper quotes the paper. src: the panel's own address.
  paperText: defineTable({userId, boardId: v.id('whiteboards'), src: v.string(), title: v.string(), pages: v.array(v.object({page: v.number(), text: v.string()})), at: v.number()}).index('by_board', ['boardId']),

  // a whiteboard's field brief (briefs.ts): one row per whiteboard, replaced when it is written again
  briefs: defineTable({userId, boardId: v.id('whiteboards'), brief: briefShape}).index('by_user', ['userId']).index('by_board', ['boardId']),

  messages: defineTable({
    userId,
    panelId: v.id('panels'),
    who: v.union(v.literal('me'), v.literal('ai')),
    text: v.string(),
    plan: v.optional(v.string()),
    at: v.number(),
    model: v.optional(v.string()),
    // UI flags of a chat row: an attached file, the "open as a panel?" ask and its answer, error, stopped
    meta: v.optional(v.any()),
  }).index('by_user', ['userId']).index('by_panel', ['panelId', 'at']),

  // an answer on its way to a chat panel (ai/store.ts turnStart): one row per panel, there from when the tutor is asked until
  // its answer is stored. It outlives the page, so a reload finds the answer still coming; stopAt is the learner's Stop.
  turns: defineTable({userId, panelId: v.id('panels'), startedAt: v.number(), stopAt: v.optional(v.number())}).index('by_panel', ['panelId']),

  // what a whiteboard test was written from, kept so a lesson the learner rejects can be written again
  testSources: defineTable({userId, subjectId: v.id('subjects'), text: v.string()}).index('by_subject', ['subjectId']),
  // past papers of a test, as text: what its mock test is modelled on first (ai/mock.ts). A test made in a builder chat
  // takes the past papers gathered there (tests.begin).
  pastPapers: defineTable({userId, subjectId: v.id('subjects'), title: v.string(), text: v.string(), addedAt: v.number(), url: v.optional(v.string())}).index('by_subject', ['subjectId']),

  // what a test-builder chat gathered for its whiteboard (gathered.ts): each row one source as text, study material or a
  // past paper. The chat's card lists these rows, and a test made there is written from them.
  gathered: defineTable({
    userId, boardId: v.id('whiteboards'), kind: v.union(v.literal('material'), v.literal('paper')),
    title: v.string(), url: v.optional(v.string()), text: v.string(), words: v.number(),
    cut: v.optional(v.boolean()),  // the text was longer than is kept, and stops part way
    addedAt: v.number(),
  }).index('by_board', ['boardId']),

  // one sitting of a test's mock test (mocks.ts): its questions with their keys, the learner's answers by question, and,
  // once graded, a mark per question. writing: the questions are being written. ready: written, and sat until it is handed in.
  mocks: defineTable({
    userId,
    subjectId: v.id('subjects'),
    state: v.union(v.literal('writing'), v.literal('ready'), v.literal('done'), v.literal('failed')),
    reason: v.optional(v.string()),  // why the writing failed, in plain words
    questions: v.array(v.object({q: v.string(), options: v.array(v.string()), points: v.array(v.string()), why: v.string(), rule: v.string(), taskId: v.optional(v.id('tasks'))})),
    answers: v.array(v.string()),
    marks: v.optional(v.array(v.object({right: v.boolean(), hits: v.array(v.boolean()), note: v.optional(v.string())}))),
    mode: v.optional(v.union(v.literal('easy'), v.literal('normal'))),  // the rule it was graded under
    createdAt: v.number(),
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
  }).index('by_user', ['userId']).index('by_subject', ['subjectId']),

  evidence: defineTable({
    userId,
    subjectId: v.optional(v.id('subjects')),
    nodeId: v.optional(v.id('nodes')),
    taskId: v.optional(v.id('tasks')),
    item: v.string(),
    // check, sayback, reask: /test and the skill bank (memory/mastery.ts Source). On a check, item is the question asked
    // and thinking his typed answer.
    source: evidenceSource,
    weight: v.union(v.literal(1), v.literal(0.5), v.literal(0)),
    result: evidenceResult,
    // a check's answer (memory/mastery.ts apply): how it was given, who set the mark, his own call on it, and whether
    // a typed answer stated the opposite of the key. run: the check it belonged to. itemId: the stored question.
    // open: his source was on screen (stored, never scored).
    form: v.optional(v.union(v.literal('tap'), v.literal('words'))),
    graded: v.optional(v.union(v.literal('app'), v.literal('grader'), v.literal('self'))),
    tag: v.optional(v.union(v.literal('slip'), v.literal('aided'), v.literal('retest'))),
    contra: v.optional(v.boolean()),
    run: v.optional(v.string()),
    itemId: v.optional(v.string()),
    open: v.optional(v.boolean()),
    confidence: v.optional(v.number()),
    thinking: v.optional(v.string()),
    ms: v.optional(v.number()),
    at: v.number(),
    // when the extractor last asked the model to name the misconception behind this wrong answer (memory/extractor.ts);
    // one that came back unnamed is not asked again
    misAskedAt: v.optional(v.number()),
  }).index('by_user', ['userId']).index('by_task', ['taskId']).index('by_node', ['nodeId']).index('by_subject', ['subjectId']),

  nodes: defineTable({
    userId,
    statement: v.string(),
    name: v.string(),
    aliases: v.array(v.string()),
    subjectIds: v.array(v.id('subjects')),
    // the fields of knowledge the idea belongs to, at most two (memory/fields.ts). Unset: not sorted yet.
    fieldIds: v.optional(v.array(v.id('fields'))),
    embedding: v.array(v.float64()),
    provenance: v.array(v.any()),
    // he said to stop bringing this idea back: no check asks it, asked for or offered, until he brings it back
    retired: v.optional(v.boolean()),
    // a thing he will be able to do, under the idea it belongs to (memory/planned.ts): answers land on it, and its idea is
    // asked through its things
    parentId: v.optional(v.id('nodes')),
  }).index('by_user', ['userId']).index('by_parent', ['parentId']).vectorIndex('by_embedding', {vectorField: 'embedding', dimensions: 1536, filterFields: ['userId']}),

  // A field of knowledge that cuts across whiteboards and tests ("World models", "Robotics"), from the learner's own
  // growing list. The Graph page calls these Subjects; the table `subjects` above is a test, hence the other word here.
  fields: defineTable({
    userId,
    name: v.string(),
  }).index('by_user', ['userId']),

  edges: defineTable({
    userId,
    from: v.id('nodes'),
    to: v.id('nodes'),
    kind: v.union(v.literal('requires'), v.literal('supports')),
  }).index('by_user', ['userId']).index('by_from', ['from']).index('by_to', ['to']),

  mastery: defineTable({
    userId,
    nodeId: v.optional(v.id('nodes')),
    taskId: v.optional(v.id('tasks')),
    // an idea's state, replayed from its evidence (memory/mastery.ts IdeaState). The fields after dueAt are unset on
    // a row written before the fractional schedule; the next answer rewrites every row.
    coldRight: v.number(),
    coldWrong: v.number(),
    streak: v.number(),
    lastAt: v.number(),
    dueAt: v.number(),
    rung: v.optional(v.number()),
    metAt: v.optional(v.number()),
    asked: v.optional(v.number()),
    askedAt: v.optional(v.number()),
    wordsRights: v.optional(v.number()),
    typed: v.optional(v.number()),
    rightDays: v.optional(v.number()),
    firstRightAt: v.optional(v.number()),
    lastRightAt: v.optional(v.number()),
    lessonRightAt: v.optional(v.number()),
    last: v.optional(v.union(v.literal('right'), v.literal('partial'), v.literal('wrong'), v.literal('dontknow'), v.null())),
    would: v.optional(v.number()),
  }).index('by_user', ['userId']).index('by_task', ['taskId']).index('by_node', ['nodeId']),

  misconceptions: defineTable({
    userId,
    nodeId: v.optional(v.id('nodes')),
    taskId: v.optional(v.id('tasks')),
    text: v.string(),
    evidenceIds: v.array(v.id('evidence')),
    resolved: v.boolean(),
    // the right answer that closed it (checks.ts record): if he takes that answer back, it opens again
    resolvedBy: v.optional(v.id('evidence')),
  }).index('by_user', ['userId']).index('by_task', ['taskId']),

  changelog: defineTable({
    userId,
    file: v.union(v.literal('learner'), v.literal('plan'), v.literal('digest')),
    subjectId: v.optional(v.id('subjects')),
    before: v.string(),
    after: v.string(),
    reason: v.string(),
    evidenceIds: v.array(v.id('evidence')),
    at: v.number(),
    // memory: a missing status means applied; a curator removal of a user's line waits as pending
    status: v.optional(v.union(v.literal('applied'), v.literal('pending'), v.literal('undone'), v.literal('rejected'))),
    boardId: v.optional(v.id('whiteboards')),
  }).index('by_user', ['userId']).index('by_subject', ['subjectId']),

  feedback: defineTable({
    userId,
    path: v.string(),
    boardId: v.optional(v.id('whiteboards')),
    note: v.string(),
    screenshot: v.optional(v.id('_storage')),
    at: v.number(),
  }).index('by_user', ['userId']),

  // local only (convex/localSignIn.ts): one-time sign-in codes made on the owner's Mac, kept as an HMAC, and the wrong tries
  signinCodes: defineTable({hash: v.string(), userId: v.id('users'), expires: v.number(), used: v.optional(v.number())}),
  signinCodeTries: defineTable({at: v.number()}),
  limits: defineTable({
    userId,
    day: v.string(),
    builds: v.number(),
    uploadsBytes: v.number(),
    ytSearches: v.optional(v.number()),
    imgSearches: v.optional(v.number()),
    paperSearches: v.optional(v.number()),  // topics looked up on arXiv today, for a reading list
    videos: v.optional(v.number()),  // videos asked for today (clips.ts): counted when asked, so a failed one still counts
  }).index('by_user_day', ['userId', 'day']),

  // a video the tutor made for a chat (ai/madeVideo.ts): its beats, each with the stored audio of its spoken line
  clips: defineTable({
    userId,
    boardId: v.optional(v.id('whiteboards')),
    title: v.string(),
    beats: v.array(v.object({say: v.string(), show: v.any(), audio: v.id('_storage'), ms: v.number()})),
    createdAt: v.number(),
  }).index('by_user', ['userId']).index('by_board', ['boardId']),

  files: defineTable({
    userId,
    storageId: v.id('_storage'),
    name: v.string(),
    bytes: v.number(),
    at: v.number(),
  }).index('by_user', ['userId']).index('by_storage', ['storageId']),

  // one row per user who claimed the free OpenRouter trial; no hash yet = the key is being minted.
  // The key itself is never stored: hash is OpenRouter's id for it, for the cap and for revoking it.
  trials: defineTable({
    userId,
    hash: v.optional(v.string()),
    at: v.number(),
  }).index('by_user', ['userId']),

  // A check's questions (checks.ts, memory/items.ts): each written from a passage of his source and checked before he
  // sees it. A test has no table and no status: it is the items sharing a `run` and the evidence rows they wrote.
  // No run: one kept ready so the next check starts at once. state: ready (may be shown), answered, retired (he called
  // it a bad question), rejected (a draft that failed the checks, kept for the reject share), dropped (a seat nothing
  // fair could be written for). item: the question with its key. passage: where it came from. answer: what he did.
  checkItems: defineTable({
    userId,
    nodeId: v.id('nodes'),
    boardId: v.optional(v.id('whiteboards')),
    run: v.optional(v.string()),
    seat: v.optional(v.number()),
    source: v.union(v.literal('check'), v.literal('sayback'), v.literal('chapter')),
    tag: v.optional(v.literal('retest')),
    state: v.union(v.literal('ready'), v.literal('answered'), v.literal('retired'), v.literal('rejected'), v.literal('dropped')),
    item: v.optional(v.any()),
    passage: v.optional(v.any()),
    fails: v.optional(v.array(v.string())),
    // the small model calls this item cost, by kind, and how long writing and checking it took
    calls: v.optional(v.object({writer: v.number(), reader: v.number(), grade: v.number()})),
    ms: v.optional(v.number()),
    // of those milliseconds, how many each kind of call took (summed over its calls)
    t: v.optional(v.object({writer: v.number(), reader: v.number(), grade: v.number()})),
    at: v.number(),
    answer: v.optional(v.any()),
  }).index('by_user', ['userId', 'at']).index('by_run', ['run', 'seat']).index('by_node', ['nodeId', 'at']),

  // A lesson (lessons.ts, memory/lessons.ts): a kept thing for one idea or one whole source, on that source's whiteboard.
  // key: its scope, so starting the same one again resumes it. state: writing (the points are being written), reading
  // (points written, questions being written), ready, failed (why says so). points: each with its quote, drawings and
  // questions (keys included: the page reads them through lessons.get, which leaves out the keys of what is unanswered).
  // place: where he is (memory/lessons.ts Place). answers: his pick per question, by "point:question". scene: the
  // sketch board of a lesson run with drawings.
  lessons: defineTable({
    userId,
    boardId: v.id('whiteboards'),
    key: v.string(),
    scope: v.any(),
    title: v.string(),
    state: v.union(v.literal('writing'), v.literal('reading'), v.literal('ready'), v.literal('failed')),
    why: v.optional(v.string()),
    points: v.optional(v.any()),
    place: v.optional(v.any()),
    answers: v.optional(v.any()),
    scene: v.optional(v.string()),
    // when he sent a chat message while each question was the open one, by "point:question" (convex/practice.ts)
    helped: v.optional(v.record(v.string(), v.number())),
    // after the last point, the optional "say it back" card (memory/lessons.ts backStage): his words, kept unmarked, or that he skipped it
    said: v.optional(v.object({text: v.string(), at: v.number()})),
    skippedBack: v.optional(v.boolean()),
    calls: v.optional(v.number()),
    ms: v.optional(v.object({points: v.number(), questions: v.number()})),
    at: v.number(),
    openedAt: v.optional(v.number()),
    // a writer is at work on it since then: a second request (a reload) waits instead of writing it twice
    claimedAt: v.optional(v.number()),
  }).index('by_board', ['boardId', 'at']).index('by_user', ['userId', 'at']),

  // every suggestion the skill bank showed (src/proto/shell/autoSkills.ts): what it was about (key), which skill, when,
  // and how it ended. The bank's caps are read off these rows: once per thing, four a day, quiet after three "Not now".
  offers: defineTable({
    userId,
    key: v.string(),
    skill: v.string(),
    at: v.number(),
    end: v.optional(v.union(v.literal('answered'), v.literal('declined'), v.literal('typed-past'), v.literal('stale'))),
    // when it ended: a "Not now" is counted from the press, not from when the card went up
    endedAt: v.optional(v.number()),
    // the card as it was shown and the whiteboard it was on: a reload puts a suggestion still standing back on the box
    card: v.optional(v.any()),
    boardId: v.optional(v.id('whiteboards')),
  }).index('by_user', ['userId', 'at']),

  // A test he made and kept (madeTests.ts, src/proto/shell/madeTest.ts): what it covers, as of when it was made, the
  // check run its questions are written under (checkItems.run), his answers as he gave them, and when he started and
  // finished. The marks are the run's answered items; nothing about a mark is stored here. session: the main session
  // whose Tests tab lists it. answers: per question (checkItems id), what he picked or typed or "I don't know", and the
  // milliseconds he spent on it; nothing is graded until he finishes. work: the sum of those, capped per question.
  madeTests: defineTable({
    userId,
    session: v.id('whiteboards'),
    scope: v.union(
      v.object({kind: v.literal('source'), boardId: v.id('whiteboards'), title: v.string()}),
      v.object({kind: v.literal('map'), lines: v.array(v.object({id: v.string(), text: v.string(), boardId: v.optional(v.id('whiteboards'))})), due: v.optional(v.boolean())})),
    writeOn: v.id('whiteboards'),
    run: v.string(),
    seats: v.array(v.object({idea: v.string(), form: v.union(v.literal('tap'), v.literal('words')), format: v.string(), other: v.optional(v.string()), fact: v.optional(v.boolean()), wrong: v.optional(v.string())})),
    spares: v.array(v.object({idea: v.string(), form: v.union(v.literal('tap'), v.literal('words')), format: v.string(), other: v.optional(v.string())})),
    names: v.record(v.string(), v.string()),
    answers: v.record(v.string(), v.object({pick: v.optional(v.number()), text: v.optional(v.string()), dontknow: v.optional(v.boolean()), ms: v.number(), at: v.optional(v.number())})),
    // the question on screen and since when, and when he sent a chat message while each question was the one on screen
    // (convex/practice.ts): an answer given after such a message is recorded with help
    open: v.optional(v.object({item: v.id('checkItems'), at: v.number()})),
    helped: v.optional(v.record(v.string(), v.number())),
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
    work: v.optional(v.number()),
    noLessons: v.optional(v.boolean()),
    again: v.optional(v.id('madeTests')),
    at: v.number(),
  }).index('by_session', ['session', 'at']).index('by_user', ['userId', 'at']),

  // what the tutor taught in a chat (convex/practice.ts, its note_taught tool): an idea it explained, or a wrong idea it
  // corrected, in a few words. The next test on that source asks the idea, with the wrong idea as one of its choices.
  // Nothing shows when it is recorded. usedRun: the test that asked it.
  taught: defineTable({
    userId,
    boardId: v.id('whiteboards'),
    idea: v.string(),
    wrong: v.optional(v.string()),
    at: v.number(),
    usedRun: v.optional(v.string()),
  }).index('by_user', ['userId', 'at']),

  // what the learner said no to (src/proto/shell/asks.ts Docked): one row per offer key. An offer whose key is here is
  // never shown again, on any device. at: when, for the one offer that comes back after a while (a test, offer.ts).
  declines: defineTable({
    userId,
    key: v.string(),
    at: v.number(),
  }).index('by_user', ['userId', 'key']),

  // code steps (code.ts, src/proto/shell/codeStep.ts): a project step built in Python in the page. def: the tutor's step,
  // checked in real Python before it was kept. work: his code and where he is on it. last: his last Run's checks.
  // before: what he had written when he asked for more or less help, one press from coming back.
  codeSteps: defineTable({
    userId, boardId: v.id('whiteboards'), project: v.string(), step: v.string(),
    def: v.any(), work: v.any(), last: v.optional(v.any()), before: v.optional(v.string()), at: v.number(),
  }).index('by_board', ['boardId']).index('by_user', ['userId', 'at']),
  // his rung for one idea (idea '*': across ideas), and the clean passes in a row that move it. Never shown.
  codeLevels: defineTable({userId, idea: v.string(), rung: v.number(), clean: v.number()}).index('by_idea', ['userId', 'idea']),
  // a project's goal in his words, pinned above every code step of it, and the help he asked for at the start
  codeGoals: defineTable({userId, project: v.string(), goal: v.string(), start: v.optional(v.string()), at: v.number()}).index('by_project', ['userId', 'project']),
});
