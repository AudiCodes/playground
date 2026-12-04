import {test} from 'node:test';
import assert from 'node:assert/strict';
import {themeOf} from '../../lib/theme';

test('a stored theme is light or dark, and one that no longer exists is dark', () => {
  assert.equal(themeOf('light'), 'light');
  assert.equal(themeOf('dark'), 'dark');
  assert.equal(themeOf('red'), 'dark');
  assert.equal(themeOf(null), 'dark');
});
