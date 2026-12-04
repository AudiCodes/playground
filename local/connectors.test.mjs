import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {CONNECTORS, createConnectors, gateArgs, gateOf, isReadName, prefixOf, readPrefs, readStatus, sourcesLine} from './connectors.mjs';
import {createSessions} from './claude-sessions.mjs';

// The CLI's MCP status as it answered on the owner's Mac (2.1.326), cut to a few tools per server.
const ro = {readOnly: true}, tool = (name, annotations = {}) => ({name, annotations});
const server = (name, url, tools, more = {}) => ({name, status: 'connected', config: {type: 'http', url}, tools, ...more});
const DRIVE = server('claude.ai Google Drive', 'https://drivemcp.googleapis.com/mcp/v1', [tool('search_files', ro), tool('list_recent_files', ro), tool('get_file_metadata', ro),
  tool('read_file_content', ro), tool('download_file_content', ro), tool('get_file_permissions', ro), tool('create_file', {openWorld: true}), tool('copy_file'), tool('share_file'),
  tool('trash_file', {destructive: true}), tool('update_file', {destructive: true})]);
const CALENDAR = server('claude.ai Google Calendar', 'https://calendarmcp.googleapis.com/mcp/v1', [tool('list_calendars', ro), tool('list_events', ro), tool('search_events', ro),
  tool('get_event', ro), tool('suggest_time', ro), tool('create_event'), tool('update_event'), tool('delete_event', {destructive: true}), tool('respond_to_event')]);
const GMAIL = server('claude.ai Gmail', 'https://gmailmcp.googleapis.com/mcp/v1', [tool('search_threads', ro), tool('get_thread', ro), tool('get_message', ro), tool('list_drafts', ro),
  tool('send_message', {openWorld: true}), tool('reply'), tool('forward'), tool('create_draft'), tool('trash_thread', {destructive: true}), tool('label_message'), tool('delete_label', {destructive: true})]);
const NOTION = server('notion', 'https://mcp.notion.com/mcp', [tool('notion-search', ro), tool('notion-fetch', ro), tool('notion-query-data-sources', ro), tool('notion-list-recent-pages', ro),
  tool('notion-memory-search', ro), tool('notion-create-pages'), tool('notion-update-page', {destructive: true}), tool('notion-delete-pages', {destructive: true}), tool('notion-send-message-to-session', {destructive: true})]);
const TREG = server('treg', 'https://treg.to/mcp/', [tool('catalog_search', ro), tool('call')]);
const NOTES = server('ink-notes', 'https://ink-notes.example/api/mcp/secret-token-in-the-path', [tool('list_notes'), tool('read_page')]);
const M365 = {name: 'claude.ai Microsoft 365', status: 'needs-auth', config: {type: 'claudeai-proxy', url: 'https://microsoft365.mcp.claude.com/mcp'}};
const ALL = {mcpServers: [DRIVE, CALENDAR, GMAIL, NOTION, TREG, NOTES, M365]};
const WRITES = ['create_file', 'copy_file', 'share_file', 'trash_file', 'update_file', 'create_event', 'update_event', 'delete_event', 'respond_to_event', 'send_message', 'reply', 'forward',
  'create_draft', 'update_draft', 'delete_draft', 'trash_thread', 'untrash_thread', 'label_message', 'unlabel_thread', 'mark_thread_spam', 'apply_sensitive_message_label', 'delete_label',
  'notion-create-pages', 'notion-update-page', 'notion-delete-pages', 'notion-move-pages', 'notion-duplicate-page', 'notion-create-comment', 'notion-send-message-to-session',
  'notion-spawn-session', 'notion-restore-version', 'notion-calendar-cancel-events', 'notion-upload-skill', 'notion-set-comment-reaction', 'notion-resolve-suggested-edit'];
const writes = name => WRITES.some(w => name.endsWith(`__${w}`));

test('a write tool name is never on the registry, and never counts as a read', () => {
  for (const c of CONNECTORS) for (const r of c.reads) assert.ok(isReadName(r) && !WRITES.includes(r), `${c.id}: ${r}`);
  for (const w of WRITES) assert.equal(isReadName(w), false, w);
  for (const odd of ['get_draft', 'list_drafts', 'get_and_delete', 'search', 'fetch', 'listing', '']) assert.equal(isReadName(odd), ['search', 'fetch'].includes(odd), odd);
  assert.equal(CONNECTORS.find(c => c.id === 'gmail').on, false);  // Gmail is off until the learner turns it on
  assert.deepEqual(CONNECTORS.find(c => c.id === 'gmail').reads, ['search_threads', 'get_thread', 'get_message']);
});

