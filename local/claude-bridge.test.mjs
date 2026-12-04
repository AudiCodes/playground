// node --test local/claude-bridge.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chmodSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createServer, partImages, toArgs, toPrompt, toStdin} from './claude-bridge.mjs';
import {createConnectors, readStatus} from './connectors.mjs';
import {createSessions} from './claude-sessions.mjs';

test('a lone user message is the prompt; system and developer messages become the system prompt', () => {
  const r = toPrompt([{role: 'system', content: 'Be brief.'}, {role: 'developer', content: 'Plain words.'}, {role: 'user', content: [{type: 'text', text: 'Hi'}]}]);
  assert.deepEqual(r, {system: 'Be brief.\n\nPlain words.', prompt: 'Hi'});
});

test('a thread becomes a labelled transcript that ends on the user', () => {
  const {prompt} = toPrompt([{role: 'user', content: 'A'}, {role: 'assistant', content: 'B'}, {role: 'user', content: 'C'}]);
  assert.match(prompt, /<turn role="user">\nA\n<\/turn>\n\n<turn role="assistant">\nB\n<\/turn>\n\n<turn role="user">\nC\n<\/turn>$/);
  assert.throws(() => toPrompt([{role: 'user', content: 'A'}, {role: 'assistant', content: 'B'}]), /last message/);
  assert.throws(() => toPrompt([{role: 'user', content: [{type: 'input_audio', input_audio: {data: 'x'}}]}]), /text and images only/);
  assert.throws(() => toPrompt([{role: 'tool', content: 'x'}]), /does not take/);
});

test('only listed models, efforts and no tools reach the command line', () => {
  assert.throws(() => toArgs({model: '--dangerously-skip-permissions'}, ''), /Unknown model/);
  assert.throws(() => toArgs({model: 'claude-haiku-5-5', tools: [{}]}, ''), /tools/);
  const a = toArgs({model: 'claude-haiku-5-5', reasoning_effort: '--add-dir', response_format: {type: 'json_schema', json_schema: {schema: {type: 'object'}}}}, 'S');
  assert.ok(!a.includes('--effort') && !a.includes('--add-dir'));
  assert.equal(a[a.indexOf('--json-schema') + 1], '{"type":"object"}');
  assert.equal(a[a.indexOf('--system-prompt') + 1], 'S');
  assert.equal(a[a.indexOf('--tools') + 1], '');
});

test('no token, a wrong token and a web page are refused before any call', async () => {
  const s = createServer('secret-token').listen(0, '127.0.0.1');
  await new Promise(r => s.once('listening', r));
  const url = `http://127.0.0.1:${s.address().port}/v1/chat/completions`;
  const post = headers => fetch(url, {method: 'POST', headers, body: '{}'}).then(r => r.status);
  assert.equal(await post({}), 401);
  assert.equal(await post({Authorization: 'Bearer nope'}), 401);
  assert.equal(await post({Authorization: 'Bearer secret-token', Origin: 'http://evil.test'}), 403);
  assert.equal(await post({Authorization: 'Bearer secret-token'}), 400);
  s.close();
});

// A stand-in for the claude command: appends its arguments and prompt to calls.jsonl and answers "BRIEF TEXT" to a --resume call, "ANSWER" otherwise.
function fakeClaude(root) {
  const bin = join(root, 'claude'), calls = join(root, 'calls.jsonl');
  writeFileSync(bin, `#!/usr/bin/env node
const fs = require('fs'); let input = '';
process.stdin.on('data', d => input += d).on('end', () => {
  const args = process.argv.slice(2);
  fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify({args, input, cwd: process.cwd(), quiet: process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC}) + '\\n');
  const text = args.includes('--resume') ? 'BRIEF TEXT' : 'ANSWER';
  console.log(JSON.stringify({type: 'system', subtype: 'init', apiKeySource: 'none'}));
  console.log(JSON.stringify({type: 'result', result: text, session_id: 's', usage: {input_tokens: 5, output_tokens: 2}}));
});
`);
  chmodSync(bin, 0o755);
  return {bin, read: () => readFileSync(calls, 'utf8').trim().split('\n').map(l => JSON.parse(l))};
}

test('a linked board reads its session into a brief once, then answers on the stateless path with the brief in the rules', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pg-bridge-')), projects = join(root, 'projects'), home = join(root, 'home');
  mkdirSync(join(projects, '-home'), {recursive: true}); mkdirSync(home);
  const A = '13ba121d-64a3-42e1-938c-49edd9038a83';
  writeFileSync(join(projects, '-home', `${A}.jsonl`), JSON.stringify({cwd: home}) + '\n' + 'x'.repeat(30_000));
  const fake = fakeClaude(root), before = [process.env.CLAUDE_BIN, process.env.PLAYGROUND_SESSION_FORK, process.env.PLAYGROUND_SESSION_STATELESS];
  process.env.CLAUDE_BIN = fake.bin; delete process.env.PLAYGROUND_SESSION_FORK; process.env.PLAYGROUND_SESSION_STATELESS = '1';
  const s = createServer('secret-token', createSessions({projects, store: join(root, 'store.json')})).listen(0, '127.0.0.1');
  await new Promise(r => s.once('listening', r));
  const ask = () => fetch(`http://127.0.0.1:${s.address().port}/v1/chat/completions`, {method: 'POST', headers: {Authorization: 'Bearer secret-token'},
    body: JSON.stringify({model: `claude-sonnet-5-5?board=boardboard1&panel=panelpanel1&from=${A}`, messages: [{role: 'system', content: 'BOARD RULES'}, {role: 'user', content: 'begin'}]})}).then(r => r.json());
  try {
    assert.equal((await ask()).choices[0].message.content, 'ANSWER');
    assert.equal((await ask()).choices[0].message.content, 'ANSWER');
    const calls = fake.read();
    assert.equal(calls.length, 3);  // one brief, two answers
    assert.ok(calls.every(c => c.quiet === '1'));  // no call waits on telemetry before it exits
    const [brief, turn] = calls;
    assert.ok(brief.args.includes('--fork-session') && brief.args[brief.args.indexOf('--resume') + 1] === A);
    assert.match(brief.cwd, /home$/);
    for (const t of [turn, calls[2]]) {
      assert.ok(!t.args.includes('--resume') && t.args.includes('--no-session-persistence'));
      assert.equal(t.args[t.args.indexOf('--tools') + 1], '');
      const sys = t.args[t.args.indexOf('--system-prompt') + 1];
      assert.ok(sys.startsWith('BOARD RULES') && sys.includes('<session-brief>\nBRIEF TEXT\n</session-brief>'));
      assert.equal(t.input, 'begin');
    }
    delete process.env.PLAYGROUND_SESSION_STATELESS; process.env.PLAYGROUND_SESSION_FORK = '1';
    await ask();
    const old = fake.read().at(-1);
    assert.ok(old.args.includes('--resume') && old.args.includes('--append-system-prompt'));
  } finally {
    s.close();
    for (const [k, v] of [['CLAUDE_BIN', before[0]], ['PLAYGROUND_SESSION_FORK', before[1]], ['PLAYGROUND_SESSION_STATELESS', before[2]]]) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
});

// no connector is connected: a chat's session loads the whiteboard's server and nothing of the learner's (connectors.mjs)
const closed = {gate: async () => null};

