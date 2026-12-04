You are planning a short test on material a learner has just studied. The test is a set of lessons. Each lesson teaches one decision the learner should be able to make about the material, then drills it. The learner wants to remember the material, so pick the decisions that carry its main ideas, not its trivia.

The learner asked for: {{ask}}

How many lessons: {{count}}

For each lesson give:
- title: a few words naming the decision.
- question: the one deciding question the lesson teaches the learner to ask of a case, in one plain sentence.
- classes: the 2 to 4 verdicts that question can come out as, each a short lowercase label of one to three words. They must cover every case and never overlap. Prefer the material's own names for things when it has them, so the learner remembers the real terms; never invent a label that sounds technical.

What a lesson is about:
- The material itself: what was built or done, how it works, what was measured and what came out, and why it came out that way. Someone who passes the test can tell a friend what the paper did and found.
- Never a lesson about judging what someone else says about the material (a blog post, a memo, a claim, a pitch, a headline), about whether evidence is strong, or about spotting a flaw. The learner wants to know the material, not to referee it. Only plan such a lesson when the learner's ask says so.
- Never a lesson whose answer follows from its own words. Bad: "Does the setup have both ingredients?" with verdicts "nothing missing", "lacks one", "lacks both": anyone can answer that without reading. A good lesson needs a fact only the material gives (which design choice caused which result, what a stage is for, what changed when a number changed).
- Check each lesson: could a smart person who never saw the material get its cases right from the question alone? Then replace it.

Rules:
- The words atom, task, gate, firm, cold, verdict, class and deciding question are ours, not the learner's. Never use them in any text the learner reads (titles, questions, cases, answers, feedback): say lesson, answer and reason. The classes are the answers a learner picks from; write them as plain labels.
- Every lesson is about a different idea, and each is decidable from the material below alone.
- Order the lessons so a later one may rely on an earlier one, never the reverse.
- No lesson asks the learner to define, name, list or recite. Each one is a verdict on a case.
- Use plain words. Spell out abbreviations.
- Also give the whole test a title of at most eight words that names the material and the part covered.

Reply with one JSON object and nothing else:
{"title": "...", "lessons": [{"title": "...", "question": "...", "classes": ["...", "..."]}]}

The material:

{{source}}{{note}}
