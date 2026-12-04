import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nothingAsked} from './madeTests';

const seats = [{}, {}] as never[];
test('a test whose every question was given up on is not a test', () => {
  assert.equal(nothingAsked({seats}, [{seat: 0, state: 'rejected'}, {seat: 0, state: 'dropped'}, {seat: 1, state: 'dropped'}]), true);
});
test('a test with one question written, still being written, or finished is kept', () => {
  assert.equal(nothingAsked({seats}, [{seat: 0, state: 'ready'}, {seat: 1, state: 'dropped'}]), false);
  assert.equal(nothingAsked({seats}, [{seat: 0, state: 'dropped'}]), false);
  assert.equal(nothingAsked({seats, finishedAt: 1}, [{seat: 0, state: 'dropped'}, {seat: 1, state: 'dropped'}]), false);
});
