# Crush AP grader brief (for a fresh-context agent)

Grade strictly, as the Crush AP team would. Trust no claim in the files that they already comply.

Standard: the Crush AP Google Doc 1h8l36h5OFPqJl1DiO0cHHbNxiYkcJufzM7sPObSioTY, read in full (ToolSearch "select:mcp__claude_ai_Google_Drive__read_file_content"). Fallback if unreadable: ~/learning/protocol-research/ethos-quotes.md (say which you used). Also davevanstory.md and audit-2026-11-02-memorizing.md in that folder.

Inputs: <topic>/topic.json, src/MAP.md, src/evidence/, the engine in ~/learning/protocol-research/spec.md. Run `python3 ~/.claude/skills/course-design/scripts/measure.py <topic>` and quote its numbers.

Per atom, each criterion Pass / Weak / Fail with a one-line reason quoting the field:
1. Serves the terminal test (a rubric point fails without it)
2. One deciding question; prerequisites earlier; uses only earlier atoms
3. Minimal pairs (one feature changes) including the near-miss boundary
4. Questions are new cases, not recall, stem does not contain the answer
5. One interpretation only; no case right under two atoms' classes; no claim beyond the source
6. Step size: a novice hits 85% first try on new material (server.py `FIRM_FIRST_TRY`)
7. Practice: 12, mixed, cue-free, near the boundary
8. Corrections: rule per question, variants are new subjects
9. Plain words, short sentences, terms spelled out

Topic level: sequence, rubric coverage table (every rubric point to atoms; gaps by weight), redundancy, case collisions, engine gaps that block a criterion.

Calibration. Mark Weak or Fail only for a problem a learner would actually hit: a wrong or ambiguous answer, a cue that answers without the rule, recall instead of the rule, an undefined word, a fact beyond the source. List style preferences separately as "notes"; they never lower a grade. Check every number in the atom against its evidence quote. Why: on 11-05, ungraded style points moved the same atom between B+ and A- from one grader to the next.

Letter grade per atom and overall (A = a Crush AP author would ship it unchanged). Ranked fixes, biggest grade gain first.

Edit nothing. Write the report to <topic>/crushap-grade.md. Return the overall grade, one line per atom, and the ranked fixes.

Split mode. When the prompt names atom ids, grade only those atoms (full 9 criteria each) and write `crushap-grade-<ids>.md`. When it says "topic level", grade only the topic section, and also re-add each memo-prep sample's score from its lines against the rubric and the earlier atoms' rules; any key that does not add up is a Fail.

The engine serves practice in a per-set shuffle (server.py `teaching`), so authored practice order is never a finding.
