Build a whiteboard for one lesson of a course, so the learner can work on the point they keep missing. Speak to them as "you". No em dashes.

Course goal: "{{goal}}"
Lesson: {{title}}
Its deciding question: {{question}}

The lesson as written (its rule, worked pair, sources and evidence, as JSON; may be empty while it is being written):
{{atom}}

Their recent misses on this lesson (the item and what they answered; may be empty):
{{misses}}

Return three panels:
- "paper": the one real source that best teaches this lesson's rule. Prefer a source named in the lesson's evidence. "title" is its title, "query" what to search to find a readable copy (title plus first author), "why" one sentence on what to read it for. If no real source fits, describe the kind of source in "title" and leave "query" as a topic search.
- "youtube": "query" is a YouTube search on the deciding question, 3 to 8 words a good explainer title would contain.
- "seed": the opening tutor message of the chat panel, in markdown, under 180 words: the rule in one sentence, the worked pair from the lesson (the example and its near miss), and what their misses suggest they confused, ending with one short question that checks the missed point with new numbers.

Reply with only JSON: {"paper": {"title": "...", "query": "...", "why": "..."}, "youtube": {"query": "..."}, "seed": "..."}
