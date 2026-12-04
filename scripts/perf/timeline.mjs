#!/usr/bin/env node
// Perf harness: one tutor turn's timeline from a claude-tee.mjs recording, as one JSON object per call.
//   node scripts/perf/timeline.mjs <tee dir or files...> [--json]
// All times are ms since `claude` was spawned. Per model request (Claude Code may make several in one turn: one per
// tool round) it reports when the request's first event arrived and its input split into uncached, cache-written and
// cache-read tokens, which is what says whether provider prompt caching hit.
import {readdirSync, readFileSync, statSync} from 'node:fs';
import {join} from 'node:path';

const argOf = (args, flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };

export function timeline(rec) {
  const out = {at: rec.at, mode: rec.args.includes('--resume') ? 'resume' : rec.args.includes('--session-id') ? 'new' : 'stateless',
    model: argOf(rec.args, '--model'), systemChars: (argOf(rec.args, '--system-prompt') ?? '').length + (argOf(rec.args, '--append-system-prompt') ?? '').length,
    stdinBytes: rec.stdinBytes, requests: [], tools: [], closeMs: rec.closeMs, exit: rec.exit};
  const asked = new Map();
  let req;
  for (const {ms, line} of rec.lines) {
    let ev; try { ev = JSON.parse(line); } catch { continue; }
    if (ev.type === 'system' && ev.subtype === 'init') { out.initMs ??= ms; out.mcp = (ev.mcp_servers ?? []).map(s => `${s.name}:${s.status}`).join(','); out.toolCount = ev.tools?.length; }
    if (ev.type === 'stream_event') {
      const e = ev.event;
      if (e?.type === 'message_start') {
        const u = e.message?.usage ?? {};
        req = {startMs: ms, input: u.input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0};
        out.requests.push(req);
      }
      if (e?.type === 'content_block_delta' && e.delta?.type === 'text_delta') { out.firstTextMs ??= ms; if (req) req.firstTextMs ??= ms; }
      if (e?.type === 'content_block_delta' && e.delta?.type === 'thinking_delta') out.firstThinkingMs ??= ms;
      if (e?.type === 'message_delta' && req) { req.output = e.usage?.output_tokens; req.endMs = ms; }
    }
    if (ev.type === 'assistant') for (const p of ev.message?.content ?? []) if (p?.type === 'tool_use') asked.set(p.id, {name: p.name, askedMs: ms});
    if (ev.type === 'user') for (const p of ev.message?.content ?? []) {
      const a = p?.type === 'tool_result' && asked.get(p.tool_use_id);
      if (a) out.tools.push({...a, doneMs: ms, tookMs: ms - a.askedMs, error: !!p.is_error});
    }
    if (ev.type === 'result') {
      const u = ev.usage ?? {};
      Object.assign(out, {resultMs: ms, durationMs: ev.duration_ms, apiMs: ev.duration_api_ms, numTurns: ev.num_turns, isError: ev.is_error,
        usage: {input: u.input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, output: u.output_tokens ?? 0},
        costUsd: ev.total_cost_usd});
    }
  }
  return out;
}

const files = process.argv.slice(2).filter(a => !a.startsWith('--')).flatMap(p => statSync(p).isDirectory()
  ? readdirSync(p).filter(f => f.endsWith('.json')).sort().map(f => join(p, f)) : [p]);
if (import.meta.url === `file://${process.argv[1]}`) {
  for (const f of files) {
    const t = timeline(JSON.parse(readFileSync(f, 'utf8')));
    if (process.argv.includes('--json')) { console.log(JSON.stringify({file: f, ...t})); continue; }
    const r = t.requests.map(q => `[${q.startMs}ms in=${q.input} w=${q.cacheWrite} r=${q.cacheRead}${q.output !== undefined ? ` out=${q.output}` : ''}]`).join(' ');
    const tools = t.tools.map(x => `${x.name.replace('mcp__board__', '')}=${x.tookMs}ms${x.error ? '!' : ''}`).join(' ');
    console.log(`${t.at} ${t.mode} ${t.model} sys=${t.systemChars}c init=${t.initMs}ms text=${t.firstTextMs}ms result=${t.resultMs}ms close=${t.closeMs}ms api=${t.apiMs}ms turns=${t.numTurns} ${r}${tools ? ` tools: ${tools}` : ''}`);
  }
}
