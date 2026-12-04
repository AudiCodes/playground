"""How a studied course did against the lesson targets, per atom and for the course, from the answer log.
    python3 course-report.py ~/learning/<topic>
Reads review.jsonl, topic.json, asks.jsonl and ../split-cases.jsonl. Voided answers are left out, as the study server does.
Set minutes use the server's own clock (gaps over 5 min count as 5) over teaching sets, reset sets left out.
Responses per minute = answers in those sets / their minutes. One-tap = an answer graded without points (pair, pick, reason)."""
import collections, datetime, json, math, os, statistics, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from server import minutes
try:
    from server import FIRM_FIRST_TRY, REVIEW_TARGET
except ImportError:
    FIRM_FIRST_TRY, REVIEW_TARGET = 0.85, 0.95

d = os.path.abspath(os.path.expanduser(sys.argv[1]))
topic = json.load(open(f"{d}/topic.json"))
atoms = {a["id"]: a for a in topic["atoms"]}
order = list(atoms)
rows = [json.loads(l) for l in open(f"{d}/review.jsonl")]
log = [e for e in rows if e["kind"] != "end" and "void" not in e]
ends = {e["set"]: e for e in rows if e["kind"] == "end"}
asks = collections.Counter(json.loads(l)["atom"] for l in open(f"{d}/asks.jsonl")) if os.path.exists(f"{d}/asks.jsonl") else {}
cases_path = os.path.join(os.path.dirname(d), "split-cases.jsonl")
cases = {c["set"]: c for c in map(json.loads, open(cases_path)) if c.get("topic") == topic["id"]} if os.path.exists(cases_path) else {}

owner = lambda sid: sid.rsplit("#", 1)[0]
first_new = lambda e: (e["kind"] == "q" and e["phase"] == "first") or (e["kind"] == "practice" and e["phase"] == "practice")
review = lambda e: e["kind"] == "review" and e["phase"] != "fix"
pct = lambda es: 100 * sum(e["result"] == "right" for e in es) / len(es) if es else None
sets = collections.defaultdict(list)
for e in log:
    sets[e["set"]].append(e)
teach = {s: es for s, es in sets.items() if owner(s) in atoms and ends.get(s, {}).get("outcome") != "reset"}

TARGETS = [  # name, how it is computed from (answers, set minutes), pass test, target as printed (first-try and review bars come from server.py)
    ("set min median", lambda es, m: statistics.median(m) if m else None, lambda v: 3 <= v <= 12, "3-12"),
    ("set min max", lambda es, m: max(m) if m else None, lambda v: v <= 12, "<=12"),
    ("resp/min", lambda es, m: len([e for e in es if e["set"] in teach]) / sum(m) if m and sum(m) else None, lambda v: 2 <= v <= 5, "2-5"),
    ("first-try new%", lambda es, m: pct([e for e in es if first_new(e) and owner(e["set"]) == e["atom"]]), lambda v: v >= 100 * FIRM_FIRST_TRY, f">={FIRM_FIRST_TRY:.0%}"),
    ("review%", lambda es, m: pct([e for e in es if review(e)]), lambda v: v >= 100 * REVIEW_TARGET, f">={REVIEW_TARGET:.0%}"),
    ("one-tap%", lambda es, m: 100 * sum(e["points_hit"] is None for e in es) / len(es) if es else None, lambda v: v <= 80, "<=80 (not exclusive)"),
]


def row(label, es, mins):
    cells = []
    for _, f, ok, _ in TARGETS:
        v = f(es, mins)
        cells.append(f"{'-':>12}" if v is None else f"{v:5.1f} {'PASS' if ok(v) else 'MISS'}".rjust(12))
    return f"{label:7}" + "".join(cells)


print(f"Targets: " + "; ".join(f"{n} {t}" for n, _, _, t in TARGETS))
print(f"{'':7}" + "".join(f"{n:>12}" for n, *_ in TARGETS) + f"{'splits':>8}{'asks':>6}")
for a in order:
    mine = [s for s in teach if owner(s) == a]
    es = [e for e in log if e["atom"] == a and (e["set"] in mine or e["kind"] == "review")]
    nsplit = sum(ends.get(s, {}).get("outcome") == "split" for s in mine)
    print(row(a, es, [minutes(teach[s]) for s in mine]) + f"{nsplit:>8}{asks.get(a, 0):>6}")
