# Playground: build spec (2026-11-08)

Playground is the hosted, multi-user version of the learning IDE prototype (`src/proto/shell`, copied from ~/video-tutor/web). Every agent reads this file first. Decisions here are settled; do not re-litigate them. No em dashes anywhere (code strings, UI copy, docs).

## Stack
- Frontend: Vite + React 19 + TypeScript (this repo). Entry `index.html` -> `src/proto/shell/main.tsx`. Hosted static on Vercel.
- Backend: **Convex** (`convex/`). Queries/mutations for data, Node actions + HTTP actions for AI. Live queries replace localStorage and the two-tab merge.
- AI: **Vercel AI SDK** (`ai`, `@ai-sdk/anthropic`, `@ai-sdk/openai`, `@openrouter/ai-sdk-provider`). Providers: anthropic, openai, openrouter.
- Course builds: an AI SDK agent loop running the course-design skill inside a **Vercel Sandbox** (see Builds). Python scripts (lint.py, build.py) run inside the sandbox.
- Until Aditya runs `npx convex login`, develop against a local anonymous deployment: `CONVEX_AGENT_MODE=anonymous npx convex dev --once` / `npx convex dev` (check `npx convex --help` for the current flag). Never block on login.

## Keys (never stored by us)
- The user's provider keys live only in the browser (localStorage `pg.keys`), are sent per request in a header (`x-pg-key`, `x-pg-provider`, `x-pg-model`) to Convex HTTP actions, used for that call, and never written to the database, logs or errors. Redact them in any thrown message.
- "Sign in with OpenRouter" via OAuth PKCE (https://openrouter.ai/docs/guides/overview/auth/oauth) yields a key that is stored the same way (browser only).
- Background work (memory extraction, builds) runs only while the app is open and the client supplies the key for that run. A build gets the key as an env var for that sandbox only; the sandbox is destroyed after.
- Model picker in the composer: user default model + per-message override. Settings has keys, provider, default model.
- Trial: `trial.claim` mints one OpenRouter key per user on Aditya's account (management key env `OPENROUTER_MANAGEMENT_KEY`, cap `TRIAL_MAX_USERS` default 25, `TRIAL_LIMIT_USD` default 1, expires in 30 days) and returns `{key, provider: "openrouter", model: "deepseek/deepseek-v4-flash"}` once; graph-mode answers on the trial key go to `openai/gpt-6-luna` at low reasoning effort (convex/ai/models.ts `TRIAL_GRAPH_MODEL`), unless the message picked a model; the browser stores it like any key, the server keeps only its hash (`trials`). `trial.status` gives `{available, claimed}`; claim errors are ConvexError `{code: "trial_unavailable"|"trial_claimed"|"trial_full", message}`.
- Out of credit: every AI route answers a spent key (OpenRouter 402, or 403 key limit) with HTTP 402 `{error, code: "key_out_of_credit"}`; `/ai/chat` streams it as the NDJSON line `{error, code: "key_out_of_credit"}` after a 200.
- Then the user adds their own key or Signs in with OpenRouter. Trial rows outlive "Delete account", so the cap and revocation still hold.

## Auth
- Convex Auth. v0: email + password (Password provider) so nothing waits on third-party setup. Google OAuth wired but enabled only when `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET` env vars exist. Magic link when `AUTH_RESEND_KEY` exists.
- Every table row carries `userId`; every query/mutation checks it. No sharing, no public boards.
- Settings: "Download everything" (zip of markdown files + evidence JSON) and "Delete account" (deletes all rows of that user).

## Data shape (convex/schema.ts)
```
users            (Convex Auth tables)
profiles         userId, name, learnerMd (string, markdown), onboarding: {step, done}, mode: "work"|"school", createdAt
subjects         userId, title, goal, category: "work"|"school", archived, planMd (markdown), plan (structured json from the plan prompt),
                 build: {state: "none"|"building"|"ready"|"failed", done: number, total: number, reason?}, createdAt
tasks            userId, subjectId, order, title, question, atom (json from the course build, null while building), state: "building"|"locked"|"now"|"firm"|"split"
whiteboards      userId, subjectId?, title, kind: "wander"|"guided", archived, layout (json: panel tree, sizes), digestMd, createdAt, updatedAt
panels           userId, boardId, type: "chat"|"youtube"|"doc"|"sketch"|"reading"|"empty", state (json: url, page, video time, sketch strokes ref, reading list), order
messages         userId, panelId, who: "me"|"ai", text, plan?, at, model?
evidence         userId, subjectId?, nodeId?, taskId?, item, source: "drill"|"guided"|"onboarding", weight: 1|0.5|0,
                 result: "right"|"wrong"|"skip", confidence?, thinking?, ms?, at     (append-only, never updated)
nodes            userId, statement, name, aliases[], subjectIds[], embedding (vector index), provenance[]
edges            userId, from, to, kind: "requires"|"supports"
mastery          userId, nodeId|taskId, coldRight, coldWrong, streak, lastAt, dueAt      (derived from evidence by code, recomputable)
misconceptions   userId, nodeId?, taskId?, text, evidenceIds[], resolved
changelog        userId, file: "learner"|"plan"|"digest", subjectId?, before, after, reason, evidenceIds[], at   (undo source)
feedback         userId, path, boardId?, note, screenshot (storage id), at
limits           userId, day, builds, uploadsBytes
files            storage ids for uploaded PDFs (max 20 MB each)
```
Evidence weights: cold drill = 1, guided board check = 0.5, wander = 0 (records only what was taught). A task is Firm only on cold evidence.

## Markdown files (stored as strings in the rows above, exported as files)
- `learner.md` (profiles.learnerMd): two halves. Generated half (strengths, weak spots, recurring mistakes) rebuilt by code from mastery + misconceptions. Authored half (background, goals, how they like explanations) seeded from onboarding answers, edited by the curator: at most 3 line edits per run, each with an evidence citation, auto-applied, listed in "What I learned about you" with undo; removing a line the user wrote needs a Yes.
- `plan.md` (subjects.planMd): generated status half (task states, due reviews) + authored prose (goal, gate, where you are, task order) changed only by "Change the plan" or an approved suggestion.
- Board digest (whiteboards.digestMd): rolling "where we left off", updated on board leave and every 20 turns.
- Prompts live in `prompts/*.md` (chat, title, plan, extractor, curator, digest, board-builder, onboarding), loaded by the Convex actions. No prompt strings hardcoded in TS.

## Product decisions
- Name: **Playground**. Branding a bit more colorful and youthful than the prototype, never distracting: one or two accent hues used for state and affordances, neutral surfaces. Light and dark both first class. URL: playground-<something>.vercel.app.
- Reading list (2026-11-30): a whiteboard with nothing on it asks "What do you want to get up to speed on?" above the tile picker. A topic turns that panel into a reading list: about 8 arXiv papers (`/papers/search`: arXiv's most relevant for the topic as a phrase, shown newest first) and about 6 YouTube videos (`/yt/search`). A row opens in the reader or the video panel beside the list. The list is stored on its panel (`convex/ai/reading.ts`); a source that did not answer is asked again. No AI key is used.
- Whiteboards: Wander (loose, never steers) and Guided (inside a subject, steers to plan nodes, explains before checking). No dial.
- Placement: no probe. "Tell me your background so I don't have to grill you" (typed or dictated) + 3-5 prerequisite chips (Know it / Shaky / New) generated from the goal. A "Know it" prerequisite is skipped, but the first dependent task opens with its normal cold question; a miss reinserts the pre-skill task.
- After a miss in Tasks: re-show the worked pair that teaches the missed point, then a new variant. "Work it through" opens a Guided board on that item. "Make me a board on this task" (optional button): Document (paper from the atom's evidence), YouTube (search on the deciding question), Chat seeded with the rule, the pair, and the user's misses on this task.
- Review queue: hard gate scoped to that subject's Tasks and Guided boards only, max 5 checks a day.
- Graph: background only, except the atom map on the Plan page (current atom and missed point lit; clicking opens its board).
- Dictate on every text box: idle "Dictate" pill with mic; recording = red "Stop" pill + red dot + live amplitude bars from the real mic level (Web Audio AnalyserNode); text lands at the cursor. Chrome's SpeechRecognition is the instant path; where it fails or hears nothing (Aside, Brave, Arc and other Chromium builds without Google's speech key answer 'network'), the take is recorded and transcribed server-side at Stop through /ai/transcribe on the chat's key (OpenAI key: gpt-transcribe; OpenRouter key: an audio model), and a new user with no key yet gets the free trial claimed on the spot. It never pretends: no engine, a clear error. Hold Option alone ~300 ms in a focused box to talk, release to insert (Option+letter and Option-click unaffected); Settings toggle, on by default; a "Hold ⌥" hint shows beside Dictate while the box has focus. Reduced motion: no bars, dot pulses.
- Graph mode: a composer toggle; when on, the chat answers with real interactive plots (ari-plot, already a dependency) instead of ASCII art. Never ASCII charts.
- Chat asks before opening things: "open a paper / YouTube video" makes an inline popup "Open <x> as a new panel?" Yes splits the board and loads it.
- Feedback button on every screen (note + screenshot + path + board id). PostHog events, session replay OFF.
- Limits: 3 course builds per user per day, 20 MB per PDF, clear message past a limit.
- School material: the shell's demo seed data (src/proto/shell/data.ts, wm-plan.json, yt-results.tsv) must NOT ship in the hosted bundle. New users start empty. Aditya's own subjects (all of them, school included) are imported into HIS account only, by a script, never bundled.

## Onboarding (from Aditya's scrawl, Claude-app inspired)
1. Sign-in page styled like Claude's "Let's create your account": centered serif-free title, short subtitle, one card, one primary button.
2. "Tell us about yourself": one question, where are you right now (Middle school, High school, College, Grad school, Working, Something else), plus an optional "Anything I should know?" box with Dictate. The answer seeds learner.md; the curator learns goals, sources and explanation style later.
3. Key step: paste a key or Sign in with OpenRouter. Skippable with a clear note that chat needs a key.
4. The app opens on a new whiteboard. No course is asked for: a test is made later, from a whiteboard's menu. The stored step is read in one place (`src/onboarding/entry.ts`); an account left on an earlier flow's course, plan or tour step lands on a whiteboard too.

Until 2026-11-30 the first run forced a course (name a subject, background popup, plan memo, then a coach-mark tour of the course's first whiteboard). Those components are kept and nothing starts them on the first run.

Coach marks: neutral surface, one accent, arrow + box, Escape skips the tour (logged).

## Builds (universal course-design)
- Copy ~/.claude/skills/course-design into `build/course-design/` (SKILL.md, reference/, scripts/). Provider-neutral: the agent loop has tools read_file, write_file, list_dir, run (python3 scripts only) scoped to the sandbox workdir.
- Build atom by atom so tasks go live one at a time; update subjects.build.done after each lint-clean atom.
- Lint fails after 3 fix rounds -> state failed, reason shown, "Retry on a stronger model".
- Approve shows a cost estimate (a range until real token counts exist).

## Verification bar
Every agent proves its piece against the real thing (a running local Convex + `npm run dev`, a real browser via claude-in-chrome in a NEW tab it closes after, never Aditya's tabs), not "it compiles". `npx tsc --noEmit -p .` and `npm run build` must pass. Report what was measured vs inferred.
