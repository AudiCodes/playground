#!/usr/bin/env node
// Perf harness: a stand-in for `claude -p` that costs no model call. With PERF_REPLAY=<claude-tee recording> it writes
// that call's stdout again, at its recorded pace times PERF_REPLAY_SPEED (1 = as recorded, 0 = all at once); without one
// it writes a short made-up answer in the same stream-json shape. Either way it reads all of stdin first, as claude does.
//   CLAUDE_BIN=scripts/perf/fake-claude.mjs node local/claude-bridge.mjs
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';

const speed = Number(process.env.PERF_REPLAY_SPEED ?? 1);
const sid = (() => { const a = process.argv, i = a.indexOf('--session-id'), j = a.indexOf('--resume'); return i >= 0 ? a[i + 1] : j >= 0 ? a[j + 1] : randomUUID(); })();
// the memory prompts ask for JSON by these keys (prompts/memory-*.md): each gets a valid answer that changes nothing
const answerTo = prompt => prompt.includes('"misconceptions":') ? '{"misconceptions": []}' : prompt.includes('"edits":') ? '{"edits": []}'
  : prompt.includes('"nodes":') ? '{"nodes": [], "edges": []}' : '<plan>\nAnswering it\n- say it\n</plan>\nThis is a made-up answer from the perf harness, written in a few pieces so the stream has deltas.';
let stdin = '';
const made = () => {
  const ev = (o, ms) => ({ms, line: JSON.stringify(o)});
  const words = answerTo(stdin).match(/.{1,12}/gs);
  return [ev({type: 'system', subtype: 'init', session_id: sid, apiKeySource: 'none', tools: [], mcp_servers: []}, 0),
    ev({type: 'stream_event', event: {type: 'message_start', message: {usage: {input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 0}}}}, 0),
    ...words.map(w => ev({type: 'stream_event', event: {type: 'content_block_delta', delta: {type: 'text_delta', text: w}}}, 0)),
    ev({type: 'result', subtype: 'success', is_error: false, session_id: sid, result: words.join(''), num_turns: 1, duration_ms: 0, duration_api_ms: 0, usage: {input_tokens: 10, output_tokens: 30}}, 0)];
};
process.stdin.setEncoding('utf8');
process.stdin.on('data', d => { stdin += d; });
process.stdin.on('end', async () => {
  const lines = process.env.PERF_REPLAY ? JSON.parse(readFileSync(process.env.PERF_REPLAY, 'utf8')).lines : made();
  const t0 = performance.now();
  for (const {ms, line} of lines) {
    const wait = ms * speed - (performance.now() - t0);
    if (wait > 1) await new Promise(r => setTimeout(r, wait));
    // a recorded result names the recorded session; the bridge must see this call's own
    process.stdout.write(`${line.replace(/"session_id":"[^"]*"/g, `"session_id":"${sid}"`)}\n`);
  }
  process.exitCode = 0;
});
