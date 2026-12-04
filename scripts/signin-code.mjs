#!/usr/bin/env node
// A one-time code that signs you in to your local Playground account (convex/localSignIn.ts). Local backend only.
//   npm run local:signin-code                 the account the desktop app remembers as its owner
//   npm run local:signin-code -- you@x.test   a named account
// The code is printed here and copied to the clipboard. It lasts five minutes and works once. Type it on the sign-in
// page under "Sign in with a code from this Mac".
import {execFileSync, spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const named = process.argv[2];
let who;
if (named) who = named.includes('@') ? {email: named} : {userId: named};
else {
  try { who = {userId: JSON.parse(readFileSync(join(homedir(), '.playground-local', 'desktop-owner.json'), 'utf8')).userId}; }
  catch { console.error('No remembered account. Name one: npm run local:signin-code -- you@playground.test'); process.exit(1); }
}
let out;
try { out = execFileSync(join(repo, 'node_modules/.bin/convex'), ['run', 'localSignIn:mint', JSON.stringify(who)], {cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}); }
catch (e) { console.error(String(e.stderr || e.message).trim().split('\n').slice(-3).join('\n')); process.exit(1); }
const got = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1));
const copied = spawnSync('pbcopy', {input: got.code}).status === 0;
console.log(`\n  ${got.code}\n\nFor ${got.for}. Lasts ${got.minutes} minutes, works once.${copied ? ' Copied to the clipboard.' : ''}\nType it on the Playground sign-in page under "Sign in with a code from this Mac".\n`);
