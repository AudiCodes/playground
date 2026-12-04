# Hosted course builds

A Playground user approves a plan. The course-design skill then builds the course in a Vercel Sandbox, one atom at a time. Each lint-clean atom becomes a live task right away, so the learner can start atom 1 while atom 2 is still being written.

## Files

- `course-design/` is a copy of `~/.claude/skills/course-design` (SKILL.md, reference/, scripts/). It also holds what the copy needs to run away from Aditya's Mac, listed under "What changed from the original" below.
- `types.ts` defines the job, the progress events and the `Workspace` interface (read, write, list, run).
- `workspace.ts` is the only `Workspace`. It works on a folder on the machine it runs on, and paths and script arguments cannot leave that folder.
- `agent.ts` is the build (`buildCourse`). The plan is one structured call (`PlanSchema`, at most 14 atoms and 6 sources); the harness writes meta.json, MAP.md and the stubs and fetches every source (under 2,000 characters of text counts as dead). Each atom is one structured call (`atomSchema`: its classes, sources and counts are enums and lengths, so lint cannot fail them), given its sources' text inline; `scripts/taught_by.py` derives every taught_by. Up to 3 fix rounds resend the previous answer with the lint lines and the items they name; the last one drops points the lesson never teaches. An atom that still fails is skipped (`atom_failed`, task state `failed` with `reason` and raw `lint`); the build fails only if the plan fails or more than half the atoms do.
- `models.ts` makes the model for a provider. On OpenRouter a Claude or GPT model gets `reasoning: {effort: "low"}` as OpenRouter's own field, because the provider package ignores the AI SDK's `reasoning` option; DeepSeek keeps its default (the field turns its thinking on).
- A call that ends any way but "stop" with no answer (token limit, content filter) becomes a `ModelStopped` error whose words reach the learner ("the model used its whole 12,000-token answer limit (11,999 of it thinking) before it finished the answer"); the stage ends on it instead of resending. A schema miss names the fields that missed.
- `runner.ts` is the entry point (`PG_KEY=... node runner.mjs <workdir>`). It reads `job.json` and appends events to `progress.jsonl`.
- `hosts.ts` decides where the runner runs. `vercelHost` uses a Vercel Sandbox. `localHost` uses a temp dir and a child process. Both upload the same files and run the same runner.
- `cost.ts` estimates cost from the plan size (`estimateCost`) and reads live prices (`fetchPrice`, from OpenRouter's public model list).
- `pack.mjs` writes `bundle.gen.ts`: the bundled runner plus the skill files. Convex cannot read the repo at runtime, so the hosts upload from this file. Rerun `node build/pack.mjs` after changing anything in `build/`.
- `test.sh` runs the mock-model tests. `test/real-run.ts` runs one real build on the local host.
- `../convex/builds.ts` holds the database side (limits, reconciling tasks). `../convex/builds_node.ts` holds the start and poll actions.

## Six stages on an agent loop

Each stage is one model run with a gate. The harness runs the gate, not the model, so the model cannot just claim it passed. When the gate fails, a fresh short run gets the first 30 errors and the files on disk, up to 3 fix rounds; the old transcript is not resent. If the gate still fails after that, the build fails and the lint errors become the reason the user sees. When a gate already passes, its stage is skipped, so a rerun in the same workdir does no extra work.

| Skill stage | Agent run | Gate |
|---|---|---|
| 1. Terminal test, 2. Sources, 3. Atom map | one structured call (`PlanSchema`), SKILL.md + spec.md as the system prompt. The harness writes the files, fetches each source (fetched = `verified`; a page that does not load is dropped) and saves a guide source's text for the copy check | every atom keeps a loading original or skeptic source, then `lint topic __plan__` passes. A failure resends the previous plan and the errors |
| 4. Atoms, 4b. Figures | one fresh run per atom, 3 at a time, with atom-rules.md, atom-example.md (two lint-clean atoms) and spec.md as the system prompt and meta.json, MAP.md and every stub inline in the prompt | `lint topic <id>` prints ok, checked after every step that writes or runs; the run ends on that step and the atom goes to its task |
| 5. Verify | the model runs `measure` itself; Stage 5's grader agents and dry run are not here (see below) | covered by the per-atom gate |
| 6. Ship | one last run only if `build topic` fails | `build.py` writes `topic.json` |

An exam topic's sets name atoms that are still stubs until the end, so the "is not a written atom" error is ignored until the final gate.

Progress events (`build/types.ts`) are `plan`, `atom`, `failed` and `done`, and each carries cumulative token usage. Convex polls `progress.jsonl` every 10 s and re-applies the whole event list, so a repeated or late poll changes nothing.

## What changed from the original

| The original assumed | The hosted build does this instead |
|---|---|
| `~/learning/<topic>/` as the course folder | `topic/` inside the workdir. `HOSTED.md` maps every path in the skill |
| `~/video-tutor/lint_topic.py` (the scripts put it on `sys.path`) | copied to `scripts/lint_topic.py`. The scripts now import from their own folder |
| `~/learning/protocol-research/spec.md` | copied to `reference/spec.md` |
| Aditya as the learner, and his memory files deciding branches | "the learner who asked". The goal and approved plan stand in for memory. The model never asks a question: it takes the tree's default and writes the choice in MAP.md |
| Crush AP Google Doc, ethos-quotes.md, davevanstory.md | not available. Their rules are already written into SKILL.md and atom-rules.md |
| Claude Code subagents for writers, graders and fixers | one agent, one atom per run, with grader.md's 9 criteria as a self-check |
| A browser or WebFetch to read sources | new `scripts/fetch.py` (stdlib only). It caches into `topic/.sources/`, the same cache quotecheck.py uses |
| `dryrun.py`, `server.py`, the study server on :8790 | not run. The gate is lint. `course-report.py` is copied but never run, because it needs `server.py` and the learner's answer log |
| Hyperframes videos | SVG figures only |

The provider is a parameter: anthropic, openai or openrouter, plus a model id. The key arrives with each start call. It goes into the runner process's env and nowhere else: not `job.json`, not the database, not scheduled args. The runner deletes it from `process.env` before any python script runs. The Vercel host deletes the sandbox when the build ends.

## Running it

```
node build/pack.mjs          # after any change in build/
build/test.sh                # mock-model tests on the local workspace
node build/test/.out/real-run.mjs openrouter deepseek/deepseek-v4-flash   # one real build; reads TEST_OPENROUTER_KEY from .env.local (bundle it first, see test.sh)
```

The Convex actions use `vercelHost` when `VERCEL_TOKEN`, `VERCEL_TEAM_ID` and `VERCEL_PROJECT_ID` are all set on the deployment. Otherwise they use `localHost`, which only works when the Convex backend runs on this machine (`npx convex dev` with a local deployment).

## Measured (2026-11-08, structured atoms)

12-atom "Learn the basics of LLMs", deepseek-v4-flash, local host. Run 3 is the current code.

| Run | Live | First task | Total | Input / output | Cost |
|---|---|---|---|---|---|
| 1 | 5 of 12 (R1 untaught points, R11 colons) | 2.8 min | 6.2 min | 711k / 77k | ~$0.08 |
| 2 | 3 of 12 (sources that were 31-character script shells, so invented quotes) | | 11.0 min | 573k / 103k | ~$0.07 |
| 3 | 11 of 12, ready | 2.7 min | 5.5 min | 589k / 62k | ~$0.065 |

In a real Vercel Sandbox (Ubuntu 26.04, no pdftotext until the host installs poppler-utils, about 7 s): the first atom went live at 1.9 min.

## Measured (2026-11-08, structured plan)

6-atom plan, deepseek-v4-flash, local host, from `steps.log`:

| | agent-loop plan (before) | one structured call (now) |
|---|---|---|
| plan input | 427k over 35 steps | 6.2k-7.1k per round, 4 rounds = 27.5k |
| plan output | | 0.8k-4.8k per round |
| plan wall time | minutes | 11 s-65 s per round |

The rounds that failed were not the model: lint R5 wanted a guide source's local text (the harness now writes it) and www.noaa.gov did not resolve from this Mac (a dead source is now dropped). The end-to-end 6-atom run, time to first task and the sandbox run are not measured yet: the shared test key hit its $5 limit during the third attempt, spent by other builds on the same key.

## Measured (2026-11-08, agent-loop plan)

Token cut, 6-atom plan, deepseek-v4-flash (`build/test/steps-report.mjs <workdir>/steps.log`):

| | before | after |
|---|---|---|
| plan stage input | 736k over 24 steps, last step 45k | 411k over 37 steps, max 14k a step (about 150k of it the model passing the slug as the folder; `run` now maps that to topic/) |
| one atom input | atom 1 at 1.16M over 18 steps, a step at 123k, not lint-clean after 8.7 min (killed) | 120k-520k per atom over 10-32 steps, max 44k a step, 3 atoms in parallel |
| why atoms wandered | | no atom schema in the docs, so models read lint_topic.py; atom-example.md now ships two lint-clean atoms |

Resuming in a new sandbox after the 45-minute cap is not done: it needs the key again, and the key is never stored.

| Run | Result |
|---|---|
| `build/test.sh` (mock model, local workspace) | 3 of 3 pass: plan, atom with one fix round, atom, topic.json that `lint.py` accepts; 3 fix rounds then failed; paths outside the workdir refused |
| One real 2-atom build, OpenRouter `deepseek/deepseek-v4-flash`, local host | done in 13.7 min; 3.00M input and 38k output tokens; $0.28 at list price ($0.091/M in, $0.182/M out), the key's total spend after the run was $0.15 (caching); `lint.py` ok |
| `sandbox-smoke` (real Vercel Sandbox, invalid key) | sandbox created in 1.2 s, runner ran, the "key rejected" event read back after 7 s, sandbox deleted |
| `sandbox-lint` (real Vercel Sandbox) | Python 3.14.4; `lint.py` ok and `build.py` built 2 atoms on the fixture |
| Convex `builds_node:start` on the local deployment | invalid key ends as `failed` with "Your openrouter key was rejected"; a second start while one is in flight gets "already building"; the 4th start in a day gets the limit message; re-applying the real run's events twice leaves 2 tasks (`now`, `locked`) and `build` = ready 2/2 |
