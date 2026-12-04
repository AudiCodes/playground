---
name: course-design
description: Design a study course to the Crush AP standard (Engelmann Direct Instruction) on any topic and any goal, from "VC memo on world models" to "win a pub quiz on Byzantine coins". Use when Aditya asks for "an atoms thing", a course, a curriculum, a study plan, "teach me X", "make me learn X", or wants an existing course rewritten or graded against Crush AP. Produces ~/learning/<topic>/ that the study site (~/video-tutor, study.html?t=<topic>) serves.
---

# Course design, Crush AP standard

The topic and goal can be anything. The process never changes. Run the six stages in order, every time. Never skip a stage because the topic seems simple: each stage exists because it caught real failures in the world-models course.

Standard, in priority order: the Crush AP doc (Google Doc 1h8l36h5OFPqJl1DiO0cHHbNxiYkcJufzM7sPObSioTY, quotes in ~/learning/protocol-research/ethos-quotes.md), memory `feedback_tutor_protocol.md`, ~/learning/protocol-research/davevanstory.md. The data shape and the engine are in ~/learning/protocol-research/spec.md. `reference/atom-rules.md` holds the rules every atom must meet; `reference/grader.md` is the grading brief.

## Stage 1. Goal to terminal test

The terminal test is the one output that proves he learned it, produced cold (no notes). Everything else is derived backward from it. Crush AP: "Knowledge that can't be expressed under test conditions is functionally non-existent."

Pick the test with this tree:

```
Does a real external test exist (exam, certification, interview loop, competition)?
├── Yes → terminal test = that test's format, using its own past papers/rubric as the gate, never as lesson material.
│         Write it as `meta.exam.sets` (spec.md): the engine ends the course at those sets, no memo. No template, draft,
│         rubric or memo-prep atom (lint.py rejects memo-prep here). Working shown ("give the reason") is an ordinary atom.
└── No → what will he DO with it?
    ├── Judge / invest / decide → a one-page memo answering 1-2 named questions (template: memory feedback_memo_format)
    ├── Build / make → the artifact, built cold, with a checkable spec
    ├── Perform (speak, play, cook, argue) → a recorded performance graded on a rubric
    ├── Explain / teach → a cold explanation to a named novice, graded on a rubric
    └── Just curious / "not sure" → a cold one-page explainer answering the 2 questions he would ask a friend who knows it
```

If he says "not sure what the goal should be", pick from the tree, state it in one line, and proceed. Ask (1-3 A/B/C/D questions, one message) only when two branches would produce different atoms AND memory can't decide. Memory decides a lot: `feedback_vc_level_learning` says investing topics are VC level, memo for Mom unless he names a live deal.

For every other branch, write `terminal_test` with a rubric of 6-10 points, weights summing to 100. Every point must be checkable by a grader reading the output alone ("names 2 applications, each with a lab's own number"), never a quality judgment ("insightful"). Why: the memo gate grades per point with a model; a vague point gets graded at random.

Also write `terminal_test.draft` = {text, questions}: a DIFFERENT prompt of the same shape (narrower field, another company, another problem). The engine serves it with the rubric on screen and needs full marks before the cold gate opens on the real prompt. Lint R6 rejects a draft equal to the cold prompt. Why: Crush AP FRQ prep answers one question from the rubric, then "a new FRQ part without seeing the rubric"; the same prompt twice makes the cold memo a rewrite.

A new course sets no engine flag: hidden question rules, shuffled pair sides, the dry-run gate and lint `term_cap` and `written_practice` are always on. Only a course built before a check landed lists that check in `src/meta.json` `"exempt"` (names: `hide_question_rules`, `shuffle_pairs`, `dry_run`, `term_cap`, `written_practice`), because its atoms and answer log predate it.

## Stage 2. Sources

```
For each fact the rubric needs:
├── Who first produced it? → that primary (paper, spec, inventor's text, official data, the exam board's own document) = kind "original"
├── Who argues hardest against it, with evidence? → kind "skeptic" (at least 1 per course; it feeds the bear side from outside)
└── Explainers, courses, his mom's notes, blog summaries → kind "guide": comparison only, never content
```

- Add a source to `meta.json` only after an agent has read it in that session. `verified: true` means read, not "famous".
- Why: memory `feedback_prefer_authoritative_source` and the 10-31 correction "i want original sources". Secondary summaries carry the errors a2/a3 shipped with.

## Stage 3. Atom map (before writing any atom)

Write `src/meta.json` (`order` lists atom ids) and a coverage table in `src/MAP.md`:

