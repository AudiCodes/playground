// How long each question of a kept test takes to be written, from the moment the test is made, on a running stack.
//   node scripts/perf/test-writes.mjs <api port> <site port> <email> <password file> <test to take again, or board:<whiteboard id>> [page|all]
// page: the requests the test page sent before the polish round (seats 0, then 1, then 2-4, one request at a time).
// all: one request for every seat, as the page sends now.
// It makes a real test (a retake of the one named) on that account and leaves it unstarted.
import {ConvexHttpClient} from 'convex/browser';
import {readFileSync} from 'node:fs';
import {api} from '../../convex/_generated/api.js';

const [api_, site, email, pwFile, again, mode = 'all'] = process.argv.slice(2);
const c = new ConvexHttpClient(`http://127.0.0.1:${api_}`);
const r = await c.action(api.auth.signIn, {provider: 'password', params: {email, password: readFileSync(pwFile, 'utf8').trim(), flow: 'signIn'}});
const token = r.tokens.token;
c.setAuth(token);
const made = await c.mutation(api.madeTests.make, again.startsWith('board:') ? {boardId: again.slice(6)} : {again});
if (!('id' in made)) { console.log('no test:', made.empty); process.exit(1); }
const t0 = Date.now(), t = await c.query(api.madeTests.get, {id: made.id});
const spares = t.spares.map(({idea, form, format}) => ({idea, form, format}));
const post = body => fetch(`http://127.0.0.1:${site}/check/write`, {method: 'POST', body: JSON.stringify(body),
  headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'x-pg-provider': 'claude', 'x-pg-key': 'local', 'x-pg-model': ''}}).then(x => x.json());
const seen = {};
const poll = setInterval(async () => {
  for (const i of await c.query(api.checks.run, {run: t.run}).catch(() => [])) if (seen[i.seat] === undefined) seen[i.seat] = {s: (Date.now() - t0) / 1000, state: i.state ?? (i.stem ? 'ready' : '?')};
}, 200);
const seatsOf = ks => ks.map(k => ({seat: k, ...t.seats[k]}));
if (mode === 'page') {
  for (const [ks, sp] of [[[0], spares.slice(0, 1)], [[1], spares.slice(1, 2)], [[2, 3, 4].filter(k => k < t.seats.length), spares.slice(2, 4)]])
    console.log(JSON.stringify(await post({boardId: t.writeOn, run: t.run, source: 'check', seats: seatsOf(ks), ...(sp.length && {spares: sp})})));
} else console.log(JSON.stringify(await post({boardId: t.writeOn, run: t.run, source: 'check', seats: seatsOf(t.seats.map((_, k) => k)), spares})));
await new Promise(go => setTimeout(go, 800));
clearInterval(poll);
const after = await c.query(api.madeTests.get, {id: made.id});
console.log(`mode ${mode}, test ${made.id}, ${t.seats.length} seats, ${t.spares.length} spares, unwritten after: ${after.unwritten.length}`);
for (let k = 0; k < t.seats.length; k++) console.log(`seat ${k}: ${seen[k] ? `${seen[k].s.toFixed(1)} s ${seen[k].state}` : 'never'}`);
