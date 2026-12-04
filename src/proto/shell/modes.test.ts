import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_MODES, MAX_MODES, addMode, contentsByMode, describeContents, modesOf, moveMode, nameError, nextName, removeMode, renameMode, resolveMode, type Mode} from './modes';

const EMPTY = {pins: 0, whiteboards: 0, tests: 0};
const three: Mode[] = [...DEFAULT_MODES, {id: 'm3', name: 'Poker'}];

test('a profile with no stored modes has the two defaults, under the ids old rows carry, and neither is called Work or School', () => {
  for (const stored of [undefined, null, []]) assert.deepEqual(modesOf(stored), DEFAULT_MODES);
  assert.deepEqual(DEFAULT_MODES.map(m => m.id), ['work', 'school']);
  assert.ok(DEFAULT_MODES.every(m => !/work|school/i.test(m.name)));
  assert.deepEqual(modesOf(three), three);
});

test('a row is in the mode its id names; an unknown or deleted id falls to the first mode; no id is the first default', () => {
  assert.equal(resolveMode(three, 'school'), 'school');
  assert.equal(resolveMode(three, 'm3'), 'm3');
  assert.equal(resolveMode(three, undefined), 'work');
  assert.equal(resolveMode(three, 'gone'), 'work');
  const noWork: Mode[] = [{id: 'school', name: 'Uni'}, {id: 'm3', name: 'Poker'}];
  assert.equal(resolveMode(noWork, undefined), 'school');
  assert.equal(resolveMode(noWork, 'work'), 'school');
});

test('adding appends a trimmed name and leaves the others alone', () => {
  assert.deepEqual(addMode(DEFAULT_MODES, 'm3', '  Side   quests '), [...DEFAULT_MODES, {id: 'm3', name: 'Side quests'}]);
});

test('adding refuses a blank, long or duplicate name, a taken id, and a ninth mode', () => {
  assert.throws(() => addMode(DEFAULT_MODES, 'x', '   '), /name/);
  assert.throws(() => addMode(DEFAULT_MODES, 'x', 'a'.repeat(25)), /24 characters/);
  assert.throws(() => addMode(DEFAULT_MODES, 'x', 'mode 1'), /already has that name/);
  assert.throws(() => addMode(DEFAULT_MODES, 'work', 'Fun'), /already exists/);
  let all = DEFAULT_MODES;
  while (all.length < MAX_MODES) all = addMode(all, `m${all.length}`, nextName(all));
  assert.equal(all.length, 8);
  assert.throws(() => addMode(all, 'm9', 'One more'), /up to 8/);
});

test('renaming changes only the name: same id, same position', () => {
  assert.deepEqual(renameMode(three, 'school', 'Uni'), [three[0], {id: 'school', name: 'Uni'}, three[2]]);
  assert.deepEqual(renameMode(three, 'school', 'MODE 2'), [three[0], {id: 'school', name: 'MODE 2'}, three[2]], 'its own name in another case is fine');
  assert.throws(() => renameMode(three, 'school', 'poker'), /already has that name/);
  assert.throws(() => renameMode(three, 'gone', 'Uni'), /no longer exists/);
  assert.equal(nameError(three, 'Poker', 'm3'), null);
});

test('the suggested name for a new mode is not one already in use', () => {
  assert.equal(nextName(DEFAULT_MODES), 'Mode 3');
  assert.equal(nextName([{id: 'a', name: 'Mode 2'}]), 'Mode 3');
  assert.equal(nextName([...DEFAULT_MODES, {id: 'a', name: 'mode 3'}]), 'Mode 4');
});

test('moving reorders without losing a mode, and clamps to the ends', () => {
  const ids = (ms: Mode[]) => ms.map(m => m.id).join();
  assert.equal(ids(moveMode(three, 'm3', 0)), 'm3,work,school');
  assert.equal(ids(moveMode(three, 'work', 1)), 'school,work,m3');
  assert.equal(ids(moveMode(three, 'work', 99)), 'school,m3,work');
  assert.equal(ids(moveMode(three, 'school', -5)), 'school,work,m3');
});

test('a mode is deleted only when empty, the refusal says what is in it, and the last mode stays', () => {
  assert.deepEqual(removeMode(three, 'm3', EMPTY), DEFAULT_MODES);
  assert.throws(() => removeMode(three, 'm3', {pins: 2, whiteboards: 1, tests: 3}), /Poker still holds 2 pins, 1 whiteboard and 3 tests/);
  assert.throws(() => removeMode([three[0]], 'work', EMPTY), /at least one/);
  assert.equal(describeContents(EMPTY), '');
  assert.equal(describeContents({...EMPTY, whiteboards: 1}), '1 whiteboard');
});

test('contents are counted per mode: loose boards by kind, every test once, and things follow the place they sit in', () => {
  const c = contentsByMode(three,
    [
      {id: 's1', category: 'school'},
      {id: 't1', category: 'work', forBoard: 'b3'},   // a test made on a board in Poker: it is in Poker, whatever its row says
      {id: 't2', category: 'work', forBoard: 'gone'}, // its board is gone: its own row decides
    ],
    [
      {id: 'b1', tier: 'project'},                    // from before boards recorded a mode
      {id: 'b2', category: 'school', tier: 'chat'},   // a chat from before chats went: a whiteboard
      {id: 'b6', category: 'school', tier: 'done'},   // a pin marked complete is still a pin
      {id: 'b3', category: 'm3'},
      {id: 'b4', category: 'deleted-mode'},
      {id: 'b5', subjectId: 's1'},                    // inside a test: part of it, not counted again
    ]);
  assert.deepEqual(c, {
    work: {pins: 1, whiteboards: 1, tests: 1},
    school: {pins: 1, whiteboards: 1, tests: 1},
    m3: {pins: 0, whiteboards: 1, tests: 1},
  });
});

test('a group is one pin in its own mode, and its whiteboards are part of it: not counted again, wherever their rows say they are', () => {
  const c = contentsByMode(three, [{id: 't1', category: 'work', forBoard: 'b2'}],
    [
      {id: 'b1', category: 'm3', groupId: 'g1'},
      {id: 'b2', category: 'work', groupId: 'g1'},   // its row says Mode 1; its group is in Poker, and so is the test made on it
      {id: 'b3', category: 'm3'},
      {id: 'b4', category: 'work', groupId: 'gone'}, // its group is gone: an ordinary whiteboard, by its own row
    ],
    [{id: 'g1', category: 'm3'}]);
  assert.deepEqual(c, {work: {pins: 0, whiteboards: 1, tests: 0}, school: EMPTY, m3: {pins: 1, whiteboards: 1, tests: 1}});
});