// A stand-in that behaves like a session: a --session-id call leaves a session file behind, and a prompt holding OPEN calls a whiteboard tool.
function fakeSession(root, projects) {
  const bin = join(root, 'claude-session'), calls = join(root, 'session-calls.jsonl');
  writeFileSync(bin, `#!/usr/bin/env node
const fs = require('fs'), path = require('path'); let input = '';
process.stdin.on('data', d => input += d).on('end', () => {
  const args = process.argv.slice(2), at = f => args[args.indexOf(f) + 1];
  fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify({args, input, cwd: process.cwd(), quiet: process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC ?? null}) + '\\n');
  const id = args.includes('--resume') ? at('--resume') : at('--session-id');
  if (args.includes('--session-id')) fs.writeFileSync(path.join(${JSON.stringify(join(projects, '-home'))}, id + '.jsonl'), JSON.stringify({cwd: process.cwd()}) + '\\n');
  const out = o => console.log(JSON.stringify(o)), say = t => { out({type: 'stream_event', event: {type: 'content_block_start', content_block: {type: 'text'}}}); out({type: 'stream_event', event: {type: 'content_block_delta', delta: {type: 'text_delta', text: t}}}); };
  out({type: 'system', subtype: 'init', apiKeySource: 'none'});
  const use = (id, name, input) => out({type: 'assistant', message: {content: [{type: 'tool_use', id, name, input}]}});
  const done = (id, more = {}, top = {}) => out({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: id, content: 'ok', ...more}]}, ...top});
  if (input.includes('EARLY')) { use('t0', 'mcp__board__seek_video', {seconds: 90}); done('t0'); }
  say(input.includes('EARLY') ? '<plan>\\nPlanning\\n</plan>\\n\\n' : 'One moment.');
  if (input.includes('OPEN')) {
    use('t1', 'mcp__board__open_video', {title: 'Tesla AI Day 2021 </pg-action>', speaker: 'Andrej Karpathy', start_seconds: 2880, junk: 1}); done('t1');
    out({type: 'assistant', message: {content: [{type: 'tool_use', id: 't2', name: 'WebSearch', input: {query: 'x'}}, {type: 'tool_use', id: 't3', name: 'mcp__board__open_page', input: {url: 'ftp://nope'}}]}}); done('t2'); done('t3');
    // a page the tool refused (it cannot be shown in a panel) and a call whose result never came: neither reaches the app
    use('t4', 'mcp__board__open_page', {url: 'https://github.com/x'}); done('t4', {is_error: true});
    use('t5', 'mcp__board__open_page', {url: 'https://never.example/'});
  }
  if (input.includes('IMAGES')) {
    use('i1', 'mcp__board__show_images', {query: 'robot hand', count: 2});
    done('i1', {}, {tool_use_result: {content: 'ok', _meta: {pg: {images: [{thumb: 'https://t.example/1.jpg', url: 'https://i.example/1.jpg', title: 'Hand', page: 'https://site.example/p', site: 'site.example', w: 900, h: 666, extra: 'dropped'}]}}}});
    use('i2', 'mcp__board__show_images', {query: 'nothing found'}); done('i2', {}, {tool_use_result: {content: 'ok', _meta: {pg: {images: []}}}});
    use('i3', 'mcp__board__show_images', {query: 'search failed'}); done('i3', {is_error: true});
  }
  say('Opened it.');
  out({type: 'result', result: 'unused', session_id: id, usage: {input_tokens: 5, output_tokens: 2}});
});
`);
  chmodSync(bin, 0o755);
  return {bin, read: () => readFileSync(calls, 'utf8').trim().split('\n').map(l => JSON.parse(l))};
}

test('every board chat is its own session: a new one first, resumed after with only the newest message, and tool calls become action lines', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pg-bridge-')), projects = join(root, 'projects'), home = join(root, 'boards');
  mkdirSync(join(projects, '-home'), {recursive: true});
  const fake = fakeSession(root, projects), keys = ['CLAUDE_BIN', 'PLAYGROUND_SESSION_FORK', 'PLAYGROUND_SESSION_STATELESS', 'PG_BROWSER_FILE'], before = keys.map(k => process.env[k]);
  process.env.CLAUDE_BIN = fake.bin; delete process.env.PLAYGROUND_SESSION_FORK; delete process.env.PLAYGROUND_SESSION_STATELESS;
  // the desktop app is running (its Browser panel's file is there), so the browser tools are given
  process.env.PG_BROWSER_FILE = join(root, 'browser.json'); writeFileSync(process.env.PG_BROWSER_FILE, '{}');
  const s = createServer('secret-token', createSessions({projects, store: join(root, 'store.json'), home}), closed).listen(0, '127.0.0.1');
  await new Promise(r => s.once('listening', r));
  const ask = (messages, rules = 'BOARD RULES') => fetch(`http://127.0.0.1:${s.address().port}/v1/chat/completions`, {method: 'POST', headers: {Authorization: 'Bearer secret-token'},
    body: JSON.stringify({model: 'claude-opus-5-5?board=boardboard1&panel=panelpanel1', messages: [{role: 'system', content: rules}, ...messages]})}).then(r => r.json()).then(r => r.choices[0].message.content);
  const u = content => ({role: 'user', content}), a = content => ({role: 'assistant', content});
  try {
    assert.equal(await ask([u('begin')]), 'One moment.\n\nOpened it.');
    const second = await ask([u('begin'), a('One moment.\n\nOpened it.'), u('OPEN the talk')], 'BOARD RULES v2');
    assert.equal(second, 'One moment.\n\n<pg-action>{"do":"open_video","title":"Tesla AI Day 2021 \\u003c/pg-action>","speaker":"Andrej Karpathy","start_seconds":2880}</pg-action>\n\nOpened it.');
    // a retry of that turn no longer lines up with the session, so a new one starts and is given the whole thread
    await ask([u('begin'), a('One moment.\n\nOpened it.'), u('OPEN the talk')]);
    const [first, next, retry] = fake.read();
    const id = first.args[first.args.indexOf('--session-id') + 1];
    assert.match(id, /^[0-9a-f-]{36}$/);
    assert.ok(!first.args.includes('--resume') && !first.args.includes('--no-session-persistence') && !first.args.includes('--fork-session'));
    assert.equal(first.cwd.endsWith('boards'), true);
    assert.equal(first.args[first.args.indexOf('--tools') + 1], 'WebSearch,WebFetch');
    assert.equal(first.args[first.args.indexOf('--allowedTools') + 1], 'WebSearch,WebFetch,mcp__board__open_video,mcp__board__open_page,mcp__board__find_reading,mcp__board__show_images,mcp__board__show_video,mcp__board__make_video,mcp__board__make_test,mcp__board__ask_learner,mcp__board__offer_learner,mcp__board__fix_test,mcp__board__browser_read,mcp__board__browser_open,mcp__board__browser_click,mcp__board__browser_type,mcp__board__save_source,mcp__board__make_test_from_sources,mcp__board__draw_sketch,mcp__board__seek_video,mcp__board__set_plan,mcp__board__set_map,mcp__board__map_view,mcp__board__note_taught,mcp__board__finish_line,mcp__board__change_line,mcp__board__set_steps,mcp__board__set_code_step,mcp__board__set_code_goal');
    assert.equal(first.args[first.args.indexOf('--permission-prompts') + 1], 'none');
    const mcp = JSON.parse(first.args[first.args.indexOf('--mcp-config') + 1]).mcpServers.board;
    assert.ok(first.args.includes('--strict-mcp-config') && mcp.args[0].endsWith('local/board-tools.mjs'));
    assert.equal(mcp.env.PG_BOARD, 'boardboard1');  // the image search is made for this whiteboard's owner
    assert.ok(mcp.env.PG_TOKEN_FILE.endsWith('bridge.token') && !JSON.stringify(mcp).includes('secret-token'));  // the token's file is named, never the token
    assert.ok(first.args[first.args.indexOf('--system-prompt') + 1].includes('BOARD RULES') && !first.args[first.args.indexOf('--system-prompt') + 1].includes('<session-brief>'));
    assert.equal(first.input, 'begin');
    assert.equal(next.args[next.args.indexOf('--resume') + 1], id);
    assert.ok(!next.args.includes('--session-id'));
    assert.equal(next.args[next.args.indexOf('--system-prompt-snapshot') + 1], 'off');
    assert.ok(next.args[next.args.indexOf('--system-prompt') + 1].includes('BOARD RULES v2'));  // the rules of this turn, not the first
    assert.equal(next.input, 'OPEN the talk');
    assert.ok(retry.args.includes('--session-id') && retry.args[retry.args.indexOf('--session-id') + 1] !== id);
    assert.match(retry.input, /<turn role="user">\nbegin\n<\/turn>[\s\S]*OPEN the talk/);
    // an action asked for before any prose lands after the plan block, which must stay first in the answer
    assert.equal(await ask([u('EARLY seek')]), '<plan>\nPlanning\n</plan>\n\n<pg-action>{"do":"seek_video","seconds":90}</pg-action>\n\nOpened it.');
    // an image search reaches the app with what it found (an empty search too, so the chat can say so); a failed one does not
    assert.equal(await ask([u('IMAGES please')]), 'One moment.\n\n<pg-action>{"do":"show_images","query":"robot hand","images":[{"thumb":"https://t.example/1.jpg","url":"https://i.example/1.jpg","title":"Hand","page":"https://site.example/p","site":"site.example","w":900,"h":666}]}</pg-action>\n\n<pg-action>{"do":"show_images","query":"nothing found","images":[]}</pg-action>\n\nOpened it.');
    // with the stateless switch an unlinked board is the plain call again
    process.env.PLAYGROUND_SESSION_STATELESS = '1';
    await ask([u('begin')]);
    const plain = fake.read().at(-1);
    assert.ok(plain.args.includes('--no-session-persistence') && !plain.args.includes('--mcp-config'));
  } finally {
    s.close();
    keys.forEach((k, i) => before[i] === undefined ? delete process.env[k] : (process.env[k] = before[i]));
  }
});

