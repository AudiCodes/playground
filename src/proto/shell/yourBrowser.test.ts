import {test} from 'node:test';
import assert from 'node:assert/strict';
import {browserName, loadSteps, logLine, readReal, realRow, realStatus, siteOfTab, waitingLine, type RealState} from './yourBrowser';

const base: RealState = {paired: true, connected: true, browser: {name: 'Google Chrome', version: '157'}, paused: false, pausedBy: null, tabs: [], pending: [], sites: [], log: [], last: null, extensionDir: '/Users/x/playground/extension'};

test('the companion\'s answer is read field by field: anything malformed is dropped, and long words from the web are cut', () => {
  assert.equal(readReal(null), null);
  assert.equal(readReal({connected: true}), null);
  const got = readReal({paired: true, connected: 1, browser: {name: 'Google Chrome', version: '157'}, paused: true, pausedBy: 'someone', tabs: [{id: 3, url: 'https://x.edu/a', title: 't'.repeat(500)}, {id: 'x'}, 'nope'],
    pending: [{site: 'x.edu', kind: 'site'}, {kind: 'this'}], sites: ['x.edu', 4], log: [{at: 5, verb: 'read', where: 'x.edu/a', outcome: 'ok'}, {verb: 'read'}], last: {title: 'T', url: 'https://x.edu/a', at: 9}, extensionDir: '/p/extension', code: 'ABCD-EFGH', expires: 99, secret: 'x'})!;
  assert.deepEqual([got.connected, got.pausedBy, got.tabs.length, got.tabs[0].title.length, got.sites, got.log.length, got.last?.title, got.code], [false, null, 1, 200, ['x.edu'], 1, 'T', 'ABCD-EFGH']);
  assert.deepEqual(got.pending, [{site: 'x.edu', kind: 'site'}, {site: '', kind: 'this'}]);
  assert.equal('secret' in got, false);
  assert.equal(readReal({paired: false, code: '<b>'})!.code, undefined);
});

test('the row follows the pairing state: no companion, not connected, connected with which browser, not open, paused', () => {
  assert.deepEqual([undefined, null, 'failed' as const, {...base, paired: false}, {...base, connected: false}, {...base, paused: true, pausedBy: 'app' as const}, base].map(realStatus), ['asking', 'none', 'failed', 'unpaired', 'offline', 'paused', 'ready']);
  assert.match(realRow(null).line, /needs Playground running on your Mac/);
  assert.equal(realRow('failed').tone, 'bad');
  const unpaired = realRow({...base, paired: false, connected: false, browser: null});
  assert.deepEqual([unpaired.tag, unpaired.actions], ['Not connected', [{do: 'pair', label: 'Get a code', primary: true}]]);
  assert.match(unpaired.line, /It only reads/);
  assert.equal(realRow({...base, paired: false, code: 'ABCD-EFGH', expires: 1}).actions[0].label, 'New code');
  const ready = realRow(base);
  assert.deepEqual([ready.tag, ready.live, ready.actions.map(a => a.do)], ['Connected', true, ['stop', 'unpair']]);
  assert.match(ready.line, /^Chrome 157\. Reads only/);
  assert.match(realRow({...base, connected: false}).line, /Paired with Chrome 157, which is not open/);
  const byApp = realRow({...base, paused: true, pausedBy: 'app'}), byBrowser = realRow({...base, paused: true, pausedBy: 'browser'});
  assert.deepEqual([byApp.tag, byApp.actions.map(a => a.do)], ['Paused', ['resume', 'unpair']]);
  // a pause made in the browser is the learner's own: the app offers no way round it
  assert.deepEqual(byBrowser.actions.map(a => a.do), ['unpair']);
  assert.match(byBrowser.line, /Resume it from the Playground extension there/);
});

test('a site waiting for the learner is said in the row, and never while paused', () => {
  assert.equal(waitingLine(base), undefined);
  assert.match(waitingLine({...base, pending: [{site: 'canvas.school.edu', kind: 'site'}]})!, /allow canvas\.school\.edu/);
  assert.match(waitingLine({...base, pending: [{site: '', kind: 'this'}]})!, /the page you are on/);
  assert.equal(waitingLine({...base, paused: true, pending: [{site: 'x.edu', kind: 'site'}]}), undefined);
  assert.match(realRow({...base, pending: [{site: 'x.edu', kind: 'site'}]}).waiting!, /x\.edu/);
});

test('the log reads as what was done, or what was not and why', () => {
  const at = new Date(2026, 10, 18, 9, 5).getTime();
  assert.deepEqual(logLine({at, verb: 'open', where: 'x.edu/week3', outcome: 'ok'}), {time: '09:05', text: 'Opened x.edu/week3', bad: false});
  assert.deepEqual(logLine({at, verb: 'open', where: 'x.edu/quizzes/5/take', outcome: 'graded', note: 'a quiz'}), {time: '09:05', text: 'Did not open x.edu/quizzes/5/take (graded work: a quiz)', bad: true});
  assert.equal(logLine({at, verb: 'pause', where: '', outcome: 'ok', note: 'by you'}).text, 'Paused (by you)');
  assert.equal(logLine({at, verb: 'read', where: 'x.edu/a', outcome: 'made-up'}).text, 'Did not read x.edu/a (it failed)');
});

test('names and steps', () => {
  assert.equal(browserName(base), 'Chrome 157');
  assert.equal(browserName({browser: {name: 'Chromium', version: ''}}), 'Chromium');
  assert.equal(browserName({browser: null}), 'your browser');
  assert.equal(siteOfTab('https://canvas.school.edu/courses/1'), 'canvas.school.edu');
  assert.equal(siteOfTab('nope'), '');
  const steps = loadSteps('/Users/x/playground/extension');
  assert.equal(steps.length, 4);
  assert.match(steps[2], /Load unpacked and choose this folder: \/Users\/x\/playground\/extension/);
  assert.match(loadSteps(null)[2], /the extension folder inside your Playground folder/);
});
