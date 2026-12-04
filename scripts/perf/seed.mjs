#!/usr/bin/env node
// Makes the whiteboards the perf scripts measure, on a throwaway local backend: for each size, a new whiteboard with a
// chat panel (made through the UI, so it is exactly what the app makes) and that many messages imported into the chat,
// alternating learner and tutor, the tutor's in markdown with maths. Writes {short, long} board ids (and the heading of each one's last tutor message) to <profile>/boards.json.
// Needs CONVEX_SELF_HOSTED_URL and CONVEX_SELF_HOSTED_ADMIN_KEY for the throwaway backend in the environment.
// Usage: node scripts/perf/seed.mjs --profile <dir> [--boards short=12,long=300]   (adds to boards.json)
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {open} from './cdp.mjs';
import {ensureSignedIn, seedBoard} from './app.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const profile = arg('--profile');
if (!profile || !process.env.CONVEX_SELF_HOSTED_URL?.startsWith('http://127.0.0.1:')) { console.error('needs --profile and a local CONVEX_SELF_HOSTED_URL'); process.exit(2); }
const sizes = Object.fromEntries(arg('--boards', 'short=12,long=300').split(',').map(x => x.split('=')).map(([k, n]) => [k, Number(n)]));
const p = await open({profile});
const file = join(profile, 'boards.json');
const out = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
try {
  await ensureSignedIn(p);
  for (const [name, n] of Object.entries(sizes)) {
    const {boardId, last} = await seedBoard(p, name, n);
    out[name] = boardId;
    out[`${name}Last`] = last;
    console.log(`${name}: board ${boardId}, ${n} messages`);
  }
} finally { await p.close(); }
writeFileSync(file, JSON.stringify(out));
