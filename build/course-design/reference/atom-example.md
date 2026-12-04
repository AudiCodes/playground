# Example atoms (shape only)

Two lint-clean atoms from a toy course, a concept atom and a memo-prep atom. Copy the field shape, not the content. Lint names any rule a draft breaks; you do not need to read lint_topic.py.

```json
{
 "id": "a1", "title": "Does the water boil?", "serves": "A", "kind": "concept", "sources": ["usgs"],
 "classes": ["boils", "does not boil"],
 "rule": "Ask whether the water reached 100 degrees at sea level. If it did, it boils. If not, it does not boil.",
 "terms": {},
 "pairs": [{"subject": "a pot of water on a stove at sea level", "differs_in": "the water temperature",
   "a": {"case": "The water reaches 100 degrees and big bubbles rise.", "verdict": "boils", "source": "usgs", "locator": "boiling point at sea level"},
   "b": {"case": "The water reaches 80 degrees and stays still.", "verdict": "does not boil", "source": "usgs", "locator": "boiling point at sea level"}}],
 "questions": [{"q": "A kettle at the beach heats water to 100 degrees. Does it boil, and why?",
   "rule": "Compare the temperature with 100 degrees at sea level.",
   "must_include": ["boils", "reached 100 degrees"], "taught_by": ["rule"],
   "variants": [{"q": "A camp stove at the coast heats soup water to 70 degrees. Does it boil, and why?", "must_include": ["does not boil", "not reached 100 degrees"], "taught_by": ["rule"]}]}],
 "practice": [
  {"q": "A harbor cafe heats milk water to 100 degrees.", "answer": "boils", "taught_by": ["rule"], "source": "usgs", "must_include": ["boils"]},
  {"q": "A seaside bath sits at 40 degrees.", "answer": "does not boil", "taught_by": ["rule"], "source": "usgs", "must_include": ["does not boil"]},
  {"q": "A dock kitchen pot shows 100 degrees on its thermometer.", "answer": "boils", "taught_by": ["rule"], "source": "usgs", "must_include": ["boils"]},
  {"q": "A beach shack kettle stops at 95 degrees.", "answer": "does not boil", "taught_by": ["rule"], "source": "usgs", "must_include": ["does not boil"]},
  {"q": "A ferry galley pot reaches 100 degrees.", "answer": "boils", "taught_by": ["rule"], "source": "usgs"},
  {"q": "A pier fountain runs at 20 degrees.", "answer": "does not boil", "taught_by": ["rule"], "source": "usgs"},
  {"q": "A lighthouse stove brings a pan to 100 degrees.", "answer": "boils", "taught_by": ["rule"], "source": "usgs"},
  {"q": "A coastal school sink fills at 60 degrees.", "answer": "does not boil", "taught_by": ["rule"], "source": "usgs"},
  {"q": "A sea level lab flask is held at 100 degrees.", "answer": "boils", "taught_by": ["rule"], "source": "usgs"},
  {"q": "A marina hot tub holds 38 degrees.", "answer": "does not boil", "taught_by": ["rule"], "source": "usgs"}
 ]
}
```

```json
{
 "id": "a2", "title": "Grade a memo line", "serves": "memo", "kind": "memo-prep", "sources": ["usgs"],
 "classes": ["meets", "misses"],
 "rule": "Check whether the line names the temperature and compares it with 100 degrees. If it does, it meets the point. If not, it misses.",
 "terms": {},
 "pairs": [{"subject": "a memo line about a pot of water", "differs_in": "whether a temperature is named",
   "a": {"case": "The water hit 100 degrees, so it boils.", "verdict": "meets", "source": "usgs", "locator": "boiling point at sea level"},
   "b": {"case": "The water looked hot, so it boils.", "verdict": "misses", "source": "usgs", "locator": "boiling point at sea level"}}],
 "questions": [{"q": "A memo line says the soup reached 100 degrees, so it boils. Does it meet the point, and why?",
   "rule": "Look for a named temperature compared with 100 degrees.",
   "must_include": ["meets", "names the temperature"], "taught_by": ["rule"],
   "variants": [{"q": "A memo line says the tea felt warm, so it boils. Does it meet the point, and why?", "must_include": ["misses", "temperature not named"], "taught_by": ["pair:0"]}]}],
 "practice": [
  {"q": "The broth hit 100 degrees, so it boils.", "answer": "meets", "taught_by": ["rule"], "source": "usgs", "must_include": ["meets"]},
  {"q": "The broth steamed a lot, so it boils.", "answer": "misses", "taught_by": ["rule"], "source": "usgs", "must_include": ["misses"]},
  {"q": "The kettle read 100 degrees, so it boils.", "answer": "meets", "taught_by": ["rule"], "source": "usgs", "must_include": ["meets"]},
  {"q": "The kettle whistled, so it boils.", "answer": "misses", "taught_by": ["rule"], "source": "usgs", "must_include": ["misses"]},
  {"q": "The pan was measured at 100 degrees, so it boils.", "answer": "meets", "taught_by": ["rule"], "source": "usgs"},
  {"q": "The pan looked busy, so it boils.", "answer": "misses", "taught_by": ["rule"], "source": "usgs"},
  {"q": "The pot reached 100 degrees by the thermometer, so it boils.", "answer": "meets", "taught_by": ["rule"], "source": "usgs"},
  {"q": "The pot felt very warm, so it boils.", "answer": "misses", "taught_by": ["rule"], "source": "usgs"},
  {"q": "The flask held 100 degrees, so it boils.", "answer": "meets", "taught_by": ["rule"], "source": "usgs"},
  {"q": "The flask fogged the glass, so it boils.", "answer": "misses", "taught_by": ["rule"], "source": "usgs"}
 ],
 "samples": []
}
```
