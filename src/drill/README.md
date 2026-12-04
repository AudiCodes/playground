# Drill

The Tasks drill: lesson pairs, cold questions with retry and model answer, practice (with mixed items from earlier firm tasks), owed variants, and the subject's review gate. Ported from ~/video-tutor (views.tsx, server.py). There is no drill state table: every step is replayed from the task's evidence rows (`engine.ts`, pure).

## Mount

```tsx
import {Drill} from '../../drill/Drill';

<Drill
  subjectId={subjectId}
  taskId={taskId}                                // optional; defaults to the subject's Now task
  onWorkItThrough={(taskId, item) => ...}        // open a Guided board on this item
  onMakeBoard={taskId => ...}                    // "Make me a board on this task"
  dictate={target => <Dictate target={target} />} // optional; one per text box
/>
```

`item` is `{item, question, answer, missed: string[], rule}`.

## Route to mount in convex/http.ts

```ts
import * as drill from './drill';
http.route({path: '/drill/grade', method: 'POST', handler: drill.grade});
http.route({path: '/drill/grade', method: 'OPTIONS', handler: drill.gradePreflight});
```

Body `{taskId, item, answer}`, headers `Authorization`, `x-pg-provider`, `x-pg-key`, `x-pg-model`. Returns `{points: [{point, hit}], wrong}`. The points come from the stored atom, never the client. The prompt is `prompts/drill-grade.md`.

## Evidence

| Step | source | weight |
| --- | --- | --- |
| first, again, replay, variant, practice, mixed, review | drill | 1 (cold) |
| retry (rule shown), model (answer shown), review fix | guided | 0.5 |
| lesson pair (ungraded, marks the pair seen) | drill, result skip | not cold |
| restart after a split | drill, result skip | not cold |

Items read `<atom>:<local>` like the importer's (`a1:q0`, `a1:pair2`, `a1:v0.0`, `a1:p4`, `a3:a1:p2`); reviews are `<atom>:r:<local>`. A set's outcome moves the task: firm (the engine reaches it only when the set's last cold answer was right; a miss there gets one more cold practice item, or splits when the atom has none) also unlocks the next locked task; split shows "Start the set again".

## Reviews

`dueChecks({subjectId, surface: 'tasks'})` lists what is due but returns `gated: false`, so the drill no longer puts review questions in front of a lesson. When a surface is gated: only firm tasks are reviewed, once a day each (a missed review stays due on the server, so it comes back tomorrow). Node checks are self-graded.

## Test

- `node --import jiti/register --test src/drill/engine.test.ts`
- `/drill-harness.html?email=drill-harness@example.test&pw=drill-harness-local-1` (dev only, local deployment). The page exposes `window.convex` and `window.api` for checks.
- `npx convex run drill:gradeCheck '{userId, taskId, item, answer, model?}'` runs the grader without HTTP on OpenRouter, keyed by the deployment's `TEST_OPENROUTER_KEY` (`npx convex env set TEST_OPENROUTER_KEY ...`).
