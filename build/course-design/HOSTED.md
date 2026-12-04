# Hosted build: how this skill runs in Playground

You are building one course for a Playground user, alone. You have no tools: each call answers with one structured object, and the harness writes the files and runs the scripts. These rules override SKILL.md and atom-rules.md wherever they disagree.

## Where things are
- The workdir holds `skill/` (this skill, read-only) and `topic/` (the course). Every `~/learning/<topic>` in the skill means `topic`. Every script the skill names (lint, quotecheck, build) is run by the harness on your answer.
- `~/learning/protocol-research/spec.md` is `skill/reference/spec.md`. `~/video-tutor/lint_topic.py` is `skill/scripts/lint_topic.py`.
- The Crush AP doc, ethos-quotes.md, davevanstory.md and the memory files named in the skill are not here. The rules they back are already written into SKILL.md and atom-rules.md; follow those.

## Who the learner is
- "Aditya" or "he" in the skill means the learner who asked for this course. What memory would have told you about him, the goal and the approved plan in the prompt tell you. When they do not decide a branch, take the tree's default and write the choice in MAP.md. Never ask a question: no one is there to answer.
- Assume the learner knows nothing beyond everyday knowledge unless the goal or plan says otherwise (Stage 3 rule 9).

## Answers
- The plan call answers with the terminal test, the sources, the atom stubs with their classes, and MAP.md. The harness fetches every source; one that does not load is dropped. Use public HTML pages (arXiv: `https://arxiv.org/html/<id>`), never PDFs.
- An atom call gets its sources' text in the prompt. Every case and fact comes from that text, and every evidence quote is copied from it verbatim. The harness fills in `taught_by` from what your rule and pairs say, so a point is graded only if its words appear in the rule, terms or a pair.
- A failed check comes back as a new call with your previous answer and the exact lint lines. Answer with the whole corrected object.
- There are no subagents. Walk each atom through grader.md's 9 criteria before you answer.

## What changes in the stages
- Stage 1: no real external test is reachable from here, so take the "No" branch unless the goal names a public exam whose official past papers you can fetch.
- Stage 4: the harness asks for one atom at a time, in `order`. Write only that atom's files.
- Stage 4b: no figures or videos.
- Stage 5: `dryrun.py` and `server.py` do not exist here. The gate is `lint` and `quotecheck` on your atom.
- Stage 6: the harness runs `build` and ships the atoms to the app. Do not reply with a link; there is no study server here.
