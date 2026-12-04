# Atom rules (brief for every atom-writing agent)

Read first: ~/learning/protocol-research/spec.md (data shape), ~/video-tutor/lint_topic.py (exact checks), the topic's src/meta.json and src/MAP.md, and the atoms before yours in src/atoms/.

Write only: src/atoms/<your ids>.json, src/evidence/<your ids>.md, src/new-sources-<your ids>.json. Never touch meta.json, MAP.md, topic.json or other atoms.

## Facts
1. Every pair case, practice item and fact in a question comes from a source you read in THIS session (arXiv: arxiv.org/html/<id>, PDF fallback). Never from memory.
2. The case says no more than the source. If the source says "largely consistent for several minutes", the case cannot say "comes back wrong". Inference goes in the evidence file, labeled "inference".
3. Evidence file format, one entry per locator:
   ```
   - pair:0.a (genie §5)
   > "Genie currently operates around 1FPS"
   ```
   Only `>` lines hold source text, verbatim, in double quotes, 1-3 sentences. quotecheck.py checks only those lines, so anything else quoted there is ignored.
4. Use only cases MAP.md assigns to your atom. Need another? Report it; never reuse another atom's case under your classes.
5. One number has one value everywhere, and it matches its evidence quote (which model, which size, which table row). Why: 11-05 rounds found 0.012 credited to the 456M model (it was 310M) and Genie's smallest size as 41M in one atom, 40M in another.
6. A constructed case is allowed when no source gives the exact contrast you need. Label it "constructed" in the evidence file, and set `source` to the paper whose idea it models (lint needs a real source id).

## The rule
7. The rule is a deciding question applied to a case, <= 25 words, sentences <= 20 words. It is never a definition to recite.
8. Every word a must_include point needs is in the atom rule, its terms or a pair. Question rules show only after a miss, so they teach nothing up front.
9. Replace jargon, don't gloss it. A case uses a technical word only if the rule needs it; otherwise write the plain thing ("a memory network", not "an MDN-RNN"; "the part that scores moves", not "the critic"). Lint `term_cap` allows 5 terms. Why: a1 grew to 14 terms and 200 words of definitions, and he called the rule "a lot and overwhelming".

## Pairs (2-3)
10. Same subject, ONE feature changes, opposite verdicts. The changed feature is the rule's deciding feature.
11. Order pairs easy to hard. Pair 0 is an everyday or constructed case a smart 12-year-old can read, with no jargon and no lab names, and it shows every word the rule uses (state, action, predict) that no earlier atom taught. Sourced research cases come in pairs 1-2 and practice. Why: Engelmann starts with the clearest example; a1 opened on DreamerV3's critic, nothing taught its word "state", and his misses were exactly that word.
12. At least one pair shows the boundary a novice gets wrong (the near-miss): the case that looks like class A but is B. Why: the doc's "minimal difference ... where the boundary of the definition is shown most strongly".
13. Hold the model, lab and test fixed across a pair. If no source flips only your feature on one subject, write a constructed pair (rule 6) and move the sourced cases into practice. Why: 11-05 graders flagged a pair that swapped the model along with the feature in 6 atoms.
14. A term means one thing across the whole course. Before defining a term, grep the other atoms' terms; reuse their definition or report a conflict. Why: v3 had "checkable" defined two ways in a13 and a14.
15. `differs_in` and the cases never name a side ("whether B is..."): the engine shuffles which case shows as A.

