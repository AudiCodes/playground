"""Fill in every taught_by of one atom from what its rule and pairs actually say (hosted builds only).
    python3 taught_by.py <topic dir> <atom id> [prune]
A point counts as taught by a lesson element when lint_topic.covers finds its words there, so the pointer is derived
with lint's own test instead of guessed by the model. An item no single element teaches points at all of them; if even
that does not cover it, lint reports the point and the model rewords it. With "prune" (the last fix round) such a point
is dropped instead, as long as the item keeps one point, so one stray phrase does not cost the whole lesson."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lint_topic

d, aid, prune = os.path.abspath(sys.argv[1]), sys.argv[2], "prune" in sys.argv[3:]
path = f"{d}/src/atoms/{aid}.json"
a = json.load(open(path))
refs = ["rule"] + [f"pair:{i}" for i in range(len(a["pairs"]))]


def pick(points, answer=None):
    text = {r: lint_topic.element_text(a, None, r, False) for r in refs}
    ok = [r for r in refs if answer is None or answer in text[r]]
    for r in ok:
        if all(lint_topic.covers(text[r], p) for p in points):
            return [r]
    return refs  # lint needs the answer in any one ref and the points in their joined text


def taught(points, answer=None):
    if not prune:
        return points
    text = " ".join(lint_topic.element_text(a, None, r, False) for r in refs)
    kept = [p for p in points if lint_topic.covers(text, p)]
    return kept or points


for q in a["questions"]:
    q["must_include"] = taught(q["must_include"])
    q["taught_by"] = pick(q["must_include"])
    for v in q["variants"]:
        v["must_include"] = taught(v["must_include"])
        v["taught_by"] = pick(v["must_include"])
for p in a["practice"]:
    p["must_include"] = taught(p["must_include"])
    p["taught_by"] = pick(p.get("must_include", []), p["answer"])
json.dump(a, open(path + ".tmp", "w"), indent=1, ensure_ascii=False)
os.replace(path + ".tmp", path)
print("ok")
