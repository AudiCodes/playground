import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, readFileSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {BRIEF_KEEP_MS, boardSystem, briefSystem, createSessions, parseModel, sessionSystem} from './claude-sessions.mjs';

const A = '13ba121d-64a3-42e1-938c-49edd9038a83', F = '775427e4-57ed-48bf-a461-5bc006289d80';
function world() {
  const root = mkdtempSync(join(tmpdir(), 'pg-sess-')), projects = join(root, 'projects'), cwd = join(root, 'home');
  mkdirSync(join(projects, '-home'), {recursive: true}); mkdirSync(cwd);
  const body = (title, pad) => [JSON.stringify({type: 'mode', sessionId: 'x'}), JSON.stringify({type: 'attachment', attachment: {snapshot: {workingDirectory: cwd}}}),
    JSON.stringify({type: 'user', message: {role: 'user', content: 'p'.repeat(pad)}}), JSON.stringify({type: 'ai-title', aiTitle: 'Old title'}), JSON.stringify({type: 'ai-title', aiTitle: title})].join('\n');
  const put = (id, title, pad = 30_000) => writeFileSync(join(projects, '-home', `${id}.jsonl`), body(title, pad));
  return {s: createSessions({projects, store: join(root, 'store', 'board-sessions.json')}), put, cwd, projects, store: join(root, 'store', 'board-sessions.json')};
}

test('a model id with a board and a session splits; a plain one passes; a bad one throws', () => {
  assert.deepEqual(parseModel('claude-opus-5-5'), {model: 'claude-opus-5-5'});
  assert.deepEqual(parseModel(`claude-opus-5-5?board=ms748wpke030kn21sbsv4fq97n8hyn5h&panel=panel0000001&from=${A}`), {model: 'claude-opus-5-5', board: 'ms748wpke030kn21sbsv4fq97n8hyn5h', panel: 'panel0000001', from: A});
  assert.throws(() => parseModel(`claude-opus-5-5?board=ms748wpke030kn21&from=${A}`));  // no panel
  assert.throws(() => parseModel(`claude-opus-5-5?board=board0000001&panel=panel0000001&from=${A}&from=${A}`));  // a second pair smuggled in
  assert.throws(() => parseModel('claude-opus-5-5?board=ms748wpke030kn21&panel=panel0000001&from=../../etc'));
  assert.throws(() => parseModel(`claude-opus-5-5?board=--resume&panel=panel0000001&from=${A}`));
});

const K = 'board0000001.panel0000001';
const req = from => ({model: 'claude-opus-5-5', board: 'board0000001', panel: 'panel0000001', from});

test('the first turn forks the named session under a new id in its own folder; the next turn resumes the fork', () => {
  const {s, put, cwd} = world(); put(A, 'Hardware AI real-world data bottleneck');
  const one = s.plan(req(A), 'RULES', 'low', 1);
  assert.equal(one.first, true); assert.equal(one.cwd, cwd); assert.equal(one.key, K);
  assert.deepEqual(one.args.slice(0, 7), ['-p', '--model', 'claude-opus-5-5', '--resume', A, '--fork-session', '--session-id']);
  const fork = one.args[7];
  assert.match(fork, /^[0-9a-f-]{36}$/); assert.notEqual(fork, A);
  assert.ok(!one.args.includes('--no-session-persistence'));
  assert.equal(one.args[one.args.indexOf('--tools') + 1], 'WebSearch,WebFetch');
  assert.equal(one.args[one.args.indexOf('--setting-sources') + 1], '');
  put(fork, 'fork'); s.remember(K, A, fork, 1);
  const two = s.plan(req(A), 'RULES', undefined, 2);
  assert.equal(two.first, false);
  assert.deepEqual(two.args.slice(3, 6), ['--resume', fork, '--append-system-prompt']);
});

test('another source, a fork whose file is gone, a retry and an edited thread all fork again', () => {
  const {s, put} = world(); put(A, 'one'); const B = A.replace(/^1/, '2'); put(B, 'two');
  s.remember(K, A, F, 1);  // F was never written: the fork file is gone
  assert.equal(s.plan(req(A), '', undefined, 2).first, true);
  put(F, 'fork');
  assert.equal(s.plan(req(A), '', undefined, 2).first, false);
  assert.equal(s.plan(req(B), '', undefined, 2).first, true);
  assert.equal(s.plan(req(A), '', undefined, 1).first, true);   // retry of the first message
  assert.equal(s.plan(req(A), '', undefined, 5).first, true);   // the thread jumped
  assert.equal(s.plan({...req(A), panel: 'panel0000002'}, '', undefined, 2).first, true);  // a second chat on the board has its own fork
});