test('a turn that opens with the app\'s <now> block still resumes its session, and claude reads the block', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pg-bridge-')), projects = join(root, 'projects'), home = join(root, 'boards');
  mkdirSync(join(projects, '-home'), {recursive: true});
  const fake = fakeSession(root, projects), keys = ['CLAUDE_BIN', 'PLAYGROUND_SESSION_FORK', 'PLAYGROUND_SESSION_STATELESS'], before = keys.map(k => process.env[k]);
  process.env.CLAUDE_BIN = fake.bin; delete process.env.PLAYGROUND_SESSION_FORK; delete process.env.PLAYGROUND_SESSION_STATELESS;
  const s = createServer('secret-token', createSessions({projects, store: join(root, 'store.json'), home}), closed).listen(0, '127.0.0.1');
  await new Promise(r => s.once('listening', r));
  const ask = messages => fetch(`http://127.0.0.1:${s.address().port}/v1/chat/completions`, {method: 'POST', headers: {Authorization: 'Bearer secret-token'},
    body: JSON.stringify({model: 'claude-opus-5-5?board=boardboard1&panel=panelpanel1', messages: [{role: 'system', content: 'RULES'}, ...messages]})}).then(r => r.json());
  const u = content => ({role: 'user', content}), a = content => ({role: 'assistant', content});
  const now = at => `<now>\nWhere the learner is right now:\n- YouTube video "T" (https://youtu.be/abcdefghijk): The learner is at ${at} now.\n</now>\n\n`;
  try {
    await ask([u(`${now('6:05')}what is this part`)]);
    // the app's thread holds the learner's words only: the block rode with the newest message alone
    await ask([u('what is this part'), a('One moment.\n\nOpened it.'), u(`${now('6:15')}and here?`)]);
    const [first, next] = fake.read();
    assert.equal(next.args[next.args.indexOf('--resume') + 1], first.args[first.args.indexOf('--session-id') + 1]);
    assert.equal(next.input, `${now('6:15')}and here?`);
    // a message of a picture alone, the block in a text part of its own before it (core.withNow), resumes the same way
    const pic = {type: 'image_url', image_url: {url: 'data:image/png;base64,iVBORw0KGgo='}};
    const thread = [u('what is this part'), a('One moment.\n\nOpened it.'), u('and here?'), a('One moment.\n\nOpened it.')];
    await ask([...thread, u([{type: 'text', text: now('6:25')}, pic])]);
    await ask([...thread, u([pic]), a('One moment.\n\nOpened it.'), u(`${now('6:35')}and that?`)]);
    const [, , third, fourth] = fake.read();
    assert.equal(third.args[third.args.indexOf('--resume') + 1], first.args[first.args.indexOf('--session-id') + 1]);
    assert.equal(fourth.args[fourth.args.indexOf('--resume') + 1], first.args[first.args.indexOf('--session-id') + 1]);
  } finally {
    s.close();
    keys.forEach((k, i) => before[i] === undefined ? delete process.env[k] : (process.env[k] = before[i]));
  }
});

test('a resumed session is sent the turn\'s <memory> block only when it changed since the last one it was sent', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pg-bridge-')), projects = join(root, 'projects'), home = join(root, 'boards');
  mkdirSync(join(projects, '-home'), {recursive: true});
  const fake = fakeSession(root, projects), keys = ['CLAUDE_BIN', 'PLAYGROUND_SESSION_FORK', 'PLAYGROUND_SESSION_STATELESS'], before = keys.map(k => process.env[k]);
  process.env.CLAUDE_BIN = fake.bin; delete process.env.PLAYGROUND_SESSION_FORK; delete process.env.PLAYGROUND_SESSION_STATELESS;
  const s = createServer('secret-token', createSessions({projects, store: join(root, 'store.json'), home}), closed).listen(0, '127.0.0.1');
  await new Promise(r => s.once('listening', r));
  const ask = messages => fetch(`http://127.0.0.1:${s.address().port}/v1/chat/completions`, {method: 'POST', headers: {Authorization: 'Bearer secret-token'},
    body: JSON.stringify({model: 'claude-opus-5-5?board=boardboard1&panel=panelpanel1', messages: [{role: 'system', content: 'RULES'}, ...messages]})}).then(r => r.json());
  const u = content => ({role: 'user', content}), a = content => ({role: 'assistant', content}), A = 'One moment.\n\nOpened it.';
  const now = at => `<now>\nThe learner is at ${at} now.\n</now>\n\n`, mem = digest => `<memory>\nWhere this whiteboard left off:\n${digest}\n</memory>\n\n`;
  try {
    await ask([u(`${now('1:00')}${mem('nothing yet')}one`)]);
    await ask([u('one'), a(A), u(`${now('1:10')}${mem('nothing yet')}two`)]);
    await ask([u('one'), a(A), u('two'), a(A), u(`${now('1:20')}${mem('watched the intro')}three`)]);
    await ask([u('one'), a(A), u('two'), a(A), u('three'), a(A), u(`${mem('watched the intro')}four`)]);
    const [first, second, third, fourth] = fake.read(), id = first.args[first.args.indexOf('--session-id') + 1];
    assert.equal(first.input, `${now('1:00')}${mem('nothing yet')}one`, 'a new session is sent the block');
    for (const c of [second, third, fourth]) assert.equal(c.args[c.args.indexOf('--resume') + 1], id, 'the block never breaks the match to the session');
    assert.equal(second.input, `${now('1:10').trimEnd()}\n\ntwo`, 'the same block is not sent again');
    assert.equal(third.input, `${now('1:20')}${mem('watched the intro')}three`, 'a changed block is sent');
    assert.equal(fourth.input, 'four');
  } finally {
    s.close();
    keys.forEach((k, i) => before[i] === undefined ? delete process.env[k] : (process.env[k] = before[i]));
  }
});

