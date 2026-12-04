"""Lint the topic as built from src/, in memory (safe while other agents edit other atoms; never writes topic.json).
    python3 lint.py ~/learning/<topic> [atom id ...]   # errors for those atoms plus topic-level ones; all if none given"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lint_topic

d = os.path.abspath(os.path.expanduser(sys.argv[1]))
if os.path.exists(f"{d}/src/meta.json"):
    meta = json.load(open(f"{d}/src/meta.json"))
    for f in sorted(os.listdir(f"{d}/src")):
        if f.startswith("new-sources-") and f.endswith(".json"):
            meta["sources"].update(json.load(open(f"{d}/src/{f}")))
    atoms = [{**json.load(open(f"{d}/src/atoms/{i}.json")), "status": "locked", "last_reviewed": None} for i in meta.pop("order")]
else:  # a topic its own script builds (econ-quiz3: build2.py) has no src/ to assemble, so lint what that script wrote
    meta = json.load(open(f"{d}/topic.json"))
    atoms = meta.pop("atoms")
errs = lint_topic.lint({**meta, "atoms": [{**a, "status": "teaching"} for a in atoms]}, d) + \
    (lint_topic.exam_memo_prep({**meta, "atoms": atoms}) if os.path.exists(f"{d}/src/meta.json") else [])  # every atom as it will be served; d has its media/ and sources
ids = {a["id"] for a in atoms}
want = sys.argv[2:]
errs = [e for e in errs if not want or e.split()[1].rstrip(":") not in ids or e.split()[1].rstrip(":") in want]
print("\n".join(errs) or "ok")
sys.exit(1 if errs else 0)
