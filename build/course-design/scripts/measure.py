"""Cue measurements per atom, read straight from <topic>/src (never a stale topic.json). Thresholds are the Crush AP bar for this skill.
    python3 measure.py ~/learning/<topic>
- wordmatch: leave-one-out naive Bayes trained on the pairs + other practice items predicts each practice item.
  FAIL if it beats chance by more than 1 item per 12 (it means the words, not the rule, give the answer away).
- dup: practice items whose content words overlap a lesson case or a question's feedback line >= 60%. FAIL if > 2 (repeats test recall of the lesson).
- stem: a question or variant whose content words overlap a lesson case or practice item >= 50%. FAIL on any (not a new case).
- template: the biggest group of practice items that all overlap each other >= 60%. FAIL if > 3 (one stem with swapped numbers drills a template, not the rule).
- name: a name (a capitalized word the course never writes lowercase) in 3+ practice items that are all one class
  (the name, not the rule, answers). FAIL.
- qclass: every question and variant has the same class in must_include (the question phase answers itself). FAIL.
- collide: a practice item that overlaps >= 60% with another atom's item under a different label. FAIL on any.
- surface: the dry run's own word-match gate (lint_topic.surface): a no-knowledge matcher solves over 1/3 of practice,
  or fewer than 3 items lure it to a wrong class. FAIL (the page holds the atom until it passes).
"""
import collections, json, math, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lint_topic

src = os.path.join(os.path.expanduser(sys.argv[1]), "src")
t = {"atoms": [json.load(open(os.path.join(src, "atoms", f"{i}.json"))) for i in json.load(open(os.path.join(src, "meta.json")))["order"]]}
STOP = set("a an the of to in on and or is are was it its for with by as at from that this be not no each one his her their "
           "which what how do does you your".split())
prose = [x for a in t["atoms"] for x in [a.get("rule", ""), *a.get("terms", {}).values(), *(p[s]["case"] for p in a.get("pairs", []) for s in "ab"),
                                       *(q["q"] for q in a.get("questions", [])), *(p["q"] for p in a.get("practice", []))]]
common = set(re.findall(r"\b[a-z][a-z0-9\-]*", " ".join(prose)))  # prose only: source ids such as "genie" would hide the name Genie
w = lambda s: [x for x in re.findall(r"[a-z0-9\-']+", s.lower()) if x not in STOP]


def ov(a, b):
    A, B = set(w(a)), set(w(b))
    return len(A & B) / max(1, len(A))


written = [a for a in t["atoms"] if a.get("pairs")]
fails = 0
for a in written:
    cases = [p[s]["case"] for p in a["pairs"] for s in "ab"]
    pr = [(p["q"], p["answer"]) for p in a["practice"]]
    shown = cases + [q.get("reason", {}).get("right", "") for q in a["questions"]]  # feedback text is on screen too
    dup = sum(1 for q, _ in pr if max(ov(q, c) for c in shown) >= 0.6)
    stems = [x for q in a["questions"] for x in [q["q"]] + [v["q"] for v in q["variants"]]
             if max(ov(x, c) for c in cases + [p for p, _ in pr]) >= 0.5]
    data = [(p[s]["case"], p[s]["verdict"]) for p in a["pairs"] for s in "ab"]
    hit = 0
    for i, (x, y) in enumerate(pr):
        cnt, cls = collections.defaultdict(collections.Counter), collections.Counter()
        for xx, yy in data + pr[:i] + pr[i + 1:]:
            cls[yy] += 1
            cnt[yy].update(set(w(xx)))
        best = max(cls, key=lambda c: math.log(cls[c]) + sum(math.log((cnt[c][k] + 1) / (cls[c] + 2)) for k in set(w(x))))
        hit += best == y
    template = max((sum(1 for q2, _ in pr if ov(q, q2) >= 0.6 and ov(q2, q) >= 0.6) for q, _ in pr), default=0)
    chance = len(pr) / len(a["classes"])
    collide = [(b["id"], q[:50]) for b in written if b is not a for q, y in pr
               for p in b["practice"] if p["answer"] != y and ov(q, p["q"]) >= 0.6]
    names = collections.defaultdict(collections.Counter)
    for q, y in pr:
        for n in {x for x in re.findall(r"\b[A-Z][A-Za-z0-9\-]*", q) if x.lower() not in common}:
            names[n][y] += 1
    named = sorted(n for n, c in names.items() if sum(c.values()) >= 3 and len(c) == 1)
    qs = [x for q in a["questions"] for x in [q] + q["variants"]]
    qcls = {c for x in qs for c in a["classes"] if any(c.lower() in m.lower() for m in x.get("must_include", []))}
    qclass = len(qs) > 1 and len(qcls) < 2
    solved, lures, surf = lint_topic.surface(a)
    bad = {"surface": bool(surf), "wordmatch": hit > chance + len(pr) / 12, "dup": dup > 2, "stem": bool(stems), "template": template > 3, "collide": bool(collide), "name": bool(named), "qclass": qclass}
    fails += any(bad.values())
    flag = lambda k: "FAIL" if bad[k] else "ok"
    print(f"{a['id']:5} wordmatch {hit}/{len(pr)} (chance {chance:.0f}) {flag('wordmatch')} | dup {dup} {flag('dup')} | "
          f"stem {len(stems)} {flag('stem')} | template {template} {flag('template')} | collide {len(collide)} {flag('collide')} | name {",".join(named) or 0} {flag('name')} | qclass {len(qcls)} {flag('qclass')} | surface {len(solved)} solved, {lures} lures {flag('surface')}")
    for x in stems:
        print("      stem:", x[:90])
    for b, q in collide:
        print(f"      collides with {b}: {q}")
print(f"{fails} atom(s) fail")
sys.exit(1 if fails else 0)
