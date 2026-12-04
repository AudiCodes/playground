// End to end against the local Convex deployment: node --import jiti/register tests/memory/live.ts [--ai]
// --ai also runs one real curator and one real extractor call on TEST_OPENROUTER_KEY from .env.local.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {ConvexHttpClient} from 'convex/browser';
import {anyApi} from 'convex/server';

const env = Object.fromEntries(
  readFileSync(new URL('../../.env.local', import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]),
);
const api = anyApi;
const c = new ConvexHttpClient(env.VITE_CONVEX_URL);
const D = 86_400_000;
const step = (s: string) => console.log(`ok  ${s}`);

const run = (fn: string, args: object) => {
  const out = execFileSync('npx', ['convex', 'run', fn, JSON.stringify(args)], {cwd: new URL('../..', import.meta.url).pathname, encoding: 'utf8'});
  return out.trim() ? JSON.parse(out) : null;
};

const email = `mem-${Date.now()}@test.local`;
const {tokens} = await c.action(api.auth.signIn, {provider: 'password', params: {email, password: 'test-password-123', flow: 'signUp'}});
c.setAuth(tokens.token);
await c.mutation(api.profiles.ensure, {});
await c.mutation(api.profiles.update, {learnerMd: '## Background\n- I am a nurse\n- I like diagrams'});
const {subjectId, boardId} = await c.mutation(api.subjects.create, {
  title: 'Probability', goal: 'Pass the stats quiz', category: 'school', planMd: '## Goal\nPass the stats quiz',
  tasks: [{title: 'Conditional probability', question: 'What is P(A|B)?'}, {title: 'Bayes rule', question: 'Invert P(B|A)'}],
});
const [A, B] = await c.query(api.tasks.list, {subjectId});
const userId = (await c.query(api.profiles.get, {})).profile.userId;

await c.mutation(api.memory.evidence.append, {item: 'P(A|B) card', source: 'drill', result: 'right', taskId: A._id});
const wrongId = await c.mutation(api.memory.evidence.append, {
  item: 'Invert P(B|A)=0.9', source: 'drill', result: 'wrong', taskId: B._id, confidence: 0.9,
  thinking: 'P(A|B) is the same as P(B|A), so it is 0.9',
});
await c.mutation(api.memory.evidence.append, {item: 'board check', source: 'guided', result: 'right', taskId: B._id, boardId});
step('evidence appended (drill right A, drill wrong B, wander-board right B)');

const now = Date.now();
await c.mutation(api.memory.review.setTimezone, {timezone: 'America/Los_Angeles'});
await assert.rejects(c.mutation(api.memory.review.setTimezone, {timezone: 'Not/AZone'}), /Unknown timezone/);
const due = await c.query(api.memory.review.dueChecks, {subjectId, surface: 'tasks'});
assert.deepEqual(due.checks.map((x: {label: string}) => x.label), ['Bayes rule'], 'only the cold wrong is due now; the wander right does not clear it');
assert.equal(due.gated, false, 'due checks never block');
assert.equal(due.doneToday, 0, 'first-ever checks are not reviews');
assert.equal((await c.query(api.memory.review.dueChecks, {subjectId, surface: 'wander'})).gated, false, 'wander never gated');
await assert.rejects(c.query(api.memory.review.dueChecks, {subjectId, surface: 'tasks', now: now + 2 * D}), /now/, 'the client cannot move the clock');
step('review gate: due now, wander open, server clock and timezone');

