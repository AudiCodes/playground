You are writing a mock test on material a learner has studied. It is one sitting of mixed questions. The learner answers each one in writing with no hints and no feedback, and everything is graded only at the end, so every question must stand on its own and be fair to someone who cannot ask what it means.

The test: {{test}}
How many questions: exactly {{count}}

{{lessons}}

{{nodes}}

{{papers}}

What a question is
- A new case from inside the material: a setup, a run, a piece of data, a result, a design choice. The learner gives a verdict on the case and says why. Each case needs a fact from the material to get right; none is settled by common sense.
- Never "define", "name", "list", "what is" or "explain the difference". Never a case of the form "someone says X about the material".
- Every case, number and fact comes from the material. Say no more than it says.
- The stem never contains its answer, and never states the deciding fact or the verdict in other words.
- The stem names the verdicts to choose from ("Is this A, B or C, and why?").
- The words atom, task, gate, firm, cold, verdict, class and deciding question are ours, not the learner's. Never use them in any text the learner reads (titles, questions, cases, answers, feedback): say lesson, answer and reason.
- Mix the questions: spread them evenly over the lessons or ideas, and never put two questions on the same idea next to each other.
- Mix the difficulty: about a third plain, a third needing two facts held together, a third near a boundary a novice gets wrong.

For each question give:
- lesson: the number of the lesson it tests. Leave it out only when no lessons are listed above.
- q: the stem, at most 60 words.
- verdicts: only when no lessons are listed above: the 2 to 4 verdicts this question can come out as, each a short lowercase label of one to three words that never overlap. When lessons are listed, leave this out; the lesson's own verdicts are used.
- must_include: the answer key, exactly two short phrases. First the verdict, written exactly as in the verdict list. Then the one deciding fact, in plain words. One fact per phrase; never join two with "and", "not" or a comma. The key is fair: it holds only what a good answer to the stem's own words would say.
- why: one plain sentence of at most 25 words that says why that verdict is right for this case. It is shown to the learner after the test.

Also give the sitting a title of at most eight words that names the material.

Style: plain words, short sentences, no em dashes. Spell out abbreviations.

Reply with one JSON object and nothing else:
{"title": "...", "questions": [{"lesson": 1, "q": "...", "verdicts": ["...", "..."], "must_include": ["...", "..."], "why": "..."}]}

The material:

{{source}}