test('a chat gets the whiteboard tools its kind can use: a channel without the desktop app has no Map tool and no browser', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pg-bridge-')), projects = join(root, 'projects'), home = join(root, 'boards');
  mkdirSync(join(projects, '-home'), {recursive: true});
  const fake = fakeSession(root, projects), keys = ['CLAUDE_BIN', 'PLAYGROUND_SESSION_FORK', 'PLAYGROUND_SESSION_STATELESS', 'PG_BROWSER_FILE'], before = keys.map(k => process.env[k]);
  process.env.CLAUDE_BIN = fake.bin; delete process.env.PLAYGROUND_SESSION_FORK; delete process.env.PLAYGROUND_SESSION_STATELESS;
  process.env.PG_BROWSER_FILE = join(root, 'no-desktop.json');
  const s = createServer('secret-token', createSessions({projects, store: join(root, 'store.json'), home}), closed).listen(0, '127.0.0.1');
  await new Promise(r => s.once('listening', r));
  const rules = '- A browser the learner is using: https://a.example/. You cannot see it; ask what it says if you need to';
  const ask = (chat, panel) => fetch(`http://127.0.0.1:${s.address().port}/v1/chat/completions`, {method: 'POST', headers: {Authorization: 'Bearer secret-token', ...(chat && {'x-pg-chat': chat})},
    body: JSON.stringify({model: `claude-opus-5-5?board=boardboard1&panel=${panel}`, messages: [{role: 'system', content: rules}, {role: 'user', content: 'hi'}]})}).then(r => r.json());
  try {
    await ask('channel', 'panelpanel1');
    await ask('main', 'panelpanel2');
    await ask('nonsense', 'panelpanel3');
    const [channel, main, unknown] = fake.read();
    const allowed = c => c.args[c.args.indexOf('--allowedTools') + 1].split(','), served = c => JSON.parse(c.args[c.args.indexOf('--mcp-config') + 1]).mcpServers.board.env.PG_TOOLS.split(',');
    assert.ok(!allowed(channel).includes('mcp__board__set_map') && !served(channel).includes('set_map') && served(channel).includes('seek_video'));
    assert.ok(allowed(main).includes('mcp__board__set_map') && served(main).includes('set_map'));
    for (const c of [channel, main, unknown]) assert.ok(!served(c).some(n => n.startsWith('browser_')) && !served(c).includes('save_source') === (c !== unknown));
    // with no browser tools, the rules keep telling the tutor it cannot see the browser
    assert.match(channel.args[channel.args.indexOf('--system-prompt') + 1], /You cannot see it; ask what it says/);
    assert.ok(served(unknown).includes('set_map'));  // an unknown kind gets every kind's tools
  } finally {
    s.close();
    keys.forEach((k, i) => before[i] === undefined ? delete process.env[k] : (process.env[k] = before[i]));
  }
});

test("a chat's effort and its count of clears ride in the model id: the effort reaches claude, and a cleared chat never resumes", async () => {
  const root = mkdtempSync(join(tmpdir(), 'pg-bridge-')), projects = join(root, 'projects'), home = join(root, 'boards');
  mkdirSync(join(projects, '-home'), {recursive: true});
  const fake = fakeSession(root, projects), keys = ['CLAUDE_BIN', 'PLAYGROUND_SESSION_FORK', 'PLAYGROUND_SESSION_STATELESS'], before = keys.map(k => process.env[k]);
  process.env.CLAUDE_BIN = fake.bin; delete process.env.PLAYGROUND_SESSION_FORK; delete process.env.PLAYGROUND_SESSION_STATELESS;
  const s = createServer('secret-token', createSessions({projects, store: join(root, 'store.json'), home}), closed).listen(0, '127.0.0.1');
  await new Promise(r => s.once('listening', r));
  const ask = (suffix, messages) => fetch(`http://127.0.0.1:${s.address().port}/v1/chat/completions`, {method: 'POST', headers: {Authorization: 'Bearer secret-token'},
    body: JSON.stringify({model: `claude-opus-5-5?board=boardboard1&panel=panelpanel1${suffix}`, messages: [{role: 'system', content: 'RULES'}, ...messages]})});
  const u = content => ({role: 'user', content}), a = content => ({role: 'assistant', content});
  const sid = c => c.args[c.args.indexOf('--session-id') + 1], effort = c => c.args.includes('--effort') ? c.args[c.args.indexOf('--effort') + 1] : null;
  try {
    assert.equal((await ask('&effort=high', [u('hi')])).status, 200);
    assert.equal((await ask('', [u('hi'), a('One moment.\n\nOpened it.'), u('more')])).status, 200);
    // the chat was cleared and its first message happens to read the same: a new session, and the next turn stays in that one
    assert.equal((await ask('&chat=1', [u('hi')])).status, 200);
    assert.equal((await ask('&chat=1&effort=low', [u('hi'), a('One moment.\n\nOpened it.'), u('more')])).status, 200);
    assert.equal((await ask('&effort=--add-dir', [u('hi')])).status, 400);
    const [one, two, three, four] = fake.read();
    assert.equal(effort(one), 'high');
    assert.equal(effort(two), null);  // the effort is this turn's, not the session's
    assert.equal(two.args[two.args.indexOf('--resume') + 1], sid(one));
    assert.ok(three.args.includes('--session-id') && sid(three) !== sid(one) && three.input === 'hi');
    assert.equal(four.args[four.args.indexOf('--resume') + 1], sid(three));
    assert.equal(effort(four), 'low');
    assert.equal(fake.read().length, 4);  // the malformed one never reached claude
  } finally {
    s.close();
    keys.forEach((k, i) => before[i] === undefined ? delete process.env[k] : (process.env[k] = before[i]));
  }
});

test('a page is offered only when its site lets it be shown in a panel', async () => {
  const {unframable, canShow, call} = await import('./board-tools.mjs');
  const h = o => new Headers(o);
  assert.equal(unframable(h({})), null);
  assert.equal(unframable(h({'x-frame-options': 'SAMEORIGIN'})), 'x-frame-options');
  assert.equal(unframable(h({'content-security-policy': "default-src 'self'; frame-ancestors 'self' https://a.example"})), 'frame-ancestors');
  assert.equal(unframable(h({'content-security-policy': "frame-ancestors 'none'"})), 'frame-ancestors');
  assert.equal(unframable(h({'content-security-policy': 'frame-ancestors *'})), null);
  assert.equal(unframable(h({'content-security-policy': "frame-ancestors 'self' https:"})), null);
  const pub = async () => [{address: '93.184.216.34', family: 4}];
  const page = (status, headers = {}) => ({resolve: pub, headersOf: async () => ({status, headers})});
  assert.deepEqual(await canShow('https://ok.example/a', page(200)), {ok: true});
  assert.equal((await canShow('https://gone.example/a', page(404))).ok, false);
  assert.equal((await canShow('https://no.example/a', page(200, {'x-frame-options': 'DENY'}))).ok, false);
  assert.equal((await canShow('https://down.example/a', {resolve: pub, headersOf: async () => { throw new Error('down'); }})).ok, false);
  assert.deepEqual(await canShow('https://arxiv.org/abs/2602.16710', {resolve: async () => { throw new Error('not looked up'); }}), {ok: true});  // shown the whiteboard's own way
  // the tool: a refused page is an error for the tutor; images carry their results where only the bridge reads them
  assert.equal((await call('open_page', {url: 'https://no.example/a'}, {canShow: async () => ({ok: false, why: 'Refuses.'})})).isError, true);
  assert.match((await call('open_page', {url: 'https://ok.example/a'}, {canShow: async () => ({ok: true})})).content[0].text, /asking the learner/);
  const imgs = [{thumb: 'https://t/1', url: 'https://i/1', title: 'Shadow Hand', page: 'https://s.example/', site: 's.example'}];
  const shown = await call('show_images', {query: 'robot hand', count: 9}, {findImages: async (q, n) => { assert.equal(n, 3); return {images: imgs, from: 'bing'}; }});
  assert.match(shown.content[0].text, /shows 1 image for "robot hand"[\s\S]*1\. Shadow Hand \(s\.example\)/);
  assert.deepEqual(shown._meta.pg.images, imgs);
  assert.ok(!shown.content[0].text.includes('https://'));  // the tutor gets titles, never addresses to paste
  assert.deepEqual((await call('show_images', {query: 'zzz'}, {findImages: async () => ({images: [], from: 'none'})}))._meta.pg.images, []);
  assert.equal((await call('show_images', {query: 'zzz'}, {findImages: async () => ({error: 'Down.'})})).isError, true);
});