test('a session that is not on this Mac says so', () => {
  const {s} = world();
  assert.throws(() => s.plan(req(A), ''), /no longer on this Mac/);
});

test('the list is newest first with the latest title, without tiny sessions or any fork, even one whose turn failed', () => {
  const {s, put} = world();
  put(A, 'Hardware AI real-world data bottleneck'); put(A.replace(/^1/, '3'), 'tiny', 10);
  const failed = s.plan(req(A), '').args[7]; put(failed, 'Hardware AI real-world data bottleneck');  // forked, never remembered
  put(F, 'a fork'); s.remember(K, A, F, 1);
  assert.deepEqual(s.list().map(x => [x.id, x.title]), [[A, 'Hardware AI real-world data bottleneck']]);
});

test('a fork that reports the source id is not recorded, so the original is never resumed in place', () => {
  const {s, put} = world(); put(A, 'one');
  s.remember(K, A, A, 1);
  assert.equal(s.plan(req(A), '', undefined, 2).first, true);
});

test('the tutor is told it continues the session and cannot touch the machine', () => {
  const t = sessionSystem('RULES');
  assert.match(t, /continues inside a whiteboard/); assert.match(t, /cannot run commands/); assert.match(t, /Do not carry out steps of their plan on your own/); assert.ok(t.endsWith('RULES'));
});

test('a session is read into a brief once: the call forks it with no tools, and the kept brief is served after', () => {
  const {s, put, cwd, store} = world();
  put(A, 'Plan');
  const p = s.brief(A, 'claude-sonnet-5-5');
  assert.equal(p.md, undefined);
  assert.equal(p.cwd, cwd);
  assert.equal(p.args[p.args.indexOf('--resume') + 1], A);
  assert.ok(p.args.includes('--fork-session'));
  assert.equal(p.args[p.args.indexOf('--tools') + 1], '');
  const forkId = p.args[p.args.indexOf('--session-id') + 1];
  assert.ok(JSON.parse(readFileSync(store, 'utf8')).forks.includes(forkId));
  put(forkId, 'Plan');
  assert.deepEqual(s.list().map(x => x.id), [A]);
  s.keepBrief(A, '  ## Goal\nLearn it.  ', p.mtime);
  assert.deepEqual(s.brief(A, 'claude-sonnet-5-5'), {md: '## Goal\nLearn it.'});
  assert.throws(() => s.keepBrief(A, '  ', p.mtime), /empty/);
});

test('a brief is rebuilt when the session has moved on, but not more than once in ten minutes; a chat fork keeps its place', () => {
  const {s, put, projects} = world();
  put(A, 'Plan');
  const t0 = 1_800_000_000_000, p = s.brief(A, 'claude-sonnet-5-5', t0);
  s.keepBrief(A, 'first', p.mtime, t0);
  const later = new Date(p.mtime + 60_000);
  utimesSync(join(projects, '-home', `${A}.jsonl`), later, later);
  assert.deepEqual(s.brief(A, 'claude-sonnet-5-5', t0 + 1000), {md: 'first'});
  const again = s.brief(A, 'claude-sonnet-5-5', t0 + BRIEF_KEEP_MS + 1);
  assert.ok(again.args && again.mtime > p.mtime);
  s.keepBrief(A, 'second', again.mtime, t0 + BRIEF_KEEP_MS + 1);
  assert.deepEqual(s.brief(A, 'claude-sonnet-5-5', t0 + 3 * BRIEF_KEEP_MS), {md: 'second'});
  s.remember('boardboard1.panelpanel1', A, F, 1);
  assert.deepEqual(s.brief(A, 'claude-sonnet-5-5', t0 + 3 * BRIEF_KEEP_MS), {md: 'second'});
});