| rubric point (weight) | atoms that teach it | the one deciding question each atom applies |

Rules for the map, each one learned the hard way:
1. **Every rubric point has an atom, including synthesis points** (executive summary, recommendation, "what would change my mind"). The 11-04 grade found 20 of 100 rubric weight taught by nothing.
2. **One atom = one deciding question with one check, 2 classes.** 3 classes only when the source itself draws three findings; 4+ = split the atom. A rule that needs "and" between tests (own fleet AND counted AND this domain) is two atoms. Why: step size; the 85% first-try bar fails on multi-check atoms.
3. **Each source case (each result, number, demo) has exactly ONE owner atom** in MAP.md's "case owner" list, and classes of different atoms sit on different axes. Two candidate atoms that share their cases are one atom: merge them. Why: 13 cases carried two labels across atoms and made mixed practice unanswerable.
4. **Order = prerequisites first; an atom may use only terms and rules from atoms before it.**
5. **Complex routines (writing the memo, solving a problem type) get component atoms first, then one combining atom, then the prep atom.** Crush AP: teach the steps in isolation, then the combining.
6. **Memo goals only (no `exam`): the last atom is `kind: "memo-prep"`**: its `samples` field holds 2 whole fictitious outputs (about 60% and 85%), shown with the rubric on the lesson screen; its pairs grade single sections of those two. All samples answer the DRAFT prompt, never the cold one (v4: samples on the cold question made the cold memo a copy of Memo Y). Its questions, variants and practice grade sections of a THIRD sample that is never on the lesson screen (else it is recall of the screen). The engine then serves the rubric-visible draft until it scores full marks, then the cold gate. Crush AP FRQ prep: grade others' work, answer with the rubric, then answer a new one cold.
7. **Every class verdict must be decidable from the source's own words.** When the source does not classify the case (no paper calls Genie "pixel"), either pick a case the source does classify or define the course's convention in `terms` and teach it with a pair. Why: v2's a2 graded C+ on exactly this.
8. **Cut points are single and stated.** "About 20 or more ... under about 18" leaves an undecided band; pick one number, source it or name it a course convention.
9. **Pre-skills first.** List every word the first three atoms' rules use. For each one he may not know (memory says what he has studied; when unsure, assume he doesn't), MAP.md names the atom whose pair 0 teaches it (atom-rules 11), or adds a short `a0` pre-skill atom. Why: on 11-05 he called the a1 rule overwhelming because the course did not know what he already knew; a pre-skill set takes a fast learner minutes, a missing one stalls every atom after it.
10. **Fallback framework**: one sentence he can always start any problem with (`meta.fallback`).
11. **Decide cross-atom questions here, before anyone writes.** Any judgment two atoms could make differently (is a spec a result? do derived actions count?) gets one lead decision in MAP.md. Why: most v4/v5 Fails were two atoms disagreeing, which no single-atom agent can see.

## Stage 4. Write the atoms

Scaffold: `mkdir -p ~/learning/<topic>/src/{atoms,evidence}`; stub each atom as `{"id","title","serves","kind","sources"}`.

Write with parallel background agents, 2-4 adjacent atoms per agent (atoms that share a lead decision go to the same agent), all launched in one message. Each agent's prompt: "Follow ~/.claude/skills/course-design/reference/atom-rules.md exactly", its atom ids, the full MAP.md, which earlier atoms it may build on, and "done in 15 minutes". Before reporting, each agent walks its atoms through grader.md's 9 criteria itself and fixes any it would mark Weak. Why: the cheap self-pass catches the obvious misses so the fresh grader spends its time on the subtle ones.

## Stage 4b. Figures for the routine atoms

Why: world models' splits came from missing routine steps and rules, not atom size, so show the routine; a figure adds the step without adding words to the 25-word rule.

```
Does deciding a case take 2+ steps, a number to compare against a cut, or reading a table, chart or diagram?
├── No → no figure; text pairs are enough
└── Yes → does the routine unfold over time (a process, a sequence of states, a motion)?
    ├── No → one image: the routine worked on pair 0's case, each step labeled in the rule's own words
    └── Yes → a short video (under 60 s, voiced) of the routine on pair 0's case, plus an image of its last frame
```

- Save each file to `~/learning/<topic>/media/` and list it in the atom's `media` field. Set `pair` to the pair the figure works. Leave `pair` out only for a figure of the rule itself.
- `alt` says in one sentence what the figure shows. The dry-run student reads it as `FIGURE:`, so a figure that teaches a step must say that step in its alt.
- Images are SVG written by the atom agent, sized for 720 px wide, with text at 16 px or larger. Videos use the hyperframes pipeline in ~/learning/hyperframes-protocol.
- A figure is lesson material only. It never shows a question's or practice item's case.

