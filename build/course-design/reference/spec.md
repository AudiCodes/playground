# Study system: spec (data shape and engine)

Standard: Crush AP doc + memory `feedback_tutor_protocol` + davevanstory.md. Authoring rules live in ~/.claude/skills/course-design.

## Files: ~/learning/<topic>/

- `src/` is the only place to edit: `meta.json`, `atoms/<id>.json`, `evidence/<id>.md`, `MAP.md`. build.py writes `topic.json` = meta (without `order`) + the atoms in `order`; only the server writes `status` and `last_reviewed` there.
- The server appends answers and set ends to `review.jsonl`, saves memos to `memo-<ts>.md`, and writes `dryrun.json` and `asks.jsonl`. Figures sit in `media/`. A guide source needs a local `source-<id>.*` for the copy check.

## Data shape

```
src/meta.json
{
 "id", "title", "fallback": str, "order": [atom ids],
 "terminal_test": {"text", "scope": "field"|"company", "company": null|str,
                   "questions": {"A": str, "B": str},
                   "template": str,                                  # e.g. "Executive summary / thesis / bull case / bear case / what would change my mind / recommendation"
                   "rubric": [{"point": str, "weight": int}],         # weights sum to 100
                   "draft": {"text", "questions"}},                   # a different prompt of the same shape, served rubric-visible first
 "sources": {id: {"cite", "url", "kind": "original"|"skeptic"|"guide", "verified": bool}},
 "exam": {"sets": [{"id", "title", "items": [{"q", "options", "correct", "explanation", "atom"}]}]},   # optional: exam topics end in these sets, not a memo
 "plain_abbrevs": [str],     # optional: abbreviations read as words (US, IKEA), never flagged as unexplained
 "generic_marks": [str],     # optional: field constants (n/30, 365) the exam-leak check ignores
 "full_sentences": bool,     # optional: rules must be whole sentences, no "label: value"
 "exempt": [check names]     # old courses only: always-on checks the course predates (hide_question_rules,
}                            # shuffle_pairs, dry_run, term_cap, written_practice). A new course has no exempt list.

src/atoms/<id>.json
{
 "id", "title", "serves": "A"|"B"|"A,B"|"bear"|"memo", "kind": "concept"|"memo-prep",
 "sources": [source ids],                                    # >= 1 verified original or skeptic
 "classes": [str, ...],                                      # the only legal verdicts
 "rule": str,                                                # <= 25 words
 "terms": {term: plain definition},                          # <= 5; the engine shows only the terms on the current screen
 "pairs": [{"subject", "differs_in",
            "a": {"case", "verdict": class, "source": id, "locator": str},
            "b": {...}}],                                    # same subject, one feature changes; the engine picks which side shows first
 "questions": [{"q", "rule",                                 # <= 3; the question rule shows only as the hint after a miss
                "must_include": [str],                       # graded per point; right = every point hit
                "taught_by": ["rule"|"pair:N"],              # each point's words appear in the named element
                "variants": [{"q", "must_include", "taught_by"}]}],   # >= 1 each
 "practice": [{"q", "answer": class, "taught_by", "source",
               "must_include": [str]}],                      # >= 10 (author 12); >= 4 carry must_include and are answered in writing,
                                                             # the rest are one tap
 "media": [{"kind": "image"|"video", "src": "media/<file>", "alt": str, "pair": int, "poster", "width", "height"}],
                                                             # optional; no pair = on every pair screen; never on cold screens; dry run reads alt
 "samples": [{"id", "target_score": int, "sections": {section: text},
              "key": {rubric point number: "meets|misses: why"}}]     # memo-prep only: 2 samples answering the draft prompt
}
```

## Lint

`~/video-tutor/lint_topic.py` is the rule list. Each error starts with its rule id, so read the file for the exact checks. The server runs it on load; a failing topic is not served and the page shows the errors.

## Engine (server.py, pure functions, tests in test_engine.py)

- Targets are server.py constants, the single source for every file that states one: `FIRM_FIRST_TRY` 0.85 (first try on new material), `REVIEW_TARGET` 0.95 (review), `MEMO_PASS` and `EXAM_PASS` 0.70, `SET_MINUTES` 15.
- next_step: review if due, then a split block, then the dry-run wait, then the teaching atom's set, then exam sets or the memo draft and the cold memo gate, then done.
- Dry-run gate: an atom is served only after a fresh-student dry run of its current content found no gaps.
- Set: lesson (each pair, he picks both verdicts), then cold questions (free text, graded per point), then practice, then the variant each missed question owes. A change to the lesson mid-set resets the set.
- Correction on a question miss: the question's rule as a hint and another try; if right, a replay of an earlier right question, then the missed one again. A miss on the retry shows the model answer and asks once more; a miss there splits.
- Practice: shuffled per set; every 3rd item comes from one of the 2 nearest firm earlier atoms, with that atom's classes. It ends once 10 are done and 9 of the last 10 are right; 30 without that splits.
- Firm: first-try rate over the questions and own practice >= `FIRM_FIRST_TRY` and every owed variant right. The set splits as soon as the bar is out of reach. Minutes over `SET_MINUTES` are flagged, never a split.
- Split: blocks progress with the diagnosis causes (bad presentation, bad question, missing rule, missing routine step, missing prior lesson, too little practice) until the atom's content hash changes.
- Review: due on a new date or after 2 ended sets. Picks the 3 firm atoms reviewed longest ago, one variant or practice item each. A miss gets the rule as a hint and the same item, then a fresh item; 2 misses on one atom send it back to teaching.
- Exam: each set's items served cold, misses requeued until right; pass at `EXAM_PASS` first try, else the atoms with 2+ first-try misses (or the worst one) go back to teaching.
- Memo: the draft prompt with the rubric on screen until full marks, then the cold memo graded per rubric point. Under `MEMO_PASS` sends the memo-prep atom back to teaching; above it, feedback and resubmit until full marks.
- Log entry: {ts, date, atom, kind (pair|q|variant|practice|review|memo|exam|end), idx, item, phase, set, result, points_hit, left_page, given}. `void` marks a granted redo, read as never answered.
