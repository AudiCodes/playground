// The tokens of every claude call the bridge made in a time window, from the perf tee (scripts/perf/claude-tee.mjs).
//   node scripts/perf/tokens.mjs <tee dir> <from ISO> <to ISO>
// "fresh" is input written or sent uncached; "cached" is input read from the prompt cache.
import {readdirSync, readFileSync} from 'node:fs';

const [dir, from, to] = process.argv.slice(2);
const t0 = Date.parse(from), t1 = Date.parse(to), rows = [];
for (const f of readdirSync(dir).filter(f => f.endsWith('.json'))) {
  const d = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')), at = Date.parse(d.at);
  if (!(at >= t0 && at <= t1)) continue;
  const res = d.lines.map(l => { try { return JSON.parse(l.line); } catch { return null; } }).find(l => l?.type === 'result');
  if (!res) continue;
  const u = res.usage, model = d.args[d.args.indexOf('--model') + 1];
  rows.push({at: d.at, model, ms: d.closeMs, fresh: u.input_tokens + u.cache_creation_input_tokens, cached: u.cache_read_input_tokens, out: u.output_tokens, stdin: d.stdinBytes});
}
rows.sort((a, b) => a.at.localeCompare(b.at));
const sum = (rs, k) => rs.reduce((n, r) => n + r[k], 0);
for (const r of rows) console.log(`${r.at} ${r.model} ${r.ms} ms in=${r.fresh + r.cached} (cached ${r.cached}) out=${r.out}`);
for (const m of [...new Set(rows.map(r => r.model))]) {
  const rs = rows.filter(r => r.model === m);
  console.log(`${m}: ${rs.length} calls, input ${sum(rs, 'fresh') + sum(rs, 'cached')} (cached ${sum(rs, 'cached')}), output ${sum(rs, 'out')}`);
}
console.log(`all: ${rows.length} calls, input ${sum(rows, 'fresh') + sum(rows, 'cached')} (cached ${sum(rows, 'cached')}), output ${sum(rows, 'out')}`);
