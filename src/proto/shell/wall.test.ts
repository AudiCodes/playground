import test from 'node:test';
import assert from 'node:assert/strict';
import {cardOf, wallKey, wallOf} from './wall';

test('a sign-in page gets a card; a page that needs none gets nothing', () => {
  assert.equal(wallOf('https://accounts.google.com/v3/signin/identifier?continue=x', false), 'google');
  assert.equal(wallOf('https://learning.quantum.ibm.com/', true), 'site');
  assert.equal(wallOf('https://github.com/login', false), 'site');
  assert.equal(wallOf('https://login.microsoftonline.com/common', false), 'site');
  assert.equal(wallOf('https://en.wikipedia.org/wiki/Qubit', false), null);
  assert.equal(wallOf('https://www.authors-guild.org/books', false), null);
  assert.equal(wallOf('about:blank', true), null);
});

test('the three cards say what the research says, Google leading with his own browser', () => {
  assert.deepEqual(cardOf('frame', 'nature.com').buttons.map(b => b.label), ['Open in a new tab', 'Not now']);
  assert.equal(cardOf('frame', 'nature.com').title, 'This site does not open inside Playground.');
  assert.deepEqual(cardOf('site', 'github.com').buttons.map(b => b.label), ['Sign in here', 'Open in my own browser', 'Not now']);
  assert.equal(cardOf('site', 'github.com').title, 'github.com wants you to sign in.');
  assert.deepEqual(cardOf('google', 'accounts.google.com').buttons.map(b => b.label), ['Open in my own browser', 'Try signing in here', 'Not now']);
  for (const w of ['frame', 'site', 'google'] as const) assert.ok(cardOf(w, 'x.com').buttons.some(b => b.id === 'no'), `${w} can be declined`);
  assert.doesNotMatch(JSON.stringify(cardOf('site', 'x')), /Settings/, 'promises no sign-out that does not exist');
});

test('an answer is remembered per site, whatever the page on it', () => {
  assert.equal(wallKey('site', 'https://github.com/login'), wallKey('site', 'https://www.github.com/session/new'));
  assert.notEqual(wallKey('site', 'https://github.com/login'), wallKey('frame', 'https://github.com/login'));
});
