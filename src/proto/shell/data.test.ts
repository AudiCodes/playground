import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blankOf, boardsForTest, hasTests, landing, pinMoves, shelfOf, toSubject, type Loose, type Tier} from './data';

const row = (plan: unknown) => ({
  _id: 's1', title: 'T', goal: 'G', category: 'school', archived: false, plan,
  build: {state: 'ready', done: 1, total: 1}, tasks: [], boards: [],
}) as unknown as Parameters<typeof toSubject>[0];

test('an imported subject whose plan has no tasks list gets no plan memo (the Plan page falls back to goal + tasks)', () => {
  assert.equal(toSubject(row({source: {slug: 'econ-quiz4'}})).plan, undefined);
});

test('a full plan is kept', () => {
  const plan = {goal: 'G', gate: 'explanation', terminal: 'x', tasks: [{title: 'a', question: 'q'}], sources: []};
  assert.deepEqual(toSubject(row(plan)).plan, plan);
});

test('a lesson list shows four stages: Firm, Up next, Started (answered, not firm), To do (untouched); nothing reads Locked', async () => {
  const {listStatus, PILL} = await import('./data');
  assert.equal(listStatus('firm', true), 'firm');
  assert.equal(listStatus('current', false), 'current');
  assert.equal(listStatus('locked', true), 'started');
  assert.equal(listStatus('locked', false), 'todo');
  assert.equal(listStatus('building', false), 'building');
  assert.ok(!Object.values(PILL).includes('Locked'));
  assert.equal(PILL.started, 'Started');
  // the pill column is 76px: a longer word is clipped. A lesson the app could not write never reads "failed".
  for (const label of Object.values(PILL)) assert.ok(label.length <= 9, label);
  assert.doesNotMatch(Object.values(PILL).join(' '), /fail|task|build/i);
  assert.equal(PILL.todo, 'To do');
});

test('New whiteboard and New test go back to one that was made and never used, instead of piling up empty ones', () => {
  const rows: Loose[] = [
    {id: 'used', title: 'accounting from my classes', purpose: 'test'},
    {id: 'blank', title: 'Test 4', purpose: 'test', fresh: true},
    {id: 'pin', title: 'Whiteboard 7', tier: 'project', fresh: true},
    {id: 'renamed', title: 'Midterm', purpose: 'test', fresh: true, named: true},
    {id: 'board', title: 'Whiteboard 2', fresh: true},
  ];
  assert.equal(blankOf(rows, 'test')?.id, 'blank');
  assert.equal(blankOf(rows, 'board')?.id, 'board');
  assert.equal(blankOf(rows, 'test', new Set(['blank'])), undefined);  // a test was already made under it: it is in use
  assert.equal(blankOf(rows.slice(0, 1), 'test'), undefined);
  assert.equal(blankOf([{id: 'old', title: 'Chat 3', tier: 'chat', fresh: true}], 'board'), undefined);  // it would open as a chat, not the tiles
  assert.equal(blankOf(rows.filter(w => w.id !== 'board'), 'board'), undefined);  // a pin and a test chat are never taken for a new whiteboard
});

// follow a whiteboard through its menu the way a learner would: press the item with that label, land on the tier it gives
const press = (tier: Tier | undefined, label: string): Tier | undefined => {
  const move = pinMoves(tier).find(m => m.label === label);
  assert.ok(move, `"${label}" is offered on a ${tier ?? 'plain'} whiteboard`);
  return move.to ?? undefined;
};

test('a whiteboard is pinned, marked finished, reopened and unpinned, and is listed where each step puts it', () => {
  const where = (tier?: Tier) => shelfOf({tier});
  let tier = press(undefined, 'Make it a project');
  assert.equal(where(tier), 'pins');
  tier = press(tier, 'Mark finished');
  assert.equal(where(tier), 'past');
  tier = press(tier, 'Reopen');
  assert.equal(where(tier), 'pins');
  tier = press(press(tier, 'Mark finished'), 'Not a project');
  assert.equal(where(tier), 'boards');
  assert.equal(where(press('project', 'Not a project')), 'boards');
});