## Questions (max 3, each with >= 1 variant)
16. Every question and variant is a NEW case: not a pair case, not a practice item.
17. Never "define / name / list / what is / explain the difference". Ask for a verdict on a case plus why. Why: audit 11-02, "less like thinking and more like memorizing".
18. The stem never contains its answer. Bad: "an actor that chooses actions. What does the actor do?"
19. No stem or practice item states its deciding feature or its verdict in other words, negations included ("No program picks moves from the tokens", "gives no count", "No trial is reported"). Describe what happens; the learner names the feature and draws the verdict. Why: round 1 of 11-05 found 7 such lines in a6 and a14.
20. No term or feedback line states a question's verdict ("No action goes in, so it is not a world model") or speaks to the author ("No case here is graded"). Terms define words; the learner applies them. Why: a1's LLM and policy-model terms answered Q1 and Q2.
21. Never place a question or item where the source leaves the verdict undecided (between tested values, inside a vague claim like "largely consistent for several minutes"). Why: v3's a4 and a11 failed on exactly these.
22. A variant tests the same rule on a different subject, and never appears in practice.
23. Every ask in a question gets its own answer point. Why: v5 found "what would make it one?" asks in a4 and a9 that nothing graded.
24. The reverse too: every must_include point answers an ask the stem names. "Is the memo's line fair?" cannot silently grade "scale cut error"; the stem asks "what did scale do in Kang's tests, and what kind of test was it?". Why: on 11-06 a10 marked him wrong for points the stem never asked for. The dry run cannot catch this: the fresh student writes every point anyway.
25. When two atoms judge the same kind of line, their verdicts agree. Why: v5 had a6's rule count a frame rate as a result while a14 marked the same line a miss.
26. must_include points use the rule's and terms' own words, so a learner who answers in the words the lesson taught scores. Never require a source's exact phrase or a word the lesson never used. When more than one reason is right (the case fails the rule two ways, or he names his class's feature instead of the other class's missing one), key the point "X, or Y": "only picks an action, or no action goes in". Why: a4 required "limited to 16 frames", and a1 q2 and a3 q0 marked right reasons a miss because the key wanted the other one.
27. `taught_by` names the pair whose changed feature the item tests, or "rule" if no pair does. A miss shows that pair, so a wrong pointer teaches the wrong contrast.
28. Every procedure, formula or lure a question or item needs is worked once in a pair or the rule sentence. A term or a hidden question rule does not count. Why: a7's growth-step formula lived only in a term; 7 atoms tested boundaries no pair showed.
29. Before reporting, reread every item's key against every term, the rule and the numbers in the item itself. Why: a5's "shown is not measured" term contradicted two benchmark items (5 atoms in all).
30. A question about a caveat or a number ("what size did Kang test?") is recall. Ask for a verdict on a case where the caveat decides it.
31. Your classes are exactly the ones in MAP.md. Changing them changes other atoms' assumptions; report instead.

## Practice (12 items)
32. Mixed classes, no class over 60%.
33. Lint `written_practice` needs 4 of the 12 with `must_include`: the verdict, plus the deciding fact in the rule's words.
34. Word-cue-free: at least 1/3 of items put the cue word of class A in a class-B item (e.g. "20 million hours" in a named-only item).
35. No practice item reuses the case of a pair, question, variant, feedback line or another practice item, reworded or as another slice of the same table or sweep. measure.py "dup" only sees word overlap, so check by case. Why: the most frequent Weak across the 11-05 rounds, in 6 atoms.
36. Only the rule decides an item. No surface feature tracks one class: a model or lab name, a unit (seconds vs minutes), a table name ("Table 3"), a stock phrase ("one encoder design"), quote marks, a "Like X / Unlike X" opener, class-shaped wording ("compressed image file" for pixel), or a negative word on every limit. Mix positive-sounding limits and plain-worded abilities. measure.py "name" catches names; check the rest yourself. Why: each of these cued the answer in some 11-05 atom.
37. Every item stands alone. No "the same model" pointing at another item: the engine shuffles practice.
38. At least 4 items sit near the boundary (the hard calls), not only obvious ones.
39. Each item carries the fact the rule decides on (a count, if the rule needs a count; the lab's own words, if the rule is about what the lab says), and its `source` is the source of that fact. Why: a5 items needed recall of each lab's limitations list; v5's a12 pr3 and pr10 had no count and pr10 cited the wrong paper.
40. memo-prep: a sample's keyed score equals the sum of the rubric points its lines actually meet under the earlier atoms' rules. Regrade every line before keying. Why: v5's Memo Y was keyed 85 but scored 70.

## Done
`python3 ~/.claude/skills/course-design/scripts/lint.py ~/learning/<topic> <ids>` prints ok, `measure.py ~/learning/<topic>` shows no FAIL on your atoms' rows, and you report: rule, classes, pair subjects, sources, anything the sources did not back.
