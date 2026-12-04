// Makes a kept test on a running stack and prints its id, writing no question, so the page that opens it does the writing.
//   node scripts/perf/make-test.mjs <api port> <email> <password file> <test to take again, or board:<whiteboard id>>
import {ConvexHttpClient} from 'convex/browser';
import {readFileSync} from 'node:fs';
import {api} from '../../convex/_generated/api.js';

const [port, email, pwFile, from] = process.argv.slice(2);
const c = new ConvexHttpClient(`http://127.0.0.1:${port}`);
const r = await c.action(api.auth.signIn, {provider: 'password', params: {email, password: readFileSync(pwFile, 'utf8').trim(), flow: 'signIn'}});
c.setAuth(r.tokens.token);
const made = await c.mutation(api.madeTests.make, from.startsWith('board:') ? {boardId: from.slice(6)} : {again: from});
console.log('id' in made ? made.id : `no test: ${made.empty}`);
