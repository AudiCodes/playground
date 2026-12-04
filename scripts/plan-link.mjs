#!/usr/bin/env node
// Turn a plan (a markdown file, or stdin) into a link that opens Playground with a new whiteboard holding it as its Context note.
//   node scripts/plan-link.mjs plan.md                 local Playground (http://localhost:5173)
//   node scripts/plan-link.mjs plan.md --prod          useplayground.app
//   node scripts/plan-link.mjs plan.md --title "..."   name the whiteboard (default: the first heading)
//   cat plan.md | node scripts/plan-link.mjs - --open  read stdin, then open the link in the default browser
//   node scripts/plan-link.mjs plan.md --session <id>  local only: the whiteboard's chat continues that Claude Code session
// The plan rides after the # of the link, so it never reaches a server; the app shows it for review before saving.
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

const args = process.argv.slice(2);
const flag = n => { const i = args.indexOf(n); if (i < 0) return undefined; return args.splice(i, 2)[1]; };
const has = n => { const i = args.indexOf(n); if (i < 0) return false; args.splice(i, 1); return true; };
const title = flag('--title'), site = flag('--site'), session = flag('--session'), prod = has('--prod'), open = has('--open');
const file = args[0];
if (!file) { console.error('usage: node scripts/plan-link.mjs <plan.md | -> [--title T] [--prod | --site URL] [--open]'); process.exit(1); }
const MAX = 6000;
let md = readFileSync(file === '-' ? 0 : file, 'utf8').replace(/\r\n/g, '\n').trim();
if (!md) { console.error('The plan is empty.'); process.exit(1); }
if (md.length > MAX) { console.error(`The plan is ${md.length} characters; a Context note holds ${MAX}. The link carries the first ${MAX}.`); md = md.slice(0, MAX); }
const first = md.split('\n').map(l => l.trim()).find(Boolean) ?? 'Plan';
const name = (title ?? first.replace(/^#+\s*/, '').replace(/[*_`]/g, '')).trim().slice(0, 60);
if (session && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(session)) { console.error('--session takes a Claude Code session id (a UUID).'); process.exit(1); }
const b64 = Buffer.from(JSON.stringify({title: name, md, ...(session && {session})}), 'utf8').toString('base64url');
const url = `${site ?? (prod ? 'https://useplayground.app' : 'http://localhost:5173')}/#plan=${b64}`;
console.log(url);
if (open) execFileSync('open', [url]);