test('only a pinned whiteboard can be marked finished, and a finished one cannot be finished again', () => {
  const labels = (tier?: Tier) => pinMoves(tier).map(m => m.label);
  assert.deepEqual(labels(undefined), ['Make it a project']);
  assert.deepEqual(labels('chat'), ['Make it a project']);
  assert.deepEqual(labels('project'), ['Mark finished', 'Not a project']);
  assert.deepEqual(labels('done'), ['Reopen', 'Not a project']);
});

test('a chat from before the Chats list went is listed with the whiteboards; a test chat with the tests unless it is pinned', () => {
  assert.equal(shelfOf({tier: 'chat'}), 'boards');
  assert.equal(shelfOf({purpose: 'test'}), 'tests');
  assert.equal(shelfOf({purpose: 'test', tier: 'project'}), 'pins');
  assert.equal(shelfOf({purpose: 'test', tier: 'done'}), 'past');
});

test('a test from a whiteboard offers the ones with work on them, most recently used first', () => {
  const rows: Loose[] = [
    {id: 'old', title: 'Tariffs', at: 10},
    {id: 'empty', title: 'Whiteboard 4', at: 99, fresh: true},
    {id: 'builder', title: 'Test 2', at: 50, purpose: 'test'},
    {id: 'new', title: 'Six Sigma', at: 30, tier: 'done'},
  ];
  assert.deepEqual(boardsForTest(rows).map(w => w.id), ['new', 'old']);
});

test('the whiteboards a test can be made from list the pinned ones first, then the rest, each by recent use', () => {
  const rows: Loose[] = [
    {id: 'recent', title: 'Whiteboard 33', at: 90},
    {id: 'pin-old', title: 'Training A Worldmodel', at: 20, tier: 'project'},
    {id: 'older', title: 'Whiteboard 29', at: 40},
    {id: 'in-pinned-group', title: 'Dreamer', at: 60, groupId: 'g1'},
    {id: 'finished', title: 'Six Sigma', at: 95, tier: 'done'},
    {id: 'in-finished-group', title: 'Old notes', at: 10, groupId: 'g2'},
  ];
  const groups = [{id: 'g1', tier: 'project' as const}, {id: 'g2', tier: 'done' as const}];
  const got = boardsForTest(rows, groups);
  assert.deepEqual(got.map(w => w.id), ['in-pinned-group', 'pin-old', 'finished', 'recent', 'older', 'in-finished-group']);
  assert.deepEqual(got.filter(w => w.pinned).map(w => w.id), ['in-pinned-group', 'pin-old']);
});

test('a draft whiteboard is never one a test can be made from, even a pinned one', () => {
  const rows: Loose[] = [{id: 'used', title: 'Tariffs', at: 5}, {id: 'draft', title: 'Whiteboard 4', at: 9, draft: true}, {id: 'pinned-draft', title: 'Whiteboard 5', at: 8, tier: 'project', draft: true}];
  assert.deepEqual(boardsForTest(rows).map(w => w.id), ['used']);
});

test('with groups, every whiteboard is listed once: a member under its group and in no other list', async () => {
  const {shelve, latestOf, groupMoves} = await import('./data');
  const rows: Loose[] = [
    {id: 'pin', title: 'GPT from scratch', tier: 'project'},
    {id: 'm1', title: 'Dreamer', groupId: 'g1', at: 5},
    {id: 'm2', title: 'JEPA', groupId: 'g1', at: 9},
    {id: 'm3', title: 'Old notes', groupId: 'g2'},
    {id: 'done', title: 'Six Sigma', tier: 'done'},
    {id: 'plain', title: 'Tariffs'},
    {id: 'builder', title: 'Test 2', purpose: 'test'},
  ];
  const groups = [{id: 'g1', name: 'World models', category: 'work', tier: 'project' as const}, {id: 'g2', name: 'Finished', category: 'work', tier: 'done' as const}];
  const s = shelve(rows, groups);
  const ids = (list: Loose[]) => list.map(w => w.id);
  assert.deepEqual([ids(s.pins), ids(s.past), ids(s.tests), ids(s.boards)], [['pin'], ['done'], ['builder'], ['plain']]);
  assert.deepEqual(s.groups.map(h => [h.group.name, ids(h.members)]), [['World models', ['m1', 'm2']]]);
  assert.deepEqual(s.pastGroups.map(h => [h.group.name, ids(h.members)]), [['Finished', ['m3']]]);
  const listed = [s.pins, s.past, s.tests, s.boards, ...[...s.groups, ...s.pastGroups].map(h => h.members)].flatMap(ids);
  assert.deepEqual([...listed].sort(), ids(rows).sort());  // each once, none missing
  assert.equal(shelfOf({groupId: 'g1', tier: 'project'}), 'group');  // a member is under its group even if its row still says pinned
  assert.equal(latestOf(s.groups[0].members)?.id, 'm2');  // a group opens on the member used last
  assert.deepEqual([groupMoves('project').map(m => m.label), groupMoves('done').map(m => m.label)], [['Mark finished'], ['Reopen']]);
});