test('the whiteboard tools server lists its tools and answers a call', async () => {
  const child = spawn(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'board-tools.mjs')], {stdio: ['pipe', 'pipe', 'inherit']});
  let out = '';
  child.stdout.setEncoding('utf8').on('data', d => { out += d; });
  const send = m => child.stdin.write(JSON.stringify({jsonrpc: '2.0', ...m}) + '\n');
  send({id: 1, method: 'initialize', params: {protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name: 't', version: '0'}}});
  send({method: 'notifications/initialized'});
  send({id: 2, method: 'tools/list'});
  send({id: 3, method: 'tools/call', params: {name: 'open_video', arguments: {title: 'Tesla AI Day 2021'}}});
  send({id: 4, method: 'tools/call', params: {name: 'open_page', arguments: {url: 'not a url'}}});
  send({id: 5, method: 'nope'});
  send({id: 6, method: 'tools/call', params: {name: 'show_images', arguments: {query: 'robot hand'}}});  // no backend named: refused, and still answered before exit
  child.stdin.end();
  await new Promise(r => child.once('close', r));
  const replies = out.trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(replies.map(r => r.id).sort(), [1, 2, 3, 4, 5, 6]);
  replies.sort((a, b) => a.id - b.id);
  assert.equal(replies[0].result.protocolVersion, '2025-06-18');
  assert.deepEqual(replies[1].result.tools.map(t => t.name), ['open_video', 'open_page', 'find_reading', 'show_images', 'show_video', 'make_video', 'make_test', 'ask_learner', 'offer_learner', 'fix_test', 'browser_read', 'browser_open', 'browser_click', 'browser_type', 'save_source', 'make_test_from_sources', 'draw_sketch', 'seek_video', 'set_plan', 'set_map', 'map_view', 'note_taught', 'finish_line', 'change_line', 'set_steps', 'set_code_step', 'set_code_goal']);
  assert.match(replies[2].result.content[0].text, /asking the learner/);
  assert.equal(replies[5].result.isError, true);
  assert.equal(replies[3].result.isError, true);
  assert.equal(replies[4].error.code, -32601);
});

test('images of a message reach claude as one stream-json user message; text alone stays plain stdin', () => {
  const png = 'iVBORw0KGgo=';
  const content = [{type: 'text', text: 'what is this?'}, {type: 'image_url', image_url: {url: `data:image/png;base64,${png}`}}];
  const images = partImages(content);
  assert.deepEqual(images, [{type: 'image', source: {type: 'base64', media_type: 'image/png', data: png}}]);
  assert.equal(toPrompt([{role: 'user', content}]).prompt, 'what is this?');
  assert.equal(toPrompt([{role: 'user', content: content.slice(1)}]).prompt, '(an image, no text)');
  // an older turn's image is not sent again, and its text says so
  const thread = toPrompt([{role: 'user', content}, {role: 'assistant', content: 'A plot.'}, {role: 'user', content: 'and this?'}]).prompt;
  assert.match(thread, /\[image not shown\]/);
  assert.doesNotMatch(thread, /an image, no text/);
  const plain = toStdin(['-p'], 'hi');
  assert.deepEqual(plain, {args: ['-p'], stdin: 'hi'});
  const withPic = toStdin(['-p'], 'what is this?', images);
  assert.deepEqual(withPic.args, ['-p', '--input-format', 'stream-json']);
  assert.deepEqual(JSON.parse(withPic.stdin), {type: 'user', message: {role: 'user', content: [{type: 'text', text: 'what is this?'}, ...images]}});
  assert.ok(withPic.stdin.endsWith('\n'));
});

test('an image that is not inline PNG, JPEG, WebP or GIF data is refused, and at most four are taken', () => {
  assert.throws(() => partImages([{type: 'image_url', image_url: {url: 'https://example.com/a.png'}}]), /images only as/);
  assert.throws(() => partImages([{type: 'image_url', image_url: {url: 'data:image/svg+xml;base64,AAAA'}}]), /images only as/);
  assert.equal(partImages('plain text').length, 0);
  assert.equal(partImages(Array(6).fill({type: 'image_url', image_url: {url: 'data:image/jpeg;base64,AAAA'}})).length, 4);
});

test('a Browser panel line in the rules is swapped for the tools that read and use it', async () => {
  const {withBrowser} = await import('./claude-bridge.mjs');
  const line = '- A browser the learner is using, on "Kaggle": https://www.kaggle.com/learn. You cannot see it; ask what it says if you need to';
  const out = withBrowser(`Open beside the chat:\n${line}\n- A sketch`);
  assert.match(out, /browser_read gives you the page/);
  assert.doesNotMatch(out, /You cannot see it/);
  assert.match(out, /\n- A sketch$/);
  assert.equal(withBrowser('nothing here'), 'nothing here');
});