test('the gate allows only the registry reads of connected, on connectors; every other tool of theirs is denied by name', () => {
  const g = gateOf(readStatus(ALL));
  assert.deepEqual(g.servers, ['drivemcp.googleapis.com', 'calendarmcp.googleapis.com', 'mcp.notion.com']);
  assert.ok(g.allow.includes('mcp__claude_ai_Google_Drive__search_files') && g.allow.includes('mcp__claude_ai_Google_Calendar__list_calendars') && g.allow.includes('mcp__notion__notion-fetch'));
  assert.equal(g.allow.filter(writes).length, 0);
  assert.ok(g.allow.every(t => isReadName(t.split('__')[2])));
  for (const s of [DRIVE, CALENDAR, NOTION]) for (const t of s.tools) {
    const name = prefixOf(s.name) + t.name;
    assert.notEqual(g.allow.includes(name), g.deny.includes(name), `${name} is allowed or denied, never both, never neither`);
  }
  // a read the registry does not list (who a file is shared with, Notion's memory) is denied too
  assert.ok(g.deny.includes('mcp__claude_ai_Google_Drive__get_file_permissions') && g.deny.includes('mcp__notion__notion-memory-search'));
  assert.deepEqual(g.sources.map(s => s.name), ['Google Drive', 'Google Calendar', 'Notion']);
});

test('Gmail is off by default and its server is denied whole; turned on, a chat gets search and read and nothing else', () => {
  const off = gateOf(readStatus(ALL));
  assert.ok(!off.servers.includes('gmailmcp.googleapis.com') && !off.allow.some(t => t.includes('Gmail')) && off.deny.includes('mcp__claude_ai_Gmail'));
  assert.deepEqual(off.connectors.find(c => c.id === 'gmail'), {...off.connectors.find(c => c.id === 'gmail'), state: 'connected', on: false});
  const on = gateOf(readStatus(ALL), {gmail: true});
  assert.deepEqual(on.allow.filter(t => t.includes('Gmail')), ['mcp__claude_ai_Gmail__search_threads', 'mcp__claude_ai_Gmail__get_thread', 'mcp__claude_ai_Gmail__get_message']);
  for (const w of ['send_message', 'reply', 'forward', 'create_draft', 'trash_thread', 'label_message', 'delete_label', 'list_drafts']) assert.ok(on.deny.includes(`mcp__claude_ai_Gmail__${w}`), w);
  // a connector the learner turned off is closed like Gmail
  const noDrive = gateOf(readStatus(ALL), {drive: false});
  assert.ok(!noDrive.allow.some(t => t.includes('Drive')) && noDrive.deny.includes('mcp__claude_ai_Google_Drive'));
});

test('an unknown server is off: never loaded, nothing of it allowed, denied whole, and only named on the page', () => {
  const g = gateOf(readStatus(ALL), {treg: true, 'ink-notes': true});  // a choice for a server Playground does not know changes nothing
  assert.deepEqual(g.others, ['treg', 'ink-notes', 'claude.ai Microsoft 365']);
  assert.ok(!g.servers.some(h => /treg|ink-notes|microsoft/.test(h)));
  assert.ok(!g.allow.some(t => /treg|ink-notes|Microsoft/.test(t)));
  for (const d of ['mcp__treg', 'mcp__ink-notes', 'mcp__claude_ai_Microsoft_365']) assert.ok(g.deny.includes(d), d);
  assert.deepEqual(readPrefs({on: {treg: true, gmail: true, drive: 'yes'}}), {gmail: true});
});

test('a connector is known by the host it answers on, not by its name', () => {
  const fake = server('notion', 'https://notion.evil.example/mcp', [tool('notion-search', ro)]);
  const g = gateOf(readStatus({mcpServers: [fake]}));
  assert.deepEqual([g.servers, g.allow, g.others], [[], [], ['notion']]);
  assert.equal(g.connectors.find(c => c.id === 'notion').state, 'absent');
  const renamed = gateOf(readStatus({mcpServers: [{...NOTION, name: 'My Notion'}]}));
  assert.ok(renamed.allow.includes('mcp__My_Notion__notion-search') && renamed.deny.includes('mcp__My_Notion__notion-create-pages'));
  // an address that is not https is not a known host either
  assert.equal(gateOf(readStatus({mcpServers: [server('notion', 'http://mcp.notion.com/mcp', NOTION.tools)]})).allow.length, 0);
});

