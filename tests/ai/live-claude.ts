// Against the local Convex deployment with local/claude-bridge.mjs running: node --import jiti/register tests/ai/live-claude.ts
// The Claude-subscription provider end to end: a streamed chat answer is stored, the fast model names a chat, and a plan
// (a JSON answer) parses. The browser's placeholder key is all that is sent; the server swaps in the bridge token.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ConvexHttpClient} from 'convex/browser';
import {anyApi as api} from 'convex/server';
import {LOCAL_KEY, PROVIDERS} from '../../convex/ai/models';

const env = Object.fromEntries(readFileSync(new URL('../../.env.local', import.meta.url), 'utf8').split('\n')
  .filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
const c = new ConvexHttpClient(env.VITE_CONVEX_URL);
const {tokens} = await c.action(api.auth.signIn, {provider: 'password', params: {email: `claude-${Date.now()}@test.local`, password: 'correct-horse-9', flow: 'signUp'}});
c.setAuth(tokens.token);
await c.mutation(api.profiles.ensure, {});
const {boardId} = await c.mutation(api.subjects.create, {title: 'Robot data', goal: 'Tell egocentric from teleoperation data', category: 'school', planMd: '', tasks: [{title: 'One', question: 'Q'}]});
await c.mutation(api.whiteboards.save, {id: boardId, tree: 1, panes: [{id: 1, kind: 'chat'}]});
const [panel] = await c.query(api.panels.list, {boardId});
assert.ok(panel, 'the subject board has a chat panel');

const post = (path: string, body: unknown, model?: string) => fetch(`${env.VITE_CONVEX_SITE_URL}${path}`, {
  method: 'POST', body: JSON.stringify(body),
  headers: {'Content-Type': 'application/json', Authorization: `Bearer ${tokens.token}`, 'x-pg-provider': 'claude', 'x-pg-key': LOCAL_KEY, ...(model && {'x-pg-model': model})},
});

let t0 = Date.now();
const res = await post('/ai/chat', {panelId: panel._id, msgs: [{who: 'me', text: 'My robot has a two-finger gripper.'}, {who: 'ai', text: 'Noted.'}, {who: 'me', text: 'In one sentence: how many fingers does my robot have, and what is teleoperation?'}]});
assert.equal(res.status, 200, await res.clone().text());
const lines = (await res.text()).trim().split('\n').map(l => JSON.parse(l));
const answer = lines.filter(l => l.delta).map(l => l.delta).join('');
const done = lines.find(l => l.done);
assert.ok(lines.filter(l => l.delta).length > 1, 'the answer streams in pieces');
assert.match(answer, /two|2/i, 'the earlier turn reached the model');
assert.ok(done?.id, `the answer is stored: ${JSON.stringify(lines.at(-1))}`);
console.log(`chat   ${Date.now() - t0} ms, ${lines.filter(l => l.delta).length} pieces: ${answer.replace(/<plan>[\s\S]*?<\/plan>\s*/, '').slice(0, 160)}`);

t0 = Date.now();
const title = await post('/ai/title', {text: 'What is the difference between egocentric video and teleoperation data for robots?'});
assert.equal(title.status, 200, await title.clone().text());
console.log(`title  ${Date.now() - t0} ms (${PROVIDERS.claude.fast}): ${(await title.json()).title}`);

t0 = Date.now();
const plan = await post('/ai/plan', {goal: 'Understand egocentric versus teleoperation robot training data', prereqs: []});
assert.equal(plan.status, 200, await plan.clone().text());
const p = (await plan.json()).plan;
assert.ok(p.tasks.length >= 1 && p.title);
console.log(`plan   ${Date.now() - t0} ms: "${p.title}", ${p.tasks.length} tasks, gate ${p.gate}`);

// title runs on the provider's fast model whatever the header says, so the picked model is checked on context
const bad = await post('/ai/context', {goal: 'x'}, 'gpt-6-luna');
assert.equal(bad.status, 404, 'a model the bridge does not serve is refused');
console.log('ok');
