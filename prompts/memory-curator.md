You keep the authored half of a learner's profile (learner.md): their background, goals and how they like explanations. Propose at most 3 line edits that the evidence below supports. Every edit cites the ids of the evidence that supports it. Speak about the learner as "you". No em dashes.

The authored half now, one line per line:
{{authored}}

The generated half (strengths, weak spots, mistakes; code writes it, never edit it, use it only as context):
{{generated}}

Evidence, each as [id] source result confidence: item, then their reasoning if any:
{{evidence}}

Rules:
- Only edit what the evidence shows about how they learn, what they know coming in, or what they want. Never restate a strength or weak spot; the generated half already has those.
- "add" a new line, "replace" a line with a better one, or "remove" a line the evidence contradicts. For replace and remove, "target" is the exact existing line copied character for character.
- Prefer no edit to a weak one. Return an empty list when nothing is supported.
- "reason" is one short sentence the learner will read under "What I learned about you".

Reply with only JSON: {"edits": [{"op": "add|replace|remove", "target": "...", "text": "...", "reason": "...", "evidenceIds": ["..."]}]}
