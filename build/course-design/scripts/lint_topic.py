"""Lint a v2 topic.json against the study protocol (spec: ~/learning/protocol-research/spec.md).

    python3 lint_topic.py ~/learning/<topic>      # prints one error per line, exit 1 if any

Each error starts with its spec rule, R1..R15 (R0 = schema), so a test can tell which rule fired.
A topic built before a rule existed names it in "exempt" (one of EXEMPTABLE) and is served and linted as before.
"""
import glob, json, os, re, sys, zipfile

STOP = set("a an the of to in on and or is are be it its that this for with as by at from than then no not".split())
WORD = re.compile(r"[a-z0-9]+(?:'[a-z]+)?")
RESERVED = {"review", "memo", "memo-draft"}
ACRONYM = re.compile(r"\b[A-Z]{2,}\b")
# point labels name a figure's points (angle ACB, chord PQ, ABCD is cyclic): letters, not abbreviations to spell out
LABEL = re.compile(r"(?:\b(?i:angles?|arcs?|chords?|triangles?|lines?|segments?|sides?|rays?|quadrilaterals?|polygons?|points?|diameters?|radii|radius|tangents?|vertex|vertices|circles?|squares?|rectangles?|parallelograms?|trapezoids?|pentagons?|hexagons?)|[∠△□⊙])\s+((?:[A-Z]{2,6}(?:\s*(?:,|and|or)\s*)?)+)")
EXEMPTABLE = {"hide_question_rules", "shuffle_pairs", "full_sentences", "term_cap", "written_practice"}
TERM_CAP, WRITTEN_MIN = 5, 4
UNITS = {"degrees", "degree", "cm", "m", "units", "percent"}  # a worked number's unit is part of the number
RECALL = re.compile(r"\s*(use the fallback\.\s*)?(define|name|list|what is|what are)\b(?!-)", re.I)


def exempt(topic, rule):
    return rule in topic.get("exempt", ())


def words(s):
    return WORD.findall(s.lower())


def sentences(s):
    return [x for x in re.split(r"(?<=[.!?])\s+", s.strip()) if x]


def covers(text, point):
    parts = re.split(r",? or ", point)  # "a, or b" accepts either answer, so both must be taught
    if len(parts) > 1:
        return all(covers(text, x) for x in parts)
    if point.lower().strip() in text.lower():
        return True
    content = [w for w in words(point) if w not in STOP]
    return bool(content) and set(content) <= set(words(text))


def pair_text(p):
    return " ".join([p["subject"], p["differs_in"], p["a"]["case"], p["a"]["verdict"], p["b"]["case"], p["b"]["verdict"]])


def element_text(atom, question, ref, qrules=True):
    """Text of the lesson element a taught_by ref names, or None if it does not exist."""
    if ref == "rule":  # a question's own rule is only a correction hint (unless exempt), so it teaches nothing up front
        return " ".join([atom["rule"], *atom.get("terms", {}).values(), *([question.get("rule", "")] if qrules and question else [])])
    m = re.fullmatch(r"pair:(\d+)", ref)
    if m and int(m.group(1)) < len(atom["pairs"]):
        return pair_text(atom["pairs"][int(m.group(1))])
    return None


def used_terms(terms, *texts):
    """Only the terms these words use: a novice reads 2-3 definitions, not the atom's whole glossary."""
    seen = " ".join(texts).lower()
    return {t: m for t, m in terms.items() if re.search(rf"\b{re.escape(t.lower())}", seen)}


def board_blocks(atom, qrules=True):
    """The read-only lesson board: rule, the terms the board's own words use, each pair, then (only for a topic exempt
    from hide_question_rules) each question rule. Terms only the questions use sit beside those questions as a look-up,
    not here as a list to learn. Generated, never hand-written. Question rules stay off the board: there they put every
    test answer on screen right before the cold test, so they serve only as correction hints."""
    qr = [q["rule"] for q in atom["questions"]] if qrules else []
    shown = [atom["rule"], *qr] + [t for p in atom["pairs"] for t in (p["subject"], p["differs_in"], p["a"]["case"], p["b"]["case"])]
    blocks = [("rule", atom["rule"])] + [("term", f"{t}: {m}") for t, m in used_terms(atom.get("terms", {}), *shown).items()]
    for p in atom["pairs"]:
        blocks += [("pair", f"{p['subject']}: only {p['differs_in']} changes"),
                   ("a", f"{p['a']['case']} → {p['a']['verdict']}"), ("b", f"{p['b']['case']} → {p['b']['verdict']}")]
    return blocks + [("qrule", r) for r in qr]


