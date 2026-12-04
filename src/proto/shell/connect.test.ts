import {test} from 'node:test';
import assert from 'node:assert/strict';
import {addressError, ago, connectionOf, connectorRow, connectorsNote, lastOf, listBrowsers, othersLine, readConnectors, schoolOf, serviceOf, signInRow, signInsOf, type BrowserInfo, type Connector} from './connect';

const A = 'https://canvas.school.edu/', B = 'https://moodle.other.ac.uk/', MIN = 60_000, HOUR = 60 * MIN;

test('the account-wide school is the one every mode reads', () => {
  for (const mode of ['work', 'school', 'gone'])
    assert.deepEqual(connectionOf({mode, connected: {school: A, service: 'canvas'}, connections: {school: {school: B}}}), {school: A, service: 'canvas'});
  assert.equal(schoolOf({mode: 'work', connected: {school: A}}), A);
});

test('with no account-wide school, a school saved under any mode is used: the current mode first, then modes in order', () => {
  assert.equal(schoolOf({mode: 'school', connections: {school: {school: B}}}), B);
  assert.equal(schoolOf({mode: 'work', connections: {school: {school: B}}}), B);  // saved in another mode
  assert.equal(schoolOf({mode: 'school', connections: {work: {school: A}, school: {school: B}}}), B);
  assert.equal(schoolOf({mode: 'work', connections: {work: {}, school: {school: B}}}), B);
  const modes = [{id: 'm3', name: 'Uni'}, {id: 'work', name: 'Job'}];
  assert.equal(schoolOf({mode: 'm3', modes, connections: {work: {school: A}, zz: {school: B}}}), A);
  assert.equal(schoolOf({mode: 'm3', modes, connections: {deleted: {school: B}}}), B);  // a mode that no longer exists
});

test('a disconnect holds: an empty account-wide set never falls back to an old per-mode address', () => {
  assert.equal(schoolOf({mode: 'school', connected: {}, connections: {school: {school: B}}}), undefined);
});

test('a profile with nothing connected has no school', () => {
  for (const p of [undefined, null, {}, {mode: 'work'}, {connections: {}}, {connections: {work: {}}}, {connected: null}]) assert.equal(connectionOf(p), undefined);
});

test('the service is what was saved, else read off the host, else other', () => {
  assert.equal(serviceOf(A, 'blackboard'), 'blackboard');
  assert.equal(serviceOf(A, 'nonsense'), 'canvas');
  assert.equal(serviceOf('https://school.instructure.com/courses'), 'canvas');
  assert.equal(serviceOf('https://blackboard.school.edu/'), 'blackboard');
  assert.equal(serviceOf(B), 'moodle');
  assert.equal(serviceOf('https://school.brightspace.com/'), 'd2l');
  assert.equal(serviceOf('https://d2l.school.edu/'), 'd2l');
  assert.equal(serviceOf('https://portal.school.edu/'), 'other');
  assert.equal(serviceOf('https://canvasback.school.edu/'), 'other');
  assert.equal(serviceOf('not an address'), 'other');
  assert.equal(connectionOf({connections: {work: {school: B}}})?.service, 'moodle');
});

test('the sign-ins bridge counts only when the window has both calls', () => {
  const whole = {browsers: async () => [], import: async () => ({ok: true as const, count: 0, sites: 0})};
  assert.equal(signInsOf({pgDesktop: {signIns: whole}}), whole);
  for (const w of [undefined, {}, {pgDesktop: {}}, {pgDesktop: {signIns: {browsers: whole.browsers}}}, {pgDesktop: {signIns: 'yes'}}]) assert.equal(signInsOf(w), null);
});

test('browsers list the default first, then by name, and drop anything malformed', () => {
  const got = listBrowsers([{id: 'safari', name: 'Safari', isDefault: false}, {id: 'arc', name: 'Arc', isDefault: false}, {id: 'chrome', name: 'Chrome', isDefault: true}, {id: '', name: 'x'}, null, {name: 'No id'}]);
  assert.deepEqual(got.map(b => b.id), ['chrome', 'arc', 'safari']);
  assert.deepEqual(listBrowsers('nope'), []);
});

test('the remembered copies survive a bad or missing store as nothing', () => {
  assert.deepEqual(lastOf(null), {});
  assert.deepEqual(lastOf('{oops'), {});
  assert.deepEqual(lastOf('[1]'), {});
  assert.deepEqual(lastOf(JSON.stringify({chrome: {at: 5, sites: 12, extra: 1}, arc: {at: 'x'}, brave: null})), {chrome: {at: 5, sites: 12}});
});

test('time since reads in the fewest words', () => {
  const now = 100 * 24 * HOUR;
  assert.equal(ago(now, now), 'just now');
  assert.equal(ago(now + 5000, now), 'just now');  // a clock that moved back
  assert.equal(ago(now - 59_000, now), 'just now');
  assert.equal(ago(now - MIN, now), '1 minute ago');
  assert.equal(ago(now - 59 * MIN, now), '59 minutes ago');
  assert.equal(ago(now - HOUR, now), '1 hour ago');
  assert.equal(ago(now - 23 * HOUR, now), '23 hours ago');
  assert.equal(ago(now - 30 * HOUR, now), 'yesterday');
  assert.equal(ago(now - 12 * 24 * HOUR, now), '12 days ago');
});

