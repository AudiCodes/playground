#!/usr/bin/env node
// Perf harness: what one tutor turn's system prompt is made of, section by section, from a claude-tee.mjs recording.
// Each prompts/*.md found whole in it is its own section; the rest is cut at the fixed openings the rules are built
// from (local/claude-sessions.mjs boardSystem, prompts/chat.md). Tokens are chars / CHARS_PER_TOKEN, measured on
// 2026-11-30 by sending the main session's 31,396 char prompt alone (9,843 tokens: Haiku 5.5, which counted the
// same total as Sonnet 5.5 for the same turn within 1%); the tool list is reported from the recorded init event.
//   node scripts/perf/prompt-size.mjs <recording.json>... [--json]
import {readdirSync, readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

export const CHARS_PER_TOKEN = 31_396 / 9_843;
const here = dirname(fileURLToPath(import.meta.url)), prompts = join(here, '../../prompts');
const md = Object.fromEntries(readdirSync(prompts).filter(f => f.endsWith('.md')).map(f => [f.slice(0, -3), readFileSync(join(prompts, f), 'utf8').trim()]));
// openings of the parts that are filled in per turn, in the order they are written
const CUTS = [
  ['session rules (bridge)', s => 0],
  ['chat.md rules', s => s.indexOf('Begin your reply with a plan block')],
  ['learner.md', s => s.indexOf('What you know about this learner')],
  ['board: Map', s => s.search(/This whiteboard is (the learner's main session|a channel|a project)/)],
  ['board: own note', s => s.indexOf('What the learner wrote about this whiteboard')],
  ['board: steps', s => s.indexOf('The big steps recorded for this work')],
  ['board: panels', s => s.indexOf('Open on this whiteboard beside the chat right now')],
  ['board: hidden panels', s => s.indexOf('Hidden panels (on this whiteboard')],
  ['board: ideas', s => s.indexOf('Ideas saved from this whiteboard')],
  ['digest', s => s.indexOf('Where this whiteboard left off:')],
];

export function sections(system) {
  const found = [];
  for (const [name, text] of Object.entries(md)) {
    const at = text.length > 200 ? system.indexOf(text) : -1;
    if (at >= 0) found.push({name: `prompts/${name}.md`, from: at, to: at + text.length});
  }
  const cuts = CUTS.map(([name, f]) => ({name, at: f(system)})).filter(c => c.at >= 0).sort((a, b) => a.at - b.at);
  const out = [];
  cuts.forEach((c, i) => {
    const end = cuts[i + 1]?.at ?? system.length;
    let chars = end - c.at;
    for (const f of found) if (f.from >= c.at && f.to <= end) chars -= f.to - f.from;
    out.push({name: c.name, chars});
  });
  for (const f of found) out.push({name: f.name, chars: f.to - f.from});
  return out.map(s => ({...s, tokens: Math.round(s.chars / CHARS_PER_TOKEN)}));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const f of process.argv.slice(2).filter(a => !a.startsWith('--'))) {
    const rec = JSON.parse(readFileSync(f, 'utf8')), a = rec.args;
    const system = a[a.indexOf('--system-prompt') + 1] ?? '';
    const init = rec.lines.map(l => { try { return JSON.parse(l.line); } catch { return null; } }).find(e => e?.type === 'system' && e.subtype === 'init');
    const s = sections(system);
    if (process.argv.includes('--json')) { console.log(JSON.stringify({file: f, chars: system.length, tools: init?.tools, sections: s})); continue; }
    console.log(`\n${f}\n  total ${system.length} chars, ~${Math.round(system.length / CHARS_PER_TOKEN)} tokens; tools: ${init?.tools?.length ?? '?'}`);
    for (const x of s) console.log(`  ${x.name.padEnd(28)} ${String(x.chars).padStart(6)} chars ${String(x.tokens).padStart(6)} tok`);
  }
}
