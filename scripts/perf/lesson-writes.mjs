// How long a lesson takes to be written on a running stack: its points, then each point's questions, from the request.
//   node scripts/perf/lesson-writes.mjs <api port> <site port> <email> <password file> <whiteboard id> [idea name]
// With no idea name it is a lesson on the whole source. It makes a real lesson on that account.
import {ConvexHttpClient} from 'convex/browser';
import {readFileSync} from 'node:fs';
import {api} from '../../convex/_generated/api.js';

const [port, site, email, pwFile, boardId, idea] = process.argv.slice(2);
const c = new ConvexHttpClient(`http://127.0.0.1:${port}`);
const r = await c.action(api.auth.signIn, {provider: 'password', params: {email, password: readFileSync(pwFile, 'utf8').trim(), flow: 'signIn'}});
const token = r.tokens.token;
c.setAuth(token);
const {id} = await c.mutation(api.lessons.start, {boardId, scope: idea ? {kind: 'idea', idea} : {kind: 'material'}});
const t0 = Date.now(), seen = {};
// (a lesson written again keeps its old points until the new ones are stored: those are not counted)
const old = JSON.stringify((await c.query(api.lessons.get, {id}).catch(() => null))?.points ?? []);
const poll = setInterval(async () => {
  const l = await c.query(api.lessons.get, {id}).catch(() => null);
  if (!l || (old !== '[]' && JSON.stringify(l.points.map(p => ({...p, questions: []}))) === JSON.stringify(JSON.parse(old).map(p => ({...p, questions: []}))))) return;
  const s = ((Date.now() - t0) / 1000).toFixed(1);
  if (l.points.length && !seen.points) seen.points = `${s} s (${l.points.length} points)`;
  l.points.forEach((p, k) => { if ((p.written || p.questions.length) && !seen[k]) seen[k] = `${s} s (${p.questions.length} questions)`; });
  if (l.state === 'ready' && !seen.ready) seen.ready = `${s} s`;
}, 200);
const res = await fetch(`http://127.0.0.1:${site}/lesson/write`, {method: 'POST', body: JSON.stringify({id}),
  headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'x-pg-provider': 'claude', 'x-pg-key': 'local', 'x-pg-model': ''}}).then(x => x.json());
await new Promise(go => setTimeout(go, 800));
clearInterval(poll);
console.log(JSON.stringify(res));
console.log(`lesson ${id}: points at ${seen.points}`);
for (const k of Object.keys(seen).filter(k => /^\d+$/.test(k))) console.log(`point ${+k + 1} questions at ${seen[k]}`);
console.log(`ready at ${seen.ready}`);