test('a browser row says its state in one line and offers one action', () => {
  const chrome: BrowserInfo = {id: 'chrome', name: 'Chrome', isDefault: true}, arc: BrowserInfo = {id: 'arc', name: 'Arc', isDefault: false}, now = 10 * HOUR;
  assert.deepEqual(signInRow(chrome, undefined, undefined, now), {line: 'Your default browser', action: 'Use my logins', busy: false});
  assert.deepEqual(signInRow(arc, undefined, undefined, now), {line: 'Installed on this Mac', action: 'Use my logins', busy: false});
  const working = signInRow(chrome, {state: 'working'}, {at: now, sites: 3}, now);
  assert.equal(working.busy, true);
  assert.match(working.line, /Copying your logins from Chrome/);
  assert.deepEqual(signInRow(chrome, undefined, {at: now, sites: 12}, now), {line: '12 sites ready, just now', tone: 'ok', action: 'Refresh', busy: false});
  assert.equal(signInRow(chrome, undefined, {at: now - 2 * HOUR, sites: 1}, now).line, '1 site ready, 2 hours ago');
  // a failure shows the app's own words, over an older copy that worked, and can be tried again
  assert.deepEqual(signInRow(chrome, {state: 'failed', error: 'Keychain access was denied.'}, {at: now, sites: 12}, now), {line: 'Keychain access was denied.', tone: 'bad', action: 'Try again', busy: false});
  assert.equal(signInRow(chrome, {state: 'failed', error: '  '}, undefined, now).line, 'Couldn\'t copy your logins.');
});

test('a school address that cannot be saved says how to type it', () => {
  assert.equal(addressError('canvas.school.edu', A, 'canvas.yourschool.edu'), null);
  assert.match(addressError('  ', null, 'canvas.yourschool.edu')!, /^Type your school\u2019s address, like canvas\.yourschool\.edu\.$/);
  assert.match(addressError('my school', null, 'moodle.yourschool.edu')!, /not a web address.*moodle\.yourschool\.edu/);
});

// The learner's own Claude connectors: the rows are whatever the companion detected (local/connectors.mjs).
const conn = (over: Partial<Connector> = {}): Connector => ({id: 'drive', name: 'Google Drive', does: 'A chat can search your Drive and read the documents it finds.', add: 'Add Google Drive in Claude (Settings, then Connectors), then check again.', state: 'connected', on: true, ...over});

test('a connector row says what a chat can read whatever its state, and offers a switch only when it is connected in Claude', () => {
  const on = connectorRow(conn());
  assert.deepEqual(on, {tag: 'Connected', live: true, line: conn().does, action: {label: 'Turn off', on: false}});
  const off = connectorRow(conn({id: 'gmail', name: 'Gmail', on: false}));
  assert.deepEqual([off.tag, off.live, off.action], ['Off', false, {label: 'Turn on', on: true}]);
  const absent = connectorRow(conn({state: 'absent'}));
  assert.deepEqual([absent.tag, absent.live, absent.action, absent.how], ['Not connected', false, undefined, conn().add]);
  const out = connectorRow(conn({state: 'needs-auth'}));
  assert.equal(out.tag, 'Signed out'); assert.equal(out.action, undefined); assert.match(out.how!, /signed out in Claude.*\/mcp/);
  const failed = connectorRow(conn({state: 'failed'}));
  assert.equal(failed.tag, 'Not reached'); assert.equal(failed.action, undefined); assert.match(failed.how!, /could not reach Google Drive/);
  // a connector that is on in the companion's file but not connected in Claude is never shown as connected
  for (const state of ['absent', 'needs-auth', 'failed'] as const) assert.equal(connectorRow(conn({state, on: true})).live, false);
  for (const state of ['connected', 'absent', 'needs-auth', 'failed'] as const) assert.equal(connectorRow(conn({state})).line, conn().does);
});

test('the rows come from the companion\'s answer: what it did not send is not shown, and a broken row is dropped', () => {
  const page = readConnectors({connectors: [conn(), conn({id: 'gmail', name: 'Gmail', on: false}), {id: 'x', name: 'No state'}, {name: 'No id', state: 'connected'}, null, conn({id: 'odd', state: 'pending' as never})], others: ['treg', 7, '', 'ink-notes'], servers: ['secret.example'], allow: ['mcp__x__y']});
  assert.deepEqual(page!.connectors.map(c => [c.id, c.state, c.on]), [['drive', 'connected', true], ['gmail', 'connected', false]]);
  assert.deepEqual(page!.others, ['treg', 'ink-notes']);
  assert.deepEqual(Object.keys(page!), ['connectors', 'others']);  // nothing else of the answer is kept
  assert.equal(readConnectors({connectors: [{...conn(), on: 'yes'}]})!.connectors[0].on, false);  // on only when the companion says true
  for (const bad of [null, undefined, 'x', {}, {connectors: 'none'}, {error: {message: 'no'}}]) assert.equal(readConnectors(bad), null);
  assert.deepEqual(readConnectors({connectors: []}), {connectors: [], others: []});
});

test('with no rows the group says why: still asking, no companion, Claude not answering, or switched off', () => {
  assert.match(connectorsNote(undefined)!.text, /Asking Claude/);
  assert.match(connectorsNote(null)!.text, /running on your Mac/);
  assert.deepEqual([connectorsNote('failed')!.tone, /could not be asked/.test(connectorsNote('failed')!.text)], ['bad', true]);
  assert.match(connectorsNote({connectors: [], others: []})!.text, /switched off/);
  assert.equal(connectorsNote({connectors: [conn({state: 'absent'})], others: []}), null);
});

test('servers Playground does not read are named in one line, never as rows', () => {
  assert.equal(othersLine([]), null);
  assert.equal(othersLine(['treg', 'ink-notes']), 'Not read by chats: treg, ink-notes. Playground only reads sources whose read-only tools it knows.');
  assert.match(othersLine(Array.from({length: 11}, (_, i) => `s${i}`))!, /s7 and 3 more\./);
});
