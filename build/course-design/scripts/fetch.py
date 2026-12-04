"""Read a source page so Stage 2 can mark it verified. Hosted builds only: the agent has no browser, so this is how it reads.
Caches the raw download in <topic dir>/.sources/ (quotecheck.py reads the same cache) and prints plain text, a slice at a time.
    python3 fetch.py <topic dir> <url> [offset]      # prints chars [offset, offset+8000) of the page text"""
import hashlib, html, os, re, sys, urllib.request

d, url = os.path.abspath(sys.argv[1]), sys.argv[2]
if not url.startswith(("http://", "https://")):
    sys.exit("only http and https URLs can be fetched")
offset = int(sys.argv[3]) if len(sys.argv) > 3 else 0
cache = os.path.join(d, ".sources")
os.makedirs(cache, exist_ok=True)
path = os.path.join(cache, "fetch-" + hashlib.sha1(url.encode()).hexdigest()[:16])
if not os.path.exists(path):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (course-build)"})
    with urllib.request.urlopen(req, timeout=60) as r:
        body = r.read()
    if not body:
        sys.exit(f"{url} returned an empty page")
    with open(path + ".tmp", "wb") as f:
        f.write(body)
    os.replace(path + ".tmp", path)
raw = open(path, "rb").read()
if raw[:4] == b"%PDF":
    sys.exit("PDF: no stdlib text extractor; fetch the HTML version (arXiv: arxiv.org/html/<id>) instead")
text = raw.decode("utf-8", "ignore")
text = re.sub(r"(?is)<(script|style|nav|footer)[^>]*>.*?</\1>", " ", text)
text = html.unescape(re.sub(r"<[^>]+>", " ", text))
text = re.sub(r"[ \t\r\f\v]+", " ", re.sub(r"\n\s*\n+", "\n\n", text)).strip()
print(f"[{len(text)} chars; showing {offset}-{min(len(text), offset + 8000)}]")
print(text[offset:offset + 8000])