test('a brief outlives its session file; with neither, the board is told to pick another', () => {
  const {s, put, projects} = world();
  assert.throws(() => s.brief(A, 'claude-sonnet-5-5'), /no longer on this Mac/);
  put(A, 'Plan');
  s.keepBrief(A, 'kept', s.brief(A, 'claude-sonnet-5-5').mtime);
  const gone = createSessions({projects: join(projects, 'nowhere'), store: join(projects, '..', 'store', 'board-sessions.json')});
  assert.deepEqual(gone.brief(A, 'claude-sonnet-5-5'), {md: 'kept'});
});

test('the tutor gets the board rules, then the brief, and offers a source in the words the app listens for', async () => {
  const sys = briefSystem('BOARD RULES', '## Goal\nShip it.');
  assert.ok(sys.startsWith('BOARD RULES'));
  assert.ok(sys.endsWith('<session-brief>\n## Goal\nShip it.\n</session-brief>'));
  assert.match(sys, /the learner does the work/);
  assert.match(sys, /Never paste a link/);
  assert.match(sys, /I can open it as a panel next to this chat/);
});

test('a board without a linked session still names its chat; own() starts a session in the neutral folder and resumes it only while the thread lines up', () => {
  assert.deepEqual(parseModel('claude-opus-5-5?board=boardboard1&panel=panelpanel1'), {model: 'claude-opus-5-5', board: 'boardboard1', panel: 'panelpanel1'});
  assert.throws(() => parseModel('claude-opus-5-5?board=boardboard1&panel=panelpanel1&x=1'));
  assert.throws(() => parseModel('claude-opus-5-5?board=boardboard1&panel=panelpanel1&from=nope'));
  // the chat's thinking effort and its count of clears ride in the same suffix
  assert.deepEqual(parseModel('claude-opus-5-5?board=boardboard1&panel=panelpanel1&effort=high&chat=2'), {model: 'claude-opus-5-5', board: 'boardboard1', panel: 'panelpanel1', effort: 'high', epoch: 2});
  assert.throws(() => parseModel('claude-opus-5-5?board=boardboard1&panel=panelpanel1&effort=--add-dir'));
  assert.throws(() => parseModel('claude-opus-5-5?board=boardboard1&panel=panelpanel1&effort=xhigh'));
  assert.throws(() => parseModel('claude-opus-5-5?board=boardboard1&panel=panelpanel1&chat=-1'));
  assert.throws(() => parseModel('claude-opus-5-5?board=boardboard1&panel=panelpanel1&effort=low&effort=high'));
  const root = mkdtempSync(join(tmpdir(), 'pg-own-')), projects = join(root, 'projects'), home = join(root, 'boards');
  mkdirSync(join(projects, '-b'), {recursive: true});
  const s = createSessions({projects, store: join(root, 'store.json'), home});
  const chat = {model: 'claude-opus-5-5', board: 'boardboard1', panel: 'panelpanel1'};
  const one = s.own(chat, 'RULES', 'high', 1, undefined);
  const id = one.args[one.args.indexOf('--session-id') + 1];
  assert.ok(one.first && one.cwd === home && !one.args.includes('--resume') && one.args.includes('--effort'));
  assert.ok(JSON.parse(readFileSync(join(root, 'store.json'), 'utf8')).forks.includes(id));  // known before the call ends
  writeFileSync(join(projects, '-b', `${id}.jsonl`), JSON.stringify({cwd: home}) + '\n');
  s.remember(one.key, null, id, 1, 'begin');
  const two = s.own(chat, 'RULES', undefined, 2, 'begin');
  assert.ok(!two.first && two.args[two.args.indexOf('--resume') + 1] === id && !two.args.includes('--session-id'));
  assert.ok(s.own(chat, 'RULES', undefined, 2, 'begin, edited').first);   // the message before this one was edited
  assert.ok(s.own(chat, 'RULES', undefined, 1, undefined).first);          // a retry of the first turn, or a cleared chat
  assert.ok(s.own(chat, 'RULES', undefined, 3, 'begin').first);            // a turn the session never saw is in between
  assert.ok(s.own({...chat, from: '13ba121d-64a3-42e1-938c-49edd9038a83'}, 'RULES', undefined, 2, 'begin').first);  // the board was linked since
  // /clear raises the chat's count: the kept session is never resumed after it, even when the new thread reads like the old one
  assert.ok(s.own({...chat, epoch: 1}, 'RULES', undefined, 1, undefined).first);
  assert.ok(s.own({...chat, epoch: 1}, 'RULES', undefined, 2, 'begin').first);
  // Undo of the clear brings the count back, and with it the old session
  assert.ok(!s.own({...chat, epoch: 0}, 'RULES', undefined, 2, 'begin').first);
  // a turn answered after the clear is remembered with the new count, and resumes under it only
  const fresh = s.own({...chat, epoch: 1}, 'RULES', undefined, 1, undefined), fid = fresh.args[fresh.args.indexOf('--session-id') + 1];
  assert.notEqual(fid, id);
  writeFileSync(join(projects, '-b', `${fid}.jsonl`), JSON.stringify({cwd: home}) + '\n');
  s.remember(fresh.key, null, fid, 1, 'begin', 1);
  const next = s.own({...chat, epoch: 1}, 'RULES', undefined, 2, 'begin');
  assert.ok(!next.first && next.args[next.args.indexOf('--resume') + 1] === fid);
  assert.ok(s.own(chat, 'RULES', undefined, 2, 'begin').first);  // the count the chat had before the clear no longer matches
  s.remember(one.key, null, id, 1, 'begin');
  // past the app's 30-message window the count of learner turns stops growing; the message before still decides
  s.remember(one.key, null, id, 15, 'fifteenth');
  assert.ok(!s.own(chat, 'RULES', undefined, 15, 'fifteenth').first);
  assert.ok(s.own(chat, 'RULES', undefined, 15, 'something else').first);
});

