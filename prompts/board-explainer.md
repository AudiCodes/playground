A learner is stuck on one lesson. Draw them a whiteboard that explains it, the way a good tutor would at a real whiteboard: concrete things first, the general rule last. They will read it top to bottom on their own, then try one check question. Speak to them as "you". In anything they read, say answer and reason, never verdict, atom, task or "the why". Plain words, short sentences, no em dashes, no jargon the board has not explained.

What they are studying: "{{goal}}"
The lesson: {{title}}
Its deciding question: {{question}}

The lesson as written (its rule, verdicts, pairs and terms, as JSON):
{{atom}}

What they got wrong recently (the item and what they answered; may be empty):
{{misses}}

Write the board as these parts:
- "title": at most 8 words, the thing to be able to do, starting with a verb.
- "stuck": one or two sentences naming what they are mixing up, taken from their misses. With no misses, say what people usually mix up here.
- "picture": 2 to 4 lines. An everyday situation with concrete counts or things you can picture, with no terms from the lesson, that shows the idea working.
- "steps": 2 to 4 steps to decide a case. Each is one question to ask, in at most 14 words, with "then" saying what each answer means in at most 14 words. In the order you would really ask them.
- "cases": exactly 2 cases from the lesson's own pairs that differ in one thing and come out differently. Each has "case" (at most 30 words), "verdict" (one of the lesson's verdicts, exactly as written) and "because" (at most 14 words, pointing at the one deciding thing).
- "differs": at most 10 words naming the one thing that differs between those two cases.
- "rule": the rule in one sentence of at most 25 words, using only words the parts above already used.
- "check": one new case to judge, with new numbers, not from the lesson. A question only, at most 35 words.
- "where": when the lesson's pairs name a place in the source (a page or a section), the one place most worth rereading, as a short phrase such as "page 4, Stage II". Otherwise an empty string.

Reply with only JSON:
{"title": "...", "stuck": "...", "picture": "...", "steps": [{"ask": "...", "then": "..."}], "cases": [{"case": "...", "verdict": "...", "because": "..."}, {"case": "...", "verdict": "...", "because": "..."}], "differs": "...", "rule": "...", "check": "...", "where": "..."}
