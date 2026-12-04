#!/usr/bin/env node
// Perf harness: fills an EMPTY throwaway Convex backend with one learner's worth of data, sized like a heavy user:
// 30 whiteboards (one main session with a 12 line Map and 5 channels), 300 panels, 2000 messages, 500 ideas with
// mastery, evidence, edges and fields. It imports table by table (`npx convex import --append`) and reads the new ids
// back by a unique field, so no seeding function has to be deployed (channels are opened through the app's own mutation). Writes the ids it made to <out>/seed.json.
//   CONVEX_SELF_HOSTED_URL=... CONVEX_SELF_HOSTED_ADMIN_KEY=... node scripts/perf/seed.mjs <out dir> <jwt.key>
// Never point it at a real deployment: it refuses one whose users table is not empty.
import {execFileSync} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {token} from './turn.mjs';

const [out, keyFile] = process.argv.slice(2);
if (!out || !keyFile || !/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.CONVEX_SELF_HOSTED_URL ?? '')) throw new Error('usage: CONVEX_SELF_HOSTED_URL=http://127.0.0.1:<port> ... seed.mjs <out dir> <the deployment\'s jwt.key>');
mkdirSync(out, {recursive: true});
const cx = (...a) => execFileSync('npx', ['convex', ...a], {encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe']});
const rows = t => cx('data', t, '--limit', '8000', '--format', 'jsonl').split('\n').filter(l => l.startsWith('{')).map(l => JSON.parse(l));
const put = (table, docs) => {
  const f = join(out, `${table}.jsonl`);
  writeFileSync(f, docs.map(d => JSON.stringify(d)).join('\n') + '\n');
  cx('import', '--table', table, '--append', '-y', f);
  return rows(table);
};
if (rows('users').length) throw new Error('This backend already has users: seed only an empty throwaway one.');

const N = {boards: 30, panelsPer: 10, messages: 2000, nodes: 500, mastery: 300, evidence: 400, edges: 600, fields: 12, channels: 5};
let r = 1;
const rand = () => (r = (r * 16807) % 2147483647) / 2147483647;  // the same data every run
const pick = a => a[Math.floor(rand() * a.length)];
const words = 'model world data learning policy reward value state action latent video robot planning memory attention token loss gradient transformer encoder decoder simulation physics dynamics prediction control agent environment benchmark scale compute'.split(' ');
const sentence = n => Array.from({length: n}, () => pick(words)).join(' ');
const now = Date.parse('2026-11-30T00:00:00Z');

const [user] = put('users', [{name: 'Perf Learner', email: 'perf@example.invalid'}]);
const userId = user._id;
// the session the harness's tokens name (lib.ts `me` reads it)
const [session] = put('authSessions', [{userId, expirationTime: now + 365 * 864e5}]);
put('profiles', [{userId, name: 'Perf Learner', mode: 'work', createdAt: now - 9e9, onboarding: {step: 9, done: true},
  learnerMd: `# Learner\n\n<!-- generated -->\n${Array.from({length: 30}, (_, i) => `- ${sentence(14)} (${i})`).join('\n')}\n<!-- /generated -->\n`}]);
const fields = put('fields', Array.from({length: N.fields}, (_, i) => ({userId, name: `Field ${i} ${pick(words)}`})));

const own = put('whiteboards', Array.from({length: N.boards - N.channels}, (_, i) => ({userId, title: `Board ${String(i).padStart(2, '0')}`, kind: i % 3 ? 'wander' : 'guided',
  archived: false, layout: {}, digestMd: `Left off at ${sentence(25)}.`, createdAt: now - (N.boards - i) * 864e5, updatedAt: now - i * 36e5, category: 'work',
  contextMd: i % 2 ? `I want to ${sentence(20)}.` : undefined}))).sort((a, b) => a.title.localeCompare(b.title));
// Board 00 is the main session: its Map is imported, then its channels are opened from the Map the way the app does
// (maps.openChannel, signed as this learner), which makes the group it heads
const mapNodes = Array.from({length: 12}, (_, i) => ({id: `n${i + 1}`, text: `Line ${i + 1}: ${sentence(5)}`, state: i < 4 ? 'done' : 'open',
  ...(i % 3 === 0 && {url: `https://arxiv.org/abs/2401.0${i}`}), ...(i < 4 && {verdict: sentence(8)})}));
put('maps', [{userId, boardId: own[0]._id, map: {goal: 'Understand world models well enough to judge a startup', nodes: mapNodes, log: 'Read the survey, next the JEPA paper', seq: 12, at: now}}]);
const jwt = token(readFileSync(keyFile, 'utf8'), userId, process.env.PERF_SITE ?? 'http://127.0.0.1:3532', session._id);
const channelIds = [];
for (let i = 1; i <= N.channels; i++) {
  const r = await fetch(`${process.env.CONVEX_SELF_HOSTED_URL}/api/mutation`, {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: `Bearer ${jwt}`},
    body: JSON.stringify({path: 'maps:openChannel', args: {boardId: own[0]._id, nodeId: `n${i + 1}`}, format: 'json'})}).then(r => r.json());
  if (r.status !== 'success') throw new Error(`maps:openChannel: ${r.errorMessage}`);
  channelIds.push(r.value.id);
}
const all = rows('whiteboards'), boards = [all.find(b => b._id === own[0]._id), ...channelIds.map(id => all.find(b => b._id === id)), ...own.slice(1)];
const chapters = Array.from({length: 18}, (_, i) => ({t: i * 240, title: `Chapter ${i}: ${sentence(4)}`}));
let order = 0;
const panelDocs = boards.flatMap((b, bi) => Array.from({length: N.panelsPer}, (_, k) => {
  const type = ['chat', 'chat', 'youtube', 'doc', 'sketch', 'reading', 'chat', 'youtube', 'doc', 'sketch'][k];
  const state = {key: k + 1, ...(type === 'youtube' && {src: `vid${String(bi).padStart(3, '0')}${k}xx`.slice(0, 11), title: `Talk ${bi}.${k} ${sentence(5)}`, at: 120, chapters, now: 600 + k, spent: 300}),
    ...(type === 'doc' && {src: `https://arxiv.org/pdf/2401.0${bi}${k}`, title: `Paper ${bi}.${k} ${sentence(6)}`, now: 3, spent: 200}),
    // highlights: a note on some papers and chats (the Notes page lists them), and a bare highlight with no note on others
    ...((type === 'doc' && bi % 3 === 0) || (type === 'chat' && k === 0 && bi % 5 === 0) ? {marks: [{id: `m${bi}${k}`, on: 'p1', quote: sentence(8), note: sentence(10), at: now - bi * 1e5}, {id: `b${bi}${k}`, on: 'p2', quote: sentence(5), note: '', at: now}]} : {}),
    ...(type === 'sketch' && {typed: [{id: 't1', text: sentence(8)}, {id: 't2', text: sentence(6)}]}),
    ...(type === 'reading' && {reading: {topic: sentence(3), papers: Array.from({length: 8}, (_, j) => ({title: `Reading ${j} ${sentence(7)}`, arxivId: `2501.0${j}${bi}`, authors: ['A. Author'], published: '2025-01-01', summary: sentence(40)})),
      videos: Array.from({length: 4}, (_, j) => ({title: `Video ${j} ${sentence(5)}`, id: `v${bi}${j}yyyyyyyyy`.slice(0, 11), channel: 'A channel'}))}})};
  return {userId, boardId: b._id, type, state, order: order++};
}));
const panels = put('panels', panelDocs);
const chats = panels.filter(p => p.type === 'chat');
put('messages', Array.from({length: N.messages}, (_, i) => {
  const p = chats[i % chats.length], me = i % 2 === 0;
  return {userId, panelId: p._id, who: me ? 'me' : 'ai', at: now - (N.messages - i) * 6e4, text: me ? sentence(20) : `<plan>\nExplaining it\n- step\n</plan>\n${sentence(140)}`};
}));
// a test made on one whiteboard: a subject with 10 lessons, which 60 of the ideas are tagged with (drill answers go to it)
const [subject] = put('subjects', [{userId, title: 'Test on world models', goal: 'Remember world models.', category: 'work', archived: false, planMd: '', build: {state: 'ready', done: 10, total: 10}, createdAt: now, forBoard: own[1]._id}]);
const tasks = put('tasks', Array.from({length: 10}, (_, i) => ({userId, subjectId: subject._id, order: i + 1, title: `Lesson ${i + 1} ${sentence(3)}`, question: sentence(12), atom: {}, state: i ? 'locked' : 'now'})));
const nodes = put('nodes', Array.from({length: N.nodes}, (_, i) => ({userId, name: `Idea ${i} ${pick(words)}`, statement: sentence(18), aliases: [sentence(2)],
  subjectIds: i < 60 ? [subject._id] : [], fieldIds: [fields[i % fields.length]._id], embedding: [],
  provenance: [{boardId: boards[i % boards.length]._id, messageIds: [], at: now - i * 1e6, ...(i % 3 === 0 && {said: ['x']})}]})));
put('mastery', Array.from({length: N.mastery}, (_, i) => ({userId, ...(i < 10 ? {taskId: tasks[i]._id} : {nodeId: nodes[i % nodes.length]._id}), coldRight: i % 4, coldWrong: i % 2, streak: i % 3, lastAt: now - i * 1e6, dueAt: now + i * 1e6})));
put('evidence', Array.from({length: N.evidence}, (_, i) => ({userId, nodeId: nodes[i % nodes.length]._id, ...(i % 4 === 0 && {subjectId: subject._id}), item: sentence(10), source: 'drill', weight: 1, result: i % 3 ? 'right' : 'wrong', confidence: i % 2 ? 0.9 : 0.4, thinking: sentence(8), at: now - i * 1e6})));
put('edges', Array.from({length: N.edges}, (_, i) => ({userId, from: nodes[i % nodes.length]._id, to: nodes[(i * 7 + 1) % nodes.length]._id, kind: i % 2 ? 'requires' : 'supports'})));
// a whiteboard just made (one empty chat), and a chat that makes a test with three gathered sources and a browser beside it
const extra = put('whiteboards', [{userId, title: 'Fresh', kind: 'wander', archived: false, layout: {}, digestMd: '', createdAt: now, updatedAt: now, category: 'work'},
  {userId, title: 'Test builder', kind: 'wander', archived: false, layout: {}, digestMd: '', createdAt: now, updatedAt: now, category: 'work', purpose: 'test'}]);
const fresh = extra.find(b => b.title === 'Fresh'), builder = extra.find(b => b.title === 'Test builder');
const more = put('panels', [{userId, boardId: fresh._id, type: 'chat', state: {key: 1}, order: order++}, {userId, boardId: builder._id, type: 'chat', state: {key: 1}, order: order++},
  {userId, boardId: builder._id, type: 'web', state: {key: 2, src: 'https://canvas.example.edu/courses/1'}, order: order++}]);
put('gathered', Array.from({length: 3}, (_, i) => ({userId, boardId: builder._id, kind: i ? 'material' : 'paper', title: `Source ${i} ${sentence(4)}`, text: sentence(900), words: 900, addedAt: now + i})));

const chatIn = b => (more.find(p => p.boardId === b._id && p.type === 'chat') ?? chats.find(p => p.boardId === b._id))._id;
const seed = {userId, sessionId: session._id, subject: subject._id, task: tasks[0]._id, boards: boards.map(b => b._id), main: boards[0]._id, channel: boards[1]._id, plain: boards[10]._id, fresh: fresh._id, builder: builder._id,
  chatOf: Object.fromEntries([...boards, fresh, builder].map(b => [b._id, chatIn(b)]))};
writeFileSync(join(out, 'seed.json'), JSON.stringify(seed, null, 1));
console.log(`seeded user ${userId}: ${boards.length} boards, ${panels.length} panels, ${N.messages} messages, ${nodes.length} nodes`);
