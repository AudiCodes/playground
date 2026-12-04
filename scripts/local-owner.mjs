#!/usr/bin/env node
// Says whose desktop app this is. The Playground app on this Mac keeps itself signed in to one account, its owner, and
// this is the only way that account is set: from the terminal, never by anything a page sends.
//   npm run local:owner -- you@playground.test    name the owner (by email or user id); it must exist on the local backend
//   npm run local:owner                            show who it is
//   npm run local:owner -- --clear                 forget it (the app then shows the sign-in page)
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const owners = createRequire(import.meta.url)('../desktop/lib/owner.js');
const FILE = join(homedir(), '.playground-local', 'desktop-owner.json');
const named = process.argv[2];

if (!named) { const id = owners.readOwner(FILE); console.log(id ? `The app's owner is user ${id}.` : 'No owner is set. Name one: npm run local:owner -- you@playground.test'); process.exit(0); }
if (named === '--clear') { owners.clearOwner(FILE); console.log('Owner forgotten. The app will show the sign-in page.'); process.exit(0); }

let out;
try { out = execFileSync(join(repo, 'node_modules/.bin/convex'), ['run', 'localSignIn:whoFor', JSON.stringify(named.includes('@') ? {email: named} : {userId: named})], {cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}); }
catch (e) { console.error(String(e.stderr || e.message).trim().split('\n').slice(-3).join('\n')); process.exit(1); }
let who = null;
try { who = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)); } catch { /* "null": no such account */ }
if (!who?.userId || !owners.writeOwner(FILE, who.userId)) { console.error('No such account on the local backend.'); process.exit(1); }
console.log(`The app's owner is now ${who.label}. It signs itself in to that account the next time it opens or reloads.`);