test('a board session is told it is the tutor with the whiteboard as its workspace; the brief rides along only when linked', () => {
  const plain = boardSystem('BOARD RULES'), linked = boardSystem('BOARD RULES', 'BRIEF');
  assert.ok(plain.includes('open_video') && plain.includes('BOARD RULES') && !plain.includes('session-brief'));
  assert.ok(linked.endsWith('<session-brief>\nBRIEF\n</session-brief>') && linked.includes('coding agent'));
  assert.ok(!/\u2014/.test(linked));
});

test('every tool the session rules list by name is a tool the whiteboard has', async () => {
  const {TOOLS} = await import('./board-tools.mjs');
  const listed = /Your tools: (.*?)The rules below/.exec(boardSystem('RULES', ''))[1];
  const names = [...listed.matchAll(/(\w+) \(/g)].map(m => m[1]);
  assert.ok(names.length >= 9);
  for (const n of names) assert.ok(TOOLS.some(t => t.name === n), `the rules list ${n}, which does not exist`);
});

test('the list of forks keeps the newest ones only, and a chat\'s own session is never offered to continue even once its fork id is dropped', async () => {
  const {MAX_FORKS} = await import('./claude-sessions.mjs');
  const root = mkdtempSync(join(tmpdir(), 'pg-forks-')), projects = join(root, 'projects'), store = join(root, 'store.json');
  mkdirSync(join(projects, '-src'), {recursive: true});
  const old = '00000000-0000-4000-8000-000000000001';
  // a chat whose session id has long since fallen off the forks list, its file recent and large
  writeFileSync(store, JSON.stringify({chats: {'b.p': {from: null, id: old, turns: 3, at: 1, own: true}}, forks: Array.from({length: MAX_FORKS + 5}, (_, i) => `11111111-0000-4000-8000-${String(i).padStart(12, '0')}`)}));
  writeFileSync(join(projects, '-src', `${old}.jsonl`), JSON.stringify({cwd: root}) + '\n' + 'x'.repeat(30_000));
  const s = createSessions({projects, store, home: join(root, 'boards')});
  assert.equal(s.list().length, 0);
  s.remember('b.q', null, '00000000-0000-4000-8000-000000000002', 1, 'hi');
  const forks = JSON.parse(readFileSync(store, 'utf8')).forks;
  assert.equal(forks.length, MAX_FORKS);
  assert.equal(forks.at(-1), '00000000-0000-4000-8000-000000000002');
  // remembering an id again moves it to the newest end rather than adding it twice
  s.remember('b.q', null, forks[0], 2, 'again');
  const again = JSON.parse(readFileSync(store, 'utf8')).forks;
  assert.equal(again.length, MAX_FORKS);
  assert.equal(again.at(-1), forks[0]);
  assert.equal(again.filter(f => f === forks[0]).length, 1);
});
