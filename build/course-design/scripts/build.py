"""Assemble <topic dir>/topic.json from src/meta.json + src/atoms/<id>.json (+ src/new-sources-*.json), in meta["order"].
status and last_reviewed are owned by the study server: carried over from the current topic.json; new atoms start locked.
Writes topic.json only if ~/video-tutor/lint_topic.py passes, so the served topic is never a half-fixed one.
    python3 build.py ~/learning/<topic>"""
import json, os, sys

d = os.path.abspath(os.path.expanduser(sys.argv[1]))
meta = json.load(open(f"{d}/src/meta.json"))
for f in sorted(os.listdir(f"{d}/src")):
    if f.startswith("new-sources-") and f.endswith(".json"):
        meta["sources"].update(json.load(open(f"{d}/src/{f}")))
path = f"{d}/topic.json"
old = {a["id"]: a for a in json.load(open(path))["atoms"]} if os.path.exists(path) else {}
atoms = []
for aid in meta.pop("order"):
    a = json.load(open(f"{d}/src/atoms/{aid}.json"))
    a["status"] = old.get(aid, {}).get("status", "locked")
    a["last_reviewed"] = old.get(aid, {}).get("last_reviewed")
    if old.get(aid, {}).get("redo"):
        a["redo"] = True
    atoms.append(a)
topic = {**meta, "atoms": atoms}
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lint_topic
errors = lint_topic.lint({**topic, "atoms": [{**a, "status": "teaching"} for a in topic["atoms"]]}, d)  # every atom as it will be served
if errors:  # the live topic.json is only ever replaced by one that passes, so he keeps studying while a fix iterates
    print("NOT built: lint fails, topic.json left as it was\n" + "\n".join(errors))
    sys.exit(1)
json.dump(topic, open(path + ".tmp", "w"), indent=1, ensure_ascii=False)
os.replace(path + ".tmp", path)  # atomic: the study server reads topic.json at any moment
print(f"built {len(atoms)} atoms")
