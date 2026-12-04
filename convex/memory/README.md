# Memory

Evidence is the only source of truth. Mastery rows, the generated half of learner.md and the status half of plan.md are derived from it by code and can be rebuilt at any time (`memory.evidence.recompute`).

## Files

| File | Holds |
| --- | --- |
| `mastery.ts` | Pure. Weights, `computeMastery`, `isFirm`, the review cap. |
| `markdown.ts` | Pure. The marker blocks of learner.md and plan.md, and their rendering. |
| `edits.ts` | Pure. Curator line edits, approval rule, undo. |
| `graph.ts` | Pure. Node dedupe by name or alias, provenance merge, misconception candidates, and whether an idea is seen or the learner's (`holdOf`). |
| `fields.ts` | Pure. An idea's fields of knowledge (the Graph page's Subjects): matching a name to the learner's list, the sorting plan, merge. |
| `activity.ts` | Pure. What the learner did on a board besides chatting, read off its panels, and which of it is unread. |
| `budget.ts` | Pure. Token budget for the context block. |
| `llm.ts` | Model calls (AI SDK) with prompts `prompts/memory-*.md`. No Convex. |
| `sync.ts` | Convex helpers that rewrite derived rows and files. |
| `evidence.ts`, `review.ts`, `curator.ts`, `extractor.ts`, `sorter.ts`, `context.ts`, `graphView.ts`, `http.ts` | Convex functions. |

## Rules

- Weight: drill 1, guided 0.5, onboarding 0, and those three weigh 0 on a Wander board (every channel is one). `check` (a /test or quick check question) and `sayback` (his own words after a line) weigh 1 on any whiteboard, because he answered from memory. `reask` weighs 0: it only brings the idea's due date forward to two days out, and never makes it firm.
- Only cold evidence (weight 1, right or wrong) makes a mastery row. Cold right: streak + 1, due in 1, 3, 7, then 21 days. Cold wrong: streak 0, due now. Firm means the last cold answer was right (`streak >= 1`).
- Due checks (no gate: `gated` is always false, nothing waits on a review): at most 5 a day per subject. A review is one cold evidence row today on a subject task or node that had cold evidence before today; a row with both a node and a task counts once. Today starts at local midnight in `profiles.timezone` (UTC until set), and `now` is server time rounded up to the minute. The client passes neither.
- `confidence` is 0 to 1. A misconception needs a wrong answer at confidence >= 0.7 with `thinking` text.
- learner.md: code owns the text between `<!-- pg:generated:start -->` and `<!-- pg:generated:end -->` (kept on top). Everything else is authored. plan.md: code owns `<!-- pg:status:start -->` to `<!-- pg:status:end -->` (kept at the bottom). A doc with no markers is all authored; the first refresh adds the block. Onboarding writes plain authored text into `profiles.learnerMd`.
- Curator: at most 3 line edits a run, each citing evidence ids that exist. Edit text and misconception text are one line of at most 200 chars with no `<!--` or `-->`; anything else is dropped. Node names and statements are collapsed to one line with markers stripped. An edit that removes or rewrites a line the user wrote is stored `pending` and changes nothing until `approveChange`; an edit identical to a pending row is skipped. A line is the curator's only while the replay of applied changes says so: once the curator rewrote or removed it, or its change was undone, the same text is the user's again.
- Extractor: reads the oldest 200 new messages (plus any that tie the last one's `at`) and moves `extractedAt` to the last one read. An empty digest never overwrites the note.
- Extractor, the rest of the board: highlights (quote and note), typed notes on sketches, and the title and link of each open document, video and web page. These have no time, so the cursor is `whiteboards.extractedKeys`: one key per thing and its words. A run reads at most 40 unread ones, each cut to a few hundred characters, and stores the keys of what it read that is still on the board. An edited note has a new key and is read once more. A node's `provenance[].messageIds` holds message ids and these keys. The digest still rolls from messages only.
- Seen and yours: an idea has no stored state. It is "seen" while the tutor only taught it and "yours" once the learner did something with it, read off the evidence each time by `holdOf` (`graph.ts`): a `provenance[].said` id (one of the learner's own messages that explained or answered the idea; the extractor's model names them as `learnerIds` and code keeps only messages the learner wrote), a highlight key (`h:`) among `provenance[].messageIds`, or a mastery row that is firm. Typed text on a sketch (`n:`) and an opened source (`s:`) never count: the tutor draws and opens too. Ideas saved before `said` existed are "seen" unless they cite a highlight or are firm.
- changelog: learner rows are one line (`before` "" means added, `after` "" means removed). Digest rows hold the whole note. A missing `status` means applied.
- Nodes: OpenAI keys embed with `text-embedding-3-small` and match at vector score >= 0.9. Every provider also matches on normalized name or alias. A node with no embedding stores `[]`.
- Fields of knowledge (shown as Subjects; `subjects` is already a test here): a row in `fields` per name, and up to two ids in `nodes.fieldIds`. Unset means not sorted yet. The extractor is shown the learner's field names and names one or two per idea; a name is matched to the list ignoring case, punctuation and a plural, and makes a new field only when nothing matches. An idea that has fields keeps them. Ideas from before fields existed are sorted by `POST /memory/sort`: one call takes the oldest 40 unsorted ideas after its `after` cursor to the provider's `fast` model (3 calls per 100 ideas) and sets fields only on ideas that are still unsorted, so a repeated or overlapping call changes nothing and a run can stop anywhere. An idea the model gave no usable name stays unsorted and is tried once per run; the cursor passes over it, so it never holds up the ideas behind it. The extractor does not read quiet messages (what the app wrote for the tutor). Renaming a field onto a name another field has merges it into that one.

## For the UI

| When | Call |
| --- | --- |
| A drill answer, a Guided board check, an onboarding chip | `api.memory.evidence.append({item, source, result, taskId?, nodeId?, subjectId?, boardId?, confidence?, thinking?, ms?})`. Pass `boardId` for board checks so a Wander board weighs 0. |
| App start, once per session | `api.memory.review.setTimezone({timezone: Intl.DateTimeFormat().resolvedOptions().timeZone})`. |
| Opening the subject's Tasks page or a Guided board | `api.memory.review.dueChecks({subjectId, surface: 'tasks' \| 'guided' \| 'wander'})` returns `{gated, checks: [{taskId?, nodeId?, label, question, dueAt}], doneToday}`. `gated` is always false: due checks are offered, never put in front of the lesson. The query reruns when evidence changes, not when the clock passes a due time, so resubscribe when the surface opens. |
| Board leave, and every 20 turns on a board | `POST {siteUrl}/memory/extract` with body `{boardId}` and headers `Authorization: Bearer <convex auth token>`, `x-pg-provider`, `x-pg-key`, `x-pg-model`. Returns `{messages, activity, nodes, misconceptions}`. A repeat call with nothing new returns zeros. |
| App start, once | `api.memory.graphView.pending({})` returns the boards holding anything unread, most recently used first. The shell extracts them one by one until 3 runs did work (`useMemorySweep`), so a board left by closing the app is still read. |
| The Graph page, and the idea count in a board's title bar | `api.memory.graphView.all({})` returns `{nodes: [{id, name, statement, aliases, boards, hold, fields?}], edges: [{from, to, kind}], fields: [{id, name}]}`. A node's `fields` are field ids, absent until it is sorted; `hold` is `'seen'` or `'yours'`. `boards` are whiteboard ids from provenance; the shell names them from the lists it holds (`src/proto/shell/graphView.ts`). No embeddings. |
| The Graph page, first time it is open with unsorted ideas, and its "Sort my ideas into subjects" button | `POST {siteUrl}/memory/sort`, same headers, body `{after?}`. Returns `{sorted, left, next?}`. Call again with `next` as `after` until there is none (`useFieldSort`). |
| A subject's Rename and Merge on the Graph page | `api.memory.sorter.rename({id, name})` returns `{id}` (another field's id when the name was taken and the two were merged); `api.memory.sorter.merge({from, into})`. |
| "Open where I learned it" on an idea | `api.memory.graphView.source({nodeId, boardId})` returns the thread ids of the messages the idea came from on that whiteboard. |
| After a drill session or an extract | `POST {siteUrl}/memory/curate`, same headers, body `{}`. Returns `{applied, pending}`. |
| "What I learned about you" | `api.memory.curator.changes({file: 'learner'})`, then `undoChange({id})`, `approveChange({id})` (the Yes for pending), `rejectChange({id})`. |
| Settings, or after import | `api.memory.evidence.recompute({})`. |

