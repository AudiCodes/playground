import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as L from './localSignIn';
import {ALPHABET, CODE_LENGTH, MAX_WRONG, hashCode, localCodes, newCode, normalizeCode, recordsWrong, shown, usable} from './localSignIn';

const SECRET = 'a'.repeat(64), OTHER = 'b'.repeat(64);

test('sign-in codes are on only for a local backend with the switch set', () => {
  const local = {LOCAL_SIGNIN_CODES: '1', LOCAL_SIGNIN_SECRET: SECRET, CONVEX_SITE_URL: 'http://127.0.0.1:3211', CONVEX_CLOUD_URL: 'http://127.0.0.1:3210'};
  assert.equal(localCodes(local), true);
  assert.equal(localCodes({...local, LOCAL_SIGNIN_CODES: undefined}), false);
  assert.equal(localCodes({...local, LOCAL_SIGNIN_CODES: 'true'}), false);
  assert.equal(localCodes({...local, CONVEX_SITE_URL: 'https://focused-bat-631.convex.site'}), false);      // the switch alone is not enough
  assert.equal(localCodes({...local, CONVEX_CLOUD_URL: 'https://focused-bat-631.convex.cloud'}), false);
  assert.equal(localCodes({...local, CONVEX_SITE_URL: 'http://127.0.0.1.evil.example'}), false);
  assert.equal(localCodes({LOCAL_SIGNIN_CODES: '1'}), false);
  assert.equal(localCodes({...local, CONVEX_CLOUD_URL: undefined}), false);                                  // both addresses must be named: no falling back to one
  assert.equal(localCodes({...local, CONVEX_SITE_URL: undefined}), false);
  assert.equal(localCodes({...local, LOCAL_SIGNIN_SECRET: undefined}), false);                               // no secret, no codes
  assert.equal(localCodes({...local, LOCAL_SIGNIN_SECRET: 'short'}), false);
});

test('a code is ten unambiguous characters, typed loosely, stored one way', async () => {
  const c = newCode();
  assert.equal(c.length, CODE_LENGTH);
  assert.ok([...c].every(ch => ALPHABET.includes(ch)));
  assert.notEqual(newCode(), newCode());
  assert.equal(normalizeCode(shown(c).toLowerCase() + ' '), c);
  for (const bad of ['', 'ABCDE', c + 'A', 'ABCDE-FGH1K', 'ABCDE-FGHOK', 5, null, undefined, 'x'.repeat(100)]) assert.equal(normalizeCode(bad), null);
  assert.equal(await hashCode(c, SECRET), await hashCode(c, SECRET));
  assert.notEqual(await hashCode(c, SECRET), await hashCode(newCode(), SECRET));
  assert.notEqual(await hashCode(c, SECRET), await hashCode(c, OTHER));     // keyed: the table alone does not give the code away
  assert.match(await hashCode(c, SECRET), /^[0-9a-f]{64}$/);
  await assert.rejects(hashCode(c, ''));
});

test('a code works once, before it expires, and a right code is never held back by wrong tries', () => {
  const now = 1_000_000, rows = [{hash: 'a', expires: now + 1000}, {hash: 'b', expires: now - 1}, {hash: 'c', expires: now + 1000, used: now - 5}];
  assert.equal(usable(rows, 'a', now), rows[0]);
  assert.equal(usable(rows, 'b', now), null);            // expired
  assert.equal(usable(rows, 'c', now), null);            // used
  assert.equal(usable(rows, 'zz', now), null);           // wrong
  assert.equal(usable([], 'a', now), null);
});

test('wrong tries are a bounded record, not a lockout', () => {
  assert.equal(recordsWrong(0, 0), false);               // no code to guess: nothing is written, so nothing piles up
  assert.equal(recordsWrong(1, 0), true);
  assert.equal(recordsWrong(1, MAX_WRONG - 1), true);
  assert.equal(recordsWrong(1, MAX_WRONG), false);       // the record stops growing; redeeming a right code still works (usable takes no count)
  assert.ok(MAX_WRONG >= 200);
});

test('no public function makes a code: only the terminal can', () => {
  assert.equal('mintMine' in L, false);                  // the page-callable mint is gone
  assert.equal((L.mint as unknown as {isInternal?: boolean}).isInternal, true);
  for (const f of [L.store, L.redeem, L.whoFor]) assert.equal((f as unknown as {isInternal?: boolean}).isInternal, true);
});
