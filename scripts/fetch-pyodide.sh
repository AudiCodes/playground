#!/bin/bash
# Fetches the Pyodide files the Code steps run on into public/pyodide (not committed: about 30 MB).
# Core, NumPy, and Matplotlib with everything it needs. Writes sizes.txt: bytes on the wire (brotli or gzip) and on disk.
set -euo pipefail
V=314.0.8
B=https://cdn.jsdelivr.net/pyodide/v$V/full
D="$(cd "$(dirname "$0")/.." && pwd)/public/pyodide"
mkdir -p "$D"; cd "$D"
curl -s -o pyodide-lock.json $B/pyodide-lock.json
W=$(python3 -I -c '
import json
P = json.load(open("pyodide-lock.json"))["packages"]
s = set()
def d(n):
    if n in s: return
    s.add(n); [d(x) for x in P[n]["depends"]]
d("matplotlib"); print(" ".join(P[x]["file_name"] for x in sorted(s)))')
: > sizes.txt
for f in pyodide.mjs pyodide.asm.mjs pyodide.asm.wasm python_stdlib.zip pyodide-lock.json $W; do
  wire=$(curl -s -o /dev/null -H "Accept-Encoding: br, gzip" -w "%{size_download}" $B/$f)
  curl -s -o "$f" $B/$f
  echo "$f wire=$wire raw=$(stat -f %z "$f")" | tee -a sizes.txt
done
