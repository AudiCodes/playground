# Tests rework: plan and decision trail

Started 16 Nov 2026. Baseline commit dc17d7c on `live`.

## Done when

Each item below is live in the local app, its checks pass in the live tree (`tsc`, the three test suites), and it was
driven once in a hidden copy of the desktop app (scratch Electron harness) with the result recorded in the trail.

## Units

| # | Unit | Branch | Depends on |
|---|---|---|---|
| A | Mock test, and the tasks / test only / both choice | feat/mock-test | none |
| B | Visible graph and automatic context | feat/graph-context | none |
| C | Named modes replacing Work and School | feat/named-modes | none |
| D | New test as a chat with the browser gatherer, and Connections | feat/chat-tests | A, and the app restarted |

A, B and C are built in parallel, each in its own git worktree under `~/playground-wt/`. Only the main session merges
into `live`, one branch at a time, because the live tree hot-reloads into the running app and the one local Convex
deployment is fed from it. D starts after A is merged.

## Rules for every unit

- Workers never touch `~/playground` itself, never run `convex dev` or deploy, never restart the app.
- Each merge is followed by `tsc` and all suites in the live tree before the next merge.
- Graded coursework is never opened in the browser by any gatherer.

## Trail

| When | What | Evidence |
|---|---|---|
| 16 Nov 19:20 | Baseline committed | dc17d7c |
| 16 Nov 20:05 | Unit C merged (1224e9e). tsc clean, 178 + 67 + 36 tests pass in the live tree. Hidden test window: switch shows Mode 1 / Mode 2, a mode "Poker" was added and switched to, a whiteboard made there lists only there. Another session's uncommitted edit to data.ts was kept through the merge. | scratch e2e/ui3.js run |
| 16 Nov 21:05 | Units A and B merged with C (ab54b0e). tsc clean; 262 + 67 + 36 tests pass in the live tree. Reviews: mock test 3 fixes (blank answers, double hand-in, stale writing), graph 3 fixes (key growth, source keys, activity framing). Hidden test window: Graph row and empty state, no Add context in the title bar, Test me card offers Tasks and test / Test only / Tasks only. Not driven: writing and grading a real mock, a graph with real nodes, a real extraction. | scratch e2e/ui4.js run |
| 16 Nov 21:06 | Unit D started on feat/chat-tests | worktree ~/playground-wt/chat-tests |
| 16 Nov, late | Unit D merged (9226e39) after one review round (9 items sent back to the builder, all fixed with tests). tsc clean; 286 + 83 + 51 tests pass in the live tree. Real hidden browser tab: a Canvas quiz take page, its percent-encoded form and a forms.gle link were refused with the tab left where it was; a public PDF was fetched; a non-PDF and a localhost address were refused. Hidden test window: New test opened a builder chat with a Browser panel at the connected school site and an empty Gathered card; Connections stored a school address. Not driven: the tutor actually gathering and making a test (needs a model and the owner's app restarted). | scratch e2e/main2.js, e2e/ui5.js |
