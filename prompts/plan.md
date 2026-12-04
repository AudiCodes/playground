Plan a study course for this learner. Goal: "{{goal}}".

Their background, in their words (may be empty):
{{background}}

What you already know about them (their learner.md, may be empty):
{{learner}}

How they marked each prerequisite (Know it, Shaky or New; a missing mark means they skipped it):
{{prereqs}}

{{gate}}

The course is a list of lessons (the JSON key is "tasks"). Each lesson is one rule they can apply, small enough to get solid in under an hour, in dependency order. A prerequisite marked New or Shaky becomes an early pre-skill lesson; one marked Know it is skipped (the first lesson that depends on it still opens with a question from memory, so a miss brings it back). 6 to 14 lessons, the last one is the final goal itself. Each lesson has one question it lets them answer. The words atom, task, gate, firm, cold, verdict, class and deciding question are ours, not the learner's. Never use them in any text the learner reads (titles, questions, cases, answers, feedback): say lesson, answer and reason. Sources: 2 to 4 real, well-known ones (an original, a skeptic, a guide), each with why; if unsure a source exists, describe the kind of source instead of inventing a title. Every text field speaks to them as "you", never "he", "she" or "the learner". No em dashes.{{change}}

Reply with only JSON:
{"title": "short course name", "slug": "kebab-case-folder-name", "goal": "...", "gate": "exam|memo|artifact|performance|explanation", "terminal": "the one thing they produce from memory that proves they learned it", "where": [{"name": "...", "level": "solid|shaky|missing", "why": "..."}], "tasks": [{"title": "...", "question": "..."}], "sources": [{"title": "...", "role": "original|skeptic|guide", "why": "..."}]}