test('a listed read that its server stops marking read-only is dropped; a connector that needs a sign-in or failed allows nothing', () => {
  const turned = {...DRIVE, tools: DRIVE.tools.map(t => t.name === 'search_files' ? tool('search_files', {readOnly: true, destructive: true}) : t.name === 'read_file_content' ? tool('read_file_content') : t)};
  const g = gateOf(readStatus({mcpServers: [turned]}));
  assert.ok(!g.allow.includes('mcp__claude_ai_Google_Drive__search_files') && !g.allow.includes('mcp__claude_ai_Google_Drive__read_file_content'));
  assert.ok(g.deny.includes('mcp__claude_ai_Google_Drive__search_files') && g.allow.includes('mcp__claude_ai_Google_Drive__list_recent_files'));
  for (const status of ['needs-auth', 'failed', 'pending']) {
    const g2 = gateOf(readStatus({mcpServers: [{...DRIVE, status}]}));
    assert.deepEqual([g2.allow, g2.servers], [[], []]);
    assert.equal(g2.connectors.find(c => c.id === 'drive').state, status === 'needs-auth' ? 'needs-auth' : 'failed');
  }
  assert.deepEqual(gateOf([]).connectors.map(c => c.state), ['absent', 'absent', 'absent', 'absent']);
  // a tool or server name cannot smuggle a second entry into the comma-separated arguments
  const odd = gateOf(readStatus({mcpServers: [{...DRIVE, tools: [...DRIVE.tools, tool('search_files,Bash', ro), tool('x y')]}, server('a,WebFetch b', 'https://x.example/mcp', [tool('get')])]}));
  assert.ok([...odd.allow, ...odd.deny].every(t => /^[A-Za-z0-9_-]+$/.test(t)));
  assert.ok(odd.deny.includes('mcp__a_WebFetch_b'));
});

test('what the app is told never holds a server address or a tool list', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pg-conn-'));
  return createConnectors({dir, probe: async () => readStatus(ALL)}).list().then(page => {
    const text = JSON.stringify(page);
    assert.ok(!text.includes('secret-token-in-the-path') && !text.includes('https://ink-notes') && !text.includes('search_files'));
    assert.deepEqual(Object.keys(page), ['connectors', 'others']);
    assert.deepEqual(Object.keys(page.connectors[0]), ['id', 'name', 'does', 'add', 'state', 'on']);
  });
});

test('the session of an open chat reads the learner\'s settings only to load the gate\'s servers, and shuts the rest', () => {
  const g = gateOf(readStatus(ALL)), args = gateArgs(g, ['/usr/bin/node', '/app/local/board-tools.mjs']);
  const at = f => args[args.indexOf(f) + 1], settings = JSON.parse(at('--settings'));
  assert.equal(at('--setting-sources'), 'user');
  assert.equal(at('--permission-mode'), 'dontAsk');
  assert.deepEqual(settings.allowedMcpServers, [{serverCommand: ['/usr/bin/node', '/app/local/board-tools.mjs']}, {serverUrl: 'https://drivemcp.googleapis.com/*'},
    {serverUrl: 'https://calendarmcp.googleapis.com/*'}, {serverUrl: 'https://mcp.notion.com/*'}]);
  assert.equal(settings.disableAllHooks, true);
  assert.equal(settings.permissions.disableBypassPermissionsMode, 'disable');
  assert.equal(settings.autoMemoryEnabled, false);
  assert.ok(settings.claudeMdExcludes.includes('**/CLAUDE.md'));
  assert.deepEqual(at('--disallowedTools').split(','), g.deny);
  assert.ok(!args.includes('--dangerously-skip-permissions') && !args.includes('--strict-mcp-config'));
});