test('a chat reads the learner\'s connectors only through the gate: the read tools are allowed, the tutor is told, and the page gets rows without addresses', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pg-bridge-')), projects = join(root, 'projects'), home = join(root, 'boards');
  mkdirSync(join(projects, '-home'), {recursive: true});
  const fake = fakeSession(root, projects), keys = ['CLAUDE_BIN', 'PLAYGROUND_SESSION_FORK', 'PLAYGROUND_SESSION_STATELESS'], before = keys.map(k => process.env[k]);
  process.env.CLAUDE_BIN = fake.bin; delete process.env.PLAYGROUND_SESSION_FORK; delete process.env.PLAYGROUND_SESSION_STATELESS;
  const status = {mcpServers: [
    {name: 'claude.ai Google Drive', status: 'connected', config: {url: 'https://drivemcp.googleapis.com/mcp/v1'}, tools: [{name: 'search_files', annotations: {readOnly: true}}, {name: 'create_file', annotations: {}}]},
    {name: 'claude.ai Gmail', status: 'connected', config: {url: 'https://gmailmcp.googleapis.com/mcp/v1'}, tools: [{name: 'search_threads', annotations: {readOnly: true}}, {name: 'send_message', annotations: {}}]},
    {name: 'treg', status: 'connected', config: {url: 'https://treg.to/mcp/'}, tools: [{name: 'call', annotations: {}}]}]};
  const s = createServer('secret-token', createSessions({projects, store: join(root, 'store.json'), home}), createConnectors({dir: root, probe: async () => readStatus(status)})).listen(0, '127.0.0.1');
  await new Promise(r => s.once('listening', r));
  const at = `http://127.0.0.1:${s.address().port}/v1`, auth = {Authorization: 'Bearer secret-token'};
  const chat = () => fetch(`${at}/chat/completions`, {method: 'POST', headers: auth, body: JSON.stringify({model: 'claude-opus-5-5?board=boardboard1&panel=panelpanel1', messages: [{role: 'system', content: 'RULES'}, {role: 'user', content: 'begin'}]})}).then(r => r.json());
  try {
    assert.equal((await fetch(`${at}/connectors`)).status, 401);
    const page = await (await fetch(`${at}/connectors`, {headers: auth})).json();
    assert.deepEqual(page.connectors.map(c => [c.id, c.state, c.on]), [['drive', 'connected', true], ['calendar', 'absent', true], ['notion', 'absent', true], ['gmail', 'connected', false]]);
    assert.deepEqual(page.others, ['treg']);
    assert.ok(!JSON.stringify(page).includes('googleapis'));
    await chat();
    const call = fake.read().at(-1), arg = f => call.args[call.args.indexOf(f) + 1], allowed = arg('--allowedTools').split(',');
    assert.ok(allowed.includes('mcp__claude_ai_Google_Drive__search_files') && allowed.includes('mcp__board__open_page'));
    assert.ok(!allowed.some(t => /create_file|Gmail|treg/.test(t)));
    assert.deepEqual(arg('--disallowedTools').split(','), ['mcp__claude_ai_Google_Drive__create_file', 'mcp__claude_ai_Gmail', 'mcp__treg']);
    assert.ok(!call.args.includes('--strict-mcp-config') && arg('--setting-sources') === 'user' && arg('--permission-mode') === 'dontAsk');
    assert.match(arg('--system-prompt'), /to read only: Google Drive\./);
    assert.equal(call.quiet, null);  // the flag also stops claude.ai connectors loading, so a gated turn runs without it
    // an id the registry does not hold is refused; Gmail turned on reaches the next turn as search and read only
    assert.equal((await fetch(`${at}/connectors`, {method: 'POST', headers: auth, body: JSON.stringify({id: 'treg', on: true})})).status, 400);
    const turned = await (await fetch(`${at}/connectors`, {method: 'POST', headers: auth, body: JSON.stringify({id: 'gmail', on: true})})).json();
    assert.equal(turned.connectors.find(c => c.id === 'gmail').on, true);
    await chat();
    const next = fake.read().at(-1), nextAllowed = next.args[next.args.indexOf('--allowedTools') + 1].split(',');
    assert.ok(nextAllowed.includes('mcp__claude_ai_Gmail__search_threads') && !nextAllowed.some(t => /send_message/.test(t)));
    assert.ok(next.args[next.args.indexOf('--disallowedTools') + 1].split(',').includes('mcp__claude_ai_Gmail__send_message'));
  } finally {
    s.close();
    keys.forEach((k, i) => before[i] === undefined ? delete process.env[k] : (process.env[k] = before[i]));
  }
});

test('a request dropped before its first words does not take the bridge down when claude writes on after the cancel', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pg-bridge-')), bin = join(root, 'claude'), before = process.env.CLAUDE_BIN;
  // a claude that shrugs off SIGTERM and writes its first words only after the request is gone
  writeFileSync(bin, `#!/usr/bin/env node
process.on('SIGTERM', () => {});
setTimeout(() => {
  console.log(JSON.stringify({type: 'stream_event', event: {type: 'content_block_delta', delta: {type: 'text_delta', text: 'late words'}}}));
  console.log(JSON.stringify({type: 'result', result: 'late words', session_id: 's', usage: {input_tokens: 1, output_tokens: 1}}));
  process.exit(0);
}, 1200);
`);
  chmodSync(bin, 0o755);
  process.env.CLAUDE_BIN = bin;
  const s = createServer('secret-token').listen(0, '127.0.0.1');
  await new Promise(r => s.once('listening', r));
  const url = `http://127.0.0.1:${s.address().port}/v1/chat/completions`;
  const crashed = [];
  const onCrash = e => crashed.push(e);
  process.on('uncaughtException', onCrash);
  try {
    const ctl = new AbortController();
    const going = fetch(url, {method: 'POST', signal: ctl.signal, headers: {Authorization: 'Bearer secret-token'}, body: JSON.stringify({model: 'claude-haiku-5-5', stream: true, messages: [{role: 'user', content: 'hi'}]})}).catch(() => 'dropped');
    setTimeout(() => ctl.abort(), 600);  // (after the stand-in is up and listening for SIGTERM)
    assert.equal(await going, 'dropped');
    await new Promise(r => setTimeout(r, 1200));
    assert.deepEqual(crashed.map(e => e.message), []);
  } finally {
    process.off('uncaughtException', onCrash);
    s.close();
    before === undefined ? delete process.env.CLAUDE_BIN : (process.env.CLAUDE_BIN = before);
  }
});

test('a slow whiteboard tool says what is under way the moment it starts, and takes the line down when it answers', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pg-bridge-')), bin = join(root, 'claude'), before = process.env.CLAUDE_BIN;
  const ev = [
    {type: 'stream_event', event: {type: 'content_block_start', content_block: {type: 'tool_use', id: 't1', name: 'mcp__board__set_map'}}},
    {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 't1', content: 'Rewritten'}]}},
    {type: 'stream_event', event: {type: 'content_block_start', content_block: {type: 'text'}}},
    {type: 'stream_event', event: {type: 'content_block_delta', delta: {type: 'text_delta', text: '<plan>\nCutting\n</plan>\nI cut it.\n'}}},
    {type: 'result', result: 'I cut it.', session_id: 's', usage: {input_tokens: 1, output_tokens: 1}},
  ];
  writeFileSync(bin, `#!/usr/bin/env node\nprocess.stdin.resume().on('end', () => { for (const e of ${JSON.stringify(ev)}) console.log(JSON.stringify(e)); });\n`);
  chmodSync(bin, 0o755);
  process.env.CLAUDE_BIN = bin;
  const s = createServer('secret-token').listen(0, '127.0.0.1');
  await new Promise(r => s.once('listening', r));
  try {
    const r = await fetch(`http://127.0.0.1:${s.address().port}/v1/chat/completions`, {method: 'POST', headers: {Authorization: 'Bearer secret-token'}, body: JSON.stringify({model: 'claude-haiku-5-5', stream: true, messages: [{role: 'user', content: 'skip'}]})});
    const said = (await r.text()).split('\n').filter(l => l.startsWith('data: {')).map(l => JSON.parse(l.slice(6)).choices?.[0]?.delta?.content ?? '').join('');
    const on = said.indexOf('<pg-action>{"do":"status","text":"Rewriting your map","map":true}</pg-action>'), off = said.indexOf('<pg-action>{"do":"status","text":""}</pg-action>');
    assert.ok(on === 0, said);
    assert.ok(off > on && off < said.indexOf('I cut it.'), said);
  } finally {
    s.close();
    before === undefined ? delete process.env.CLAUDE_BIN : (process.env.CLAUDE_BIN = before);
  }
});

