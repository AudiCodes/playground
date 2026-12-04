import {test} from 'node:test';
import assert from 'node:assert/strict';
import {desk, typedCode} from './autoSignIn';

test('the shell channel exists only in a dev build with the real preload shape', () => {
  const real = {pgDesktop: {signinCode: async () => ({})}};
  assert.ok(desk(real, true));
  assert.equal(desk(real, false), null);                       // never in a production build
  assert.equal(desk({}, true), null);                          // a browser
  assert.equal(desk({pgDesktop: {signinCode: 'x'}}, true), null);
  assert.equal(desk(undefined, true), null);
});

test('a typed code is taken loosely or not at all', () => {
  assert.equal(typedCode('abcde-fghjk'), 'ABCDEFGHJK');
  assert.equal(typedCode(' ABCDE FGHJK '), 'ABCDEFGHJK');
  assert.equal(typedCode('ABCDE-FGH1K'), null);
  assert.equal(typedCode('ABCDE'), null);
});

test('the page has no way to name the owner', async () => {
  const mod = await import('./autoSignIn');
  assert.equal('tellOwner' in mod, false);
  assert.deepEqual(Object.keys(desk({pgDesktop: {signinCode: async () => ({}), owner: () => undefined}}, true) ?? {}).includes('signinCode'), true);
});