## Stage 5. Verify

```
python3 ~/.claude/skills/course-design/scripts/build.py   ~/learning/<topic>
python3 ~/.claude/skills/course-design/scripts/lint.py    ~/learning/<topic>    # must print ok
python3 ~/.claude/skills/course-design/scripts/quotecheck.py ~/learning/<topic>  # 0 MISS; eyeball every "near"
python3 ~/.claude/skills/course-design/scripts/measure.py  ~/learning/<topic>    # 0 atoms fail
cd ~/video-tutor && python3 dryrun.py <topic>                                     # 0 gaps (run in the background, alongside the graders)
```

A sandbox course (a dry run, a test build) lives in `~/video-tutor/.dev-learning/<topic>`, served by `server.py dev` on :8792. Use that path wherever this skill says `~/learning/<topic>`, and prefix dryrun.py and fixcheck.py with `LEARNING=~/video-tutor/.dev-learning`.

Maths notation: point labels after a figure noun (angle ACB, chord PQ, triangle ABC) are not acronyms, and a worked number ("108 degrees") may be a must_include point without being taught, since the grader checks it. A real abbreviation still goes in `terms`, or in `meta.plain_abbrevs` when everyone reads it as a word.

The dry run is a fresh student that sees only the lesson screen and answers every item. Why: on 11-05 a1 passed every check above, then split live at first-try 67%; the split session's dry run found the same gaps in minutes. A gap caught here costs him no waiting; a split costs him a 5-10 minute fix mid-study.

Then grade with fresh-context agents, all in one message:
- one per 3-4 atoms: "Follow reference/grader.md for atoms <ids> only", writing `crushap-grade-<ids>.md`
- one topic-level grader: grader.md's topic section only (coverage, collisions between atoms, memo sample keys re-added), writing `crushap-grade-topic.md`

Every fixer gets ALL earlier grade reports for its atoms as one checklist and writes `src/checklist-<ids>.md` (each finding: fixed where, or why it still holds). Why: on world models 11-05, a1 went B, B+, A-, B+ because each round fixed the newest report and reintroduced or created what earlier ones flagged.

Pipeline it: launch each group's grader the moment its fixer returns, and each fixer the moment its grade returns. Never wait for a whole round.

When a report's fixes are each one field (a `taught_by`, a stem phrase, a missing term), the lead applies them directly and reruns lint and measure. A fixer agent is only worth it for new cases. An atom a fresh grader marks A is done: never regrade it. Why: on 11-05 the last half of the hour went to agent round-trips for one-line fixes.

Give them the files, never your opinion of them. Why fresh: an agent that wrote or fixed the atoms grades its own reasoning. Why split: each grader reads a quarter of the course, so the grade returns in about 4 minutes instead of 8, and a narrow grader reads its atoms closer.

```
Every atom A, topic grader no Fail, measure.py 0 fails? → Stage 6
└── No → turn every new finding class into a MAP lead decision or an atom-rules.md rule, fix (agents per atom group, every Fail and Weak), rerun Stage 5 for the changed atoms and the topic grader only. After 2 rounds, ship what passed and report the open findings and why they resist fixing.
```

## Stage 6. Ship

- `build.py`, then confirm the server serves it: `curl -s "localhost:8790/topic?t=<topic>"` returns `next` with no `lint` key (a sandbox topic: port 8792).
- Reply: the link `http://localhost:8790/study.html?t=<topic>`, the terminal test in one line, the atom table (id, deciding question, classes), the grade.
- Engine changes (in ~/video-tutor) need `python3 -m unittest test_engine` green and `cd web && npm run build`.
- After he has studied it: `python3 ~/.claude/skills/course-design/scripts/course-report.py ~/learning/<topic>` scores each atom and the course against the lesson targets (first try on new material 85%, review 95%, read from server.py) and lists splits, atom confusions and fix candidates. Act on it before the next course:
  - every MISS row: fix that atom (a figure per Stage 4b when the split causes are routine steps or rules)
  - every confusion pair it lists (an earlier atom's items missed while learning a later one): add a pair to the later atom that contrasts one case of each, then turn the lesson into an atom-rules.md rule if it is general
  - the top 5 fix candidates: rewrite each item, or add the fact it lacks

## Never

- Never hand-edit `topic.json`; edit `src/` and rebuild. The server owns `status`.
