import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isBlank} from './blank';
import {blankOf, toLoose} from './data';

const never = {createdAt: 5, updatedAt: 5}, used = {createdAt: 5, updatedAt: 9};
const row = (id: string, blank: boolean) => toLoose({_id: id, title: 'Whiteboard 2', createdAt: 5, updatedAt: 5, ...(blank && {blank})} as unknown as Parameters<typeof toLoose>[0]);

test('a whiteboard nothing was done on is blank: no panel, or only the panel that asks what it should hold', () => {
  assert.equal(isBlank(never, []), true);
  assert.equal(isBlank(never, ['empty']), true);
});

test('a whiteboard that still holds panels opened earlier is not blank, even when nothing was ever sent on it', () => {
  assert.equal(isBlank(never, ['chat', 'youtube']), false);  // the chat and the empty video box New whiteboard once came back to
  assert.equal(isBlank(never, ['empty', 'sketch']), false);
});

test('a whiteboard that was used is never blank, whatever is on it now', () => {
  assert.equal(isBlank(used, []), false);
  assert.equal(isBlank(used, ['empty']), false);
});

test('a whiteboard starts as one chat, so that chat alone leaves it blank; anything beside it does not', () => {
  assert.equal(isBlank(never, ['chat']), true);
  assert.equal(isBlank(never, ['chat', 'chat']), false);
  assert.equal(isBlank({...never, purpose: 'test'}, ['chat']), true);
  assert.equal(isBlank({...never, purpose: 'test'}, ['chat', 'web']), false);
});

test('New whiteboard goes back only to a whiteboard the server calls blank, so it always opens on an empty chat', () => {
  assert.equal(blankOf([row('leftover', false)], 'board'), undefined);
  assert.equal(blankOf([row('leftover', false), row('clean', true)], 'board')?.id, 'clean');
});
