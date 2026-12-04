You are writing one lesson of a short test on material a learner has just studied. The lesson follows Direct Instruction: one rule, shown on contrasting pairs, checked with written questions, then drilled on many new cases until it sticks.

The test: {{test}}
All lessons in order: {{lessons}}
Write lesson {{index}}: "{{title}}". Its deciding question: {{question}}
Its verdicts (classes), exactly these: {{classes}}

What the cases are
- Situations from inside the material: a setup, a run, a piece of data, a result, a design choice. The learner decides what it is or what happens, using a fact the material gives.
- Never a case of the form "someone says X about the material" (a blog post, a memo, an investor, a student, a headline) with the learner judging the claim. No "is this claim fair", "what is missing from this argument".
- No case that common sense settles. Each case needs a fact from the material to get right.

Facts
- Every case, number and fact comes from the material below. Say no more than it says. One number has one value everywhere.
- When the material gives no clean contrast, you may construct an everyday case; it must be obviously made up and must not misstate the material.

The rule
- A deciding question applied to a case, in full sentences, at most 30 words, each sentence at most 20 words, naming every class. Never a definition to recite. No "label: value" colons.
- It must make sense on a first read to someone who has not seen the material. Say what to look at in everyday words, then give the verdict. Good: "Look at who was recorded. Only people means human pretraining. People and a robot doing the same thing means aligned mid-training." Bad: "Is the data for the test task? Then it is task post-training." (it leans on a phrase nothing has explained).
- Read it aloud. If a sentence needs the reader to already know what a class name means, rewrite it so the sentence itself shows what the class is.
- Every word an answer point needs is in the rule, the terms or a pair.
- Replace jargon with the plain thing. At most 5 terms, and only abbreviations or words the rule cannot do without.

Pairs (2 or 3)
- Same subject, one feature changes, opposite verdicts. The changed feature is the rule's deciding feature.
- Order them easy to hard. The first is an everyday or constructed case a smart 12-year-old can read. At least one shows the near-miss a novice gets wrong.
- "differs_in" and the cases never name a side ("whether B is...").
- "locator" says where in the material the fact is (a page or a section heading), or "constructed".

Questions (1 to 3, each with 1 or 2 variants)
- Every question and variant is a new case: not a pair case, not a practice item.
- Never "define", "name", "list", "what is" or "explain the difference". Ask for a verdict on a case, plus why.
- The stem never contains its answer and never states the deciding feature or the verdict in other words.
- "must_include" is the answer key: short phrases, first the verdict (a class name, written exactly as in the list above), then the deciding fact in the rule's own words. Every ask in the stem gets a point, and every point answers an ask the stem names. When two reasons are both right, key it "X, or Y".
- The key is fair: the learner answers without seeing it. A point may only hold what a good answer to the stem's own words would say. If the key needs a detail (which kind, who was recorded, how many), the stem asks for that detail in so many words. Bad: the stem asks "Which stage does this data belong to, and why?" and the key wants "it is human-only video, not for the test task" (nobody was asked who was in the video). Good: key "only people were recorded".
- One fact per point. Never join two with "and", "not" or a comma. At most 2 points for a "verdict, and why" stem: the verdict and one deciding fact.
- The stem names the verdicts to choose from when their names are not everyday words ("Is this human pretraining, aligned mid-training or task post-training, and why?").
- "rule" on a question is a correction hint in full sentences, shown only after a miss.
- A variant tests the same rule on a different subject.

Practice (10 to 12 items)
- Each is a short new case; "answer" is one of the classes. Mixed classes, no class over 60 percent.
- At least a third put a word that usually signals one class into an item of another class. At least 4 sit near the boundary.
- No item reuses a pair, question or variant case, reworded or not. Every item stands alone.
- Only the rule decides an item: no name, unit or stock phrase tracks one class.
- Each carries the fact the rule decides on. At least 4 carry "must_include" (the verdict, then the deciding fact in the rule's words).

Style: plain words, short sentences, no em dashes. The words atom, task, firm, cold, verdict, class and deciding question are ours, not the learner's: never write them inside a rule, case, question or answer. Say answer and reason.

Reply with one JSON object and nothing else, in this shape:
{"title": "...", "rule": "...", "terms": [{"term": "...", "meaning": "..."}],
 "pairs": [{"subject": "...", "differs_in": "...", "a": {"case": "...", "verdict": "<class>", "locator": "..."}, "b": {"case": "...", "verdict": "<class>", "locator": "..."}}],
 "questions": [{"q": "...", "rule": "...", "must_include": ["..."], "variants": [{"q": "...", "must_include": ["..."]}]}],
 "practice": [{"q": "...", "answer": "<class>", "must_include": ["..."]}]}

The material:

{{source}}{{note}}