The two HTTP routes are mounted in `convex/http.ts` (owned by the AI layer) with its `keyed` wrapper. `memory/http.ts` parses the body with zod and checks board ownership in a keyless query before the action that takes the key runs. Replace the two memory lines there with:

```ts
import * as memory from './memory/http';

add('/memory/extract', keyed(memory.extract));
add('/memory/curate', keyed(memory.curate));
```

## For the AI layer: context assembly

```ts
import {assembleContext, type MemoryContext} from './memory/context';

// inside an httpAction or action
const mem: MemoryContext = await assembleContext(ctx, {
  userId,                 // Id<'users'>
  subjectId,              // Id<'subjects'> | undefined
  boardId,                // Id<'whiteboards'> | undefined
  question,               // the user's latest message
  budgetTokens: 2000,     // optional, default 2000 (chars / 4)
});
// mem.learnerMd, mem.planMd, mem.digestMd fill the chat prompt's {{learner}}, {{plan}}, {{digest}}.
// mem.nodesMd lists relevant nodes: "- Name (firm, 3 cold right): statement" plus "  - Past mistake: ..." lines.
// mem.block is all four as one markdown block, for a single {{memory}} slot.
```

Priority when the budget is tight: learner.md, plan.md, nodes, digest. A section that does not fit is cut at a line; later sections are dropped. Node relevance is keyword overlap with the question, limited to the subject's nodes when `subjectId` is set.

## Tests

- `node --import jiti/register --test tests/memory/*.test.ts`: pure functions and the model calls on a mock model.
- `node --import jiti/register tests/memory/live.ts [--ai]`: end to end on the local deployment with a fresh user. `--ai` adds one real extractor and one real curator run on `TEST_OPENROUTER_KEY`.