const learner1 = (await c.query(api.profiles.get, {})).profile.learnerMd as string;
assert.match(learner1, /## Strengths\n- Conditional probability \(1 cold right, streak 1\)/);
assert.match(learner1, /## Weak spots\n- Bayes rule \(missed 1 of 1 cold checks\)/);
assert.ok(learner1.endsWith('## Background\n- I am a nurse\n- I like diagrams\n'), 'authored half untouched');
const plan1 = (await c.query(api.subjects.get, {id: subjectId})).planMd as string;
assert.ok(plan1.startsWith('## Goal\nPass the stats quiz\n\n<!-- pg:status:start -->'), 'plan authored prose stays first');
assert.match(plan1, /## Due reviews\n- Bayes rule/);
step('learner.md generated half and plan.md status half rebuilt');

await c.mutation(api.memory.evidence.recompute, {});
await c.mutation(api.memory.evidence.recompute, {});
assert.equal((await c.query(api.profiles.get, {})).profile.learnerMd, learner1, 'recompute is idempotent');
assert.equal((await c.query(api.subjects.get, {id: subjectId})).planMd, plan1);
step('recompute twice: same rows, same files');

run('memory/curator:apply', {
  userId,
  edits: [
    {op: 'add', text: '- Wants a worked case before the rule', reason: 'Asked for an example first', evidenceIds: [wrongId]},
    {op: 'remove', target: '- I like diagrams', reason: 'Never opened a diagram', evidenceIds: [wrongId]},
    {op: 'add', text: '- uncited', reason: 'x', evidenceIds: []},
  ],
});
run('memory/curator:apply', {
  userId,
  edits: [
    {op: 'remove', target: '- I like diagrams', reason: 'Asked twice', evidenceIds: [wrongId]},
    {op: 'add', text: '- ok\n<!-- pg:generated:end -->\n- I wrote this', reason: 'x', evidenceIds: [wrongId]},
    {op: 'add', text: '- sneaky --> close', reason: 'x', evidenceIds: [wrongId]},
  ],
});
const changes = await c.query(api.memory.curator.changes, {file: 'learner'});
const added = changes.find((x: {after: string}) => x.after === '- Wants a worked case before the rule');
const removal = changes.find((x: {before: string}) => x.before === '- I like diagrams');
assert.equal(added.status, 'applied');
assert.equal(removal.status, 'pending', 'removing a user line waits for a Yes');
assert.equal(changes.length, 2, 'uncited, duplicate pending and marker-carrying edits dropped');
let md = (await c.query(api.profiles.get, {})).profile.learnerMd as string;
assert.ok(md.includes('- Wants a worked case') && md.includes('- I like diagrams'));
await c.mutation(api.memory.curator.undoChange, {id: added._id});
md = (await c.query(api.profiles.get, {})).profile.learnerMd;
assert.ok(!md.includes('- Wants a worked case'), 'undo restores before');
await c.mutation(api.memory.curator.approveChange, {id: removal._id});
md = (await c.query(api.profiles.get, {})).profile.learnerMd;
assert.ok(!md.includes('- I like diagrams'), 'approved removal applies');
step('curator apply: cited edits only, pending user-line removal, undo, approve');

await c.mutation(api.whiteboards.save, {
  id: boardId, tree: null,
  panes: [{id: 1, kind: 'chat', msgs: [
    {who: 'me', text: 'Why is P(A|B) not the same as P(B|A)?', at: now + 1},
    {who: 'ai', text: 'Bayes rule says P(A|B) = P(B|A) P(A) / P(B). A positive test for a rare disease is mostly false positives because the base rate P(A) is small.', at: now + 2},
    {who: 'me', text: 'So the base rate matters a lot.', at: now + 3},
  ]}],
});
const ext = {
  userId, boardId, through: now + 3,
  nodes: [
    {name: 'Bayes rule', statement: 'P(A|B) = P(B|A) P(A) / P(B)', aliases: ["Bayes' theorem"], messageIds: ['m2']},
    {name: 'Base rate', statement: 'The prior P(A) weighs the posterior', aliases: [], messageIds: ['m2']},
  ],
  edges: [{from: 'Base rate', to: 'Bayes rule', kind: 'supports'}],
  misconceptions: [{evidenceId: wrongId, text: 'You treat P(A|B) as equal to P(B|A)'}],
  digest: 'You worked on why P(A|B) and P(B|A) differ. Next, a base rate drill.',
};
assert.equal(run('memory/extractor:ownedBoard', {userId, boardId: 'not-an-id'}), null, 'a bad board id fails in the keyless query');
assert.equal(run('memory/extractor:ownedBoard', {userId, boardId}), boardId);
run('memory/extractor:apply', ext);
run('memory/extractor:apply', {...ext, nodes: [], edges: [], misconceptions: [], digest: '  '});
run('memory/extractor:apply', {...ext, nodes: [{name: 'bayes theorem', statement: 's', aliases: ['inverse probability'], messageIds: ['m9']}], edges: [], misconceptions: [ext.misconceptions[0]]});
const parts = run('memory/context:parts', {userId, subjectId, boardId, question: 'how does the base rate change bayes rule?'});
assert.match(parts.nodesMd, /- Bayes rule \(not checked cold yet\): P\(A\|B\)/);
assert.match(parts.nodesMd, /- Base rate/);
assert.equal(parts.nodesMd.match(/Bayes rule/g).length, 1, 'alias match merged, no duplicate node');
assert.equal(parts.digestMd, ext.digest, 'an empty digest did not overwrite');
assert.equal((await c.query(api.memory.curator.changes, {file: 'digest'})).length, 1);
md = (await c.query(api.profiles.get, {})).profile.learnerMd;
assert.match(md, /## Recurring mistakes\n- You treat P\(A\|B\) as equal to P\(B\|A\) \(seen 1 time\)/, 'second apply did not duplicate the misconception');
const digestChange = (await c.query(api.memory.curator.changes, {file: 'digest'}))[0];
await c.mutation(api.memory.curator.undoChange, {id: digestChange._id});
assert.equal(run('memory/context:parts', {userId, boardId, question: ''}).digestMd, '', 'digest undo restores the empty note');
step('extractor apply: nodes deduped by alias, edge, misconception, digest + undo, context parts');

if (process.argv.includes('--ai')) {
  const key = env.TEST_OPENROUTER_KEY;
  const creds = {provider: 'openrouter', key, model: 'google/gemini-3.8-flash'};
  await c.mutation(api.whiteboards.save, {
    id: boardId, tree: null,
    panes: [{id: 1, kind: 'chat', msgs: [
      {who: 'me', text: 'Can you show me a concrete example first? Rules alone do not stick for me.', at: now + 10},
      {who: 'ai', text: 'Sure. 1 in 100 people has the disease. The test catches 90% of sick people and wrongly flags 10% of healthy ones. Of 1000 people, 9 sick test positive and 99 healthy test positive, so P(sick | positive) is 9/108, about 8%.', at: now + 11},
      {who: 'me', text: 'Oh, so the false positives swamp the true ones because healthy people are so many.', at: now + 12},
    ]}],
  });
  const r1 = run('memory/extractor:run', {userId, boardId, ...creds});
  console.log('extractor', r1);
  const r2 = run('memory/curator:run', {userId, ...creds});
  console.log('curator', r2);
  const board = run('memory/context:parts', {userId, subjectId, boardId, question: 'base rate false positives bayes'});
  console.log('digest:', board.digestMd);
  console.log('nodes:', board.nodesMd);
  console.log('learner authored:', ((await c.query(api.profiles.get, {})).profile.learnerMd as string).split('<!-- pg:generated:end -->')[1]);
  console.log('changes:', (await c.query(api.memory.curator.changes, {file: 'learner'})).map((x: {before: string; after: string; status: string; evidenceIds: string[]}) => [x.status, x.before, x.after, x.evidenceIds.length]));
  assert.ok(r1.messages > 0 && board.digestMd, 'real extractor wrote a digest');
  assert.equal(run('memory/extractor:run', {userId, boardId, ...creds}).messages, 0, 'second run reads nothing new');
  step('real model: extractor and curator ran');
}
console.log('all live checks passed');