allsplit = [s for s in teach if ends.get(s, {}).get("outcome") == "split"]
print(row("course", log, [minutes(es) for es in teach.values()]) + f"{len(allsplit):>8}{sum(asks.values()):>6}")
firm = sum(ends.get(s, {}).get("outcome") == "firm" for s in teach)
print(f"{len(allsplit)} splits, {firm} firm sets, {len(teach)} teaching sets; {len(log)} answers, "
      f"{sum(first_new(e) and owner(e['set']) == e['atom'] for e in log)} first tries on new material, {sum(map(review, log))} review answers")

print("\nSplits and their filed causes")
for s in allsplit:
    c = cases.get(s)
    print(f"  {s:7} {ends[s]['why'][:60]:60}  cause: {c['cause'] if c else 'no case filed'}")
by_cause = collections.Counter(cases[s]["cause"] for s in allsplit if s in cases)
print("  by cause: " + ", ".join(f"{k} {v}" for k, v in by_cause.most_common()))

print("\nOrder (a): mixed-practice misses, an earlier atom's item missed while learning a later one (contrast or merge candidates).")
print("  A mixed pick offers only the item's own classes, so the atom pair is the confusion signal.")
mixed = [e for e in log if e["phase"] == "mixed"]
pairs = collections.defaultdict(lambda: [0, 0])
for e in mixed:
    k = (e["item"].split(":")[0], e["atom"])
    pairs[k][0] += 1
    pairs[k][1] += e["result"] != "right"
for (old, new), (n, miss) in sorted(pairs.items(), key=lambda kv: -kv[1][1]):
    if miss:
        print(f"  {old} item missed in {new}'s set: {miss}/{n}  (classes {atoms[old]['classes']} vs {atoms[new]['classes']})")
print(f"  mixed overall: {sum(v[1] for v in pairs.values())} misses / {len(mixed)}")


def fisher_greater(a, b, c, d):
    """One-sided Fisher exact p that row 1 (a misses of a+b) has a higher miss rate than row 2 (c of c+d)."""
    n, r1, k = a + b + c + d, a + b, a + c
    return sum(math.comb(r1, x) * math.comb(n - r1, k - x) for x in range(a, min(r1, k) + 1)) / math.comb(n, k)


print("\nOrder (b): do first-try misses follow a long gap since an earlier atom was last answered?")
ts = lambda e: datetime.datetime.fromisoformat(e["ts"])
best = None
for j, y in enumerate(order):
    seen_y = [ts(e) for e in log if e["atom"] == y or e["item"].startswith(y + ":")]
    obs = []
    for e in log:
        if first_new(e) and e["atom"] in order[j + 1:] and owner(e["set"]) == e["atom"]:
            before = [t for t in seen_y if t < ts(e)]
            if before:
                obs.append(((ts(e) - max(before)).total_seconds() / 3600, e["result"] != "right"))
    if len(obs) < 20:
        continue
    cut = statistics.median(g for g, _ in obs)
    long_, short = [m for g, m in obs if g > cut], [m for g, m in obs if g <= cut]
    p = fisher_greater(sum(long_), len(long_) - sum(long_), sum(short), len(short) - sum(short))
    line = (p, y, sum(long_), len(long_), sum(short), len(short), cut)
    best = min(best, line) if best else line
if best:
    p, y, ml, nl, ms, ns, cut = best
    tests = len(order) - 1
    verdict = "supported" if p * tests < 0.05 else "not supported, skipped"
    print(f"  {verdict}: strongest is {y}, misses {ml}/{nl} after a gap over {cut:.1f} h vs {ms}/{ns} under it, "
          f"one-sided Fisher p={p:.3f} ({min(1, p * tests):.2f} after {tests} tests). Gap also grows with course time, so even a hit is confounded.")

print("\nFix candidates: top 5 items by first-try miss rate, 2+ tries (an item id can span edited versions)")
items = collections.defaultdict(list)
for e in log:
    if first_new(e) and owner(e["set"]) == e["atom"]:
        items[(e["atom"], e["item"])].append(e["result"] != "right")
top = sorted(((k, v) for k, v in items.items() if len(v) >= 2), key=lambda kv: (-sum(kv[1]) / len(kv[1]), -sum(kv[1])))[:5]
for (a, it), ms in top:
    x = atoms[a]["practice"][int(it[1:])] if it[0] == "p" else atoms[a]["questions"][int(it[1:])]
    print(f"  {a}:{it:4} missed {sum(ms)}/{len(ms)}  now: {x['q'][:80]}")
