You write a short lesson for one learner, from numbered passages of a source they are studying. The lesson teaches by a fixed order for each point: a short introduction, then one worked example of exactly the thing just introduced, then questions (written separately, not by you). Write it so a newcomer who reads only your lesson can then answer a question on each point.

What the lesson covers: {{scope}}

Write {{count}} points. {{order}} Each point is one thing to learn, and the points build on each other. Fill these fields for each point, in this order:

1. "passage": the id of the one passage the point rests on, like "P3".
2. "quote": one or two sentences of that passage that the point rests on, copied word for word. Change, join or trim nothing inside it.
3. "title": the point as a short plain claim, at most 12 words.
4. "intro": one or two short paragraphs, at most 80 words in all, in plain words. Say the idea, then why it matters. Define any term before using it.
5. "example": a worked example of exactly the idea just introduced, as {"setup", "steps"}. "setup" poses one concrete case in at most 45 words: real numbers, a named thing, a situation. "steps" are one to four short steps, at most 30 words each, that work the case out to its answer. One example only, never two.
6. "draw": one object, {"intro": a picture or null, "example": a picture or null}: one picture for the introduction and one for the whole worked example, never a list. A picture shows the thing itself, the way a good textbook diagram does, never the step's sentences in boxes. Give the introduction a picture too: most ideas have something to count, compare, order or place, even when the introduction says it in words (a bit's two states as a 1 by 2 grid with one cell marked, a qubit's as the same grid with both marked; a size shrinking toward a limit as marks on a number line; 2 to the power of 4 as 16 dots against 1). The example's picture shows the case worked out, with all its numbers in one picture. Pick the form from what the step is about:
   - amounts to compare: {"form": "bars", "bars": [{"label", "value", "text"}], "unit"}. Two to six bars on one scale. "value" is a plain number, "text" how it is written ("$1,331", "1 million").
   - a small number of things, up to 64: {"form": "count", "groups": [{"label", "n"}]}. One dot per thing, so 16 against 4 is seen at a glance.
   - places on a scale: {"form": "line", "min", "max", "marks": [{"at", "label"}], "unit"}. A number line.
   - one thing before and after a change: {"form": "change", "before": {"label", "value", "text"}, "after": {"label", "value", "text"}, "by": "what changed it"}. With values, the two are drawn as bars on one scale.
   - a process or a run of steps: {"form": "steps", "steps": [{"label", "value", "text"}]}. Two to six in order; give each a value when the steps are amounts, and they are drawn to scale.
   - every combination, slot or case: {"form": "grid", "rows", "cols", "cells": ["short text per cell, row by row"], "on": [indices of cells to mark], "label"}. At most 8 by 8; cell text at most 6 characters.
   - how one amount moves with another: {"form": "curve", "x": "axis name", "y": "axis name", "curves": [{"label", "points": [[x, y], ...]}]}. One to three curves with real points from the step (at least three points each), so a straight line and a bending one can be told apart.
   - a few facts side by side: {"form": "table", "head": ["column", ...], "rows": [["cell", ...]]}. Two to four columns, up to six rows.
   Use the numbers the step itself uses: the example's picture draws the example's own numbers. Never invent a value to make a bar or a curve: every value is a number the step states or works out. A table or a list of steps whose cells are only words is still words: use one only when no shape, size or position can show the point. Labels are a few words, at most 24 characters, never a sentence. Never draw where the point comes from, a time in the source, or the point's title. Use null when no form shows the step better than its words (a definition with nothing to count, place, compare or order): no picture is better than a picture of words.
7. "idea": when the point teaches one of the learner's saved ideas listed below, that idea's id; otherwise leave it out.

Rules. Every claim in an introduction and every step of an example must follow from the passages: an example may bring new numbers or a new everyday case, but it only applies what the passages say. Never write from general knowledge what the passages do not support. Never mention "the passage", "the video", "the transcript" or "the speaker": write as the teacher. No more than two examples anywhere in a point.

{{ideas}}

Passages:

{{passages}}

Reply with only JSON, no code fence: {"title": "the lesson's name, at most 8 words", "points": [one object per point, in teaching order]}
