// Against the local Convex deployment, on TEST_OPENROUTER_KEY: node --import jiti/register tests/ai/live.ts
// 1. Stop: abort /ai/chat after the first chunk; the stored answer is the partial one, marked stopped.
// 2. Board paper: arXiv resolves a paper title or query to an abs link.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ConvexHttpClient} from 'convex/browser';
import {anyApi as api} from 'convex/server';
import {findPaper} from '../../convex/ai/core';

const env = Object.fromEntries(readFileSync(new URL('../../.env.local', import.meta.url), 'utf8').split('\n')
  .filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
const c = new ConvexHttpClient(env.VITE_CONVEX_URL);
const {tokens} = await c.action(api.auth.signIn, {provider: 'password', params: {email: `ai-${Date.now()}@test.local`, password: 'test-password-123', flow: 'signUp'}});
c.setAuth(tokens.token);
await c.mutation(api.profiles.ensure, {});
const {boardId} = await c.mutation(api.subjects.create, {title: 'Essays', goal: 'Write long', category: 'school', planMd: '', tasks: [{title: 'One', question: 'Q'}]});
await c.mutation(api.whiteboards.save, {id: boardId, tree: 1, panes: [{id: 1, kind: 'chat'}]});
const [panel] = await c.query(api.panels.list, {boardId});
assert.ok(panel, 'the subject board has a chat panel');

const t0 = Date.now();
const ctl = new AbortController();
const res = await fetch(`${env.VITE_CONVEX_SITE_URL}/ai/chat`, {
  method: 'POST', signal: ctl.signal,
  headers: {'Content-Type': 'application/json', Authorization: `Bearer ${tokens.token}`, 'x-pg-provider': 'openrouter', 'x-pg-key': env.TEST_OPENROUTER_KEY, 'x-pg-model': 'openai/gpt-4o-mini'},
  body: JSON.stringify({panelId: panel._id, msgs: [{who: 'me', text: 'Write a 2000 word essay on the history of probability. No headings.'}]}),
});
assert.equal(res.status, 200);
const first = new TextDecoder().decode((await res.body!.getReader().read()).value);
ctl.abort();
console.log(`first chunk after ${Date.now() - t0}ms: ${first.trim().slice(0, 80)}`);

let msgs: {who: string; text: string; meta?: {stopped?: boolean}}[] = [];
for (let i = 0; i < 40 && !msgs.some(m => m.who === 'ai'); i++) {
  await new Promise(r => setTimeout(r, 250));
  msgs = await c.query(api.messages.list, {panelId: panel._id});
}
await new Promise(r => setTimeout(r, 15_000));  // a server still generating would store a second, full answer by now
msgs = (await c.query(api.messages.list, {panelId: panel._id})).filter((m: {who: string}) => m.who === 'ai');
console.log(`stored ai messages after 15s: ${msgs.length}, ${msgs.map(m => `${m.text.length} chars, stopped=${m.meta?.stopped}`).join('; ')}`);
assert.equal(msgs.length, 1);
assert.equal(msgs[0].meta?.stopped, true);
assert.ok(msgs[0].text.length < 1500, 'only the streamed part is stored, not a 2000 word essay');
console.log('ok  Stop stores the partial answer, marked stopped');

for (const p of [{title: 'Attention Is All You Need', query: 'transformer self-attention'}, {title: 'a paper on diffusion models', query: 'denoising diffusion probabilistic models'}]) {
  const hit = await findPaper(p);
  console.log(`paper "${p.title}" -> ${JSON.stringify(hit)}`);
  assert.match(hit?.url ?? '', /^https:\/\/arxiv\.org\/abs\/\d{4}\.\d{4,5}$/);
  await new Promise(r => setTimeout(r, 3000));  // arXiv asks for one call per 3 seconds
}
console.log('ok  board papers resolve to arXiv links');

// 3. /yt/search: a durable per-user daily count in limits, 100 a day, then 429.
const admin = new ConvexHttpClient(env.VITE_CONVEX_URL);
(admin as unknown as {setAdminAuth: (k: string) => void}).setAdminAuth(JSON.parse(readFileSync(new URL('../../.convex/local/default/config.json', import.meta.url), 'utf8')).adminKey);
const userId = (await c.query(api.profiles.get, {})).profile.userId;
for (let i = 0; i < 99; i++) await admin.mutation('ai/store:countYtSearch' as never, {userId} as never);
const yt = () => fetch(`${env.VITE_CONVEX_SITE_URL}/yt/search`, {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: `Bearer ${tokens.token}`}, body: JSON.stringify({q: 'bayes theorem'})});
const r100 = await yt();
const hits = (await r100.json()).results;
console.log(`search 100: ${r100.status}, ${hits.length} results`);
assert.equal(r100.status, 200);
const r101 = await yt();
const body = await r101.json();
console.log(`search 101: ${r101.status} ${JSON.stringify(body)}`);
assert.equal(r101.status, 429);
console.log('ok  /yt/search stops at 100 a day per user');
