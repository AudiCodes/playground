#!/bin/bash
# The drawing bench. Three lessons: the Kurzgesagt video's whole-video lesson, the idea lesson on qubit versus classical
# bit, and a lesson on compound interest (a seeded whiteboard, scripts/draw/compound-interest.md).
#
#   bench.sh stored <run>   the two quantum lessons as stored in the database (no model call)
#   bench.sh write <run>    all three written again with the current prompt: 3 writer calls on the bridge
#   bench.sh one <run> <name>  one of them written again: 1 call
#   bench.sh shoot <run>    each lesson in /draw-harness.html, dark and light, as PNGs under the shots folder
#
# Output: scripts/draw/out/<run>/<name>.json and .claude/research/round6/shots-draw/<run>/<name>-<theme>.png.
# Needs the r6-draw stack up (scratchpad r6-draw/start.sh).
set -euo pipefail
S=${S:-/tmp/r6-draw}
W=${W:-$(git rev-parse --show-toplevel)}
ORIGIN=http://localhost:6051
USER_ID=p17bagzmrh9y0jpehbmypg2aw58k8hyf
src() { case $1 in video) echo q177tbf8gssnv9x1ty700mcx9h8kcq00;; idea) echo q17avec1jt042ycz3jz8g4mr118kdxvs;; interest) echo q178tq8rf6djwa6rbg4n0sfse98kcnj6;; esac; }
board() { case $1 in interest) echo p5755h5f5djan6ckj29nxgjce18kdbzv;; *) echo p5703bn811p4hxcxcayg7v283h8kb77d;; esac; }
NAMES="video idea interest"
export CONVEX_SELF_HOSTED_URL=http://127.0.0.1:3951 CONVEX_SELF_HOSTED_ADMIN_KEY="$(cat "$S/admin-key")"
cmd=$1 run=$2 out="$W/scripts/draw/out/$2" shots="$W/.claude/research/round6/shots-draw/$2"
mkdir -p "$out"
cd "$W"

put_one() {
  local n=$1
  node -e 'const l = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); require("fs").writeFileSync(process.argv[3], JSON.stringify({userId: process.argv[4], boardId: process.argv[5], key: "bench:" + process.argv[2], title: l.title, points: l.points}));' "$out/$n.json" "$n" "$S/put.json" "$USER_ID" "$(board $n)"
  npx convex run drawBench:put "$(cat "$S/put.json")" | tr -d '"' > "$out/$n.lessonId"
}

write_one() {
  local n=$1
  npx convex run drawBench:write "{\"id\":\"$(src $n)\",\"userId\":\"$USER_ID\"}" > "$out/$n.json"
  node -e '
    const l = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    console.log(process.argv[2] + ": " + l.points.length + " points in " + l.ms + " ms" + (l.problems.length ? "; dropped: " + l.problems.join("; ") : ""));
    require("fs").writeFileSync(process.argv[3], JSON.stringify({userId: process.argv[4], boardId: process.argv[5], key: "bench:" + process.argv[2], title: l.title, points: l.points}));
  ' "$out/$n.json" "$n" "$S/put.json" "$USER_ID" "$(board $n)"
  npx convex run drawBench:put "$(cat "$S/put.json")" | tr -d '"' > "$out/$n.lessonId"
}

case $cmd in
  stored)
    npx convex data lessons --format jsonl --limit 1000 > "$S/lessons.jl"
    for n in video idea; do
      node -e '
        const id = process.argv[2], l = require("fs").readFileSync(process.argv[1], "utf8").trim().split("\n").map(JSON.parse).find(x => x._id === id);
        require("fs").writeFileSync(process.argv[3], JSON.stringify({title: l.title, points: l.points.map(({questions, ...p}) => p), problems: [], ms: 0}));
      ' "$S/lessons.jl" "$(src $n)" "$out/$n.json"
      echo "$n: stored"
    done ;;
  write) for n in $NAMES; do write_one "$n"; done ;;
  one) write_one "$3" ;;
  # the lesson in the real app: put it back at its first step, open it with drawings, Continue <steps> times
  #   bench.sh app <run> <name> <dark|light> <beside|whole> <steps>
  app)
    put_one "$3"; dir="$W/.claude/research/round6/shots-draw/app-$run"; mkdir -p "$dir"
    OUT=$({ printf "const ORIGIN = '%s', PASS = '%s', LESSON = '%s', BOARD = '%s', THEME = '%s', WHERE = '%s', STEPS = %s;\n" "$ORIGIN" "$(cat "$S/review-pass")" "$(cat "$out/$3.lessonId")" "$(board $3)" "$4" "$5" "$6"; cat "$W/scripts/draw/app.js"; } | aside repl --file - 2>"$S/last.err" | grep -v '^\[system\]')
    echo "$OUT" | grep -v '^B64:' | grep -v 'Opened a new tab' || true
    for k in $(echo "$OUT" | grep '^B64:' | cut -d: -f2 | uniq); do
      f="$dir/$3-$5-$4-$k.png"; echo "$OUT" | grep "^B64:$k:" | cut -d: -f3- | tr -d '\n' | base64 -d > "$f"
      file "$f" | grep -q PNG && echo "shot $f" || echo "BAD PNG $f"
    done ;;
  shoot)
    mkdir -p "$shots"
    for n in $NAMES; do
      [ -f "$out/$n.json" ] || continue
      for theme in dark light; do
        OUT=$({ echo "const URL_ = '$ORIGIN/draw-harness.html?data=/scripts/draw/out/$run/$n.json&theme=$theme';"; cat "$W/scripts/draw/shoot.js"; } | aside repl --file - 2>"$S/last.err" | grep -v '^\[system\]')
        echo "$OUT" | grep -v '^B64:\|^ROWS ' || true
        for k in $(echo "$OUT" | grep '^B64:' | cut -d: -f2 | uniq); do
          f="$shots/$n-$theme-$k.png"
          echo "$OUT" | grep "^B64:$k:" | cut -d: -f3- | tr -d '\n' | base64 -d > "$f"
          file "$f" | grep -q PNG || { echo "BAD PNG $f"; tail -3 "$S/last.err"; }
        done
      done
    done ;;
  *) echo "usage: bench.sh stored|write|one|shoot <run> [name]" >&2; exit 2 ;;
esac
