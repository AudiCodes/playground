// Per-stage token and step totals from a build's steps.log:  node build/test/steps-report.mjs <workdir>/steps.log
// Lines without a stage label (logs from before labels existed) count as "run".
import { readFileSync } from "node:fs";

const rows = {};
for (const line of readFileSync(process.argv[2], "utf8").split("\n").filter(Boolean)) {
  const m = /^(\S+) (?:(\S+) )?in=(\d+) out=(\d+)/.exec(line);
  if (!m) continue;
  const label = m[2] ?? "run";
  const r = (rows[label] ??= { steps: 0, input: 0, output: 0, maxIn: 0, first: m[1], last: m[1] });
  r.steps++;
  r.input += +m[3];
  r.output += +m[4];
  r.maxIn = Math.max(r.maxIn, +m[3]);
  r.last = m[1];
}
console.table(Object.fromEntries(Object.entries(rows).map(([k, r]) =>
  [k, { ...r, minutes: ((Date.parse(r.last) - Date.parse(r.first)) / 60000).toFixed(1), first: r.first.slice(11, 19), last: r.last.slice(11, 19) }])));
