// Takes a lesson from the top to its end on a running stack, as a learner pressing Continue and the first choice would.
//   node scripts/perf/finish-lesson.mjs <api port> <email> <password file> <lesson id> [reset]
import {ConvexHttpClient} from 'convex/browser';
import {readFileSync} from 'node:fs';
import {api} from '../../convex/_generated/api.js';

const [port, email, pwFile, id, reset] = process.argv.slice(2);
const c = new ConvexHttpClient(`http://127.0.0.1:${port}`);
const r = await c.action(api.auth.signIn, {provider: 'password', params: {email, password: readFileSync(pwFile, 'utf8').trim(), flow: 'signIn'}});
c.setAuth(r.tokens.token);
let v = reset ? await c.mutation(api.lessons.act, {id, act: {t: 'reset'}}) : await c.query(api.lessons.get, {id});
for (let i = 0; i < 80 && v && !v.place?.done; i++) {
  const p = v.place, q = p.stage === 'ask' ? v.points[p.at]?.questions[p.asked] : undefined;
  if (process.env.DEBUG) console.log(JSON.stringify(p));
  v = await c.mutation(api.lessons.act, {id, act: q && !q.answer ? {t: 'pick', i: 0} : {t: p.stage === 'explain' ? 'another' : 'go'}});
}
console.log(v?.place?.done ? 'done' : 'not done', JSON.stringify(v?.points.map(p => p.title)));