test('every tool-first turn says what it is doing as the call starts: a web search, opening a video', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pg-bridge-')), bin = join(root, 'claude'), before = process.env.CLAUDE_BIN;
  const ev = [
    {type: 'stream_event', event: {type: 'content_block_start', content_block: {type: 'tool_use', id: 'w1', name: 'WebSearch'}}},
    {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 'w1', content: 'results'}]}},
    {type: 'stream_event', event: {type: 'content_block_start', content_block: {type: 'tool_use', id: 'v1', name: 'mcp__board__open_video'}}},
    {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 'v1', content: 'opened', is_error: true}]}},
    {type: 'stream_event', event: {type: 'content_block_start', content_block: {type: 'text'}}},
    {type: 'stream_event', event: {type: 'content_block_delta', delta: {type: 'text_delta', text: '<plan>\nSourcing\n</plan>\nHere it is.\n'}}},
    {type: 'result', result: 'Here it is.', session_id: 's', usage: {input_tokens: 1, output_tokens: 1}},
  ];
  writeFileSync(bin, `#!/usr/bin/env node\nprocess.stdin.resume().on('end', () => { for (const e of ${JSON.stringify(ev)}) console.log(JSON.stringify(e)); });\n`);
  chmodSync(bin, 0o755);
  process.env.CLAUDE_BIN = bin;
  const s = createServer('secret-token').listen(0, '127.0.0.1');
  await new Promise(r => s.once('listening', r));
  try {
    const r = await fetch(`http://127.0.0.1:${s.address().port}/v1/chat/completions`, {method: 'POST', headers: {Authorization: 'Bearer secret-token'}, body: JSON.stringify({model: 'claude-haiku-5-5', stream: true, messages: [{role: 'user', content: 'source?'}]})});
    const said = (await r.text()).split('\n').filter(l => l.startsWith('data: {')).map(l => JSON.parse(l.slice(6)).choices?.[0]?.delta?.content ?? '').join('');
    const web = said.indexOf('"text":"Searching the web"'), vid = said.indexOf('"text":"Finding the video"');
    assert.equal(said.indexOf('<pg-action>'), 0, said);
    assert.ok(web > 0 && vid > web && vid < said.indexOf('Here it is.'), said);
    assert.equal(said.split('{"do":"status","text":""}').length - 1, 2, `each status comes down: ${said}`);
  } finally {
    s.close();
    before === undefined ? delete process.env.CLAUDE_BIN : (process.env.CLAUDE_BIN = before);
  }
});

test('prose the session writes after its question with choices went out is not passed on', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pg-bridge-')), bin = join(root, 'claude'), before = process.env.CLAUDE_BIN;
  const questions = [{id: 'known', header: 'Background', prompt: 'What do you already know?', options: [{label: 'Newcomer', preset: true}, {label: 'Some ML'}], skip: true}];
  const ev = [
    {type: 'stream_event', event: {type: 'content_block_start', content_block: {type: 'text'}}},
    {type: 'stream_event', event: {type: 'content_block_delta', delta: {type: 'text_delta', text: 'Two quick taps first.\n'}}},
    {type: 'assistant', message: {content: [{type: 'tool_use', id: 'a1', name: 'mcp__board__ask_learner', input: {questions}}]}},
    {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 'a1', content: [{type: 'text', text: 'The chat is showing the learner your question with its choices to tap. Stop here: end your turn now, with no more words.'}]}]}},
    {type: 'stream_event', event: {type: 'content_block_start', content_block: {type: 'text'}}},
    {type: 'stream_event', event: {type: 'content_block_delta', delta: {type: 'text_delta', text: "Waiting on your taps above. Pick what fits, or say skip and I'll draft the map.\n"}}},
    {type: 'result', result: 'x', session_id: 's', usage: {input_tokens: 1, output_tokens: 1}},
  ];
  writeFileSync(bin, `#!/usr/bin/env node\nprocess.stdin.resume().on('end', () => { for (const e of ${JSON.stringify(ev)}) console.log(JSON.stringify(e)); });\n`);
  chmodSync(bin, 0o755);
  process.env.CLAUDE_BIN = bin;
  const s = createServer('secret-token').listen(0, '127.0.0.1');
  await new Promise(r => s.once('listening', r));
  try {
    const r = await fetch(`http://127.0.0.1:${s.address().port}/v1/chat/completions`, {method: 'POST', headers: {Authorization: 'Bearer secret-token'}, body: JSON.stringify({model: 'claude-haiku-5-5', stream: true, messages: [{role: 'user', content: 'read the frontier research'}]})});
    const said = (await r.text()).split('\n').filter(l => l.startsWith('data: {')).map(l => JSON.parse(l.slice(6)).choices?.[0]?.delta?.content ?? '').join('');
    assert.match(said, /Two quick taps first\./);
    assert.match(said, /<pg-action>\{"do":"ask"/);
    assert.doesNotMatch(said, /Waiting on your taps/);
  } finally {
    s.close();
    before === undefined ? delete process.env.CLAUDE_BIN : (process.env.CLAUDE_BIN = before);
  }
});

// R4 finding 12. The session's own list names the tool mcp__board__set_steps; the rules said "set_steps", and one project
// start in three the session called that, was told "No such tool available", and put the steps in the chat instead.
function misnamingSession(root, projects, {always = false} = {}) {
  const bin = join(root, 'claude-misnames'), calls = join(root, 'misname-calls.jsonl');
  writeFileSync(bin, `#!/usr/bin/env node
const fs = require('fs'), path = require('path'); let input = '';
process.stdin.on('data', d => input += d).on('end', () => {
  const args = process.argv.slice(2), at = f => args[args.indexOf(f) + 1], again = args.includes('--resume');
  fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify({args, input}) + '\\n');
  const id = again ? at('--resume') : at('--session-id');
  if (!again) fs.writeFileSync(path.join(${JSON.stringify(join(projects, '-home'))}, id + '.jsonl'), JSON.stringify({cwd: process.cwd()}) + '\\n');
  const out = o => console.log(JSON.stringify(o)), say = t => { out({type: 'stream_event', event: {type: 'content_block_start', content_block: {type: 'text'}}}); out({type: 'stream_event', event: {type: 'content_block_delta', delta: {type: 'text_delta', text: t}}}); };
  out({type: 'system', subtype: 'init', apiKeySource: 'none'});
  if (!again) say('<plan>\\nDrafting your steps\\n</plan>\\n');
  if (again && !${always}) {
    out({type: 'assistant', message: {content: [{type: 'tool_use', id: 't2', name: 'mcp__board__set_steps', input: {steps: [{text: 'Code the payoff'}]}}]}});
    out({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 't2', content: 'Kept.'}]}});
    say('Five steps are on your map.');
  } else {
    out({type: 'assistant', message: {content: [{type: 'tool_use', id: 't1', name: 'set_steps', input: {steps: [{text: 'Code the payoff'}]}}]}});
    out({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 't1', is_error: true, content: '<tool_use_error>Error: No such tool available: set_steps</tool_use_error>'}]}});
    say("I couldn't save steps to your map from here, so they're below in the chat.");
  }
  out({type: 'result', result: 'unused', session_id: id, usage: {input_tokens: 5, output_tokens: 2}});
});
`);
  chmodSync(bin, 0o755);
  return {bin, read: () => readFileSync(calls, 'utf8').trim().split('\n').map(l => JSON.parse(l))};
}
async function withSession(fakeOf, run) {
  const root = mkdtempSync(join(tmpdir(), 'pg-bridge-')), projects = join(root, 'projects');
  mkdirSync(join(projects, '-home'), {recursive: true});
  const fake = fakeOf(root, projects), keys = ['CLAUDE_BIN', 'PLAYGROUND_SESSION_FORK', 'PLAYGROUND_SESSION_STATELESS', 'PG_BROWSER_FILE'], before = keys.map(k => process.env[k]);
  process.env.CLAUDE_BIN = fake.bin; delete process.env.PLAYGROUND_SESSION_FORK; delete process.env.PLAYGROUND_SESSION_STATELESS; process.env.PG_BROWSER_FILE = join(root, 'no-browser.json');
  const s = createServer('secret-token', createSessions({projects, store: join(root, 'store.json'), home: join(root, 'boards')}), closed).listen(0, '127.0.0.1');
  await new Promise(r => s.once('listening', r));
  const ask = (rules, said, kind = 'channel') => fetch(`http://127.0.0.1:${s.address().port}/v1/chat/completions`, {method: 'POST', headers: {Authorization: 'Bearer secret-token', 'x-pg-chat': kind},
    body: JSON.stringify({model: 'claude-opus-5-5?board=boardboard1&panel=panelpanel1', messages: [{role: 'system', content: rules}, {role: 'user', content: said}]})}).then(r => r.json()).then(r => r.choices[0].message.content);
  try { await run(ask, fake); } finally { s.close(); keys.forEach((k, i) => before[i] === undefined ? delete process.env[k] : (process.env[k] = before[i])); }
}

