import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map<string, string>();
Object.assign(globalThis, {localStorage: {getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k)}, dispatchEvent: () => true});
const {profile, setProfile} = await import('./stubs');

test('the profile: briefs off until he says so, and how often rides on the old suggestions setting', () => {
  assert.deepEqual(profile(), {briefs: false, recommendTest: true, often: 'on'});
  setProfile({briefs: true, often: 'fewer'});
  assert.deepEqual(profile(), {briefs: true, recommendTest: true, often: 'fewer'});
  assert.equal(store.get('pg.suggestions'), 'fewer');
});
