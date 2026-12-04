"""Check every quoted passage in <topic>/src/evidence/*.md against the sources' real text.
Downloads each source in meta.json once into <topic>/.sources/ (arXiv: HTML and PDF; other URLs: the page; local files as-is).
    python3 quotecheck.py ~/learning/<topic>
Only lines that start with ">" are checked: each holds one verbatim source quote in double quotes (the evidence format).
A quote passes if every 5+ word fragment (split at ... and [..]) appears verbatim, ignoring case and punctuation.
A fail whose longest verbatim run is >= 70% of its words is listed as NEAR (usually inline math or table layout): check it by eye.
Exit 1 if any quote is a real MISS."""
import glob, html, json, os, re, shutil, subprocess, sys

d = os.path.abspath(os.path.expanduser(sys.argv[1]))
cache = f"{d}/.sources"
os.makedirs(cache, exist_ok=True)
meta = json.load(open(f"{d}/src/meta.json"))
for f in glob.glob(f"{d}/src/new-sources-*.json"):
    meta["sources"].update(json.load(open(f)))


def norm(s):
    return " ".join(re.findall(r"[a-z0-9]+", html.unescape(s).lower().replace("ﬁ", "fi").replace("ﬂ", "fl")))


def fetch(url, out):
    """Cache a page; only a successful download is kept, so a 404 or block page never sticks. Returns the cached path."""
    for p in (out, out[:-5] + ".pdf"):
        if os.path.exists(p):
            return p
    try:
        r = subprocess.run(["curl", "-fsSL", url, "-o", out + ".tmp"], timeout=120)
    except subprocess.TimeoutExpired:
        print(f"timeout fetching {url}")
        return None
    if r.returncode:
        print(f"could not fetch {url} (curl exit {r.returncode})")
        return None
    tmp = out + ".tmp"
    if open(tmp, "rb").read(4) == b"%PDF":
        out = out[:-5] + ".pdf"
    os.replace(tmp, out)
    return out


def text_of(f):
    if f.endswith(".pdf"):
        if not shutil.which("pdftotext"):  # the hosted sandbox has no poppler; an arXiv source is read from its HTML
            return ""
        subprocess.run(["pdftotext", "-q", f, f + ".txt"])
        f += ".txt"
    t = open(f, errors="ignore").read()
    if f.endswith(".html"):
        t = re.sub(r"<[^>]+>", " ", re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", t, flags=re.S))
    return t


corpus = ""
for sid, s in meta["sources"].items():
    url = s.get("url", "")
    m = re.search(r"arxiv\.org/(?:abs|pdf|html)/([\d.]+)", url)
    if m:
        files = [fetch(f"https://arxiv.org/html/{m.group(1)}", f"{cache}/{sid}-html.html")]
        if shutil.which("pdftotext"):
            files.append(fetch(f"https://arxiv.org/pdf/{m.group(1)}", f"{cache}/{sid}-pdf.html"))
    elif url.startswith("http"):
        files = [fetch(url, f"{cache}/{sid}.html")]
    else:
        files = [f"{d}/{url}"] if url and os.path.exists(f"{d}/{url}") else []
    for f in files:
        if f and not f.endswith(".docx"):
            corpus += " " + norm(text_of(f))
corpus += " "


def longest_run(w):
    best = 0
    for i in range(len(w)):
        for j in range(len(w), i + best, -1):
            if f" {' '.join(w[i:j])} " in corpus:
                best = j - i
                break
    return best


bad = 0
for ev in sorted(glob.glob(f"{d}/src/evidence/*.md")):
    found, near, miss = 0, [], []
    lines = [l for l in open(ev) if l.lstrip().startswith(">")]
    if not lines:
        print(f"{os.path.basename(ev)}: no '> \"quote\"' lines, so nothing is checkable (FAIL)")
        bad += 1
        continue
    for line in lines:
        for q in re.findall(r"[\"“]([^\"”]{25,})[\"”]", line):
            frags = [norm(x) for x in re.split(r"\.\.\.|…|\[[^\]]*\]", q)]
            frags = [x for x in frags if len(x.split()) >= 5]
            if not frags:
                miss.append("(no 5-word run to check) " + q[:80])
                continue
            if all(f" {x} " in corpus for x in frags):
                found += 1
                continue
            w = norm(q).split()
            (near if longest_run(w) >= 0.7 * len(w) else miss).append(q[:100])
    bad += len(miss)
    print(f"{os.path.basename(ev)}: {found} found, {len(near)} near, {len(miss)} MISS")
    for q in near:
        print("   near:", q)
    for q in miss:
        print("   MISS:", q)
sys.exit(1 if bad else 0)