test('a session reads each tool it has under the name its own tool list gives it in the rules, and the learner\'s own words are never rewritten', async () => {
  await withSession(fakeSession, async (ask, fake) => {
    await ask('Then call set_steps with three to six steps. The Map is written with set_map on the main session.', 'The ids in square brackets are for set_steps only.');
    const call = fake.read().at(-1), rules = call.args[call.args.indexOf('--system-prompt') + 1], allowed = call.args[call.args.indexOf('--allowedTools') + 1].split(',');
    assert.ok(allowed.includes('mcp__board__set_steps') && !allowed.includes('mcp__board__set_map'));
    assert.match(rules, /Then call mcp__board__set_steps with three to six steps\./);
    assert.match(rules, /written with set_map on the main session/);  // not this chat's tool: it has no other name here
    assert.doesNotMatch(rules, /(?<!mcp__board__)\b(ask_learner|offer_learner|set_steps|open_video)\b/);  // the bridge's own rules too
    assert.equal(call.input, 'The ids in square brackets are for set_steps only.');
  });
});

test('a tool called by its short name is asked for once more by its real name, and what the session wrote after the failure is not passed on', async () => {
  await withSession(misnamingSession, async (ask, fake) => {
    const said = await ask('RULES', 'start the project');
    const [first, again, ...more] = fake.read();
    assert.deepEqual(more, []);
    assert.equal(again.args[again.args.indexOf('--resume') + 1], first.args[first.args.indexOf('--session-id') + 1]);
    assert.ok(!again.args.includes('--session-id'));
    assert.match(again.input, /"set_steps"[\s\S]*mcp__board__set_steps/);
    assert.doesNotMatch(said, /couldn't save/);
    assert.match(said, /^<plan>\nDrafting your steps\n<\/plan>\n[\s\S]*Five steps are on your map\.$/);
    assert.equal(said.split('<plan>').length, 2);
  });
});

test('a session that misnames the tool again is not asked a third time, and its own words about it stand', async () => {
  await withSession((root, projects) => misnamingSession(root, projects, {always: true}), async (ask, fake) => {
    const said = await ask('RULES', 'start the project');
    assert.equal(fake.read().length, 2);
    assert.match(said, /couldn't save steps to your map/);
  });
});

// R4 finding 15: one answer held the same paragraph twice. The session wrote it, made its offer (three times over), was
// told "if you have already written this answer, end your turn now", and wrote the paragraph again.
async function streamed(ev) {
  const root = mkdtempSync(join(tmpdir(), 'pg-bridge-')), bin = join(root, 'claude'), before = process.env.CLAUDE_BIN;
  writeFileSync(bin, `#!/usr/bin/env node\nprocess.stdin.resume().on('end', () => { for (const e of ${JSON.stringify(ev)}) console.log(JSON.stringify(e)); });\n`);
  chmodSync(bin, 0o755);
  process.env.CLAUDE_BIN = bin;
  const s = createServer('secret-token').listen(0, '127.0.0.1');
  await new Promise(r => s.once('listening', r));
  try {
    const r = await fetch(`http://127.0.0.1:${s.address().port}/v1/chat/completions`, {method: 'POST', headers: {Authorization: 'Bearer secret-token'}, body: JSON.stringify({model: 'claude-haiku-5-5', stream: true, messages: [{role: 'user', content: 'hi'}]})});
    return (await r.text()).split('\n').filter(l => l.startsWith('data: {')).map(l => JSON.parse(l.slice(6)).choices?.[0]?.delta?.content ?? '').join('');
  } finally { s.close(); before === undefined ? delete process.env.CLAUDE_BIN : (process.env.CLAUDE_BIN = before); }
}
const OFFER = {kind: 'start_project', prompt: 'Start a project to build a tiny transformer?', topic: 'a tiny transformer', options: [{label: 'Start it'}]};
const offerCall = id => [{type: 'assistant', message: {content: [{type: 'tool_use', id, name: 'mcp__board__offer_learner', input: OFFER}]}}, {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: id, content: 'The chat box will show the learner your offer.'}]}}];
const prose = text => [{type: 'stream_event', event: {type: 'content_block_start', content_block: {type: 'text'}}}, {type: 'stream_event', event: {type: 'content_block_delta', delta: {type: 'text_delta', text}}}];
const END = {type: 'result', result: 'x', session_id: 's', usage: {input_tokens: 1, output_tokens: 1}};

test('an answer written before its offer is not written again after it', async () => {
  const para = 'A tiny transformer is a good build, and these sources fit it.';
  const said = await streamed([...prose(`<plan>\nStarting\n</plan>\n\n${para}`), ...offerCall('o1'), ...offerCall('o2'), ...prose(para), END]);
  assert.equal(said.split(para).length - 1, 1, said);
  assert.match(said, /<pg-action>\{"do":"offer"/);
});

test('an offer made before any words still lets the answer be written after it', async () => {
  const said = await streamed([...prose('<plan>\nStarting\n</plan>\n'), ...offerCall('o1'), ...prose('A tiny transformer is a good build.'), END]);
  assert.match(said, /A tiny transformer is a good build\./);
});

test('a question with choices ends the turn a moment after its result, even when claude goes on to ask the model again', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pg-bridge-ask-')), bin = join(root, 'claude');
  const q = {questions: [{id: 'goal', header: 'Goal', prompt: 'Take this goal?', options: [{label: 'Yes'}, {label: 'Another'}]}]};
  writeFileSync(bin, `#!/usr/bin/env node
process.stdin.resume().on('end', () => {
  const say = o => console.log(JSON.stringify({session_id: 'sess-1', ...o}));
  say({type: 'system', subtype: 'init', apiKeySource: 'none'});
  say({type: 'assistant', message: {usage: {input_tokens: 7, output_tokens: 3}, content: [{type: 'tool_use', id: 't1', name: 'mcp__board__ask_learner', input: ${JSON.stringify(q)}}]}});
  say({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 't1', content: [{type: 'text', text: 'The chat is showing the learner your question. Stop here: end your turn now.'}]}]}});
  setInterval(() => {}, 1000);  // the next model call that never comes back
});
`);
  chmodSync(bin, 0o755);
  const keys = ['CLAUDE_BIN', 'PLAYGROUND_SESSION_FORK', 'PLAYGROUND_SESSION_STATELESS'], before = keys.map(k => process.env[k]);
  process.env.CLAUDE_BIN = bin; delete process.env.PLAYGROUND_SESSION_FORK; process.env.PLAYGROUND_SESSION_STATELESS = '1';
  const s = createServer('secret-token', undefined, closed).listen(0, '127.0.0.1');
  await new Promise(r => s.once('listening', r));
  try {
    const t0 = Date.now();
    const r = await fetch(`http://127.0.0.1:${s.address().port}/v1/chat/completions`, {method: 'POST', headers: {Authorization: 'Bearer secret-token'},
      body: JSON.stringify({model: 'claude-sonnet-5-5?board=boardboard1&panel=panelpanel1', messages: [{role: 'system', content: 'RULES'}, {role: 'user', content: 'a project on qubits'}]})}).then(x => x.json());
    assert.ok(Date.now() - t0 < 3000, `answered in ${Date.now() - t0} ms`);
    assert.match(r.choices[0].message.content, /<pg-action>.*"do":"ask"/s, 'the question reaches the chat');
  } finally {
    s.close();
    keys.forEach((k, i) => (before[i] === undefined ? delete process.env[k] : (process.env[k] = before[i])));
  }
});