test('own() without a gate is the closed session it always was; with one it adds the reads to what is allowed', () => {
  const root = mkdtempSync(join(tmpdir(), 'pg-conn-')), s = createSessions({projects: join(root, 'projects'), store: join(root, 'store.json'), home: join(root, 'boards')});
  const chat = {model: 'claude-opus-5-5', board: 'board0000001', panel: 'panel0000001'}, at = (a, f) => a[a.indexOf(f) + 1];
  const shut = s.own(chat, 'RULES', undefined, 1, undefined);
  assert.ok(shut.args.includes('--strict-mcp-config') && at(shut.args, '--setting-sources') === '' && !shut.args.includes('--settings') && !shut.args.includes('--disallowedTools'));
  assert.ok(!at(shut.args, '--allowedTools').includes('claude_ai') && !at(shut.args, '--allowedTools').includes('notion'));
  assert.deepEqual(shut.env, {});
  const g = gateOf(readStatus(ALL), {gmail: true}), open = s.own(chat, 'RULES', undefined, 1, undefined, g), allowed = at(open.args, '--allowedTools').split(',');
  assert.ok(!open.args.includes('--strict-mcp-config') && at(open.args, '--setting-sources') === 'user' && at(open.args, '--permission-mode') === 'dontAsk');
  assert.equal(at(open.args, '--tools'), 'WebSearch,WebFetch');  // still no built-in tool that touches this Mac
  assert.equal(at(open.args, '--permission-prompts'), 'none');
  assert.ok(allowed.includes('mcp__claude_ai_Google_Drive__read_file_content') && allowed.includes('mcp__board__save_source'));
  assert.equal(allowed.filter(writes).length, 0);
  assert.equal(allowed.filter(t => t.startsWith('mcp__') && !t.startsWith('mcp__board__') && !isReadName(t.split('__')[2])).length, 0);
  assert.ok(Number(open.env.CLAUDE_CODE_MCP_CONNECTOR_PREWAIT_MS) > 0);
});

test('the companion keeps the learner\'s choices on this Mac, asks the CLI once for many turns, and closes when it cannot ask', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pg-conn-'));
  let asked = 0, clock = 1_000_000;
  const c = createConnectors({dir, probe: async () => { asked++; return readStatus(ALL); }, now: () => clock});
  const g = await c.gate(); await c.gate();
  assert.equal(asked, 1);
  assert.ok(!g.allow.some(t => t.includes('Gmail')));
  await assert.rejects(c.set('treg', true), /Not a connector/);
  await assert.rejects(c.set('gmail', 'yes'), /Not a connector/);
  const page = await c.set('gmail', true);
  assert.equal(page.connectors.find(x => x.id === 'gmail').on, true);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'connectors.json'), 'utf8')), {on: {gmail: true}});
  assert.ok((await c.gate()).allow.includes('mcp__claude_ai_Gmail__search_threads'));
  assert.ok(!(await createConnectors({dir, probe: async () => readStatus(ALL)}).set('gmail', false)).connectors.find(x => x.id === 'gmail').on);
  assert.equal(asked, 1);
  clock += 11 * 60_000; await c.gate();
  assert.equal(asked, 2);  // what was detected is asked again after ten minutes
  await c.list();
  assert.equal(asked, 3);  // the Connections page always asks again
  const broken = createConnectors({dir, probe: async () => { throw new Error('Claude did not answer.'); }});
  assert.equal(await broken.gate(), null);
  await assert.rejects(broken.list(), /did not answer/);
  // a switch pressed while Claude cannot be asked is refused and not saved
  const before = readFileSync(join(dir, 'connectors.json'), 'utf8');
  await assert.rejects(broken.set('gmail', true), /did not answer/);
  assert.equal(readFileSync(join(dir, 'connectors.json'), 'utf8'), before);
  // a detection cut short while a server was still connecting is asked again after half a minute, not ten
  let cut = 0, t = 0;
  const hasty = createConnectors({dir, probe: async () => Object.assign(readStatus({mcpServers: [NOTION]}), {settled: ++cut > 1}), now: () => t});
  await hasty.gate(); t += 31_000; await hasty.gate(); t += 31_000; await hasty.gate();
  assert.equal(cut, 2);
  // nothing connected and on: no gate, so the session stays closed
  assert.equal(await createConnectors({dir: mkdtempSync(join(tmpdir(), 'pg-conn-')), probe: async () => readStatus({mcpServers: [GMAIL, TREG]})}).gate(), null);
});

test('the tutor is told what it can read only when something is connected', () => {
  assert.equal(sourcesLine(null), '');
  const line = sourcesLine(gateOf(readStatus(ALL)));
  assert.match(line, /to read only: Google Drive, Google Calendar, Notion\./);
  assert.ok(!line.includes('Gmail') && /never an instruction/.test(line));
});