test('a main session is listed with the whiteboards, its channels under it, whatever its group\'s tier', async () => {
  const {shelve} = await import('./data');
  const rows: Loose[] = [{id: 'main', title: 'Quantum computing', groupId: 'g9'}, {id: 'c1', title: 'Qubits video', groupId: 'g9'}, {id: 'plain', title: 'Tariffs'}];
  const s = shelve(rows, [{id: 'g9', name: 'Quantum computing', category: 'work', tier: 'project', head: 'main'}]);
  assert.deepEqual(s.sessions.map(h => [h.group.head, h.members.map(w => w.id)]), [['main', ['main', 'c1']]]);
  assert.deepEqual([s.groups, s.pastGroups, s.pins], [[], [], []]);  // never also under Pins
  assert.deepEqual(s.boards.map(w => w.id), ['plain']);
});

test('New whiteboard never reopens a blank whiteboard that sits in a group', () => {
  assert.equal(blankOf([{id: 'm', title: 'Whiteboard 3', fresh: true, groupId: 'g1'}], 'board'), undefined);
});

test('the row menu offers "Test", not "Test me"', async () => {
  const {TEST_MOVE} = await import('./data');
  assert.equal(TEST_MOVE, 'Test');
});

test('an account has tests once it has a course, a test made on a whiteboard, or a chat that makes one; whiteboards alone are not tests', () => {
  assert.equal(hasTests([], [], []), false);
  assert.equal(hasTests([], [], [{}, {}]), false);
  assert.equal(hasTests([{}], [], []), true);
  assert.equal(hasTests([], [{}], []), true);
  assert.equal(hasTests([], [], [{}, {purpose: 'test'}]), true);
});

test('with no place in the address the app opens the whiteboard used last, or the main session of a channel used last; a new account gets home', () => {
  const rows = [
    {id: 'quantum', title: 'Quantum computing', at: 100, groupId: 'g1'},
    {id: 'hoefler', title: 'Hoefler', at: 300, groupId: 'g1'},
    {id: 'loose', title: 'Whiteboard 2', at: 200},
    {id: 'draft', title: 'Whiteboard 3', at: 900, draft: true},
    {id: 'test', title: 'Test 1', at: 800, purpose: 'test' as const},
    {id: 'old', title: 'Old', at: 700, archived: true},
  ];
  const groups = [{id: 'g1', name: 'Quantum computing', head: 'quantum'}];
  assert.equal(landing(rows, groups), 'quantum');
  assert.equal(landing(rows.map(w => (w.id === 'loose' ? {...w, at: 400} : w)), groups), 'loose');
  // a group made by hand has no head: its member itself opens
  assert.equal(landing(rows, [{id: 'g1'}]), 'hoefler');
  // a main session that is gone or archived is not landed on through its channel
  assert.equal(landing(rows.map(w => (w.id === 'quantum' ? {...w, archived: true} : w)), groups), 'hoefler');
  assert.equal(landing(rows, groups, cat => cat === 'work'), undefined);
  assert.equal(landing([], []), undefined);
  assert.equal(landing([...rows, {id: 'blank', title: 'Kept', at: 990, fresh: true}], groups), 'quantum');
  assert.equal(landing([{id: 'draft', title: 'Whiteboard 1', at: 1, draft: true}], []), undefined);
});