def media_file(topic_dir, src):
    """The file a media src names, or None unless it is a file inside the topic's media/ folder."""
    root = os.path.realpath(os.path.join(topic_dir, "media")) + os.sep
    p = os.path.realpath(os.path.join(topic_dir, src)) if isinstance(src, str) else ""
    return p if p.startswith(root) and os.path.isfile(p) else None


def written(atom):
    return bool(atom.get("questions") or atom.get("pairs"))


def guide_text(topic_dir, sid, src):
    paths = [os.path.join(topic_dir, src[k]) for k in ("file", "url") if src.get(k) and "://" not in src[k]]
    paths += glob.glob(os.path.join(topic_dir, f"source-{sid}.*"))
    for p in paths:
        if not os.path.isfile(p):
            continue
        if p.endswith(".docx"):
            xml = zipfile.ZipFile(p).read("word/document.xml").decode("utf-8", "ignore")
            return re.sub(r"<[^>]+>", " ", re.sub(r"</w:p>", "\n", xml))
        with open(p, encoding="utf-8", errors="ignore") as f:
            return f.read()
    return None


def shingles(text, n=8):
    w = words(text)
    return {" ".join(w[i:i + n]) for i in range(len(w) - n + 1)}


def strings(obj):
    if isinstance(obj, str):
        yield obj
    elif isinstance(obj, dict):
        for v in obj.values():
            yield from strings(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from strings(v)


def lint_atom(topic, a, topic_dir):
    err = []
    qr = exempt(topic, "hide_question_rules")
    aid = a["id"]
    # a novice can't apply a rule whose words he can't read: every abbreviation is spelled out by this atom or an earlier one
    known = set(topic.get("plain_abbrevs", []))  # names everyone reads as words: US, IKEA
    for b in topic["atoms"][:topic["atoms"].index(a) + 1]:
        known |= set(b.get("terms", {}))
    shown = [a["rule"], *a["classes"], *(q["rule"] for q in a["questions"])] + [
        t for p in a["pairs"] for t in (p["subject"], p["differs_in"], p["a"]["case"], p["b"]["case"])]
    labels = {x for t in shown for m in LABEL.findall(t) for x in ACRONYM.findall(m)}
    labels = {x for x in labels if len(set(x)) == len(x) <= 5}  # points are distinct letters (ACB, PQRS), unlike LLM or a long acronym
    for ab in sorted({x for t in shown for x in ACRONYM.findall(t)} - known - labels):
        err.append(f"R10 {aid}: {ab!r} is never spelled out; add it to the atom's terms")
    # "Label: value" shorthand makes the reader supply the verb
    if not exempt(topic, "full_sentences"):
        for r in [a["rule"], *(q["rule"] for q in a["questions"])]:
            if re.search(r":\s", r):
                err.append(f"R11 {aid}: rule uses 'label: value' shorthand, write it as a sentence: {r[:60]!r}")
    sources = topic["sources"]
    classes = a["classes"]
    for qi, q in enumerate(a["questions"]):
        for x in [q["q"]] + [v["q"] for v in q["variants"]]:
            if RECALL.match(x):
                err.append(f"R7 {aid} q{qi}: recall question, ask about a new case instead: {x[:50]!r}")

    def taught(where, item, question, points):
        if not isinstance(item.get("taught_by"), list):
            err.append(f"R1 {aid} {where}: taught_by must be a list of refs, not {item.get('taught_by')!r:.60}")
            return False
        for ref in item["taught_by"]:
            if element_text(a, question, ref, qr) is None:
                err.append(f"R1 {aid} {where}: taught_by {ref!r} does not exist")
        text = " ".join(element_text(a, question, r, qr) or "" for r in item["taught_by"])
        for pt in points:
            rest = " ".join(w for w in words(pt) if not any(c.isdigit() for c in w) and w not in UNITS)
            if re.search(r"\d", pt) and (not rest or covers(text, rest)):
                continue  # a worked number (108 degrees) is computed from the rule, not taught as a word; the grader checks it
            if not covers(text, pt):
                err.append(f"R1 {aid} {where}: point {pt!r} is not in {item['taught_by']}")

    def backed(where, sid):
        s = sources.get(sid)
        if sid not in a["sources"]:
            err.append(f"R4 {aid} {where}: source {sid!r} is not in the atom's sources")
        elif not s or s.get("kind") not in ("original", "skeptic") or s.get("verified") is not True:
            err.append(f"R4 {aid} {where}: source {sid!r} must be a verified original or skeptic")

    for i, q in enumerate(a["questions"]):
        taught(f"q{i}", q, q, q["must_include"])
        # the learner recalls rules, not which screen showed what
        for text in [q["q"], *(v["q"] for v in q["variants"])]:
            if re.search(r"\bpairs? \d", text, re.I):
                err.append(f"R1 {aid} q{i}: {text[:40]!r} cites a pair number; state the rule instead")
        if not q["variants"]:
            err.append(f"R2 {aid} q{i}: needs at least 1 authored variant")
        for vi, v in enumerate(q["variants"]):
            taught(f"q{i} variant {vi}", v, q, v["must_include"])
        if len(words(q["rule"])) > 25:
            err.append(f"R2 {aid} q{i}: rule is over 25 words")
    for k, p in enumerate(a["practice"]):
        if taught(f"practice {k}", p, None, p.get("must_include", [])) is False:
            continue
        if p.get("must_include") == []:
            err.append(f"R1 {aid} practice {k}: must_include is empty, so any written answer would grade right")
        if not any(p["answer"] in (element_text(a, None, r) or "") for r in p["taught_by"]):
            err.append(f"R1 {aid} practice {k}: answer {p['answer']!r} is not in {p['taught_by']}")
        if p["answer"] not in classes:
            err.append(f"R3 {aid} practice {k}: answer {p['answer']!r} is not a class")
        backed(f"practice {k}", p["source"])
    for i, m in enumerate(a.get("media", [])):
        if m.get("kind") not in ("image", "video"):
            err.append(f"R13 {aid} media {i}: kind {m.get('kind')!r} is not image or video")
        if not isinstance(m.get("alt"), str) or not m["alt"].strip():
            err.append(f"R13 {aid} media {i}: needs alt text, one sentence on what it shows")
        if "pair" in m and (type(m["pair"]) is not int or not 0 <= m["pair"] < len(a["pairs"])):
            err.append(f"R13 {aid} media {i}: pair {m['pair']!r} is not a pair index")
        for f in [m.get("src")] + ([m["poster"]] if "poster" in m else []):
            if not media_file(topic_dir, f):
                err.append(f"R13 {aid} media {i}: {f!r} is not a file in the topic's media/ folder")
    if len(a["questions"]) > 3:
        err.append(f"R2 {aid}: {len(a['questions'])} questions, max 3")
    if len(a["practice"]) < 10:
        err.append(f"R2 {aid}: {len(a['practice'])} practice items, min 10")
    if len(a.get("terms", {})) > TERM_CAP and not exempt(topic, "term_cap"):
        err.append(f"R14 {aid}: {len(a['terms'])} terms, max {TERM_CAP}; keep the ones the rule, pairs and questions use, "
                   "and split the atom if it still needs more")
    written_n = sum("must_include" in p for p in a["practice"])
    if written_n < WRITTEN_MIN and not exempt(topic, "written_practice"):
        err.append(f"R15 {aid}: {written_n} of {len(a['practice'])} practice items carry must_include, min {WRITTEN_MIN}: add must_include "
                   f"to {WRITTEN_MIN - written_n} more (the verdict and the reason the rule gives), so he writes why, not only taps")
    if len(words(a["rule"])) > 25:
        err.append(f"R2 {aid}: rule is over 25 words")
    taught_texts = [a["rule"], *a.get("terms", {}).values()] + [q["rule"] for q in a["questions"]] + [
        t for p in a["pairs"] for t in (p["subject"], p["differs_in"], p["a"]["case"], p["b"]["case"])]
    for s in (s for t in taught_texts for s in sentences(t)):
        if len(words(s)) > 20:
            err.append(f"R2 {aid}: sentence over 20 words: {s[:60]!r}")
    for kind, text in [b for b in board_blocks(a, qr) if b[0] != "term"] + [("term", f"{t}: {m}") for t, m in a.get("terms", {}).items()]:
        if len(words(text)) > 25:
            err.append(f"R2 {aid}: board {kind} block over 25 words: {text[:60]!r}")
    for n, p in enumerate(a["pairs"]):
        for side in ("a", "b"):
            if p[side]["verdict"] not in classes:
                err.append(f"R3 {aid} pair:{n}.{side}: verdict {p[side]['verdict']!r} is not a class")
            backed(f"pair:{n}.{side}", p[side]["source"])
            if not p[side].get("locator"):
                err.append(f"R4 {aid} pair:{n}.{side}: needs a locator")
        if p["a"]["verdict"] == p["b"]["verdict"]:
            err.append(f"R3 {aid} pair:{n}: a and b have the same verdict")
        if not p["subject"].strip() or not p["differs_in"].strip():
            err.append(f"R3 {aid} pair:{n}: needs a shared subject and the one feature it differs in")
    if not a["pairs"]:
        err.append(f"R3 {aid}: needs at least 1 minimal pair")
    if a["status"] != "locked" and not any(
            sources.get(s, {}).get("kind") in ("original", "skeptic") and sources[s].get("verified") is True for s in a["sources"]):
        err.append(f"R4 {aid}: needs at least 1 verified original or skeptic source")  # a skeptic's own study is primary too; guides never count
    return err


STEM_STOP = set("a an the of to in and or for its it is are be by on at as so with from that this than more each one same does "
           "what which who how their they them his her firm firms company".split())


def stems(s):
    return {w[:5] for w in re.findall(r"[a-z]+", s.lower()) if w not in STEM_STOP and len(w) > 2}


def word_match(atom, q):
    """The class a student with NO knowledge would pick by matching words: the one whose rule clause, name and lesson cases
    share the most stems with q. None on a tie. If it is the right class, the item is solved by surface wording, not the rule."""
    prof = {c: stems(c) for c in atom["classes"]}
    for c in atom["classes"]:
        for clause in re.split(r"[.;]", atom["rule"]):
            if c.lower() in clause.lower():
                prof[c] |= stems(clause)
    for p in atom["pairs"]:
        for side in "ab":
            if p[side]["verdict"] in prof:
                prof[p[side]["verdict"]] |= stems(p[side]["case"])
    score = {c: len(stems(q) & prof[c]) for c in atom["classes"]}
    top = [c for c in score if score[c] == max(score.values())]
    return top[0] if len(top) == 1 else None


def surface(atom):
    """R9, the dry run's word-match gate (measure.py runs it too): (solved item indexes, lures, why it fails or "").
    At most 1/3 of practice solvable by word-matching, and at least 3 lures whose words point at a wrong class."""
    n = len(atom["practice"])
    pick = [word_match(atom, p["q"]) for p in atom["practice"]]
    solved = [k for k, p in enumerate(atom["practice"]) if pick[k] == p["answer"]]
    lures = sum(w not in (None, p["answer"]) for w, p in zip(pick, atom["practice"]))
    ok = len(solved) <= n // 3 and lures >= 3
    return solved, lures, "" if ok else f"word-matching with no knowledge solves {len(solved)}/{n} of this atom's practice (max {n // 3}) and finds {lures} lures (min 3)"


def marks(text, common):
    """Details that identify a specific case: numbers of 2+ digits and names (capitalized words never seen lowercase)."""
    return set(re.findall(r"\d[\d,.]*\d", text)) | {w for w in re.findall(r"\b[A-Z][a-z]+", text) if w.lower() not in common}


def exam_leaks(topic, sid, i, it):
    """R8: the exam is the cold gate, so no lesson line may reuse an exam item's specific case."""
    common = {w for w in re.findall(r"\b[a-z]+", json.dumps(topic))}
    generic = set(topic.get("generic_marks", []))  # field constants such as credit terms (n/30) or a 365-day year
    item = marks(it.get("q", ""), common) - generic
    for a in topic.get("atoms", []):
        if not written(a):
            continue
        try:
            lines = [a["rule"]] + [p[s]["case"] for p in a.get("pairs", []) for s in "ab"] + [p["q"] for p in a.get("practice", [])] + \
                    [x for q in a.get("questions", []) for x in [q["q"], q["rule"]] + [v["q"] for v in q["variants"]]]
        except (KeyError, TypeError):
            continue  # lint_atom already reports the malformed field as R0
        for line in lines:
            shared = item & marks(line, common)
            if any(c.isdigit() for m in shared for c in m) or len(shared) >= 2:
                return [f"R8 {a['id']}: reuses exam {sid} item {i + 1} ({', '.join(sorted(shared))}): {line[:50]!r}"]
    return []


def exam_memo_prep(topic):
    """Build-time only (the skill's lint.py): two older courses predate it and are served as they are."""
    return [f"R6 {a['id']}: memo-prep in an exam topic trains for a memo gate that never runs; the exam sets are the gate"
            for a in topic.get("atoms", []) if "exam" in topic and a.get("kind") == "memo-prep"]


def lint(topic, topic_dir):
    err = []
    try:
        tt = topic["terminal_test"]
        exam = "exam" in topic  # the goal decides the gate: a test goal ends in its exam sets, a written goal in the memo
        if not exam and (not tt.get("rubric") or not all(isinstance(r.get("weight"), int) and r.get("point") for r in tt["rubric"])):
            err.append("R6 terminal_test needs a rubric of {point, weight}")
        if not exam and not tt.get("template"):
            err.append("R6 terminal_test needs a template")
        dr = tt.get("draft") or {}
        if exam:
            if not topic["exam"].get("sets"):
                err.append("R6 an exam topic needs at least 1 exam set")
        elif not dr.get("text") or not dr.get("questions"):
            err.append("R6 terminal_test needs a draft {text, questions}: the rubric-visible practice prompt")
        elif dr["text"] == tt.get("text") or dr["questions"] == tt.get("questions"):
            err.append("R6 the draft prompt must differ from the cold memo prompt, or the cold memo is a rewrite of the draft")
        if tt.get("scope") == "company" and not tt.get("company"):
            err.append("R6 scope is company but no company is set")
        if not exam and (not topic["atoms"] or topic["atoms"][-1].get("kind") != "memo-prep"):
            err.append("R6 the last atom of a memo topic must be kind memo-prep")
    except (KeyError, TypeError, AttributeError) as e:
        err.append(f"R0 terminal_test: missing {e}")
    for x in sorted(set(topic.get("exempt", [])) - EXEMPTABLE):
        err.append(f"R0 exempt names {x!r}, not a rule; use one of {sorted(EXEMPTABLE)}")
    ids = [a.get("id") for a in topic.get("atoms", [])]
    if len(set(ids)) != len(ids) or RESERVED & set(ids):
        err.append("R0 atom ids must be unique and not 'review' or 'memo'")
    for a in topic.get("atoms", []):
        if a.get("status") not in ("locked", "teaching", "split", "firm"):
            err.append(f"R0 {a.get('id')}: bad status {a.get('status')!r}")
        if a.get("status") == "locked" and not written(a):
            continue
        try:
            err += lint_atom(topic, a, topic_dir)
        except (KeyError, TypeError, AttributeError, IndexError) as e:
            err.append(f"R0 {a.get('id')}: missing or malformed field {e}")
    sets = topic.get("exam", {}).get("sets", [])
    if len({x.get("id") for x in sets}) != len(sets):
        err.append("R0 exam set ids must be unique")
    taught = {a["id"] for a in topic.get("atoms", []) if written(a)}
    for x in sets:
        if not x.get("items"):
            err.append(f"R0 exam {x.get('id')}: needs at least 1 item")
        for i, it in enumerate(x.get("items", [])):
            if it.get("atom") not in taught:
                err.append(f"R0 exam {x.get('id')} item {i}: atom {it.get('atom')!r} is not a written atom")
            if it.get("correct") not in it.get("options", []):
                err.append(f"R0 exam {x.get('id')} item {i}: correct answer is not one of its options")
            err += exam_leaks(topic, x.get("id"), i, it)
    seen = {}
    for a in topic.get("atoms", []):
        for p in a.get("practice", []) if written(a) else []:
            k = " ".join(words(p.get("q", "")))
            if k and k in seen and seen[k][1] != p.get("answer"):
                err.append(f"R12 {a['id']}: same case as {seen[k][0]} with a different label ({p['answer']!r} vs {seen[k][1]!r}): {p['q'][:50]!r}")
            seen.setdefault(k, (a["id"], p.get("answer")))
    guides = {sid: s for sid, s in topic.get("sources", {}).items() if s.get("kind") == "guide"}
    banned = set()
    for sid, s in guides.items():
        text = guide_text(topic_dir, sid, s)
        if text is None:
            err.append(f"R5 guide source {sid!r} has no local text to check against (add source-{sid}.txt)")
        else:
            banned |= shingles(text)
    if banned:
        body = {k: v for k, v in topic.items() if k != "sources"}
        for s in strings(body):
            hit = shingles(s) & banned
            if hit:
                err.append(f"R5 text copies a guide source: {sorted(hit)[0]!r}")
    return err


if __name__ == "__main__":
    d = os.path.expanduser(sys.argv[1])
    errors = lint(json.load(open(os.path.join(d, "topic.json"))), d)
    print("\n".join(errors) or "ok")
    sys.exit(1 if errors else 0)
